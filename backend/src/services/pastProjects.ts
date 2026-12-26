import { PublishBrand } from '@prisma/client';
import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';
import { record } from './auditService';
import { prepareAfterApproval } from './publishingService';
import { uploadDirect } from './storageService';

// One-time setup (founder, 26 Dec 2026): projects held before they could be planned in the portal,
// added as finished with an approved report so they can be published. Runs when the API starts; a
// note in app_settings means each is added once, and later changes in the portal stay. Nobody is
// alerted and nobody gets marks: there is no attendance list for them.

interface PastProject {
  setting: string;
  /** Its club. Left out: ZeroPlastic National Movement organised it. */
  university?: string;
  title: string;
  description: string;
  startAt: Date;
  durationMinutes: number;
  locationName: string;
  latitude: number;
  longitude: number;
  partner?: { name: string; contribution: string; contributionType?: 'MONEY' };
  wasteSentTo?: string;
  highlights: string;
  /** A JPEG that is copied into our own storage. */
  photo?: string;
  /** Texts that are already written. Left out: Make writes them. */
  texts?: { brand: PublishBrand; caption: string; blogTitle: string; blogPost: string };
}

export const REBLOOM = {
  setting: 'PAST_PROJECT_REBLOOM_20261226',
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
  partner: { name: 'Seetha Holdings Company', contribution: 'Fully sponsored the project under its Corporate Social Responsibility (CSR) commitment', contributionType: 'MONEY' },
  wasteSentTo: 'Plastic bottles to the collection point in Galle Fort, other waste to the Municipal Council',
  highlights: [
    'ReBloom Sri Lanka was successfully implemented by the ZeroPlastic Club of the University of Ruhuna in collaboration with Seetha Holdings Company, with the aim of protecting the environmental and historical value of Galle Fort by reducing plastic pollution and promoting responsible waste management practices.',
    'The project began by distributing garbage collection bags to the participating volunteers to ensure the systematic collection and separation of waste. During the cleanup campaign, volunteers collected waste from different areas of Galle Fort, separating plastic bottles from other types of waste. The collected plastic bottles were handed over to a designated collection point within Galle Fort, as arrangements had been made for their proper collection. Other collected waste was responsibly handed over to the Municipal Council for further disposal. Refreshments were also provided to all participating volunteers as appreciation for their contribution.',
    'The project was successfully completed with active volunteer participation and positive feedback from Galle Fort officials. Through this initiative, ReBloom Sri Lanka contributed to improving the cleanliness of the heritage site, promoting responsible waste management, and strengthening community awareness of environmental conservation. The entire project was fully sponsored by Seetha Holdings Company under its Corporate Social Responsibility (CSR) commitment.',
  ].join('\n\n'),
} satisfies PastProject;

const SCENT_STORY = [
  'On 3 December, the International Day of Persons with Disabilities, the Impact Center by ZeroPlastic held the first trial of Scent of Sigiriya, an incense stick making workshop for travellers led by a blind woman.',
  'Travellers sat down with her, learned her craft and made their own incense sticks under her guidance.',
  'When travellers pay to learn a craft, the artisan’s knowledge becomes a source of income. The Impact Center wants more blind artisans to have that opportunity, and is proud to support the Blind Institute in Kekirawa.',
  'After this first trial, the Impact Center is preparing to launch incense stick making with blind artisans as a craft experience for its visitors, in support of the blind community in the Sigiriya and Kekirawa area.',
  'The vision is to bring the world to blind artisans through the ZeroPlastic Impact Center.',
];

