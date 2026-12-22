import { ComplianceCategory, ComplianceStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess } from '../portalAccess';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { recordEvent, requireAdmin } from './common';
import { loadProject } from './projectLoader';
import { organiserName } from '../projectAccess';

// Eligibility, integrity and compliance (ZPERS section 12). Only the national team sees these
// records. A flag is an allegation until it is substantiated: while a serious one is open, or
// once one is substantiated, the project's result is withheld from publication and awards. The
// evaluation data itself is never changed.

export const COMPLIANCE_LABELS: Record<ComplianceCategory, string> = {
  FINANCIAL_MISCONDUCT: 'Financial misconduct',
  FABRICATED_IMPACT: 'Fabricated impact data',
  MISLEADING_ATTENDANCE: 'Misleading attendance figures',
  ENVIRONMENTAL_DAMAGE: 'Environmental damage',
  IMPROPER_WASTE_DISPOSAL: 'Improper waste disposal',
  SAFETY_VIOLATION: 'Serious safety violation',
  MISREPRESENTATION: 'Misrepresentation of ZeroPlastic',
  ETHICAL_MISCONDUCT: 'Significant ethical misconduct',
  OTHER: 'Other serious policy violation',
};

export async function isWithheld(projectId: string): Promise<boolean> {
  const n = await prisma.complianceFlag.count({
    where: { projectId, serious: true, status: { in: ['OPEN', 'UNDER_INVESTIGATION', 'SUBSTANTIATED'] } },
  });
  return n > 0;
}

export async function withheldProjectIds(): Promise<Set<string>> {
  const rows = await prisma.complianceFlag.findMany({
    where: { serious: true, status: { in: ['OPEN', 'UNDER_INVESTIGATION', 'SUBSTANTIATED'] } },
    select: { projectId: true },
  });
  return new Set(rows.map((r) => r.projectId));
}

export async function raiseFlag(
  access: PortalAccess,
  projectId: string,
  input: { category: ComplianceCategory; description: string; serious?: boolean; evidence?: Array<{ name: string; url: string }> },
) {
  await requireAdmin(access);
  await loadProject(projectId);
  const flag = await prisma.$transaction(async (tx) => {
    const f = await tx.complianceFlag.create({
      data: { projectId, category: input.category, description: input.description, serious: input.serious ?? true, evidence: input.evidence ?? [], raisedById: access.portalUserId },
    });
    // The timeline only says a flag exists; the details stay in the restricted record.
    await recordEvent(tx, projectId, access.portalUserId, 'COMPLIANCE_FLAG_RAISED', { flagId: f.id });
    return f;
  });
  return { id: flag.id };
}

export async function updateFlag(access: PortalAccess, flagId: string, input: { status: ComplianceStatus; resolution?: string | null }) {
  await requireAdmin(access);
  const f = await prisma.complianceFlag.findUnique({ where: { id: flagId } });
  if (!f) throw new NotFoundError('Flag not found.');
  const closing = input.status === 'SUBSTANTIATED' || input.status === 'DISMISSED';
  if (closing && !input.resolution?.trim()) throw new BadRequestError('Record the resolution.');
  await prisma.$transaction(async (tx) => {
    await tx.complianceFlag.update({
      where: { id: flagId },
      data: {
        status: input.status,
        ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
        ...(closing ? { resolvedById: access.portalUserId, resolvedAt: new Date() } : { resolvedById: null, resolvedAt: null }),
      },
    });
    await recordEvent(tx, f.projectId, access.portalUserId, 'COMPLIANCE_FLAG_UPDATED', { flagId, status: input.status });
  });
  return { id: flagId, status: input.status };
}

export async function listFlags(access: PortalAccess, status?: ComplianceStatus) {
  await requireAdmin(access);
  const rows = await prisma.complianceFlag.findMany({
    where: status ? { status } : {},
    include: { project: { select: { id: true, title: true, club: { select: { name: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  const people = await prisma.portalUser.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.raisedById, r.resolvedById ?? '']).filter(Boolean))] } }, select: { id: true, name: true } });
  const name = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    id: r.id, projectId: r.projectId, projectTitle: r.project.title, club: organiserName(r.project), category: r.category,
    categoryLabel: COMPLIANCE_LABELS[r.category], description: r.description, evidence: r.evidence, serious: r.serious, status: r.status,
    raisedBy: name.get(r.raisedById) ?? null, raisedAt: r.createdAt, resolution: r.resolution, resolvedBy: r.resolvedById ? name.get(r.resolvedById) : null, resolvedAt: r.resolvedAt,
  }));
}
