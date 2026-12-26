import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';
import { record } from './auditService';
import { prepareAfterApproval } from './publishingService';

// One-time setup (founder, 26 Dec 2026): a project held before it could be planned in the portal,
// added as finished with an approved report so it can be published. Runs when the API starts; the
// note in app_settings means it is added once, and later changes in the portal stay. Nobody is
// alerted and nobody gets marks: there is no attendance list for it.

const SETTING = 'PAST_PROJECT_REBLOOM_20261226';

export const REBLOOM = {
  university: 'University of Ruhuna',
  title: 'ReBloom Sri Lanka: Galle Fort clean-up',
  description:
    'A clean-up of Galle Fort by the ZeroPlastic Club of the University of Ruhuna with Seetha Holdings Company, to protect the environmental and historical value of the fort by reducing plastic pollution and promoting responsible waste management.',
  // Only the day is known. The time and length are placeholders: a project can't be finished without them.
  startAt: new Date('2026-08-01T08:00:00+05:30'),
  durationMinutes: 180,
  locationName: 'Galle Fort',
  latitude: 6.0267,
  longitude: 80.217,
  partner: { name: 'Seetha Holdings Company', contribution: 'Fully sponsored the project under its Corporate Social Responsibility (CSR) commitment' },
  wasteSentTo: 'Plastic bottles to the collection point in Galle Fort, other waste to the Municipal Council',
  highlights: [
    'ReBloom Sri Lanka was successfully implemented by the ZeroPlastic Club of the University of Ruhuna in collaboration with Seetha Holdings Company, with the aim of protecting the environmental and historical value of Galle Fort by reducing plastic pollution and promoting responsible waste management practices.',
    'The project began by distributing garbage collection bags to the participating volunteers to ensure the systematic collection and separation of waste. During the cleanup campaign, volunteers collected waste from different areas of Galle Fort, separating plastic bottles from other types of waste. The collected plastic bottles were handed over to a designated collection point within Galle Fort, as arrangements had been made for their proper collection. Other collected waste was responsibly handed over to the Municipal Council for further disposal. Refreshments were also provided to all participating volunteers as appreciation for their contribution.',
    'The project was successfully completed with active volunteer participation and positive feedback from Galle Fort officials. Through this initiative, ReBloom Sri Lanka contributed to improving the cleanliness of the heritage site, promoting responsible waste management, and strengthening community awareness of environmental conservation. The entire project was fully sponsored by Seetha Holdings Company under its Corporate Social Responsibility (CSR) commitment.',
  ].join('\n\n'),
};

/** Returns the new project's id, or null when it was added before or can't be added yet. */
export async function addPastProject(now = new Date()): Promise<string | null> {
  if (await prisma.appSetting.findUnique({ where: { key: SETTING } })) return null;
  const clubs = await prisma.club.findMany({ where: { type: 'UNIVERSITY', university: REBLOOM.university, deletedAt: null, status: 'ACTIVE' } });
  const admin = await prisma.portalUser.findFirst({ where: { isSuperAdmin: true, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
  if (clubs.length !== 1 || !admin) {
    logger.warn('Past project not added: its club or a super admin was not found');
    return null;
  }
  const club = clubs[0];
  const by = { createdById: admin.id };
  const project = await prisma.$transaction(async (tx) => {
    const p = await tx.project.create({
      data: {
        clubId: club.id,
        status: 'APPROVED',
        title: REBLOOM.title,
        description: REBLOOM.description,
        format: 'IN_PERSON',
        startAt: REBLOOM.startAt,
        durationMinutes: REBLOOM.durationMinutes,
        locationName: REBLOOM.locationName,
        latitude: REBLOOM.latitude,
        longitude: REBLOOM.longitude,
        rsvpClosed: true,
        lastSavedStep: 4,
        submittedAt: now,
        approvedAt: now,
        ...by,
        partners: { create: { ...REBLOOM.partner, contributionType: 'MONEY', status: 'APPROVED', reviewedAt: now, reviewedById: admin.id, ...by } },
        report: {
          create: {
            status: 'APPROVED',
            round: 1,
            submittedAt: now,
            approvedAt: now,
            approvedById: admin.id,
            wasteSentTo: REBLOOM.wasteSentTo,
            highlights: REBLOOM.highlights,
            photoUrls: [],
            ...by,
          },
        },
      },
    });
    // The key is unique, so two servers starting together still add it once.
    await tx.appSetting.create({ data: { key: SETTING, value: { projectId: p.id } } });
    return p;
  });
  logger.info(`Past project added: ${project.id}`);
  await record({
    actor: { type: 'SYSTEM', name: 'Past project setup' },
    action: 'SYSTEM past-project',
    label: 'Added a finished project held before the portal',
    method: 'SYSTEM',
    url: '',
    statusCode: 200,
    targetType: 'project',
    targetId: project.id,
    targetLabel: project.title ?? undefined,
    clubId: club.id,
    clubName: club.name,
  }).catch((err) => logger.error(`Past project audit entry failed: ${err instanceof Error ? err.message : String(err)}`));
  prepareAfterApproval(project.id, now);
  return project.id;
}
