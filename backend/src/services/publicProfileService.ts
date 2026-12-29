import { formatVolunteerNumber } from './volunteerNumberService';
import { isAppleHiddenEmail } from '../utils/hiddenEmail';
import { isVerified } from '../utils/verified';
import { randomInt } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { NotFoundError } from '../utils/errors';
import { gemTotals } from './gemService';
import { historyItems, levelFor, sinceDate } from './pointsService';
import { isUnder18 } from '../utils/age';
import { positionsForUser } from './positionService';

// Shareable public profile. Every Volunteer gets a link (/v/<code>) they can forward on WhatsApp
// or post on social media. Anyone with the link sees who the Volunteer is, their club, positions,
// organizing roles, the projects they took part in and their volunteer points.
// Never shown: mobile number, birthday, plastic amounts, Pending points or anything private.
// The code is random (not the user id), so profiles can't be listed by guessing.

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 10;

function newCode() {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

export function isPublicCode(code: string) {
  return new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(code);
}

/** The Volunteer's public code, made the first time it is asked for. */
export async function publicCodeFor(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { publicCode: true } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  if (user.publicCode) return user.publicCode;
  for (let i = 0; i < 5; i++) {
    try {
      const updated = await prisma.user.update({ where: { id: userId }, data: { publicCode: newCode() }, select: { publicCode: true } });
      return updated.publicCode!;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }
  throw new Error('Could not make a profile link');
}

/** Link people open: the API page (it gives WhatsApp and Facebook a preview, then opens the portal page). */
export function shareUrl(code: string) {
  return `${env.publicApiUrl}/v/${code}`;
}

/** The portal page that shows the profile. */
export function pageUrl(code: string) {
  return `${env.portal.url}/volunteer/?id=${code}`;
}

/** "Share my profile" in the app: the link and a WhatsApp-ready message. */
export async function myPublicProfileLink(userId: string) {
  const code = await publicCodeFor(userId);
  const url = shareUrl(code);
  const profile = await prisma.profile.findUnique({ where: { userId }, select: { name: true } });
  const name = profile?.name?.trim();
  return {
    code,
    url,
    shareText: `${name ? `I'm ${name}, a` : "I'm a"} Volunteer with the Zero Plastic Movement. See my volunteering: ${url}`,
  };
}

const TYPE_LABEL: Record<string, string> = {
  SCHOOL_STUDENT: 'School student',
  UNIVERSITY_STUDENT: 'University student',
  PROFESSIONAL: 'Professional',
  CORPORATE: 'Corporate employee',
  OTHER: 'Volunteer',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Everything on the public profile page. 404 for unknown codes and for blocked or deleted accounts. */
export async function publicProfile(code: string) {
  if (!isPublicCode(code)) throw new NotFoundError('We couldn’t find this profile.');
  // A link shared from an account that was joined into another one opens that one.
  let owner = await prisma.user.findUnique({ where: { publicCode: code }, select: { id: true, mergedIntoId: true } });
  while (owner?.mergedIntoId) owner = await prisma.user.findUnique({ where: { id: owner.mergedIntoId }, select: { id: true, mergedIntoId: true } });
  if (!owner) throw new NotFoundError('We couldn’t find this profile.');
  const user = await prisma.user.findUnique({
    where: { id: owner.id },
    select: {
      id: true,
      email: true,
      identities: { select: { email: true } },
      status: true,
      deletedAt: true,
      createdAt: true,
      volunteerSince: true,
      volunteerNumber: true,
      verifiedAt: true,
      profile: { select: { name: true, imageUrl: true, birthday: true, bio: true, volunteerType: true, companyName: true, skills: true, interests: true, interestClub: { select: { name: true, university: true, logoUrl: true, status: true, deletedAt: true } } } },
      memberships: {
        where: { status: { in: ['ACTIVE', 'SUSPENDED'] } },
        orderBy: { joinedAt: 'desc' },
        take: 1,
        select: {
          joinedAt: true,
          verifyStatus: true,
          club: { select: { name: true, type: true, university: true, logoUrl: true, district: { select: { name: true } } } },
        },
      },
      monthAwards: { orderBy: { month: 'desc' }, select: { month: true, district: { select: { name: true } } } },
    },
  });
  if (!user || user.deletedAt || user.status === 'BANNED') throw new NotFoundError('We couldn’t find this profile.');

  const [items, positions, gems] = await Promise.all([historyItems(user.id, new Date()), positionsForUser(user.id), gemTotals([user.id])]);
  // Only points that are added (report approved, or manual points approved). Pending points are not public.
  const added = items.filter((i) => i.status === 'ADDED');
  const points = round2(added.reduce((s, i) => s + i.points, 0));
  const minutes = added.reduce((s, i) => s + i.minutes, 0);
  const projects = added
    .filter((i) => i.kind !== 'BONUS')
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    .map((i) => ({ title: i.title, date: i.date, clubName: i.clubName, hours: round2(i.minutes / 60), points: i.points }));
  const cert = await prisma.certificate.findUnique({ where: { userId: user.id }, select: { issuedAt: true } });
  const { level } = levelFor(points);
  const m = user.memberships[0];
  const interest = user.profile?.interestClub;
  const current = positions.current.filter((p) => p.status === 'ACTIVE');

  return {
    code,
    url: shareUrl(code),
    name: user.profile?.name?.trim() || 'Volunteer',
    photoUrl: user.profile?.imageUrl ?? null,
    verified: isVerified(user),
    // Title under the name: their current position, else what kind of Volunteer they are.
    title: current[0] ? `${current[0].title}, ${current[0].clubName}` : 'Volunteer',
    volunteerType: user.profile?.volunteerType ? TYPE_LABEL[user.profile.volunteerType] : null,
    companyName: user.profile?.volunteerType === 'CORPORATE' ? (user.profile.companyName ?? null) : null,
    bio: user.profile?.bio ?? null,
    skills: user.profile?.skills ?? [],
    interests: user.profile?.interests ?? [],
    // Anyone can open this page, so the email of someone under 18 isn't on it, nor of someone who asked Apple to hide it.
    email: isUnder18(user.profile?.birthday, new Date()) || user.identities.some((i) => isAppleHiddenEmail(i.email)) ? null : user.email,
    volunteerSince: sinceDate(user),
    volunteerNumber: formatVolunteerNumber(user.volunteerNumber),
    club: m
      ? {
          name: m.club.name,
          type: m.club.type,
          university: m.club.university,
          logoUrl: m.club.logoUrl,
          district: m.club.district.name,
          // Volunteers from the old app were in their club long before this app: only "Volunteer since" shows.
          joinedAt: user.volunteerSince ? null : m.joinedAt,
        }
      : null,
    // Interest university of a Volunteer who isn't a student (not a membership).
    interestUniversity:
      interest && !interest.deletedAt && interest.status === 'ACTIVE' ? { name: interest.university ?? interest.name, logoUrl: interest.logoUrl } : null,
    stats: {
      points,
      hours: round2(minutes / 60),
      projects: projects.length,
      gems: gems.get(user.id) ?? 0,
      level: level.name,
      certificate: !!cert,
    },
    positions: [
      ...current.map((p) => ({ title: p.title, clubName: p.clubName, kind: p.kind, term: p.term, current: true })),
      ...positions.history
        .filter((p) => p.status !== 'REMOVED')
        .map((p) => ({ title: p.title, clubName: p.clubName, kind: p.kind, term: p.term, current: false })),
    ],
    projectRoles: positions.projects
      .filter((r) => !r.cancelled)
      .map((r) => ({ title: r.title, projectTitle: r.projectTitle, date: r.date, clubName: r.clubName })),
    projectsTakenPart: projects,
    awards: user.monthAwards.map((a) => ({ title: 'Volunteer of the Month', month: a.month, district: a.district.name })),
  };
}

export type PublicProfile = Awaited<ReturnType<typeof publicProfile>>;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * The shared link. Link previews (WhatsApp, Facebook, LinkedIn) read the title, text and photo
 * from this small page; people are sent straight on to the full profile on the portal.
 */
export async function shareLinkPage(code: string): Promise<string> {
  const p = await publicProfile(code);
  const title = `${p.name} · Zero Plastic Movement Volunteer`;
  const bits = [
    p.club ? p.club.name : null,
    `${p.stats.points.toLocaleString('en-US')} volunteer points`,
    `${p.stats.projects} project${p.stats.projects === 1 ? '' : 's'}`,
  ].filter(Boolean);
  const description = `${p.title}. ${bits.join(' · ')}.`;
  const target = pageUrl(code);
  const image = p.photoUrl ?? `${env.portal.url}/logo-share.png`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="Zero Plastic Movement">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:url" content="${esc(p.url)}">
<meta name="twitter:card" content="summary">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<link rel="canonical" href="${esc(target)}">
</head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p><a href="${esc(target)}">See ${esc(p.name)}'s Volunteer profile</a></p>
</body>
</html>`;
}
