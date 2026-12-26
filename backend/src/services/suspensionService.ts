import { refreshProjectCheckIns } from './volunteerVerificationService';
import { BonusStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyProjectLeaders, isProjectOverseer } from './projectAccess';
import { notifyVolunteers } from './notificationService';
import { issueDueCertificates } from './pointsService';
import { recordSuspension } from './marksService';
import * as audit from './auditService';
import { getProject, loadForPortal } from './projectService';

// Project suspension (spec 8.1, approved by Nish 21 Dec 2026).
// A District Director of the project's district (or a national project's assigned districts), the
// national team or a super admin suspends a project that turns out to be fake or unethical, at any
// stage after approval, even after its report is approved. The project is never deleted: it stays
// everywhere it appeared, shown in red as "Suspended". Every Volunteer loses exactly the points that
// project gave them: its points entries are marked REVERSED and its manual (bonus) points too. Gems
// are not touched. A suspension can be lifted (with a reason), which puts every point back.

const MIN_REASON = 10;

function requireSuspender(access: PortalAccess, project: Parameters<typeof isProjectOverseer>[1]) {
  if (!isProjectOverseer(access, project)) throw new ForbiddenError('Only the District Director or above can suspend a project.');
}

function cleanReason(reason: string) {
  const r = (reason ?? '').trim();
  if (r.length < MIN_REASON) throw new BadRequestError(`Give a reason of at least ${MIN_REASON} characters.`);
  return r;
}

type Change = { userId: string; points: number; kind: 'PROJECT' | 'BONUS'; id: string };

async function names(userIds: string[]) {
  const rows = await prisma.profile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, name: true } });
  return new Map(rows.map((r) => [r.userId, r.name]));
}

/** One audit entry listing every Volunteer's points change (the request itself is recorded too). */
async function auditPoints(access: PortalAccess, project: { id: string; title: string | null; clubId: string | null }, action: string, label: string, changes: Change[], sign: 1 | -1) {
  try {
    const nameBy = await names([...new Set(changes.map((c) => c.userId))]);
    await audit.record({
      actor: await audit.portalActor(access.portalUserId),
      action,
      label,
      method: 'POST',
      url: `/portal/projects/${project.id}`,
      statusCode: 200,
      targetType: 'project',
      targetId: project.id,
      targetLabel: project.title,
      clubId: project.clubId,
      details: {
        volunteers: changes.map((c) => ({ userId: c.userId, name: nameBy.get(c.userId) ?? null, kind: c.kind, points: sign * c.points })),
        totalPoints: sign * changes.reduce((s, c) => s + c.points, 0),
      },
    });
  } catch (err) {
    logger.error(`Audit entry for ${action} on project ${project.id} failed: ${(err as Error).message}`);
  }
}

