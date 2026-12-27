import type { ClubState, ClubType, Me } from './types';

export const CLUB_TYPE: Record<ClubType, { label: string; icon: 'map' | 'edit-3' | 'book-open' }> = {
  DISTRICT: { label: 'District club', icon: 'map' },
  SCHOOL: { label: 'School club', icon: 'edit-3' },
  UNIVERSITY: { label: 'University club', icon: 'book-open' },
};

/** Taking part without a club: independent, or a school student whose school has no club yet. */
export const withoutClub = (club: ClubState | null) => club?.state === 'INDEPENDENT' || club?.state === 'SCHOOL_REQUESTED';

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
