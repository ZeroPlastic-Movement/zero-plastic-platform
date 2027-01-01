import { isProjectLeader, isProjectOverseer, notifyProjectLeaders, notifyProjectOverseers, scopeInclude, organiserName } from './projectAccess';
import { ContributionType, Partner, PartnerStatus, Prisma, ProjectPartner } from '@prisma/client';
import { prisma } from '../config/prisma';
import { COORDINATOR_ACCESS, PortalAccess, isDistrictLevel } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { notifyDistrictTeam, notifyPortalUsers } from './notificationService';

// Partners (requirement from the product owner, 20 Dec 2026):
// - Any outside organization (sponsor or collaborator) is registered first: name, address,
//   contact person, email, mobile, optional logo. A chapter President or above registers and
//   edits; the District Director approves. Every edit needs approval: it waits in
//   pendingChanges while the approved details stay in use.
// - Once approved, any chapter can add the partner to a project with what they bring
//   (contribution: type, description, optional LKR value). Each project link needs the
//   District Director's approval too; the app only shows approved links. A link added or
//   edited by someone who can approve it is approved at once (1 Jan 2027).

const EDITABLE = ['name', 'address', 'contactName', 'email', 'phone', 'logoUrl'] as const;
type PartnerFields = Partial<Pick<Partner, (typeof EDITABLE)[number]>>;

/** President or above of a chapter: its club admin, coordinator or advisor, or the District team. */
async function isPresidentOrAbove(access: PortalAccess, club: { id: string; districtId: string }) {
  if (isDistrictLevel(access, club.districtId)) return true;
  const role = await prisma.portalRole.findFirst({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: club.id, OR: [{ isClubAdmin: true }, ...COORDINATOR_ACCESS.OR] },
    select: { id: true },
  });
  return !!role;
}

/** May register or edit this district's partners: its District team, or a President+ of one of its chapters. */
async function canEditInDistrict(access: PortalAccess, districtId: string, clubId: string | null) {
  if (isDistrictLevel(access, districtId)) return true;
  if (!clubId) return false;
  const club = await prisma.club.findFirst({ where: { id: clubId, districtId, deletedAt: null } });
  return !!club && (await isPresidentOrAbove(access, club));
}

export function partnerView(p: Partner & { district?: { name: string } }) {
  return {
    id: p.id,
    name: p.name,
    address: p.address,
    contactName: p.contactName,
    email: p.email,
    phone: p.phone,
    logoUrl: p.logoUrl,
    status: p.status,
    districtId: p.districtId,
    districtName: p.district?.name ?? null,
    clubId: p.clubId,
    pendingChanges: (p.pendingChanges as PartnerFields | null) ?? null,
    pendingAt: p.pendingAt,
    rejectReason: p.rejectReason,
    createdAt: p.createdAt,
    reviewedAt: p.reviewedAt,
  };
}

export function projectPartnerView(l: ProjectPartner) {
  return {
    id: l.id,
    partnerId: l.partnerId,
    name: l.name,
    logoUrl: l.logoUrl,
    contributionType: l.contributionType,
    contribution: l.contribution,
    contributionValue: l.contributionValue,
    status: l.status,
    rejectReason: l.rejectReason,
  };
}

// ---------- registry ----------