export async function suspendProject(access: PortalAccess, projectId: string, reason: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireSuspender(access, project);
  if (project.status === 'SUSPENDED') throw new ConflictError('This project is already suspended.');
  if (project.status !== 'APPROVED') throw new ConflictError('Only approved projects can be suspended. Reject or cancel it instead.');
  const why = cleanReason(reason);

  const [entries, bonuses, going] = await Promise.all([
    prisma.pointsEntry.findMany({ where: { projectId, status: 'ADDED' } }),
    prisma.bonusPoints.findMany({ where: { projectId, status: { in: ['ADDED', 'WAITING_APPROVAL'] } } }),
    prisma.rsvp.findMany({ where: { projectId, status: 'GOING' }, select: { userId: true } }),
  ]);
  const upcoming = !!project.startAt && project.startAt > now;

  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: { status: 'SUSPENDED', suspendedAt: now, suspendedById: access.portalUserId, suspendReason: why },
    });
    await tx.pointsEntry.updateMany({ where: { projectId, status: 'ADDED' }, data: { status: 'REVERSED' } });
    await recordSuspension(tx, 'REVERSAL', entries, access.portalUserId, why);
    for (const b of bonuses) {
      await tx.bonusPoints.updateMany({ where: { id: b.id, status: b.status }, data: { status: 'REVERSED', reversedFrom: b.status } });
    }
    // An upcoming project disappears from Discover; nobody is "going" any more.
    if (upcoming) {
      await tx.rsvp.updateMany({ where: { projectId, status: 'GOING' }, data: { status: 'CANT_GO', cantGoReason: 'Project suspended' } });
    }
    await tx.projectEvent.create({
      data: {
        projectId,
        actorId: access.portalUserId,
        type: 'SUSPENDED',
        data: {
          reason: why,
          volunteers: new Set([...entries.map((e) => e.userId), ...bonuses.filter((b) => b.status === 'ADDED').map((b) => b.userId)]).size,
          points: entries.reduce((s, e) => s + Number(e.points), 0) + bonuses.filter((b) => b.status === 'ADDED').reduce((s, b) => s + b.points, 0),
          rsvpsCancelled: upcoming ? going.length : 0,
        } as Prisma.InputJsonValue,
      },
    });
  });

  await refreshProjectCheckIns(projectId);

  const changes: Change[] = [
    ...entries.map((e) => ({ userId: e.userId, points: Number(e.points), kind: 'PROJECT' as const, id: e.id })),
    ...bonuses.filter((b) => b.status === 'ADDED').map((b) => ({ userId: b.userId, points: b.points, kind: 'BONUS' as const, id: b.id })),
  ];
  await auditPoints(access, project, 'PROJECT_SUSPENDED#points', 'Points reversed: project suspended', changes, -1);
  logger.info(`Project ${projectId} suspended; ${changes.length} points records reversed`);

  // Tell everyone who took part (or was going), and whoever runs the project.
  const attended = await prisma.attendance.findMany({ where: { projectId }, select: { userId: true } });
  const volunteers = [...new Set([...changes.map((c) => c.userId), ...attended.map((a) => a.userId), ...going.map((g) => g.userId)])];
  const lost = new Map<string, number>();
  for (const c of changes) lost.set(c.userId, (lost.get(c.userId) ?? 0) + c.points);
  for (const userId of volunteers) {
    const pts = lost.get(userId) ?? 0;
    await notifyVolunteers([userId], 'PROJECT_SUSPENDED', {
      title: 'Project suspended',
      body: `${project.title} was suspended by the District Director. Reason: ${why}${pts ? ` The ${round2(pts)} points it gave you were taken back.` : ''}`,
      link: `project:${projectId}`,
    });
  }
  await notifyProjectLeaders(project, 'PROJECT_REVIEWED', {
    title: 'Project suspended',
    body: `${project.title} was suspended. Reason: ${why}`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

export async function liftSuspension(access: PortalAccess, projectId: string, reason: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireSuspender(access, project);
  if (project.status !== 'SUSPENDED') throw new ConflictError('This project is not suspended.');
  const why = cleanReason(reason);

  const [entries, bonuses] = await Promise.all([
    prisma.pointsEntry.findMany({ where: { projectId, status: 'REVERSED' } }),
    prisma.bonusPoints.findMany({ where: { projectId, status: 'REVERSED' } }),
  ]);

  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'APPROVED', suspendedAt: null, suspendedById: null, suspendReason: null } });
    await tx.pointsEntry.updateMany({ where: { projectId, status: 'REVERSED' }, data: { status: 'ADDED' } });
    await recordSuspension(tx, 'RESTORE', entries, access.portalUserId, why);
    for (const b of bonuses) {
      await tx.bonusPoints.updateMany({ where: { id: b.id, status: 'REVERSED' }, data: { status: (b.reversedFrom ?? 'ADDED') as BonusStatus, reversedFrom: null } });
    }
    await tx.projectEvent.create({
      data: { projectId, actorId: access.portalUserId, type: 'SUSPENSION_LIFTED', data: { reason: why } as Prisma.InputJsonValue },
    });
  });

  await refreshProjectCheckIns(projectId);

  const changes: Change[] = [
    ...entries.map((e) => ({ userId: e.userId, points: Number(e.points), kind: 'PROJECT' as const, id: e.id })),
    ...bonuses.filter((b) => (b.reversedFrom ?? 'ADDED') === 'ADDED').map((b) => ({ userId: b.userId, points: b.points, kind: 'BONUS' as const, id: b.id })),
  ];
  await auditPoints(access, project, 'PROJECT_SUSPENSION_LIFTED#points', 'Points given back: suspension lifted', changes, 1);
  // A Volunteer back at 500 gets the certificate back (it was only withdrawn while under 500).
  await issueDueCertificates([...new Set(changes.map((c) => c.userId))], now);

  const back = new Map<string, number>();
  for (const c of changes) back.set(c.userId, (back.get(c.userId) ?? 0) + c.points);
  for (const [userId, pts] of back) {
    await notifyVolunteers([userId], 'PROJECT_SUSPENDED', {
      title: 'Suspension lifted',
      body: `${project.title} is no longer suspended. Your ${round2(pts)} points are back.`,
      link: `project:${projectId}`,
    });
  }
  await notifyProjectLeaders(project, 'PROJECT_REVIEWED', {
    title: 'Suspension lifted',
    body: `${project.title} is no longer suspended. Reason: ${why}`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

