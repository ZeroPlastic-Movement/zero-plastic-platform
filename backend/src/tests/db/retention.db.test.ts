jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describeDb('Volunteer retention (database)', () => {
  let district: { id: string };
  let club: { id: string };
  let quiet: { id: string };
  let lead: Auth;
  let dd: Auth;
  let otherLead: Auth;
  let leadId: string;

  beforeEach(async () => {
    await resetDatabase();
    district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'Uni A' } });
    quiet = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'Uni B' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const l2 = await prisma.portalUser.create({ data: { email: 'lead2@example.org', name: 'Lead2', roles: { create: [{ scope: 'CLUB', scopeId: quiet.id }] } } });
    const d = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    leadId = l.id;
    lead = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
    otherLead = { Authorization: `Bearer ${signPortalAccessToken({ sub: l2.id, superAdmin: false })}` };
    dd = { Authorization: `Bearer ${signPortalAccessToken({ sub: d.id, superAdmin: false })}` };
  });
  afterAll(async () => prisma.$disconnect());

  async function volunteer(name: string, clubId: string, joinedDaysAgo: number) {
    const u = await prisma.user.create({ data: { email: `${name}@example.org`, profile: { create: { name } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: ago(joinedDaysAgo) } });
    return u.id;
  }
  async function project(clubId: string, daysAgo: number) {
    return prisma.project.create({
      data: { clubId, status: 'APPROVED', title: `P${daysAgo}`, format: 'IN_PERSON', startAt: ago(daysAgo), durationMinutes: 120, createdById: leadId },
    });
  }
  async function went(userId: string, p: { id: string; startAt: Date | null }) {
    await prisma.rsvp.create({ data: { projectId: p.id, userId, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId, checkedInAt: p.startAt! } });
  }

  it('sorts Volunteers into active, new, never, inactive 30/60/90, leaders and cancellers', async () => {
    const leader = await volunteer('Leader', club.id, 200);
    const fresh = await volunteer('Fresh', club.id, 5);
    const never = await volunteer('Never', club.id, 100);
    const i30 = await volunteer('ThirtyPlus', club.id, 200);
    const i90 = await volunteer('Gone', club.id, 300);
    const flaky = await volunteer('Flaky', club.id, 200);

    const p10 = await project(club.id, 10);
    const p20 = await project(club.id, 20);
    const p25 = await project(club.id, 25);
    const p45 = await project(club.id, 45);
    const p120 = await project(club.id, 120);
    for (const p of [p10, p20, p25]) await went(leader, p);
    await went(i30, p45);
    await went(i90, p120);
    // Flaky: two no-shows and one "going" changed to "can't go".
    for (const p of [p10, p20]) await prisma.rsvp.create({ data: { projectId: p.id, userId: flaky, status: 'GOING' } });
    await prisma.rsvp.create({ data: { projectId: p25.id, userId: flaky, status: 'CANT_GO', createdAt: ago(30), updatedAt: ago(26) } });

    const r = await request(app).get(`/portal/retention?clubId=${club.id}`).set(lead).expect(200);
    expect(r.body.total).toBe(6);
    expect(r.body.counts).toMatchObject({ ACTIVE: 1, NEW: 1, NEVER: 2, INACTIVE_30: 1, INACTIVE_60: 0, INACTIVE_90: 1, POTENTIAL_LEADER: 1, FREQUENT_CANCELLER: 1 });

    const leaders = await request(app).get(`/portal/retention?clubId=${club.id}&segment=POTENTIAL_LEADER`).set(lead).expect(200);
    expect(leaders.body.volunteers.map((v: { userId: string }) => v.userId)).toEqual([leader]);
    const flakes = await request(app).get(`/portal/retention?clubId=${club.id}&segment=FREQUENT_CANCELLER`).set(lead).expect(200);
    expect(flakes.body.volunteers[0]).toMatchObject({ userId: flaky, noShows90: 2, cancels90: 1 });
    const newbies = await request(app).get(`/portal/retention?clubId=${club.id}&segment=NEW`).set(lead).expect(200);
    expect(newbies.body.volunteers[0].userId).toBe(fresh);
    const nevers = await request(app).get(`/portal/retention?clubId=${club.id}&segment=NEVER`).set(lead).expect(200);
    expect(nevers.body.volunteers.map((v: { userId: string }) => v.userId).sort()).toEqual([never, flaky].sort());

    // Another chapter's leader can't look in.
    await request(app).get(`/portal/retention?clubId=${club.id}`).set(otherLead).expect(403);
  });

  it('flags chapters whose active Volunteers dropped', async () => {
    const before = await project(quiet.id, 45);
    const now = await project(quiet.id, 5);
    for (let i = 0; i < 4; i++) {
      const v = await volunteer(`B${i}`, quiet.id, 200);
      await went(v, before);
      if (i === 0) await went(v, now);
    }
    const r = await request(app).get(`/portal/retention?districtId=${district.id}`).set(dd).expect(200);
    expect(r.body.scope.type).toBe('DISTRICT');
    const b = r.body.chapters.find((c: { id: string }) => c.id === quiet.id);
    expect(b).toMatchObject({ activeNow: 1, activeBefore: 4, change: -75, declining: true });
    expect(r.body.chapters[0].id).toBe(quiet.id);
    await request(app).get(`/portal/retention?districtId=${district.id}`).set(lead).expect(403);
  });
});
