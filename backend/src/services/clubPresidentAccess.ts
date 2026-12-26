import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { record } from './auditService';
import { SET_PASSWORD_TTL_HOURS, sendPasswordLink } from './portalAuthService';

// One-time setup (founder, 26 Dec 2026): each active university club has its own email address.
// It becomes the club's contact email and a portal account with President access to that one club,
// handed from President to President. Runs when the API starts; what happened to each club is kept
// in app_settings, so a finished club is never touched again (later changes in the portal stay).

const SETTING = 'CLUB_PRESIDENT_ACCESS_20261226';

export interface ClubEmail {
  university: string;
  email: string;
}

export const CLUB_EMAILS: ClubEmail[] = [
  { university: 'Sabaragamuwa University of Sri Lanka', email: 'sabara@zeroplastic.lk' },
  { university: 'University of Peradeniya', email: 'pera@zeroplastic.lk' },
  { university: 'Institute of Technology, University of Moratuwa (ITUM)', email: 'ndt@zeroplastic.lk' },
  { university: 'University of Vavuniya', email: 'vavuniya@zeroplastic.lk' },
  { university: 'The Open University of Sri Lanka', email: 'ousl@zeroplastic.lk' },
  { university: 'National Institute of Social Development', email: 'nisd@zeroplastic.lk' },
  { university: 'Ocean University of Sri Lanka', email: 'ocean@zeroplastic.lk' },
  { university: 'University of Kelaniya', email: 'uok@zeroplastic.lk' },
  { university: 'Wayamba University of Sri Lanka', email: 'wayamba@zeroplastic.lk' },
  { university: 'CINEC Campus', email: 'cinec@zeroplastic.lk' },
  { university: 'Sri Lanka International Buddhist Academy', email: 'siba@zeroplastic.lk' },
  { university: 'National Institute of Business Management', email: 'nibm@zeroplastic.lk' },
  { university: 'University of Ruhuna', email: 'uor@zeroplastic.lk' },
  { university: 'University of Colombo', email: 'uoc@zeroplastic.lk' },
  { university: 'Edith Cowan University Sri Lanka (ECU)', email: 'ecu@zeroplastic.lk' },
  { university: 'Rajarata University of Sri Lanka', email: 'rajarata@zeroplastic.lk' },
  { university: 'Uva Wellassa University', email: 'uwa@zeroplastic.lk' },
];

export interface ClubAccessResult {
  /** SENT: account made and email accepted. EMAIL_FAILED: account made, email tried again at the next start.
   *  EMAIL_IN_USE: a portal account already has this email, left as it is. NO_CLUB: not exactly one club found. */
  status: 'SENT' | 'EMAIL_FAILED' | 'EMAIL_IN_USE' | 'NO_CLUB';
  portalUserId?: string;
  /** Contact email the club had before, when it was a different one. */
  previousContact?: string;
  /** Other people who already have the President's access to this club. They keep it. */
  otherPresidents?: number;
}
type Results = Record<string, ClubAccessResult>;

async function loadResults(): Promise<Results> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTING } });
  return (row?.value as unknown as Results | undefined) ?? {};
}

async function saveResults(tx: Prisma.TransactionClient, results: Results) {
  const value = results as unknown as Prisma.InputJsonValue;
  await tx.appSetting.upsert({ where: { key: SETTING }, create: { key: SETTING, value }, update: { value } });
}

