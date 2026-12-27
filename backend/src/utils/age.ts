// Ages are counted by the calendar day in Sri Lanka.
const SL_OFFSET = 5.5 * 60 * 60 * 1000;
const ADULT_AGE = 18;

function ageOn(birthday: Date, now: Date) {
  const today = new Date(now.getTime() + SL_OFFSET);
  const age = today.getUTCFullYear() - birthday.getUTCFullYear();
  const before = today.getUTCMonth() < birthday.getUTCMonth() || (today.getUTCMonth() === birthday.getUTCMonth() && today.getUTCDate() < birthday.getUTCDate());
  return before ? age - 1 : age;
}

/** False when there is no birthday: callers decide what an unknown age means. */
export function isUnder18(birthday: Date | null | undefined, now: Date) {
  return !!birthday && ageOn(birthday, now) < ADULT_AGE;
}