export const SCENT_OF_SIGIRIYA = {
  setting: 'PAST_PROJECT_SCENT_OF_SIGIRIYA_20261226',
  title: 'Scent of Sigiriya: incense stick making with a blind artisan',
  description:
    'The first trial of an incense stick making workshop for travellers at the Impact Center in Sigiriya, led by a blind woman, so that the craft of blind artisans becomes a source of income.',
  // Only the day is known. The time and length are placeholders.
  startAt: new Date('2026-12-03T10:00:00+05:30'),
  durationMinutes: 120,
  locationName: 'ZeroPlastic Impact Center, Sigiriya',
  latitude: 7.957,
  longitude: 80.76,
  highlights: SCENT_STORY.join('\n\n'),
  photo: 'https://impactcms.zeroplastic.lk/wp-content/uploads/2026/12/scent-of-sigiriya-incense-workshop.jpg',
  texts: {
    brand: 'IMPACT_CENTER',
    caption: [
      'A blind woman led our first incense stick making workshop for travellers in Sigiriya.',
      'On 3 December, the International Day of Persons with Disabilities, we held the first trial of Scent of Sigiriya. Travellers sat down with her, learned her craft and made their own incense sticks under her guidance.',
      'When travellers pay to learn a craft, the artisan’s knowledge becomes a source of income. We want to see more blind artisans get that opportunity, and we are proud to support the Blind Institute in Kekirawa.',
      'Our vision is to bring the world to blind artisans through the ZeroPlastic Impact Center.',
      '#ScentOfSigiriya #Sigiriya #ImpactCenter #ZeroPlastic #Incense #Workshop #Disabilities #Travellers',
    ].join('\n\n'),
    blogTitle: 'A Blind Artisan Leads Our First Incense Stick Workshop in Sigiriya',
    blogPost: SCENT_STORY.join('\n\n'),
  },
} satisfies PastProject;

/** The first active super admin, who stands as the creator, and the project's club if it has one. */
async function ownersOf(past: PastProject) {
  const admin = await prisma.portalUser.findFirst({ where: { isSuperAdmin: true, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
  if (!admin) return null;
  if (!past.university) return { admin, club: null };
  const clubs = await prisma.club.findMany({ where: { type: 'UNIVERSITY', university: past.university, deletedAt: null, status: 'ACTIVE' } });
  return clubs.length === 1 ? { admin, club: clubs[0] } : null;
}

async function copyPhoto(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok || res.headers.get('content-type') !== 'image/jpeg') throw new Error(`Its photo couldn't be opened (${res.status})`);
  return (await uploadDirect('report-photos', 'image/jpeg', Buffer.from(await res.arrayBuffer()))).publicUrl;
}

/** Returns the new project's id, or null when it was added before or can't be added yet. */
export async function addPastProject(past: PastProject, now = new Date()): Promise<string | null> {
  if (await prisma.appSetting.findUnique({ where: { key: past.setting } })) return null;
  const owners = await ownersOf(past);
  if (!owners) {
    logger.warn(`Past project "${past.title}" not added: its club or a super admin was not found`);
    return null;
  }
  const { club, admin } = owners;
  const by = { createdById: admin.id };
  // Not reached: nothing is added, and the next start tries again.
  const photoUrls = past.photo ? [await copyPhoto(past.photo)] : [];
  const project = await prisma.$transaction(async (tx) => {
    const p = await tx.project.create({
      data: {
        clubId: club?.id ?? null,
        isNational: !club,
        status: 'APPROVED',
        title: past.title,
        description: past.description,
        format: 'IN_PERSON',
        startAt: past.startAt,
        durationMinutes: past.durationMinutes,
        locationName: past.locationName,
        latitude: past.latitude,
        longitude: past.longitude,
        rsvpClosed: true,
        lastSavedStep: 4,
        submittedAt: now,
        approvedAt: now,
        ...by,
        ...(past.partner ? { partners: { create: { ...past.partner, status: 'APPROVED', reviewedAt: now, reviewedById: admin.id, ...by } } } : {}),
        ...(past.texts ? { publication: { create: { ...past.texts, textStatus: 'READY' } } } : {}),
        report: {
          create: {
            status: 'APPROVED',
            round: 1,
            submittedAt: now,
            approvedAt: now,
            approvedById: admin.id,
            wasteSentTo: past.wasteSentTo,
            highlights: past.highlights,
            photoUrls,
            ...by,
          },
        },
      },
    });
    // The key is unique, so two servers starting together still add it once.
    await tx.appSetting.create({ data: { key: past.setting, value: { projectId: p.id } } });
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
    clubId: club?.id,
    clubName: club?.name,
  }).catch((err) => logger.error(`Past project audit entry failed: ${err instanceof Error ? err.message : String(err)}`));
  if (!past.texts) prepareAfterApproval(project.id, now);
  return project.id;
}

/** Adds every one that isn't there yet. One that fails doesn't stop the others. */
export async function addPastProjects(): Promise<void> {
  for (const past of [REBLOOM, SCENT_OF_SIGIRIYA]) {
    await addPastProject(past).catch((err) => logger.error(`Past project "${past.title}" not added: ${err instanceof Error ? err.message : String(err)}`));
  }
}
