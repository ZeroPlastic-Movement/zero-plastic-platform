import { photoForOthers } from '../utils/age';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { historyItems } from './pointsService';
import { competitionAwards } from './gemActivityService';

// The Volunteer's own record in the app: projects they took part in (with their role, check-in
// and check-out times, time counted and points) and the leaderboards. Plastic amounts are
// never shown to Volunteers.

const SL_OFFSET = 330 * 60 * 1000;

/** Projects the Volunteer said they'd go to, attended or helped organise. */
export async function myProjects(userId: string, when: 'UPCOMING' | 'PAST' | 'ALL', now = new Date()) {
  const [rsvps, atts, fixes, roles, points] = await Promise.all([
    prisma.rsvp.findMany({ where: { userId }, select: { projectId: true, status: true } }),
    prisma.attendance.findMany({ where: { userId } }),
    prisma.attendanceFix.findMany({ where: { userId }, select: { projectId: true, status: true, minutes: true } }),
    prisma.projectRole.findMany({ where: { userId }, select: { projectId: true, title: true } }),
    historyItems(userId, now),
  ]);
  const ids = [...new Set([...rsvps, ...atts, ...fixes, ...roles].map((r) => r.projectId))];
  const projects = await prisma.project.findMany({
    where: { id: { in: ids }, deletedAt: null, status: { not: 'DRAFT' } },
    select: {
      id: true,
      title: true,
      coverUrl: true,
      status: true,
      format: true,
      startAt: true,
      durationMinutes: true,
      locationName: true,
      isNational: true,
      separateCheckOut: true,
      club: { select: { id: true, name: true } },
    },
  });
  const rsvpBy = new Map(rsvps.map((r) => [r.projectId, r.status]));
  const attBy = new Map(atts.map((a) => [a.projectId, a]));
  const fixBy = new Map(fixes.map((f) => [f.projectId, f]));
  const pointsBy = new Map(points.filter((p) => p.kind === 'PROJECT').map((p) => [p.projectId, p]));
  const rolesBy = new Map<string, string[]>();
  for (const r of roles) rolesBy.set(r.projectId, [...(rolesBy.get(r.projectId) ?? []), r.title]);

  const items = projects
    .map((p) => {
      const end = p.startAt ? p.startAt.getTime() + (p.durationMinutes ?? 0) * 60 * 1000 : null;
      const att = attBy.get(p.id);
      const fix = fixBy.get(p.id);
      const pts = pointsBy.get(p.id);
      return {
        id: p.id,
        title: p.title,
        coverUrl: p.coverUrl,
        status: p.status,
        format: p.format,
        startAt: p.startAt,
        durationMinutes: p.durationMinutes,
        locationName: p.locationName,
        chapter: p.club ? { id: p.club.id, name: p.club.name } : null,
        isNational: p.isNational,
        upcoming: p.status !== 'CANCELLED' && p.status !== 'SUSPENDED' && (end === null || end > now.getTime()),
        rsvp: rsvpBy.get(p.id) ?? null,
        roles: rolesBy.get(p.id) ?? [],
        attendance: att || fix
          ? {
              checkedInAt: att?.checkedInAt ?? null,
              checkedOutAt: att?.checkedOutAt ?? null,
              // Forgot to check out: the system checks them out at the end time (not on trail projects).
              checkOutType: att?.checkedOutAt
                ? att.checkOutType
                : att?.checkedInAt && !p.separateCheckOut && end !== null && now.getTime() >= end
                  ? 'AUTO'
                  : null,
              markedByLeader: !!att?.markedById,
              // A leader's fix wins over the clock (e.g. forgot to check out, or no-show).
              fixedByLeader: fix ? fix.status : null,
              minutes: pts?.minutes ?? (fix ? fix.minutes : null),
            }
          : null,
        points: pts ? { points: pts.points, status: pts.status } : null,
      };
    })
    .filter((p) => (when === 'ALL' ? true : when === 'UPCOMING' ? p.upcoming : !p.upcoming))
    .sort((a, b) => (b.startAt?.getTime() ?? 0) - (a.startAt?.getTime() ?? 0));

  const past = items.filter((i) => !i.upcoming);
  return {
    summary: {
      projectsAttended: past.filter((i) => i.attendance && i.attendance.fixedByLeader !== 'NO_SHOW').length,
      projectsOrganised: items.filter((i) => i.roles.length).length,
      hours: Math.round((past.reduce((s, i) => s + (i.attendance?.minutes ?? 0), 0) / 60) * 100) / 100,
    },
    items,
  };
}

// ---------- Leaderboards ----------

function yearRange(year: number) {
  // Sri Lanka calendar year.
  return { gte: new Date(Date.UTC(year, 0, 1) - SL_OFFSET), lt: new Date(Date.UTC(year + 1, 0, 1) - SL_OFFSET) };
}

export function currentYear(now = new Date()) {
  return new Date(now.getTime() + SL_OFFSET).getUTCFullYear();
}