/** Approved partners for everyone; pending and rejected ones for their district and registering chapter. */
export async function listPartners(access: PortalAccess, query: { status?: PartnerStatus; q?: string }) {
  if (!access.superAdmin && !access.national && !access.districtIds.length && !access.clubIds.length) {
    throw new ForbiddenError('You don’t have access to this.');
  }
  const own: Prisma.PartnerWhereInput[] = [{ status: 'APPROVED' }];
  if (access.national) own.push({});
  if (access.districtIds.length) own.push({ districtId: { in: access.districtIds } });
  if (access.clubIds.length) own.push({ clubId: { in: access.clubIds } });
  const rows = await prisma.partner.findMany({
    where: {
      AND: [
        { OR: own },
        query.status ? { status: query.status } : {},
        query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {},
      ],
    },
    include: { district: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  return rows.map(partnerView);
}

export async function createPartner(
  access: PortalAccess,
  input: Required<Omit<PartnerFields, 'logoUrl'>> & { logoUrl?: string | null; clubId?: string; districtId?: string },
) {
  let districtId = input.districtId ?? null;
  const clubId = input.clubId ?? null;
  if (clubId) {
    const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
    if (!club) throw new NotFoundError('Chapter not found.');
    districtId = club.districtId;
  }
  if (!districtId || !(await canEditInDistrict(access, districtId, clubId))) {
    throw new ForbiddenError('Only a chapter President or above can register partners.');
  }
  const same = await prisma.partner.findFirst({ where: { name: { equals: input.name.trim(), mode: 'insensitive' }, status: { not: 'REJECTED' } } });
  if (same) throw new ConflictError(`${same.name} is already registered.`);
  const partner = await prisma.partner.create({
    data: {
      name: input.name.trim(),
      address: input.address.trim(),
      contactName: input.contactName.trim(),
      email: input.email.trim(),
      phone: input.phone.trim(),
      logoUrl: input.logoUrl ?? null,
      districtId,
      clubId,
      createdById: access.portalUserId,
    },
    include: { district: { select: { name: true } } },
  });
  await notifyDistrictTeam(districtId, 'PARTNER_APPROVAL', {
    title: 'New partner to approve',
    body: `${partner.name} was registered and needs your approval.`,
    link: '/partners/?tab=approvals',
  });
  return partnerView(partner);
}

async function requirePartner(id: string) {
  const partner = await prisma.partner.findUnique({ where: { id }, include: { district: { select: { name: true } } } });
  if (!partner) throw new NotFoundError('Partner not found.');
  return partner;
}

/** Any edit needs approval. Before the first approval it simply updates the waiting request. */
export async function updatePartner(access: PortalAccess, id: string, input: PartnerFields) {
  const partner = await requirePartner(id);
  if (!(await canEditInDistrict(access, partner.districtId, partner.clubId))) {
    // A President+ of any chapter in the district may also edit it.
    const clubs = await prisma.club.findMany({ where: { districtId: partner.districtId, id: { in: access.clubIds } } });
    const ok = (await Promise.all(clubs.map((c) => isPresidentOrAbove(access, c)))).some(Boolean);
    if (!ok) throw new ForbiddenError('Only a chapter President or above can edit partners.');
  }
  const changes: PartnerFields = {};
  for (const k of EDITABLE) {
    const v = input[k];
    if (v !== undefined && v !== partner[k]) (changes as Record<string, unknown>)[k] = typeof v === 'string' ? v.trim() : v;
  }
  if (!Object.keys(changes).length) throw new BadRequestError('Nothing changed.');
  let updated: Partner;
  if (partner.status === 'APPROVED') {
    updated = await prisma.partner.update({
      where: { id },
      data: {
        pendingChanges: { ...((partner.pendingChanges as object) ?? {}), ...changes },
        pendingById: access.portalUserId,
        pendingAt: new Date(),
      },
    });
  } else {
    // Waiting or rejected: the edit goes (back) to the District Director as a new request.
    updated = await prisma.partner.update({ where: { id }, data: { ...changes, status: 'PENDING', rejectReason: null } });
  }
  await notifyDistrictTeam(partner.districtId, 'PARTNER_APPROVAL', {
    title: partner.status === 'APPROVED' ? 'Partner changes to approve' : 'Partner to approve',
    body: `${partner.name} was edited and needs your approval.`,
    link: '/partners/?tab=approvals',
  });
  return partnerView({ ...updated, district: partner.district });
}

function requireReviewer(access: PortalAccess, districtId: string) {
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only the District Director can approve partners.');
}

export async function approvePartner(access: PortalAccess, id: string) {
  const partner = await requirePartner(id);
  requireReviewer(access, partner.districtId);
  const now = new Date();
  if (partner.status === 'PENDING') {
    await prisma.partner.update({ where: { id }, data: { status: 'APPROVED', reviewedById: access.portalUserId, reviewedAt: now, rejectReason: null } });
  } else if (partner.status === 'APPROVED' && partner.pendingChanges) {
    const changes = partner.pendingChanges as PartnerFields;
    await prisma.$transaction([
      prisma.partner.update({
        where: { id },
        data: { ...changes, pendingChanges: Prisma.DbNull, pendingById: null, pendingAt: null, reviewedById: access.portalUserId, reviewedAt: now },
      }),
      // Project links show the partner's current name and logo.
      prisma.projectPartner.updateMany({
        where: { partnerId: id },
        data: { ...(changes.name ? { name: changes.name } : {}), ...(changes.logoUrl !== undefined ? { logoUrl: changes.logoUrl } : {}) },
      }),
    ]);
  } else {
    throw new ConflictError('Nothing waiting for approval.');
  }
  const who = partner.pendingById ?? partner.createdById;
  await notifyPortalUsers([who], 'PARTNER_REVIEWED', {
    title: partner.status === 'PENDING' ? `${partner.name} is approved` : `Changes to ${partner.name} approved`,
    body: 'Chapters can now add this partner to projects.',
    link: '/partners/',
  });
}

export async function rejectPartner(access: PortalAccess, id: string, reason: string) {
  const partner = await requirePartner(id);
  requireReviewer(access, partner.districtId);
  if (partner.status === 'PENDING') {
    await prisma.partner.update({
      where: { id },
      data: { status: 'REJECTED', rejectReason: reason, reviewedById: access.portalUserId, reviewedAt: new Date() },
    });
  } else if (partner.status === 'APPROVED' && partner.pendingChanges) {
    await prisma.partner.update({ where: { id }, data: { pendingChanges: Prisma.DbNull, pendingById: null, pendingAt: null, rejectReason: reason } });
  } else {
    throw new ConflictError('Nothing waiting for approval.');
  }
  const who = partner.pendingById ?? partner.createdById;
  await notifyPortalUsers([who], 'PARTNER_REVIEWED', {
    title: partner.status === 'PENDING' ? `${partner.name} was not approved` : `Changes to ${partner.name} not approved`,
    body: `Reason: ${reason}`,
    link: '/partners/',
  });
}

// ---------- project partners ----------

async function requireProject(access: PortalAccess, projectId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, include: scopeInclude });
  if (!project) throw new NotFoundError('Project not found.');
  // National project: its heads, the national team or its assigned District Directors.
  const allowed = project.club
    ? await isPresidentOrAbove(access, project.club)
    : isProjectLeader(access, project) || isProjectOverseer(access, project);
  if (!allowed) throw new ForbiddenError('Only the chapter’s President or above can change project partners.');
  return project;
}

interface ContributionInput {
  contributionType: ContributionType;
  contribution: string;
  contributionValue?: number | null;
}

const contributionData = (input: ContributionInput) => ({
  contributionType: input.contributionType,
  contribution: input.contribution.trim(),
  contributionValue: input.contributionValue ?? null,
});

/** Approved at once when the person may approve it themselves; otherwise it waits. */
function reviewState(approves: boolean, portalUserId: string) {
  return approves
    ? { status: 'APPROVED' as const, rejectReason: null, reviewedById: portalUserId, reviewedAt: new Date() }
    : { status: 'PENDING' as const, rejectReason: null, reviewedById: null, reviewedAt: null };
}

export async function addProjectPartner(access: PortalAccess, projectId: string, input: ContributionInput & { partnerId: string }) {
  const project = await requireProject(access, projectId);
  if (project.status === 'CANCELLED') throw new ConflictError('This project was cancelled.');
  const partner = await prisma.partner.findUnique({ where: { id: input.partnerId } });
  if (!partner || partner.status !== 'APPROVED') throw new BadRequestError('Pick an approved partner. Register new partners first.');
  const existing = await prisma.projectPartner.findFirst({ where: { projectId, partnerId: partner.id, status: { not: 'REJECTED' } } });
  if (existing) throw new ConflictError(`${partner.name} is already on this project.`);
  const count = await prisma.projectPartner.count({ where: { projectId } });
  const approves = isProjectOverseer(access, project);
  const link = await prisma.projectPartner.create({
    data: {
      projectId,
      partnerId: partner.id,
      name: partner.name,
      logoUrl: partner.logoUrl,
      sortOrder: count,
      ...contributionData(input),
      ...reviewState(approves, access.portalUserId),
      createdById: access.portalUserId,
    },
  });
  // A draft isn't with the reviewer yet: its partners are announced when it's sent.
  if (!approves && project.status !== 'DRAFT') await askForApproval(project, `${partner.name} added to ${project.title ?? 'a project'}.`);
  return projectPartnerView(link);
}

function askForApproval(project: Parameters<typeof notifyProjectOverseers>[0] & { club: { name: string } | null }, what: string) {
  return notifyProjectOverseers(project, 'PARTNER_APPROVAL', {
    title: 'Project partner to approve',
    body: `${organiserName(project)}: ${what}`,
    link: '/partners/?tab=approvals',
  });
}

/** Changes what a partner brings. It needs approval again, unless the person may approve it themselves. */
export async function updateProjectPartner(access: PortalAccess, linkId: string, input: ContributionInput) {
  const link = await prisma.projectPartner.findUnique({ where: { id: linkId } });
  if (!link) throw new NotFoundError('Project partner not found.');
  const project = await requireProject(access, link.projectId);
  if (project.status === 'CANCELLED') throw new ConflictError('This project was cancelled.');
  const data = contributionData(input);
  if (link.status !== 'REJECTED' && (Object.keys(data) as Array<keyof typeof data>).every((k) => data[k] === link[k])) return projectPartnerView(link);
  const again = await prisma.projectPartner.findFirst({
    where: { projectId: link.projectId, partnerId: link.partnerId, id: { not: linkId }, status: { not: 'REJECTED' } },
  });
  if (link.status === 'REJECTED' && link.partnerId && again) throw new ConflictError(`${link.name} is already on this project.`);
  // Partners from before the registry have no approval step.
  const approves = isProjectOverseer(access, project) || !link.partnerId;
  const updated = await prisma.projectPartner.update({ where: { id: linkId }, data: { ...data, ...reviewState(approves, access.portalUserId) } });
  if (!approves && project.status !== 'DRAFT') await askForApproval(project, `what ${link.name} brings to ${project.title ?? 'a project'} was changed.`);
  return projectPartnerView(updated);
}

export async function removeProjectPartner(access: PortalAccess, linkId: string) {
  const link = await prisma.projectPartner.findUnique({ where: { id: linkId } });
  if (!link) throw new NotFoundError('Project partner not found.');
  await requireProject(access, link.projectId);
  await prisma.projectPartner.delete({ where: { id: linkId } });
}

async function requireLinkReviewer(access: PortalAccess, linkId: string) {
  const link = await prisma.projectPartner.findUnique({ where: { id: linkId }, include: { project: { include: scopeInclude } } });
  if (!link) throw new NotFoundError('Project partner not found.');
  if (!isProjectOverseer(access, link.project)) throw new ForbiddenError('Only the District Director can approve project partners.');
  if (link.status !== 'PENDING') throw new ConflictError('This was already reviewed.');
  return link;
}

export async function reviewProjectPartner(access: PortalAccess, linkId: string, approve: boolean, reason?: string) {
  const link = await requireLinkReviewer(access, linkId);
  await prisma.projectPartner.update({
    where: { id: linkId },
    data: {
      status: approve ? 'APPROVED' : 'REJECTED',
      rejectReason: approve ? null : (reason ?? null),
      reviewedById: access.portalUserId,
      reviewedAt: new Date(),
    },
  });
  await notifyProjectLeaders(link.project, 'PARTNER_REVIEWED', {
    title: approve ? `${link.name} approved for ${link.project.title}` : `${link.name} not approved for ${link.project.title}`,
    body: approve ? 'The partner now shows on the project in the app.' : `Reason: ${reason}`,
    link: `/projects/view/?id=${link.projectId}`,
  });
}

/** District Director's approvals: new partners, partner edits and project partners waiting. */
export async function partnerApprovals(access: PortalAccess) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only District Directors approve partners.');
  const inDistrict: Prisma.PartnerWhereInput = access.national ? {} : { districtId: { in: access.districtIds } };
  const [partners, edits, links] = await Promise.all([
    prisma.partner.findMany({ where: { ...inDistrict, status: 'PENDING' }, include: { district: { select: { name: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.partner.findMany({
      where: { ...inDistrict, status: 'APPROVED', NOT: { pendingChanges: { equals: Prisma.DbNull } } },
      include: { district: { select: { name: true } } },
      orderBy: { pendingAt: 'asc' },
    }),
    prisma.projectPartner.findMany({
      where: {
        status: 'PENDING',
        partnerId: { not: null },
        project: {
          deletedAt: null,
          status: { not: 'DRAFT' },
          ...(access.national
            ? {}
            : {
                OR: [
                  { club: { districtId: { in: access.districtIds } } },
                  { isNational: true, districts: { some: { districtId: { in: access.districtIds } } } },
                ],
              }),
        },
      },
      include: { project: { select: { id: true, title: true, startAt: true, club: { select: { name: true } } } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  return {
    partners: partners.map(partnerView),
    edits: edits.map(partnerView),
    projectPartners: links.map((l) => ({
      ...projectPartnerView(l),
      project: { id: l.project.id, title: l.project.title, startAt: l.project.startAt, clubName: organiserName(l.project) },
    })),
  };
}
