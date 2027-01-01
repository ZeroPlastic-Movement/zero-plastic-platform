import { Project } from '@prisma/client';
import { PortalAccess } from './portalAccess';

// Projects should be sent at least 7 days before the event. Later is allowed, for any future date, but
// the project then loses marks from its Project Excellence score (out of 100). Dates the super admin
// picks never cost marks. The portal warns with the same rule (portal/src/lib/short-notice.ts).

export const MIN_DAYS_BEFORE_EVENT = 7;
/** Taken off the score out of 100. Each project keeps the number it was sent with. */
export const SHORT_NOTICE_MARKS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
const COLOMBO_MS = 5.5 * 60 * 60 * 1000;
const colomboDay = (d: Date) => Math.floor((d.getTime() + COLOMBO_MS) / DAY_MS);

/** Whole calendar days (Sri Lanka) from now to the event. */
export function daysOfNotice(startAt: Date, now: Date): number {
  return colomboDay(startAt) - colomboDay(now);
}

type Noticed = Pick<Project, 'inTimeStartAt' | 'shortNoticeMarks'>;

/**
 * Notice columns for a project that goes out with this date. In time: 7 days or more from today, or not
 * earlier than a date that was itself in time (sent again after a rejection, or postponed).
 */
export function noticeFor(access: Pick<PortalAccess, 'superAdmin'>, project: Noticed, startAt: Date, now: Date, sending: boolean): Noticed {
  const inTime = daysOfNotice(startAt, now) >= MIN_DAYS_BEFORE_EVENT || (!!project.inTimeStartAt && startAt >= project.inTimeStartAt);
  if (inTime) return { inTimeStartAt: startAt, shortNoticeMarks: 0 };
  // The super admin's own date costs nothing, but moving a late project a little doesn't forgive it.
  if (access.superAdmin) {
    const marks = sending ? 0 : project.shortNoticeMarks;
    return { inTimeStartAt: marks ? null : startAt, shortNoticeMarks: marks };
  }
  return { inTimeStartAt: null, shortNoticeMarks: SHORT_NOTICE_MARKS };
}