/** Points added in the year: approved project points plus approved manual points. */
async function pointsInYear(year: number, userIds?: string[]) {
  const range = yearRange(year);
  const only = userIds ? { userId: { in: userIds } } : {};
  const [entries, bonuses] = await Promise.all([
    prisma.pointsEntry.groupBy({ by: ['userId'], where: { ...only, status: 'ADDED', addedAt: range }, _sum: { points: true } }),
    prisma.bonusPoints.findMany({ where: { ...only, status: 'ADDED' }, select: { userId: true, points: true, projectDate: true, reviewedAt: true, createdAt: true } }),
  ]);
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.userId, Number(e._sum.points ?? 0));
  for (const b of bonuses) {
    // By the day of the work, so marks added now for an old project don't lift this year's place.
    const at = (b.projectDate ?? b.reviewedAt ?? b.createdAt).getTime();
    if (at >= range.gte.getTime() && at < range.lt.getTime()) totals.set(b.userId, (totals.get(b.userId) ?? 0) + b.points);
  }
  return totals;
}

async function gemsInYear(year: number) {
  const range = yearRange(year);
  const [claims, awards] = await Promise.all([
    prisma.gemClaim.groupBy({ by: ['userId'], where: { status: 'APPROVED', reviewedAt: range }, _sum: { gems: true } }),
    prisma.gemAward.groupBy({ by: ['userId'], where: { createdAt: range, ...(await competitionAwards()) }, _sum: { gems: true } }),
  ]);
  const totals = new Map<string, number>();
  for (const c of claims) totals.set(c.userId, c._sum.gems ?? 0);
  for (const a of awards) totals.set(a.userId, (totals.get(a.userId) ?? 0) + (a._sum.gems ?? 0));
  return totals;
}

/** Ranks with ties sharing a place (1, 2, 2, 4). Only Volunteers who are active and not blacklisted. */
async function rank(totals: Map<string, number>, userId: string, limit = 10) {
  const users = await prisma.user.findMany({
    where: { id: { in: [...totals.keys()] }, status: 'ACTIVE', deletedAt: null },
    select: {
      id: true,
      verifiedAt: true,
      profile: { select: { name: true, imageUrl: true, birthday: true } },
      memberships: { where: { status: 'ACTIVE' }, select: { verifyStatus: true, club: { select: { name: true, type: true } } }, take: 1 },
    },
  });
  const sorted = users
    .map((u) => ({ u, value: Math.round((totals.get(u.id) ?? 0) * 100) / 100 }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || (a.u.profile?.name ?? '').localeCompare(b.u.profile?.name ?? ''));
  const now = new Date();
  let place = 0;
  const ranked = sorted.map((r, i) => {
    if (i === 0 || r.value !== sorted[i - 1].value) place = i + 1;
    return {
      rank: place,
      userId: r.u.id,
      name: r.u.profile?.name ?? 'Volunteer',
      imageUrl: r.u.id === userId ? (r.u.profile?.imageUrl ?? null) : photoForOthers(r.u.profile, now),
      verified: isVerified(r.u),
      chapter: r.u.memberships[0]?.club.name ?? null,
      value: r.value,
      isMe: r.u.id === userId,
    };
  });
  return { top: ranked.slice(0, limit), me: ranked.find((r) => r.isMe) ?? null, total: ranked.length };
}

export async function leaderboards(userId: string, year = currentYear()) {
  const range = yearRange(year);
  const membership = await prisma.clubMembership.findFirst({
    where: { userId, status: 'ACTIVE' },
    select: { club: { select: { id: true, name: true } } },
  });
  const allPoints = await pointsInYear(year);
  let chapter = null;
  if (membership) {
    const members = await prisma.clubMembership.findMany({ where: { clubId: membership.club.id, status: 'ACTIVE' }, select: { userId: true } });
    const ids = new Set(members.map((m) => m.userId));
    const clubTotals = new Map([...allPoints].filter(([id]) => ids.has(id)));
    chapter = { id: membership.club.id, name: membership.club.name, ...(await rank(clubTotals, userId)) };
  }
  const topActivities = await prisma.gemClaim.findMany({
    where: { status: 'APPROVED', reviewedAt: range, user: { status: 'ACTIVE', deletedAt: null } },
    orderBy: [{ gems: 'desc' }, { reviewedAt: 'desc' }],
    take: 10,
    select: {
      id: true,
      title: true,
      gems: true,
      photoUrls: true,
      happenedOn: true,
      club: { select: { name: true } },
      user: { select: { id: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true, birthday: true } } } },
    },
  });
  const now = new Date();
  return {
    year,
    // Chapter top 10 and network top 10, by points added this year.
    chapter,
    network: await rank(allPoints, userId),
    gemEarners: await rank(await gemsInYear(year), userId),
    topGemActivities: topActivities.map((c) => ({
      id: c.id,
      title: c.title,
      gems: c.gems,
      photoUrl: c.photoUrls[0] ?? null,
      happenedOn: c.happenedOn,
      chapter: c.club?.name ?? 'Independent Volunteer',
      volunteer: { name: c.user.profile?.name ?? 'Volunteer', imageUrl: c.user.id === userId ? (c.user.profile?.imageUrl ?? null) : photoForOthers(c.user.profile, now), verified: isVerified(c.user), isMe: c.user.id === userId },
    })),
  };
}

