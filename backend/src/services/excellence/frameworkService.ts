import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess } from '../portalAccess';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { configOf, currentFramework, requireSuperAdmin, zpersRoles } from './common';
import { EVIDENCE_CATEGORIES, FrameworkConfig, MEDIA_TYPES, SOCIAL_PLATFORMS, STAKEHOLDER_CATEGORIES } from './defaultFramework';
import { bandRanges, criteriaOf, validateFramework } from './scoring';
import { NUMBER_FIELDS, SECTIONS } from './questions';
import { DECLARATION_TEXT } from './reportService';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './metrics';
import { COMPLIANCE_LABELS } from './complianceService';

// Framework versions (ZPERS section 19). A version is edited as a draft, checked, and then
// activated with an effective date. Active versions are never edited: changing the framework
// always makes a new version, and each evaluation keeps the version it started with, so
// historical scores are never recalculated.

function view(f: Prisma.EvaluationFrameworkGetPayload<object>, currentId: string) {
  const config = configOf(f);
  return {
    id: f.id, version: f.version, name: f.name, status: f.status, effectiveFrom: f.effectiveFrom, activatedAt: f.activatedAt, notes: f.notes,
    current: f.id === currentId, createdAt: f.createdAt, updatedAt: f.updatedAt, config, bands: bandRanges(config.classifications ?? []),
    problems: validateFramework(config),
  };
}

export async function listFrameworks(access: PortalAccess) {
  const roles = await zpersRoles(access);
  if (!roles.admin && !roles.evaluator && !roles.moderator) requireSuperAdmin(access);
  const current = await currentFramework();
  const all = await prisma.evaluationFramework.findMany({ orderBy: { version: 'desc' } });
  const usage = await prisma.projectEvaluation.groupBy({ by: ['frameworkId'], _count: true });
  return all.map((f) => ({ ...view(f, current.id), evaluations: usage.find((u) => u.frameworkId === f.id)?._count ?? 0 }));
}

export async function createDraft(access: PortalAccess, input: { fromId?: string | null; name?: string; notes?: string | null }) {
  requireSuperAdmin(access);
  const from = input.fromId ? await prisma.evaluationFramework.findUnique({ where: { id: input.fromId } }) : await currentFramework();
  if (!from) throw new NotFoundError('Framework not found.');
  const last = await prisma.evaluationFramework.findFirst({ orderBy: { version: 'desc' } });
  const f = await prisma.evaluationFramework.create({
    data: { version: (last?.version ?? 0) + 1, name: input.name ?? from.name, status: 'DRAFT', config: from.config as Prisma.InputJsonValue, notes: input.notes ?? null, createdById: access.portalUserId },
  });
  return view(f, (await currentFramework()).id);
}

function shapeCheck(config: FrameworkConfig) {
  if (!config || typeof config !== 'object' || !Array.isArray(config.pillars) || !Array.isArray(config.classifications)) {
    throw new BadRequestError('The framework must have pillars and classifications.');
  }
}

export async function updateDraft(access: PortalAccess, id: string, input: { name?: string; notes?: string | null; config?: FrameworkConfig }) {
  requireSuperAdmin(access);
  const f = await prisma.evaluationFramework.findUnique({ where: { id } });
  if (!f) throw new NotFoundError('Framework not found.');
  if (f.status !== 'DRAFT') throw new ConflictError('Active framework versions can’t be changed. Create a new version instead.');
  if (input.config) shapeCheck(input.config);
  const updated = await prisma.evaluationFramework.update({
    where: { id },
    data: { ...(input.name ? { name: input.name } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}), ...(input.config ? { config: input.config as unknown as Prisma.InputJsonValue } : {}) },
  });
  return view(updated, (await currentFramework()).id);
}

export async function activate(access: PortalAccess, id: string, effectiveFrom: Date, now = new Date()) {
  requireSuperAdmin(access);
  const f = await prisma.evaluationFramework.findUnique({ where: { id } });
  if (!f) throw new NotFoundError('Framework not found.');
  if (f.status !== 'DRAFT') throw new ConflictError('Only a draft can be activated.');
  const problems = validateFramework(configOf(f));
  if (problems.length) throw new BadRequestError(problems.join('; '));
  // Criterion keys used by in-progress evaluations stay valid because those keep their own version.
  if (!criteriaOf(configOf(f)).length) throw new BadRequestError('The framework has no criteria.');
  const updated = await prisma.evaluationFramework.update({ where: { id }, data: { status: 'ACTIVE', effectiveFrom, activatedAt: now, activatedById: access.portalUserId } });
  return view(updated, (await currentFramework(now)).id);
}

export async function deleteDraft(access: PortalAccess, id: string) {
  requireSuperAdmin(access);
  const f = await prisma.evaluationFramework.findUnique({ where: { id } });
  if (!f) throw new NotFoundError('Framework not found.');
  if (f.status !== 'DRAFT') throw new ConflictError('Only drafts can be deleted.');
  await prisma.evaluationFramework.delete({ where: { id } });
  return { id, deleted: true };
}

export async function retire(access: PortalAccess, id: string) {
  requireSuperAdmin(access);
  const f = await prisma.evaluationFramework.findUnique({ where: { id } });
  if (!f || f.status !== 'ACTIVE') throw new NotFoundError('Active framework not found.');
  const others = await prisma.evaluationFramework.count({ where: { status: 'ACTIVE', id: { not: id } } });
  if (!others) throw new ConflictError('Activate another version before retiring this one.');
  await prisma.evaluationFramework.update({ where: { id }, data: { status: 'RETIRED', retiredAt: new Date() } });
  return { id, status: 'RETIRED' };
}

/** Lists the form and the framework need: one source for the portal's labels. */
export async function catalogue(access: PortalAccess) {
  const f = await currentFramework();
  const roles = await zpersRoles(access);
  const config = configOf(f);
  return {
    roles,
    sections: SECTIONS,
    numberFields: NUMBER_FIELDS,
    evidenceCategories: EVIDENCE_CATEGORIES,
    stakeholderCategories: STAKEHOLDER_CATEGORIES,
    mediaTypes: MEDIA_TYPES,
    socialPlatforms: SOCIAL_PLATFORMS,
    incomeCategories: INCOME_CATEGORIES,
    expenseCategories: EXPENSE_CATEGORIES,
    declaration: DECLARATION_TEXT,
    complianceCategories: COMPLIANCE_LABELS,
    reachLevels: ['FACULTY', 'UNIVERSITY', 'COMMUNITY', 'DISTRICT', 'PROVINCIAL', 'NATIONAL', 'INTERNATIONAL'],
    framework: { id: f.id, version: f.version, name: f.name, config, bands: bandRanges(config.classifications) },
  };
}
