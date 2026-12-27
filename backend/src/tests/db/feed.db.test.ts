jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { deleteOwnAccount } from '../../services/userService';
import { currentTerm } from '../../services/positionService';
import { describeDb, resetDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
type Auth = Record<string, string>;
type Person = { id: string; auth: Auth; membershipId: string };

describeDb('Volunteer Feed (database)', () => {
  let clubId: string;
  let leadId: string;
  let me: Person;
  let ruwan: Person;
  let amaya: Person;

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    clubId = (await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } })).id;
    leadId = (await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead' } })).id;
    me = await volunteer('Sanduni Perera');
    ruwan = await volunteer('Ruwan Dias');
    amaya = await volunteer('Amaya Kumari');
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function volunteer(name: string, birthday: Date | null = new Date('1998-05-01')): Promise<Person> {
    const first = name.split(' ')[0].toLowerCase();
    const u = await prisma.user.create({ data: { email: `${first}@example.org`, phone: `+9477${Math.floor(1e6 + Math.random() * 9e6)}`, profile: { create: { name, birthday, imageUrl: `https://img.example.org/${first}.jpg` } } } });
    const m = await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } };
  }
  /** An in-person project, finished unless `daysAgo` is 0 (then it runs now). No report is needed. */
  async function project(title: string, daysAgo: number, there: Person[], o: { format?: 'IN_PERSON' | 'ONLINE'; committee?: Person[]; status?: 'APPROVED' | 'SUSPENDED' | 'CANCELLED' } = {}) {
    const startAt = new Date(Date.now() - daysAgo * DAY - (daysAgo ? 3 : 1) * 60 * 60 * 1000);
    return prisma.project.create({
      data: {
        clubId, title, status: o.status ?? 'APPROVED', format: o.format ?? 'IN_PERSON', startAt, durationMinutes: 120, createdById: leadId,
        attendances: { create: there.map((p) => ({ userId: p.id, checkedInAt: startAt })) },
        committee: { create: (o.committee ?? []).map((p) => ({ userId: p.id, title: 'Project head', createdById: leadId })) },
      },
    });
  }
  const feed = async (p: Person, query = '') => (await request(app).get(`/users/me/feed${query}`).set(p.auth).expect(200)).body;
  const names = async (p: Person) => (await feed(p)).people.map((x: { name: string }) => x.name);
  const profile = (p: Person, id: string) => request(app).get(`/users/me/feed/people/${id}`).set(p.auth);
  const thank = (from: Person, to: Person, body: object = {}) => request(app).post(`/users/me/feed/people/${to.id}/thanks`).set(from.auth).send(body);
  const setShow = (p: Person, show: boolean) => request(app).put('/users/me/feed/settings').set(p.auth).send({ show });

  it('shows only people checked in to the same project, never someone who is just in the same club', async () => {
    expect(await feed(me)).toEqual({ total: 0, groups: [], people: [], nextOffset: null, news: null });
    await project('Beach Cleanup', 2, [me, ruwan]);
    expect(await names(me)).toEqual(['Ruwan Dias']);
    expect(await names(ruwan)).toEqual(['Sanduni Perera']);
    expect(await names(amaya)).toEqual([]);
    await profile(me, amaya.id).expect(404);
    await thank(me, amaya).expect(404);
    await request(app).post(`/users/me/feed/people/${amaya.id}/report`).set(me.auth).send({ reason: 'Not real' }).expect(404);
    await profile(me, me.id).expect(404);
  });

  it('puts people under their latest shared project, newest first, once each', async () => {
    const old = await project('Kelani River Cleanup', 30, [me, ruwan, amaya]);
    const recent = await project('Negombo Lagoon Cleanup', 2, [me, ruwan]);
    const f = await feed(me);
    expect(f.total).toBe(2);
    expect(f.groups).toMatchObject([
      { key: `project:${recent.id}`, title: 'Negombo Lagoon Cleanup', people: 1, isNew: true },
      { key: `project:${old.id}`, title: 'Kelani River Cleanup', people: 1, isNew: false },
    ]);
    expect(f.people.map((p: { name: string; group: string }) => [p.name, p.group])).toEqual([['Ruwan Dias', `project:${recent.id}`], ['Amaya Kumari', `project:${old.id}`]]);
    const first = await feed(me, '?limit=1');
    expect(first).toMatchObject({ total: 2, nextOffset: 1 });
    expect(await feed(me, '?limit=1&offset=1')).toMatchObject({ people: [{ name: 'Amaya Kumari' }], nextOffset: null, news: null });
  });

  it('connects two Volunteers as soon as both have checked in, with no check-out or report', async () => {
    const p = await project('Weligama Beach Cleanup', 0, [me]);
    expect(await feed(me)).toMatchObject({ total: 0, people: [] });
    await prisma.attendance.create({ data: { projectId: p.id, userId: ruwan.id, checkedInAt: new Date() } });
    expect(await feed(me)).toMatchObject({ total: 1, groups: [{ title: 'Weligama Beach Cleanup', isNew: true }] });
    expect(await names(ruwan)).toEqual(['Sanduni Perera']);
    expect((await profile(me, ruwan.id)).body.projects).toHaveLength(1);
  });

  it('never tells where someone is right now to people who are not there', async () => {
    await project('Old Cleanup', 5, [me, ruwan]);
    const running = await project('Secret Beach Cleanup', 0, [ruwan]);
    const titles = async () => (await profile(me, ruwan.id)).body.projects.map((x: { title: string }) => x.title);
    expect(await titles()).toEqual(['Old Cleanup']);
    await prisma.project.update({ where: { id: running.id }, data: { startAt: new Date(Date.now() - 3 * 60 * 60 * 1000) } });
    expect(await titles()).toEqual(['Secret Beach Cleanup', 'Old Cleanup']);
  });

  it('leaves out no-shows, online projects, and suspended or cancelled ones', async () => {
    const p = await project('Beach Cleanup', 3, [me, ruwan]);
    await prisma.attendanceFix.create({ data: { projectId: p.id, userId: ruwan.id, status: 'NO_SHOW', minutes: 0, reason: 'Left at once', fixedById: leadId } });
    await prisma.attendanceFix.create({ data: { projectId: p.id, userId: amaya.id, status: 'ATTENDED', minutes: 120, reason: 'Phone was off', fixedById: leadId } });
    expect(await names(me)).toEqual(['Amaya Kumari']);
    await prisma.project.update({ where: { id: p.id }, data: { status: 'SUSPENDED' } });
    expect(await names(me)).toEqual([]);
    await project('Webinar', 3, [me, ruwan], { format: 'ONLINE' });
    await project('Cancelled', 3, [me, ruwan], { status: 'CANCELLED' });
    expect(await names(me)).toEqual([]);
  });

  it('counts serving on the same committee once the project has started, never for online projects', async () => {
    await project('Online Talk', 4, [me, ruwan], { format: 'ONLINE', committee: [me, ruwan] });
    expect(await names(me)).toEqual([]);
    const p = await project('Park Cleanup', 2, [amaya], { committee: [me, ruwan] });
    expect((await feed(me)).people).toMatchObject([{ name: 'Ruwan Dias', committeeWithYou: true }]);
    expect((await profile(me, ruwan.id)).body.projects).toHaveLength(1);
    await prisma.project.update({ where: { id: p.id }, data: { startAt: new Date(Date.now() + DAY) } });
    expect(await names(me)).toEqual([]);
  });

  it('counts projects from the old app when both records are linked', async () => {
    await prisma.oldAppProject.create({ data: { id: 7, name: 'Galle Face 2023', startAt: new Date('2023-06-01') } });
    for (const [i, p] of [me, ruwan, null].entries()) {
      await prisma.oldAppVolunteer.create({ data: { id: i + 1, firstName: 'Old', lastName: String(i), userId: p?.id ?? null, entries: { create: { projectId: 7, userId: p?.id ?? null, checkedIn: true, checkedOut: true, marks: 60, points: 60, happenedAt: new Date('2023-06-01') } } } });
    }
    expect(await feed(me)).toMatchObject({ total: 1, groups: [{ key: 'old:7', title: 'Galle Face 2023', isNew: false }], people: [{ name: 'Ruwan Dias', marks: 60 }] });
    await prisma.oldAppEntry.updateMany({ data: { excluded: true } });
    expect(await names(me)).toEqual([]);
  });

  it('never gives away phone, email, birthday or the public profile link', async () => {
    const p = await project('Beach Cleanup', 2, [me, ruwan]);
    await project('Other Cleanup', 9, [ruwan]);
    await prisma.user.update({ where: { id: ruwan.id }, data: { publicCode: 'SECRETCODE' } });
    await prisma.pointsEntry.create({ data: { userId: ruwan.id, projectId: p.id, minutes: 120, points: 1240 } });
    const prof = (await profile(me, ruwan.id).expect(200)).body;
    expect(prof).toMatchObject({ name: 'Ruwan Dias', level: 'Hero', marks: 1240, metAt: 1, projectCount: 2, thanks: { sent: false } });
    expect(prof.projects.map((x: { title: string; youWereThere: boolean }) => [x.title, x.youWereThere])).toEqual([['Beach Cleanup', true], ['Other Cleanup', false]]);
    const search = (await request(app).get('/users/me/feed/search?q=ruw').set(me.auth).expect(200)).body;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ruwan.id } });
    const all = JSON.stringify([await feed(me), prof, search]);
    for (const secret of [user.email!, user.phone!, '1998', 'SECRETCODE', 'birthday']) expect(all).not.toContain(secret);
  });

  it('shows the Exco and board titles held now, Exco first', async () => {
    await project('Beach Cleanup', 2, [me, ruwan]);
    const term = currentTerm();
    const base = { clubId, userId: ruwan.id, appointedById: leadId };
    await prisma.clubPosition.createMany({
      data: [
        { ...base, term, kind: 'BOARD', title: 'Director of Media' },
        { ...base, term, kind: 'EXCO', title: 'Secretary' },
        { ...base, term, kind: 'EXCO', title: 'Treasurer', status: 'SUSPENDED' },
        { ...base, term, kind: 'EXCO', title: 'President', status: 'REMOVED' },
        { ...base, term: term - 1, kind: 'EXCO', title: 'Assistant Secretary' },
        { ...base, term: term + 1, kind: 'EXCO', title: 'Vice President' },
      ],
    });
    const club = { clubName: 'Colombo District Club', term };
    expect((await profile(me, ruwan.id).expect(200)).body.titles).toEqual([
      { title: 'Secretary', kind: 'EXCO', ...club },
      { title: 'Director of Media', kind: 'BOARD', ...club },
    ]);
    expect((await profile(ruwan, me.id).expect(200)).body.titles).toEqual([]);
  });

  it('searches by name or project, only among people they have met', async () => {
    await project('Beach Cleanup', 2, [me, ruwan]);
    const search = async (q: string) => (await request(app).get('/users/me/feed/search').query({ q }).set(me.auth).expect(200)).body;
    expect(await search('dias RUW')).toMatchObject({ total: 1, found: 1, items: [{ name: 'Ruwan Dias', project: 'Beach Cleanup' }] });
    expect(await search('beach')).toMatchObject({ found: 1 });
    expect(await search('Amaya')).toMatchObject({ total: 1, found: 0, items: [] });
    await request(app).get('/users/me/feed/search?q=').set(me.auth).expect(400);
  });

  it('starts under 18s and unknown ages hidden, and lets a Volunteer switch themselves on or off', async () => {
    const teen = await volunteer('Nethmi Silva', new Date(Date.now() - 16 * 365.25 * DAY));
    const unknown = await volunteer('Imal Costa', null);
    await project('Beach Cleanup', 2, [me, ruwan, teen, unknown]);
    expect(await names(me)).toEqual(['Ruwan Dias']);
    await profile(me, teen.id).expect(404);
    expect((await request(app).get('/users/me/feed/settings').set(teen.auth).expect(200)).body).toEqual({ show: false, lockedByStaff: false, startsHidden: true, blocked: [] });
    // Hidden Volunteers can still look, but can't send their name to someone.
    expect(await names(teen)).toContain('Ruwan Dias');
    await thank(teen, ruwan).expect(409);
    expect((await setShow(teen, true).expect(200)).body).toMatchObject({ show: true, startsHidden: false });
    await setShow(ruwan, false).expect(200);
    expect(await names(me)).toEqual(['Nethmi Silva']);
  });

  it('lets a coordinator hide someone with a reason, which the Volunteer cannot undo', async () => {
    await project('Beach Cleanup', 2, [me, ruwan]);
    const portal = async (role: object) => {
      const u = await prisma.portalUser.create({ data: { email: `p${Math.random()}@example.org`, name: 'Dilini Fonseka', roles: { create: { scope: 'CLUB', scopeId: clubId, title: 'Role', ...role } } } });
      return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` };
    };
    const coordinator = await portal({ isCoordinator: true });
    const president = await portal({ isClubAdmin: true });
    const path = `/portal/clubs/${clubId}/volunteers/${ruwan.membershipId}`;
    const hide = (auth: Auth, body: object) => request(app).put(`${path}/feed`).set(auth).send(body);
    await hide(president, { show: false, reason: 'Wrong photo' }).expect(403);
    await hide(coordinator, { show: false }).expect(400);
    expect((await hide(coordinator, { show: false, reason: 'Wrong photo' }).expect(200)).body).toMatchObject({ shows: false, hiddenByStaff: { by: 'Dilini Fonseka', reason: 'Wrong photo' } });
    expect((await request(app).get(path).set(coordinator).expect(200)).body.feed.shows).toBe(false);
    expect(await names(me)).toEqual([]);
    await setShow(ruwan, true).expect(409);
    const own = (await request(app).get('/users/me/feed/settings').set(ruwan.auth).expect(200)).body;
    expect(own).toEqual({ show: false, lockedByStaff: true, startsHidden: false, blocked: [] });
    await hide(coordinator, { show: true }).expect(200);
    expect(await names(me)).toEqual(['Ruwan Dias']);
    // Staff can end their own hiding, not a Volunteer's choice to stay hidden.
    await setShow(ruwan, false).expect(200);
    expect((await hide(coordinator, { show: true }).expect(200)).body).toMatchObject({ shows: false, hiddenByStaff: null, ownChoice: false });
  });

  it('offers the thanks alert switch only to app versions that have the Feed', async () => {
    const types = async (q: string) =>
      (await request(app).get(`/notifications/settings${q}`).set(me.auth).expect(200)).body.alerts.map((a: { type: string }) => a.type);
    expect(await types('')).not.toContain('FEED_THANKS');
    expect(await types('?feed=1')).toContain('FEED_THANKS');
    const off = await request(app).put('/notifications/settings?feed=1').set(me.auth).send({ type: 'FEED_THANKS', on: false }).expect(200);
    expect(off.body.alerts.find((a: { type: string }) => a.type === 'FEED_THANKS').on).toBe(false);
  });

  it('sends thanks once per project, with an alert and news, and lets them say it back', async () => {
    await project('Beach Cleanup', 2, [me, ruwan]);
    await thank(ruwan, me).expect(204);
    await thank(ruwan, me).expect(204);
    const alerts = await prisma.notification.findMany({ where: { userId: me.id, type: 'FEED_THANKS' } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ title: 'Ruwan Dias says thanks', link: `person:${ruwan.id}` });
    expect(alerts[0].body).toMatch(/^For Beach Cleanup, /);
    const item = (await feed(me)).news.items[0];
    expect(item).toMatchObject({ type: 'THANKS', bold: 'Ruwan Dias', detail: 'Beach Cleanup', action: { kind: 'THANKS', label: 'Say thanks back', done: false } });
    expect(item.text).toMatch(/^says thanks for \w+day$/);
    await thank(me, ruwan).expect(204);
    expect((await feed(me)).news.items[0].action.done).toBe(true);
    expect((await profile(me, ruwan.id)).body.thanks.sent).toBe(true);
    // A new project together opens it again.
    await project('Park Cleanup', 1, [me, ruwan]);
    expect((await profile(me, ruwan.id)).body.thanks.sent).toBe(false);
  });

  it('shares a new level as news with a well done, unless the marks were taken back', async () => {
    const p = await project('Beach Cleanup', 2, [me, ruwan]);
    const entry = await prisma.pointsEntry.create({ data: { userId: ruwan.id, projectId: p.id, minutes: 60, points: 2310 } });
    await prisma.notification.create({ data: { userId: ruwan.id, type: 'LEVEL_UP', title: 'You reached Super Hero', body: 'x' } });
    // Somebody I haven't met is not in my news.
    await prisma.notification.create({ data: { userId: amaya.id, type: 'LEVEL_UP', title: 'You reached Hero', body: 'x' } });
    const { news } = await feed(me);
    expect(news.title).toBe('Today');
    expect(news.items).toHaveLength(1);
    expect(news.items[0]).toMatchObject({ bold: 'Ruwan Dias', text: 'is now a Super Hero', detail: '2,310 marks', action: { kind: 'WELL_DONE', done: false } });
    await thank(me, ruwan, { kind: 'WELL_DONE' }).expect(204);
    expect((await feed(me)).news.items[0].action.done).toBe(true);
    expect((await feed(ruwan)).news.items[0]).toMatchObject({ bold: 'Sanduni Perera', text: 'says well done', detail: 'You reached Super Hero', action: null });
    await prisma.pointsEntry.update({ where: { id: entry.id }, data: { status: 'REVERSED' } });
    expect((await feed(me)).news).toBeNull();
    await thank(me, ruwan, { kind: 'WELL_DONE' }).expect(400);
  });

  it('counts people I know who are going, never for one person alone and never by name', async () => {
    await project('Beach Cleanup', 20, [me, ruwan, amaya]);
    const next = await prisma.project.create({ data: { clubId, title: 'Mount Lavinia Beach Cleanup', status: 'APPROVED', format: 'IN_PERSON', startAt: new Date(Date.now() + 2 * DAY), durationMinutes: 120, createdById: leadId } });
    await prisma.rsvp.create({ data: { projectId: next.id, userId: ruwan.id, status: 'GOING' } });
    expect((await feed(me)).news).toBeNull();
    await prisma.rsvp.create({ data: { projectId: next.id, userId: amaya.id, status: 'GOING' } });
    const { news } = await feed(me);
    expect(news.items).toMatchObject([{ person: null, bold: '2 people you know', text: 'are going to Mount Lavinia Beach Cleanup', projectId: next.id }]);
    expect(JSON.stringify(news)).not.toContain('Ruwan');
    await prisma.rsvp.create({ data: { projectId: next.id, userId: me.id, status: 'CANT_GO' } });
    expect((await feed(me)).news).toBeNull();
  });

  it('sends a report to the founder, and blocking hides the two from each other until unblocked', async () => {
    await project('Beach Cleanup', 2, [me, ruwan]);
    await thank(ruwan, me).expect(204);
    await request(app).post(`/users/me/feed/people/${ruwan.id}/report`).set(me.auth).send({ reason: 'The photo is not of them', block: true }).expect(204);
    const msg = await prisma.founderMessage.findFirstOrThrow();
    expect(msg).toMatchObject({ userId: me.id, kind: 'COMPLAINT', subject: 'Feed profile reported: Ruwan Dias' });
    expect(msg.body).toContain('Colombo District Club');
    expect(await feed(me)).toMatchObject({ total: 0, news: null });
    expect(await names(ruwan)).toEqual([]);
    await thank(ruwan, me).expect(404);
    const s = (await request(app).get('/users/me/feed/settings').set(me.auth)).body;
    expect(s.blocked).toEqual([{ id: ruwan.id, name: 'Ruwan Dias' }]);
    // The blocked person isn't told, and can't lift it.
    expect((await request(app).get('/users/me/feed/settings').set(ruwan.auth)).body.blocked).toEqual([]);
    await request(app).delete(`/users/me/feed/blocks/${me.id}`).set(ruwan.auth).expect(204);
    expect(await names(me)).toEqual([]);
    await request(app).delete(`/users/me/feed/blocks/${ruwan.id}`).set(me.auth).expect(204);
    expect(await names(me)).toEqual(['Ruwan Dias']);
  });

  it('drops blacklisted Volunteers and deleted accounts, with their thanks', async () => {
    await project('Beach Cleanup', 2, [me, ruwan, amaya]);
    await thank(amaya, me).expect(204);
    await prisma.user.update({ where: { id: ruwan.id }, data: { status: 'BANNED' } });
    await deleteOwnAccount(amaya.id);
    expect(await feed(me)).toMatchObject({ total: 0, news: null });
    expect(await prisma.feedThanks.count()).toBe(0);
  });
});
