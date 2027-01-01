import { Prisma, Project } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { pointsFor } from './participationService';
import { MAX_STARS, contributionMarks, hasContributionMarks, policyOf } from './markingPolicy';
import { verifiedIds } from '../utils/verified';
import { BadRequestError, ConflictError, ForbiddenError } from '../utils/errors';

// Marks for projects under marking policy 2 (founder, 25 Dec 2026): participation marks (1 a minute) for
// everyone who attended, and contribution marks for the organizing committee from the reviewer's project
// stars and each Volunteer's own rating. Given once, when the report is approved. Every change is a new
// row in mark_transactions.

export interface MarksInput {
  stars: number;
  ratings: Array<{ userId: string; rating: number }>;
}
type AttendanceRow = { userId: string; status: string | null; minutes: number };
type MarksProject = Pick<Project, 'id' | 'format' | 'durationMinutes' | 'fixedPoints' | 'markingPolicy' | 'extraMarks'>;

export interface Earner {
  userId: string;
  minutes: number;
  points: number;
  /** Null under the older rules, which have no split. */
  participation: number | null;
  contribution: number | null;
}

/** The project's committee, one line per Volunteer with all their roles. */
async function committeeOf(projectId: string) {
  const roles = await prisma.projectRole.findMany({
    where: { projectId },
    include: { user: { select: { email: true, profile: { select: { name: true, imageUrl: true } } } } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  const by = new Map<string, { userId: string; name: string; imageUrl: string | null; title: string }>();
  for (const r of roles) {
    const had = by.get(r.userId);
    if (had) had.title = `${had.title}, ${r.title}`;
    else by.set(r.userId, { userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', imageUrl: r.user.profile?.imageUrl ?? null, title: r.title });
  }
  return [...by.values()];
}

/**
 * Points for time. In person: everyone who attended, for the time they were there. Online (webinar,
 * seminar): only the organizing committee, for the whole project time; people who joined online get none.
 */
export async function participationEarners(project: MarksProject, rows: AttendanceRow[]): Promise<Array<{ userId: string; minutes: number; points: number }>> {
  if (project.format !== 'ONLINE') {
    return rows
      .filter((r) => (r.status === 'ATTENDED' || r.status === 'LEFT_EARLY') && r.minutes > 0)
      .map((r) => ({ userId: r.userId, minutes: r.minutes, points: pointsFor(r.minutes, project) }));
  }
  const minutes = project.durationMinutes ?? 0;
  if (minutes <= 0) return [];
  const { markingPolicy, fixedPoints } = project;
  return (await committeeOf(project.id)).map(({ userId }) => ({ userId, minutes, points: pointsFor(minutes, { markingPolicy, fixedPoints }) }));
}

/** Everyone who gets marks when the report is approved. */
export async function earnersFor(project: MarksProject, rows: AttendanceRow[], input: MarksInput | null): Promise<Earner[]> {
  const time = await participationEarners(project, rows);
  if (!hasContributionMarks(project)) return time.map((t) => ({ ...t, participation: null, contribution: null }));
  const by = new Map<string, Earner>(time.map((t) => [t.userId, { ...t, participation: t.points, contribution: 0 }]));
  for (const r of input?.ratings ?? []) {
    const contribution = contributionMarks(project, input!.stars, r.rating);
    const e = by.get(r.userId) ?? { userId: r.userId, minutes: 0, points: 0, participation: 0, contribution: 0 };
    by.set(r.userId, { ...e, contribution, points: (e.participation ?? 0) + contribution });
  }
  return [...by.values()];
}

/**
 * Nobody rates themselves: a reviewer who is on the committee (same email as the Volunteer), or who sent
 * the report, can't give its marks. The super admin may approve a report they sent, because for national
 * projects there may be nobody above them.
 */
export async function selfRatingProblem(access: PortalAccess, projectId: string): Promise<string | null> {
  const [me, onCommittee, sent] = await Promise.all([
    prisma.portalUser.findUniqueOrThrow({ where: { id: access.portalUserId }, select: { email: true } }),
    prisma.projectRole.findMany({ where: { projectId }, select: { user: { select: { email: true } } } }),
    prisma.projectEvent.findFirst({ where: { projectId, type: { in: ['REPORT_SUBMITTED', 'REPORT_RESUBMITTED'] } }, orderBy: { createdAt: 'desc' }, select: { actorId: true } }),
  ]);
  const other = 'Another District Director of this district or the national team needs to give the marks.';
  if (onCommittee.some((c) => c.user.email?.toLowerCase() === me.email.toLowerCase())) return `You are on this project’s committee. ${other}`;
  if (!access.superAdmin && sent?.actorId === access.portalUserId) return `You sent this report. ${other}`;
  return null;
}

async function requireNotSelf(access: PortalAccess, projectId: string) {
  const problem = await selfRatingProblem(access, projectId);
  if (problem) throw new ForbiddenError(problem);
}

/** Checks stars and ratings before marks are given: everyone on the committee rated, nobody else. */
export async function checkMarksInput(access: PortalAccess, project: MarksProject, input: Partial<MarksInput>): Promise<MarksInput> {
  await requireNotSelf(access, project.id);
  if (!input.stars) throw new BadRequestError('Rate the project with 1 to 5 stars first.');
  const committee = await committeeOf(project.id);
  const ratings = input.ratings ?? [];
  const ids = new Set(committee.map((c) => c.userId));
  if (ratings.some((r) => !ids.has(r.userId))) throw new ConflictError('The committee was changed. Reload the page and check the ratings.');
  const missing = committee.filter((c) => !ratings.some((r) => r.userId === c.userId));
  if (missing.length) throw new BadRequestError(`Rate everyone on the committee. Missing: ${missing.map((m) => m.name).join(', ')}.`);
  return { stars: input.stars, ratings };
}

/** Saves stars and ratings without giving any marks. */
export async function saveDraft(access: PortalAccess, project: MarksProject, input: { stars?: number | null; ratings?: MarksInput['ratings'] }) {
  if (!hasContributionMarks(project)) throw new ConflictError('This project uses the earlier marks rules, which have no ratings.');
  await requireNotSelf(access, project.id);
  const committee = new Map((await committeeOf(project.id)).map((c) => [c.userId, c]));
  await prisma.$transaction(async (tx) => {
    await lockProject(tx, project.id);
    const now = await tx.projectMarks.findUnique({ where: { projectId: project.id } });
    if (now?.confirmedAt) throw new ConflictError('Marks were already given for this project.');
    const data = { stars: input.stars ?? null, updatedById: access.portalUserId };
    await tx.projectMarks.upsert({ where: { projectId: project.id }, create: { projectId: project.id, ...data }, update: data });
    await writeRatings(tx, project.id, (input.ratings ?? []).filter((r) => committee.has(r.userId)), (id) => committee.get(id)!.title);
  });
}

async function writeRatings(tx: Prisma.TransactionClient, projectId: string, ratings: MarksInput['ratings'], title: (userId: string) => string) {
  await tx.committeeRating.deleteMany({ where: { projectId } });
  await tx.committeeRating.createMany({ data: ratings.map((r) => ({ projectId, userId: r.userId, rating: r.rating, title: title(r.userId) })) });
}

/** Two people pressing at once wait for each other here. */
export async function lockProject(tx: Prisma.TransactionClient, projectId: string) {
  await tx.$queryRaw`SELECT 1 FROM "projects" WHERE "id" = ${projectId}::uuid FOR UPDATE`;
}

/** Inside the approval: keeps the ratings and writes one record per Volunteer and kind of mark. */
export async function confirmMarks(tx: Prisma.TransactionClient, access: PortalAccess, projectId: string, input: MarksInput, earners: Earner[], now: Date) {
  const roles = await tx.projectRole.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { userId: true, title: true } });
  const data = { stars: input.stars, confirmedAt: now, confirmedById: access.portalUserId, updatedById: access.portalUserId };
  await tx.projectMarks.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
  await writeRatings(tx, projectId, input.ratings, (id) => roles.filter((r) => r.userId === id).map((r) => r.title).join(', '));
  const rating = new Map(input.ratings.map((r) => [r.userId, r.rating]));
  const base = { projectId, actorId: access.portalUserId, createdAt: now };
  await tx.markTransaction.createMany({
    data: earners.flatMap((e) => [
      ...(e.participation ? [{ ...base, userId: e.userId, kind: 'PARTICIPATION' as const, points: e.participation, minutes: e.minutes }] : []),
      ...(e.contribution ? [{ ...base, userId: e.userId, kind: 'CONTRIBUTION' as const, points: e.contribution, stars: input.stars, rating: rating.get(e.userId) }] : []),
    ]),
  });
}

export interface MarkChange {
  userId: string;
  name: string;
  from: number;
  to: number;
  ratingFrom: number;
  ratingTo: number;
}

/** Changes stars or ratings after the marks were given. The difference is added as a correction, with the reason. */
export async function correctMarks(access: PortalAccess, project: MarksProject, input: { stars: number; ratings: MarksInput['ratings']; reason: string }, now: Date): Promise<MarkChange[]> {
  await requireNotSelf(access, project.id);
  return prisma.$transaction(async (tx) => {
    await lockProject(tx, project.id);
    const [state, marks, rated] = await Promise.all([
      tx.project.findUniqueOrThrow({ where: { id: project.id }, select: { status: true } }),
      tx.projectMarks.findUnique({ where: { projectId: project.id } }),
      tx.committeeRating.findMany({ where: { projectId: project.id }, include: { user: { select: { profile: { select: { name: true } } } } } }),
    ]);
    if (state.status !== 'APPROVED') throw new ConflictError('Marks can’t be corrected while the project is suspended.');
    if (!marks?.confirmedAt || !marks.stars) throw new ConflictError('No marks were given for this project yet.');
    if (input.ratings.some((r) => !rated.some((x) => x.userId === r.userId))) throw new BadRequestError('Only Volunteers who were rated can be corrected.');
    const changes: MarkChange[] = [];
    for (const r of rated) {
      const rating = input.ratings.find((x) => x.userId === r.userId)?.rating ?? r.rating;
      const from = contributionMarks(project, marks.stars, r.rating);
      const to = contributionMarks(project, input.stars, rating);
      if (rating !== r.rating) await tx.committeeRating.update({ where: { id: r.id }, data: { rating } });
      if (to === from) continue;
      await tx.pointsEntry.update({
        where: { userId_projectId: { userId: r.userId, projectId: project.id } },
        data: { contribution: to, points: { increment: to - from } },
      });
      await tx.markTransaction.create({
        data: { projectId: project.id, userId: r.userId, kind: 'CORRECTION', points: to - from, stars: input.stars, rating, reason: input.reason, actorId: access.portalUserId, createdAt: now },
      });
      changes.push({ userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', from, to, ratingFrom: r.rating, ratingTo: rating });
    }
    if (!changes.length && input.stars === marks.stars) throw new BadRequestError('Nothing was changed.');
    await tx.projectMarks.update({ where: { projectId: project.id }, data: { stars: input.stars, updatedById: access.portalUserId } });
    await tx.projectEvent.create({
      data: {
        projectId: project.id,
        actorId: access.portalUserId,
        type: 'MARKS_CORRECTED',
        createdAt: now,
        data: { reason: input.reason, starsFrom: marks.stars, starsTo: input.stars, points: changes.reduce((s, c) => s + c.to - c.from, 0), changes } as unknown as Prisma.InputJsonValue,
      },
    });
    return changes;
  });
}

/** Suspending a project takes its marks back, lifting it gives them back: both are recorded. */
export async function recordSuspension(tx: Prisma.TransactionClient, kind: 'REVERSAL' | 'RESTORE', entries: Array<{ projectId: string; userId: string; points: Prisma.Decimal; participation: Prisma.Decimal | null }>, actorId: string, reason: string) {
  await tx.markTransaction.createMany({
    data: entries
      .filter((e) => e.participation !== null)
      .map((e) => ({ projectId: e.projectId, userId: e.userId, kind, points: kind === 'REVERSAL' ? e.points.negated() : e.points, actorId, reason })),
  });
}

const HISTORY = ['REPORT_SUBMITTED', 'REPORT_RESUBMITTED', 'REPORT_APPROVED', 'MARKS_CORRECTED', 'SUSPENDED', 'SUSPENSION_LIFTED'];

/** The marks part of the report page. Null for projects under the earlier rules. */
export async function marksView(access: PortalAccess, project: MarksProject, rows: AttendanceRow[], can: { review: boolean; reviewer: boolean }) {
  if (!hasContributionMarks(project)) return null;
  const [marks, ratings, entries, committee, time, events] = await Promise.all([
    prisma.projectMarks.findUnique({ where: { projectId: project.id } }),
    prisma.committeeRating.findMany({ where: { projectId: project.id }, include: { user: { select: { profile: { select: { name: true, imageUrl: true } } } } }, orderBy: [{ rating: 'desc' }, { title: 'asc' }] }),
    prisma.pointsEntry.findMany({ where: { projectId: project.id } }),
    committeeOf(project.id),
    participationEarners(project, rows),
    prisma.projectEvent.findMany({ where: { projectId: project.id, type: { in: HISTORY } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const confirmed = !!marks?.confirmedAt;
  const blocked = can.reviewer ? await selfRatingProblem(access, project.id) : null;
  // Leaders see stars and ratings once the marks are given, not the reviewer's draft.
  const show = confirmed || can.reviewer;
  const rating = new Map(show ? ratings.map((r) => [r.userId, r.rating]) : []);
  const stars = show ? (marks?.stars ?? null) : null;
  const people = confirmed
    ? ratings.map((r) => ({ userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', imageUrl: r.user.profile?.imageUrl ?? null, title: r.title }))
    : committee;
  const earned = confirmed ? entries.map((e) => ({ userId: e.userId, minutes: e.minutes, points: Number(e.participation ?? 0) })) : time;
  const actors = await prisma.portalUser.findMany({ where: { id: { in: [...new Set(events.flatMap((e) => e.actorId ?? []))] } }, select: { id: true, name: true } });
  const attended = earned.filter((e) => e.points > 0);
  const verified = await verifiedIds(people.map((p) => p.userId));
  return {
    marksPerStar: policyOf(project).marksPerStar!,
    maxStars: MAX_STARS,
    // Part of the participation marks (national projects).
    extraMarks: project.format === 'ONLINE' ? 0 : project.extraMarks,
    stars,
    confirmedAt: marks?.confirmedAt ?? null,
    canRate: can.review && !blocked,
    canCorrect: can.reviewer && confirmed && !blocked,
    // Why this reviewer can't give the marks (shown instead of the button).
    blocked,
    participation: {
      volunteers: attended.length,
      minutes: attended.reduce((s, e) => s + e.minutes, 0),
      marks: attended.reduce((s, e) => s + e.points, 0),
      userIds: attended.map((e) => e.userId),
    },
    committee: people.map((p) => {
      const t = earned.find((e) => e.userId === p.userId);
      const r = rating.get(p.userId) ?? null;
      return { ...p, verified: verified.has(p.userId), participation: t?.points ?? 0, rating: r, contribution: stars && r ? contributionMarks(project, stars, r) : 0 };
    }),
    history: events.map((e) => ({ type: e.type, at: e.createdAt, by: actors.find((a) => a.id === e.actorId)?.name ?? null, data: e.data })),
  };
}
