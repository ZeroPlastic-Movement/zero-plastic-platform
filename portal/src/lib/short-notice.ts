// Same rule as the API (backend/src/services/shortNotice.ts), to warn before a project is sent.
export const MIN_DAYS_BEFORE = 7;
export const SHORT_NOTICE_MARKS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
const COLOMBO_MS = 5.5 * 60 * 60 * 1000;
const colomboDay = (ms: number) => Math.floor((ms + COLOMBO_MS) / DAY_MS);

/** Would sending (or moving) the project to this date cost it marks? */
export function losesMarks(
  startAt: Date | null,
  inTimeStartAt: string | null | undefined,
  superAdmin: boolean,
): boolean {
  if (!startAt || superAdmin) return false;
  if (colomboDay(startAt.getTime()) - colomboDay(Date.now()) >= MIN_DAYS_BEFORE)
    return false;
  return !inTimeStartAt || startAt < new Date(inTimeStartAt);
}

export const LATE_TEXT = `This project is less than ${MIN_DAYS_BEFORE} days away. It will lose ${SHORT_NOTICE_MARKS} marks from its project rating (the Project Excellence score out of 100).`;
