import { prisma } from '../../config/prisma';
import { notifyPortalUsers } from '../notificationService';
import { notifyProjectLeaders } from '../projectAccess';
import { logger } from '../../utils/logger';
import { configOf, currentFramework, nationalAdminIds } from './common';
import { loadProject } from './projectLoader';

// Excellence reminders (ZPERS section 20), run by the existing reminder job. Each reminder is
// recorded once in evaluation_reminders, so nobody gets the same one twice.

const DAY = 24 * 60 * 60 * 1000;

async function once(kind: string, subjectId: string): Promise<boolean> {
  try {
    await prisma.evaluationReminder.create({ data: { kind, subjectId } });
    return true;
  } catch {
    return false; // already sent
  }
}

export async function runExcellenceReminders(now = new Date()) {
  let sent = 0;
  const config = configOf(await currentFramework(now));
  const soon = new Date(now.getTime() + config.deadlines.reminderDaysBefore * DAY);

  // Evaluators: deadline approaching, then overdue (the national team hears about overdue ones).
  const open = await prisma.evaluatorAssignment.findMany({
    where: { status: { in: ['ASSIGNED', 'IN_PROGRESS'] }, dueAt: { not: null, lte: soon }, conflict: { not: 'CONFLICT' } },
    include: { evaluation: { select: { projectId: true, round: true, project: { select: { title: true } } } } },
  });
  const admins = await nationalAdminIds();
  for (const a of open) {
    if (a.round !== a.evaluation.round) continue;
    const link = `/excellence/evaluate/?projectId=${a.evaluation.projectId}`;
    if (a.dueAt! < now) {
      if (await once('EVAL_OVERDUE', a.id)) {
        await notifyPortalUsers([a.portalUserId], 'EXCELLENCE_DEADLINE', { title: 'Evaluation overdue', body: `${a.evaluation.project.title}: your evaluation was due ${a.dueAt!.toISOString().slice(0, 10)}.`, link });
        await notifyPortalUsers(admins, 'EXCELLENCE_DEADLINE', { title: 'Overdue evaluation', body: `${a.evaluation.project.title}: an evaluator has not submitted. Consider reassigning.`, link: `/excellence/review/?projectId=${a.evaluation.projectId}&tab=evaluators` });
        sent++;
      }
    } else if (await once('EVAL_DUE_SOON', a.id)) {
      await notifyPortalUsers([a.portalUserId], 'EXCELLENCE_DEADLINE', { title: 'Evaluation due soon', body: `${a.evaluation.project.title}: due ${a.dueAt!.toISOString().slice(0, 10)}.`, link });
      sent++;
    }
  }

  // Clubs: follow-up reviews coming up (7 days) and overdue.
  const followUps = await prisma.followUpCommitment.findMany({
    where: { status: { in: ['PLANNED', 'IN_PROGRESS'] }, dueDate: { not: null, lte: new Date(now.getTime() + 7 * DAY) } },
    select: { id: true, projectId: true, activity: true, dueDate: true },
  });
  for (const f of followUps) {
    const overdue = f.dueDate! < now;
    if (!(await once(overdue ? 'FOLLOW_UP_OVERDUE' : 'FOLLOW_UP_SOON', f.id))) continue;
    const project = await loadProject(f.projectId).catch(() => null);
    if (!project) continue;
    await notifyProjectLeaders(project, 'EXCELLENCE_FOLLOW_UP', {
      title: overdue ? 'Follow-up overdue' : 'Follow-up review coming up',
      body: `${project.title}: “${f.activity}” ${overdue ? 'was' : 'is'} due ${f.dueDate!.toISOString().slice(0, 10)}. Update its progress and evidence.`,
      link: `/excellence/report/?projectId=${f.projectId}&section=H`,
    });
    if (overdue) await notifyPortalUsers(admins, 'EXCELLENCE_FOLLOW_UP', { title: 'Follow-up overdue', body: `${project.title}: “${f.activity}”.`, link: `/excellence/review/?projectId=${f.projectId}&tab=followups` });
    sent++;
  }

  // Clubs: clarification deadline tomorrow.
  const clar = await prisma.clarificationRequest.findMany({ where: { status: 'OPEN', dueAt: { not: null, lte: new Date(now.getTime() + DAY), gte: now } }, select: { id: true, projectId: true, dueAt: true } });
  for (const c of clar) {
    if (!(await once('CLARIFICATION_DUE', c.id))) continue;
    const project = await loadProject(c.projectId).catch(() => null);
    if (!project) continue;
    await notifyProjectLeaders(project, 'EXCELLENCE_CLARIFICATION', { title: 'Clarification due tomorrow', body: `${project.title}: reply to the national team by ${c.dueAt!.toISOString().slice(0, 10)}.`, link: `/excellence/report/?projectId=${c.projectId}` });
    sent++;
  }
  if (sent) logger.info(`Excellence reminders sent: ${sent}`);
  return sent;
}
