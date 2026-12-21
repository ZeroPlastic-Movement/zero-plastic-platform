import { EvaluationFramework, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess } from '../portalAccess';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { notifyPortalUsers } from '../notificationService';
import { DEFAULT_FRAMEWORK, FrameworkConfig } from './defaultFramework';

// Shared pieces of the Project Excellence Rating System: who may do what, the active
// framework, the project timeline and alerts to the national team.

// ---------- roles ----------
//
// Club leaders and project heads (portal CLUB / PROJECT roles): fill in and submit their own
//   projects' Excellence reports, answer clarifications, see published results, follow-ups.
// District Directors: read their district's reports and published results.
// Evaluators (evaluation panel): score the projects they are assigned to.
// Moderators (evaluation panel, or national administrators): resolve scoring disagreements.
// National administrators (NATIONAL role and the super admin): run the whole process.
// Super admin: framework versions, settings and the evaluation panel.

export interface ZpersRoles {
  admin: boolean;
  superAdmin: boolean;
  evaluator: boolean;
  moderator: boolean;
}

export async function zpersRoles(access: PortalAccess): Promise<ZpersRoles> {
  const panel = await prisma.evaluationPanelMember.findUnique({ where: { portalUserId: access.portalUserId } });
  return {
    admin: access.national,
    superAdmin: access.superAdmin,
    evaluator: !!panel?.isEvaluator,
    moderator: access.national || !!panel?.isModerator,
  };
}

export async function requireAdmin(access: PortalAccess) {
  if (!access.national) throw new ForbiddenError('Only the national team can do this.');
  return zpersRoles(access);
}

export function requireSuperAdmin(access: PortalAccess) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can change evaluation settings.');
}

/** Portal users who run the evaluation process (national team and super admins). */
export async function nationalAdminIds(): Promise<string[]> {
  const users = await prisma.portalUser.findMany({
    where: { status: 'ACTIVE', OR: [{ isSuperAdmin: true }, { roles: { some: { scope: 'NATIONAL' } } }] },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export async function moderatorIds(): Promise<string[]> {
  const panel = await prisma.evaluationPanelMember.findMany({ where: { isModerator: true }, select: { portalUserId: true } });
  return [...new Set([...(await nationalAdminIds()), ...panel.map((p) => p.portalUserId)])];
}

type Msg = { title: string; body: string; link?: string };
export const notifyAdmins = async (type: string, msg: Msg) => notifyPortalUsers(await nationalAdminIds(), type, msg);

// ---------- framework ----------

/** The framework in force at a time: the newest active version whose effective date has come. */
export async function currentFramework(now = new Date()): Promise<EvaluationFramework> {
  const found = await prisma.evaluationFramework.findFirst({
    where: { status: 'ACTIVE', OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }] },
    orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
  });
  if (found) return found;
  const any = await prisma.evaluationFramework.findFirst({ where: { status: 'ACTIVE' }, orderBy: { version: 'asc' } });
  if (any) return any;
  // First use: version 1 is the framework from the specification.
  try {
    return await prisma.evaluationFramework.create({
      data: {
        version: 1,
        name: 'ZeroPlastic Project Excellence Rating System',
        status: 'ACTIVE',
        config: DEFAULT_FRAMEWORK as unknown as Prisma.InputJsonValue,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        activatedAt: now,
        notes: 'Initial framework: 15 criteria in 5 pillars.',
      },
    });
  } catch {
    // Another request created it at the same moment.
    return prisma.evaluationFramework.findFirstOrThrow({ where: { version: 1 } });
  }
}

export function configOf(f: Pick<EvaluationFramework, 'config'>): FrameworkConfig {
  return f.config as unknown as FrameworkConfig;
}

export async function frameworkById(id: string): Promise<EvaluationFramework> {
  const f = await prisma.evaluationFramework.findUnique({ where: { id } });
  if (!f) throw new NotFoundError('Framework not found.');
  return f;
}

// ---------- timeline ----------

export async function recordEvent(tx: Prisma.TransactionClient, projectId: string, actorId: string | null, type: string, data?: object) {
  await tx.projectEvent.create({ data: { projectId, actorId, type: `ZPERS_${type}`, data: data as Prisma.InputJsonValue } });
}

// ---------- geography ----------

const PROVINCES: Record<string, string[]> = {
  Western: ['Colombo', 'Gampaha', 'Kalutara'],
  Central: ['Kandy', 'Matale', 'Nuwara Eliya'],
  Southern: ['Galle', 'Matara', 'Hambantota'],
  Northern: ['Jaffna', 'Kilinochchi', 'Mannar', 'Mullaitivu', 'Vavuniya'],
  Eastern: ['Ampara', 'Batticaloa', 'Trincomalee'],
  'North Western': ['Kurunegala', 'Puttalam'],
  'North Central': ['Anuradhapura', 'Polonnaruwa'],
  Uva: ['Badulla', 'Monaragala'],
  Sabaragamuwa: ['Kegalle', 'Ratnapura'],
};

export function provinceOf(districtName: string | null | undefined): string | null {
  if (!districtName) return null;
  const d = districtName.replace(/\s+district$/i, '').trim().toLowerCase();
  for (const [province, districts] of Object.entries(PROVINCES)) {
    if (districts.some((x) => x.toLowerCase() === d)) return `${province} Province`;
  }
  return null;
}

export const PROVINCE_NAMES = Object.keys(PROVINCES).map((p) => `${p} Province`);

// ---------- small helpers ----------

export function toNum(d: Prisma.Decimal | number | null | undefined): number | null {
  if (d === null || d === undefined) return null;
  return Number(d);
}

/** a / b, or null when the denominator is zero or missing ("Not available"). */
export function ratio(a: number | null | undefined, b: number | null | undefined, times = 1): number | null {
  if (a === null || a === undefined || b === null || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return Math.round((a / b) * times * 100) / 100;
}

export function referenceNumber(now = new Date()): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  return `ZPERS-${now.getUTCFullYear()}-${rand}`;
}
