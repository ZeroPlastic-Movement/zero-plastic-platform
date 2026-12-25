import { prisma } from '../config/prisma';
import { detailInclude, toVolunteerDto } from './projectService';

const DAY_MS = 24 * 60 * 60 * 1000;
export const PAST_DAYS = 7;
export const NEXT_DAYS = 14;

/**
 * Public projects map (no login): approved projects that happened in the last 7 days or start in
 * the next 14. Only what a visitor needs: what, when, where, who runs it and who to call.
 * Volunteer lists, RSVPs, plastic amounts, emails and meeting links are never included.
 */
export async function publicProjects(now = new Date(), sharedId?: string) {
  const window = { gte: new Date(now.getTime() - PAST_DAYS * DAY_MS), lte: new Date(now.getTime() + NEXT_DAYS * DAY_MS) };
  const rows = await prisma.project.findMany({
    where: {
      deletedAt: null,
      status: { in: ['APPROVED', 'CANCELLED'] },
      // A shared project link (portal "Share link") also shows that project when it is further away.
      ...(sharedId ? { OR: [{ startAt: window }, { id: sharedId }] } : { startAt: window }),
    },
    include: detailInclude,
    orderBy: { startAt: 'asc' },
  });
  const projects = rows.map((p) => {
    const v = toVolunteerDto(p, null, now);
    return {
      id: v.id,
      status: v.status,
      title: v.title,
      coverUrl: v.coverUrl,
      description: v.description,
      format: v.format,
      sdgGoals: v.sdgGoals,
      causes: v.causes,
      startAt: v.startAt,
      endAt: v.endAt,
      durationMinutes: v.durationMinutes,
      locationName: v.locationName,
      latitude: v.latitude,
      longitude: v.longitude,
      sites: v.sites.map(({ name, latitude, longitude }) => ({ name, latitude, longitude })),
      isNational: v.isNational,
      organiser: v.organiser,
      club: v.club ? { name: v.club.name } : null,
      district: v.district ? { name: v.district.name } : null,
      districts: v.districts.map((d) => ({ name: d.name })),
      familyFriendly: v.familyFriendly,
      transportProvided: v.transportProvided,
      partners: v.partners.map(({ name, logoUrl }) => ({ name, logoUrl })),
      // The organizing committee is the project's public contact list; the first role is the project head.
      committee: v.committee.map(({ title, name, photoUrl, contactPhone }) => ({ title, name, photoUrl, contactPhone })),
      cancelNote: v.status === 'CANCELLED' ? v.cancelNote : null,
    };
  });
  return {
    from: new Date(now.getTime() - PAST_DAYS * DAY_MS),
    to: new Date(now.getTime() + NEXT_DAYS * DAY_MS),
    projects,
    // Store links for "install the app to join and earn points"; null = the portal uses its built-in store links.
    appLinks: { ios: process.env.APP_STORE_URL || null, android: process.env.PLAY_STORE_URL || null },
  };
}
