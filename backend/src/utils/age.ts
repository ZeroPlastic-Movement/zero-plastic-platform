// Ages are counted by the calendar day in Sri Lanka.
const SL_OFFSET = 5.5 * 60 * 60 * 1000;
const ADULT_AGE = 18;
const MINIMUM_AGE = 13;
const SCHOOL_MAX_AGE = 18;

function ageOn(birthday: Date, now: Date) {
  const today = new Date(now.getTime() + SL_OFFSET);
  const age = today.getUTCFullYear() - birthday.getUTCFullYear();
  const before = today.getUTCMonth() < birthday.getUTCMonth() || (today.getUTCMonth() === birthday.getUTCMonth() && today.getUTCDate() < birthday.getUTCDate());
  return before ? age - 1 : age;
}

/** The app is for people aged 13 and over, as in both stores' age rating. */
export function isTooYoung(birthday: Date, now: Date) {
  return ageOn(birthday, now) < MINIMUM_AGE;
}

/** School clubs are for students up to age 18: closed from the 19th birthday. An unknown age is let in. */
export function isTooOldForSchool(birthday: Date | null | undefined, now: Date) {
  return !!birthday && ageOn(birthday, now) > SCHOOL_MAX_AGE;
}

/** False when there is no birthday: callers decide what an unknown age means. */
export function isUnder18(birthday: Date | null | undefined, now: Date) {
  return !!birthday && ageOn(birthday, now) < ADULT_AGE;
}

/** Born after this day: under 18. The same rule as isUnder18, for database filters. */
export function adultSince(now: Date) {
  const today = new Date(now.getTime() + SL_OFFSET);
  return new Date(Date.UTC(today.getUTCFullYear() - ADULT_AGE, today.getUTCMonth(), today.getUTCDate()));
}

/** The profile photo other Volunteers see in lists. Photos of under-18s stay with them and their leaders. */
export function photoForOthers(profile: { imageUrl: string | null; birthday: Date | null } | null | undefined, now: Date) {
  return !profile || isUnder18(profile.birthday, now) ? null : profile.imageUrl;
}
