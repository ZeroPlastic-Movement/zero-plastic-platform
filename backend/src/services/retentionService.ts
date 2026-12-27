import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isDistrictLevel, requireManagedClub, ClubSide, clubSideWhere } from './portalAccess';
import { ForbiddenError, NotFoundError } from '../utils/errors';

// Volunteer retention: who is new, active, drifting away or never came; who could lead; who often
// drops out; and which chapters are shrinking. Participation = checked in at a project.

const DAY = 86_400_000;

export type RetentionStatus = 'ACTIVE' | 'NEW' | 'NEVER' | 'INACTIVE_30' | 'INACTIVE_60' | 'INACTIVE_90';
export type RetentionFlag = 'POTENTIAL_LEADER' | 'FREQUENT_CANCELLER';
export const SEGMENTS = ['ACTIVE', 'NEW', 'NEVER', 'INACTIVE_30', 'INACTIVE_60', 'INACTIVE_90', 'POTENTIAL_LEADER', 'FREQUENT_CANCELLER'] as const;
export type Segment = (typeof SEGMENTS)[number];

/** Rules (Claude's choices, see docs/DECISIONS.md). */
export const RULES = {
  newDays: 30,
  leaderMinProjects: 3,
  leaderMinReliability: 0.8,
  cancellerMin: 3,
  declineShare: 0.75,
  declineMinBefore: 3,
} as const;

