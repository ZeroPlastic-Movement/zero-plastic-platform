import { ProjectFormat } from '@prisma/client';
import { prisma } from '../config/prisma';
import { CAUSES, SKILLS, sameTag } from '../utils/discover';
import { listForVolunteer } from './projectService';
import { distanceMeters } from './participationService';

// Discover: upcoming projects from every chapter, with the filters the app offers.

const SL_OFFSET = 330 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export interface DiscoverQuery {
  lat?: number;
  lng?: number;
  radiusKm?: number;
  weekend?: boolean;
  districtId?: string;
  clubId?: string;
  cause?: string;
  skill?: string;
  matchMySkills?: boolean;
  format?: ProjectFormat;
  duration?: 'SHORT' | 'HALF_DAY' | 'FULL_DAY';
  hasSpots?: boolean;
  familyFriendly?: boolean;
  transport?: boolean;
  q?: string;
}

/** This coming weekend in Sri Lanka: Saturday 00:00 to Monday 00:00 (today counts if it is the weekend). */
export function weekendRange(now = new Date()) {
  const local = new Date(now.getTime() + SL_OFFSET);
  const day = local.getUTCDay(); // 0 Sunday … 6 Saturday
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const saturday = day === 0 ? midnight - DAY : day === 6 ? midnight : midnight + (6 - day) * DAY;
  return { from: new Date(saturday - SL_OFFSET), to: new Date(saturday + 2 * DAY - SL_OFFSET) };
}

const DURATIONS = { SHORT: [0, 120], HALF_DAY: [121, 240], FULL_DAY: [241, 24 * 60] } as const;

export async function discover(userId: string, query: DiscoverQuery, now = new Date()) {
  const weekend = query.weekend ? weekendRange(now) : null;
  const items = await listForVolunteer(
    userId,
    { when: 'UPCOMING', where: 'ALL', format: query.format, q: query.q, ...(weekend ? { from: weekend.from, to: weekend.to } : {}) },
    now,
  );
  const mySkills = query.matchMySkills
    ? ((await prisma.profile.findUnique({ where: { userId }, select: { skills: true } }))?.skills ?? [])
    : [];

  const out = items
    .filter((p) => p.status !== 'CANCELLED' && p.status !== 'SUSPENDED')
    .map((p) => {
      const distanceKm =
        query.lat !== undefined && query.lng !== undefined && p.latitude !== null && p.longitude !== null
          ? Math.round((distanceMeters(query.lat, query.lng, p.latitude, p.longitude) / 1000) * 10) / 10
          : null;
      const spotsLeft = p.maxVolunteers ? Math.max(0, p.maxVolunteers - p.goingCount) : null;
      return { ...p, distanceKm, spotsLeft };
    })
    .filter((p) => {
      if (query.lat !== undefined && (p.distanceKm === null || p.distanceKm > (query.radiusKm ?? 25))) return false;
      if (query.districtId) {
        const inDistrict = p.district?.id === query.districtId || p.districts.some((d: { id: string }) => d.id === query.districtId);
        if (!inDistrict) return false;
      }
      if (query.clubId && p.club?.id !== query.clubId) return false;
      if (query.cause && !p.causes.some((c: string) => sameTag(c, query.cause!))) return false;
      if (query.skill && !p.skillsNeeded.some((s: string) => sameTag(s, query.skill!))) return false;
      if (query.matchMySkills && !p.skillsNeeded.some((s: string) => mySkills.some((m) => sameTag(m, s)))) return false;
      if (query.duration) {
        const [min, max] = DURATIONS[query.duration];
        if (!p.durationMinutes || p.durationMinutes < min || p.durationMinutes > max) return false;
      }
      if (query.hasSpots && p.spotsLeft === 0) return false;
      if (query.familyFriendly && !p.familyFriendly) return false;
      if (query.transport && !p.transportProvided) return false;
      return true;
    });
  if (query.lat !== undefined) out.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  return { items: out, weekend };
}

/** Lists for the app's pickers (skills, interests, causes) and the Discover filters. */
export function options() {
  return {
    skills: SKILLS,
    causes: CAUSES,
    durations: [
      { value: 'SHORT', label: 'Up to 2 hours' },
      { value: 'HALF_DAY', label: '2 to 4 hours' },
      { value: 'FULL_DAY', label: 'More than 4 hours' },
    ],
  };
}
