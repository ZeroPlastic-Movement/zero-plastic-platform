import type { ClubState, ClubType, Me, VolunteerType } from './types';

export const CLUB_TYPE: Record<ClubType, { label: string; icon: 'map' | 'edit-3' | 'book-open' }> = {
  DISTRICT: { label: 'District club', icon: 'map' },
  SCHOOL: { label: 'School club', icon: 'edit-3' },
  UNIVERSITY: { label: 'University club', icon: 'book-open' },
};

/** School clubs are for students up to age 18: closed from the 19th birthday, as on the server. */
export function tooOldForSchool(birthday: string | null | undefined): boolean {
  if (!birthday) return false;
  const [y, m, d] = birthday.slice(0, 10).split('-').map(Number);
  return new Date(y + 19, m - 1, d) <= new Date();
}

/** The first club screen at sign-up: students go straight to their schools or universities, everyone else picks the kind of club. */
export function firstClubStep(type: VolunteerType | null | undefined) {
  if (type === 'SCHOOL_STUDENT') return { pathname: '/onboarding/clubs', params: { type: 'SCHOOL', first: '1' } } as const;
  if (type === 'UNIVERSITY_STUDENT') return { pathname: '/onboarding/clubs', params: { type: 'UNIVERSITY', first: '1' } } as const;
  return '/onboarding/type' as const;
}

/** Taking part without a club: independent, or a school student whose school has no club yet. */
export const withoutClub = (club: ClubState | null) => club?.state === 'INDEPENDENT' || club?.state === 'SCHOOL_REQUESTED';

/** Who checks gem claims, letters and old records: the club's leaders, or the head office for those without a club. */
export const checkers = (club: ClubState | null) => (withoutClub(club) ? 'our team' : 'your club’s leaders');

/** The line under the Volunteer's name. */
export function clubLine(club: ClubState | null): string {
  if (club?.current) return club.current.clubName;
  if (club?.state === 'INDEPENDENT') return 'Independent Volunteer';
  return club?.schoolRequest?.name ?? '';
}

/** Professionals and independent Volunteers can follow one university. Students have their own club. */
export function canFollowUniversity(me: Me | null, club: ClubState | null): boolean {
  const type = me?.profile?.volunteerType;
  const student = type === 'UNIVERSITY_STUDENT' || type === 'SCHOOL_STUDENT';
  return club?.current?.clubType !== 'UNIVERSITY' && (!student || club?.state === 'INDEPENDENT');
}