async function scopeClubs(access: PortalAccess, q: { clubId?: string; districtId?: string; clubs?: ClubSide }) {
  if (q.clubId) {
    const club = await requireManagedClub(access, q.clubId);
    return { label: club.name, type: 'CLUB' as const, clubs: [{ id: club.id, name: club.name }] };
  }
  if (q.districtId) {
    if (!isDistrictLevel(access, q.districtId)) throw new ForbiddenError('You can only see your own district.');
    const d = await prisma.district.findUnique({ where: { id: q.districtId } });
    if (!d) throw new NotFoundError('District not found.');
    const clubs = await prisma.club.findMany({ where: { districtId: d.id, deletedAt: null, ...clubSideWhere(q.clubs) }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return { label: `${d.name} district`, type: 'DISTRICT' as const, clubs };
  }
  if (access.national) {
    const clubs = await prisma.club.findMany({ where: { deletedAt: null, ...clubSideWhere(q.clubs) }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return { label: 'All districts', type: 'NATIONAL' as const, clubs };
  }
  if (access.districtIds.length) return scopeClubs(access, { districtId: access.districtIds[0], clubs: q.clubs });
  if (access.clubIds.length) return scopeClubs(access, { clubId: access.clubIds[0] });
  throw new ForbiddenError('Only chapter leaders, District Directors and the national team see this.');
}

export async function retention(access: PortalAccess, q: { clubId?: string; districtId?: string; clubs?: ClubSide; segment?: Segment }, now = new Date()) {
  const scope = await scopeClubs(access, q);
  const clubIds = scope.clubs.map((c) => c.id);
  const t = now.getTime();
  const since90 = new Date(t - 90 * DAY);

  const members = await prisma.clubMembership.findMany({
    where: { clubId: { in: clubIds }, status: 'ACTIVE', user: { deletedAt: null, status: { not: 'BANNED' } } },
    select: {
      id: true,
      clubId: true,
      userId: true,
      joinedAt: true,
      requestedAt: true,
      user: { select: { phone: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } },
    },
  });
  const ids = members.map((m) => m.userId);

  const [lastSeen, recent, rsvps, positions] = await Promise.all([
    prisma.attendance.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _max: { checkedInAt: true } }),
    prisma.attendance.findMany({ where: { userId: { in: ids }, checkedInAt: { gte: since90 } }, select: { userId: true, projectId: true } }),
    prisma.rsvp.findMany({
      where: { userId: { in: ids }, project: { startAt: { gte: since90, lte: now }, status: 'APPROVED' } },
      select: { userId: true, projectId: true, status: true, createdAt: true, updatedAt: true, project: { select: { startAt: true, durationMinutes: true } } },
    }),
    prisma.clubPosition.findMany({ where: { userId: { in: ids }, status: 'ACTIVE' }, select: { userId: true } }),
  ]);
  const last = new Map(lastSeen.map((r) => [r.userId, r._max.checkedInAt]));
  const came = new Set(recent.map((a) => `${a.userId}:${a.projectId}`));
  const attended90 = new Map<string, number>();
  for (const a of recent) attended90.set(a.userId, (attended90.get(a.userId) ?? 0) + 1);
  const holders = new Set(positions.map((p) => p.userId));
  const going = new Map<string, { going: number; noShows: number; cancels: number }>();
  for (const r of rsvps) {
    const end = r.project.startAt ? r.project.startAt.getTime() + (r.project.durationMinutes ?? 0) * 60000 : null;
    if (!end || end > t) continue; // only projects that have ended
    const g = going.get(r.userId) ?? { going: 0, noShows: 0, cancels: 0 };
    if (r.status === 'GOING') {
      g.going++;
      if (!came.has(`${r.userId}:${r.projectId}`)) g.noShows++;
    } else if (r.updatedAt.getTime() - r.createdAt.getTime() > 60_000) {
      g.cancels++; // said "going", then changed to "can't go"
    }
    going.set(r.userId, g);
  }

  const clubName = new Map(scope.clubs.map((c) => [c.id, c.name]));
  const rows = members.map((m) => {
    const lastAt = last.get(m.userId) ?? null;
    const joined = m.joinedAt ?? m.requestedAt;
    const age = lastAt ? (t - lastAt.getTime()) / DAY : null;
    let status: RetentionStatus;
    if (age !== null && age <= 30) status = 'ACTIVE';
    else if (age === null) status = (t - joined.getTime()) / DAY <= RULES.newDays ? 'NEW' : 'NEVER';
    else if (age <= 60) status = 'INACTIVE_30';
    else if (age <= 90) status = 'INACTIVE_60';
    else status = 'INACTIVE_90';
    const g = going.get(m.userId) ?? { going: 0, noShows: 0, cancels: 0 };
    const n = attended90.get(m.userId) ?? 0;
    const reliability = g.going ? (g.going - g.noShows) / g.going : null;
    const flags: RetentionFlag[] = [];
    if (n >= RULES.leaderMinProjects && (reliability ?? 1) >= RULES.leaderMinReliability && !holders.has(m.userId)) flags.push('POTENTIAL_LEADER');
    if (g.noShows + g.cancels >= RULES.cancellerMin) flags.push('FREQUENT_CANCELLER');
    return {
      userId: m.userId,
      membershipId: m.id,
      clubId: m.clubId,
      chapter: clubName.get(m.clubId) ?? '',
      name: m.user.profile?.name ?? 'Volunteer',
      photoUrl: m.user.profile?.imageUrl ?? null,
      verified: isVerified(m.user),
      phone: m.user.phone,
      joinedAt: joined,
      lastAttendedAt: lastAt,
      attended90: n,
      noShows90: g.noShows,
      cancels90: g.cancels,
      reliability: reliability === null ? null : Math.round(reliability * 100),
      status,
      flags,
    };
  });

  const counts = Object.fromEntries(SEGMENTS.map((s) => [s, 0])) as Record<Segment, number>;
  for (const r of rows) {
    counts[r.status]++;
    for (const f of r.flags) counts[f]++;
  }

  // Chapters: Volunteers who took part in the last 30 days against the 30 days before.
  const monthAtt = await prisma.attendance.findMany({
    where: { project: { clubId: { in: clubIds } }, checkedInAt: { gte: new Date(t - 60 * DAY), lte: now } },
    select: { userId: true, checkedInAt: true, project: { select: { clubId: true } } },
  });
  const per = new Map<string, { now: Set<string>; before: Set<string> }>(clubIds.map((id) => [id, { now: new Set(), before: new Set() }]));
  for (const a of monthAtt) {
    const p = per.get(a.project.clubId!);
    if (!p) continue;
    (t - a.checkedInAt.getTime() <= 30 * DAY ? p.now : p.before).add(a.userId);
  }
  const volunteersPerClub = new Map<string, number>();
  for (const m of members) volunteersPerClub.set(m.clubId, (volunteersPerClub.get(m.clubId) ?? 0) + 1);
  const chapters = scope.clubs
    .map((c) => {
      const p = per.get(c.id)!;
      const nowN = p.now.size;
      const before = p.before.size;
      return {
        id: c.id,
        name: c.name,
        volunteers: volunteersPerClub.get(c.id) ?? 0,
        activeNow: nowN,
        activeBefore: before,
        change: before ? Math.round(((nowN - before) / before) * 100) : null,
        declining: before >= RULES.declineMinBefore && nowN <= before * RULES.declineShare,
      };
    })
    .sort((a, b) => Number(b.declining) - Number(a.declining) || b.volunteers - a.volunteers || a.name.localeCompare(b.name));

  const seg = q.segment;
  const list = seg
    ? rows
        .filter((r) => r.status === seg || (r.flags as string[]).includes(seg))
        .sort((a, b) => (b.lastAttendedAt?.getTime() ?? 0) - (a.lastAttendedAt?.getTime() ?? 0) || a.name.localeCompare(b.name))
        .slice(0, 300)
    : [];

  return {
    scope: { type: scope.type, label: scope.label },
    total: rows.length,
    counts,
    chapters: scope.type === 'CLUB' ? [] : chapters,
    chapter: scope.type === 'CLUB' ? chapters[0] : null,
    segment: seg ?? null,
    volunteers: list,
    rules: RULES,
  };
}