async function setUpClub({ university, email }: ClubEmail, results: Results): Promise<ClubAccessResult> {
  const clubs = await prisma.club.findMany({ where: { type: 'UNIVERSITY', university, deletedAt: null, status: 'ACTIVE' } });
  if (clubs.length !== 1) return { status: 'NO_CLUB' };
  const club = clubs[0];
  const previousContact = club.contactEmail && club.contactEmail !== email ? { previousContact: club.contactEmail } : {};
  const otherPresidents = await prisma.portalRole.count({
    where: { scope: 'CLUB', scopeId: club.id, isClubAdmin: true, portalUser: { status: 'ACTIVE', email: { not: email } } },
  });
  const existing = await prisma.portalUser.findUnique({ where: { email } });

  // The account, the contact email and the note that it was done are saved together or not at all.
  const result = await prisma.$transaction(async (tx) => {
    await tx.club.update({ where: { id: club.id }, data: { contactEmail: email } });
    let r: ClubAccessResult;
    if (existing) {
      r = { status: 'EMAIL_IN_USE', portalUserId: existing.id, ...previousContact, otherPresidents };
    } else {
      const user = await tx.portalUser.create({
        data: {
          email,
          name: club.name,
          roles: { create: [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }] },
        },
      });
      r = { status: 'EMAIL_FAILED', portalUserId: user.id, ...previousContact, otherPresidents };
    }
    await saveResults(tx, { ...results, [email]: r });
    return r;
  });
  try {
    await record({
      actor: { type: 'SYSTEM', name: 'Club President access setup' },
      action: 'SYSTEM club-president-access',
      label: existing ? 'Set the club’s contact email' : 'Created the club’s President account and set its contact email',
      method: 'SYSTEM',
      url: '',
      statusCode: 200,
      targetType: 'club',
      targetId: club.id,
      targetLabel: club.name,
      clubId: club.id,
      clubName: club.name,
      changes: { contactEmail: { from: club.contactEmail, to: email } },
      details: existing ? undefined : { portalUserId: result.portalUserId, role: 'President' },
    });
  } catch (err) {
    logger.error(`Club access audit entry failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  return result;
}

async function invite(portalUserId: string): Promise<ClubAccessResult['status']> {
  const user = await prisma.portalUser.findUnique({ where: { id: portalUserId } });
  // Removed, disabled or already signed up since the last try: nothing to send.
  if (!user || user.status !== 'ACTIVE' || user.passwordHash) return 'SENT';
  try {
    await sendPasswordLink(user, 'SET_PASSWORD', {
      subject: `President access for ${user.name}: set your password`,
      body: (link) =>
        `Hello,\n\nThis email address now has President access to ${user.name} on the Zero Plastic portal. ` +
        `The club's President uses it to manage the club's projects, Volunteers and reports.\n\n` +
        `1. Set your password (this link works for ${SET_PASSWORD_TTL_HOURS} hours):\n${link}\n\n` +
        `2. Then sign in at ${env.portal.url} with this email address and your new password.\n\n` +
        `If the link has expired, open ${env.portal.url}/forgot-password/ and enter this email address to get a new one.\n\n` +
        `This account belongs to the club. Only the current President should use it. When a new President takes over, ` +
        `they should set a new password.\n\nThe Zero Plastic Movement\n`,
    });
    return 'SENT';
  } catch (err) {
    logger.error(`Club access email failed: ${err instanceof Error ? err.message : String(err)}`);
    return 'EMAIL_FAILED';
  }
}

export async function setUpClubPresidentAccess(list: ClubEmail[] = CLUB_EMAILS): Promise<Results> {
  let results = await loadResults();
  for (const item of list) {
    const before = results[item.email];
    if (before && before.status !== 'EMAIL_FAILED' && before.status !== 'NO_CLUB') continue;
    try {
      let r = before?.portalUserId ? before : await setUpClub(item, results);
      if (r.status === 'EMAIL_FAILED') r = { ...r, status: await invite(r.portalUserId!) };
      results = { ...results, [item.email]: r };
      await saveResults(prisma, results);
    } catch (err) {
      logger.error(`Club access for ${item.university} failed: ${err instanceof Error ? err.message : String(err)}`);
      results = await loadResults();
    }
  }
  for (const { university, email } of list) {
    const r = results[email];
    logger.info(
      `Club access: ${university}: ${r?.status ?? 'NOT_DONE'}` +
        `${r?.previousContact ? ', replaced an earlier contact email' : ''}${r?.otherPresidents ? `, ${r.otherPresidents} other President account(s) kept` : ''}`,
    );
  }
  return results;
}
