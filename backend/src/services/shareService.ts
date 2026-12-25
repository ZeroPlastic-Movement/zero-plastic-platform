import { createHash } from 'crypto';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { BadRequestError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { LEVELS, pointsOverview } from './pointsService';
import { publicCodeFor, shareUrl } from './publicProfileService';
import { drawSharePicture, PictureInput } from './sharePicture';

// Social media sharing (founder, 25 Dec 2026): a pop-up at first sign-in and at each new level with a
// picture to post on LinkedIn, and the same pictures in the profile at any time.
// LinkedIn takes the picture from the phone's share menu but doesn't reliably take the text with it,
// so the app copies the text and the Volunteer pastes it.

/** Change this when the design changes, so phones fetch the pictures again. */
const DESIGN = 1;
const NEW_FOR_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;
const TAGS = '#ZeroPlastic #Volunteering';

interface Card {
  key: 'level' | 'hours' | 'start';
  label: string;
  title: string;
  text: string;
  picture: Omit<PictureInput, 'photo'>;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

async function load(userId: string, now: Date) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      shareLevelSeen: true,
      profile: { select: { name: true, imageUrl: true } },
      memberships: { where: { status: { in: ['ACTIVE', 'SUSPENDED'] } }, orderBy: { joinedAt: 'desc' }, take: 1, select: { status: true, club: { select: { name: true } } } },
    },
  });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  const [p, code] = await Promise.all([pointsOverview(userId, now), publicCodeFor(userId)]);

  const name = user.profile?.name?.trim() || 'Volunteer';
  const club = user.memberships[0]?.club.name ?? null;
  const url = shareUrl(code);
  const ending = (line: string) => `${line} If you’d like to join us, send me a message.\n\nSee my volunteering: ${url}\n\n${TAGS}`;
  // Whole hours, rounded down: a post never claims more than was recorded.
  const hours = Math.floor(p.hours);
  const totals = hours >= 1 && p.projects >= 1 ? `${count(hours, 'hour', 'hours')} across ${count(p.projects, 'project', 'projects')}` : null;
  const stat = totals
    ? { value: hours.toLocaleString('en-US'), lines: [`${hours === 1 ? 'hour' : 'hours'} volunteered`, `across ${count(p.projects, 'project', 'projects')}`] }
    : null;
  const hasLevel = p.level.min > 0;
  const isNew = !hasLevel && p.projects === 0 && now.getTime() - p.volunteerSince.getTime() < NEW_FOR_DAYS * DAY;
  const thanks = 'Thank you to everyone who turned up alongside me.';

  const cards: Card[] = [
    hasLevel
      ? {
          key: 'level',
          label: 'My level',
          title: 'Share my level',
          text: `I’ve reached ${p.level.name} level as a Volunteer with the Zero Plastic Movement${totals ? `: ${totals}` : ''}.\n\n${ending(thanks)}`,
          picture: { look: p.level.key, headline: [p.level.name, 'Volunteer'], stat, name, club },
        }
      : {
          key: 'level',
          label: 'I’m a Volunteer',
          title: 'Share that I volunteer',
          text: isNew
            ? `I’ve joined the Zero Plastic Movement as a Volunteer.\n\n${ending('I’m looking forward to my first project.')}`
            : `I’m a Volunteer with the Zero Plastic Movement${totals ? `: ${totals} so far` : ''}.\n\n${ending('We’re working towards a world without plastic pollution.')}`,
          picture: { look: 'NONE', headline: [isNew ? 'I’m a new' : 'I’m a', 'Volunteer'], stat, name, club },
        },
  ];
  const since = new Date(p.volunteerSince.getTime() + 330 * 60 * 1000).getUTCFullYear(); // Sri Lanka time
  const thisYear = new Date(now.getTime() + 330 * 60 * 1000).getUTCFullYear();
  if (totals) {
    cards.push({
      key: 'hours',
      label: 'My hours',
      title: 'Share my hours',
      text: `I’ve volunteered ${totals} with the Zero Plastic Movement.\n\n${ending(thanks)}`,
      picture: {
        look: 'NONE',
        headline: [count(hours, 'hour', 'hours'), 'volunteered'],
        stat: { lines: [`across ${count(p.projects, 'project', 'projects')}`, ...(since < thisYear ? [`since ${since}`] : [])] },
        name,
        club,
      },
    });
  }
  if (since < thisYear) {
    cards.push({
      key: 'start',
      label: 'My start',
      title: 'Share when I started',
      text: `I’ve been a Volunteer with the Zero Plastic Movement since ${since}${totals ? `: ${totals}` : ''}.\n\n${ending(thanks)}`,
      picture: { look: 'START', headline: ['Volunteer', `since ${since}`], stat, name, club },
    });
  }

  const first = name.split(/\s+/)[0];
  const next = p.nextLevel ? `Your first level, ${p.nextLevel.name}, starts at ${p.nextLevel.min.toLocaleString('en-US')} marks.` : '';
  const due = user.shareLevelSeen === null || p.level.min > user.shareLevelSeen;
  const popup =
    due && user.memberships[0]?.status !== 'SUSPENDED'
      ? hasLevel
        ? { level: p.level.key, title: `You’re a ${p.level.name} Volunteer!`, body: `You’ve passed ${p.level.min.toLocaleString('en-US')} marks. Let people know what you’ve done.` }
        : isNew
          ? { level: p.level.key, title: `Welcome, ${first}!`, body: `Tell people you’ve joined. ${next}` }
          : { level: p.level.key, title: `Thank you, ${first}!`, body: `Let people know you volunteer. ${next}` }
      : null;

  return { cards, popup, photoUrl: user.profile?.imageUrl ?? null, url };
}

export async function myShare(userId: string, now = new Date()) {
  const d = await load(userId, now);
  return {
    popup: d.popup,
    profileUrl: d.url,
    cards: d.cards.map((c) => ({
      key: c.key,
      label: c.label,
      title: c.title,
      text: c.text,
      // Changes when anything on the picture changes, so the app knows when to fetch it again.
      version: createHash('sha256').update(JSON.stringify([DESIGN, c.picture, d.photoUrl])).digest('hex').slice(0, 16),
    })),
  };
}

/** The pop-up was shown. It comes back only for a higher level, also when marks go down and up again. */
export async function markShareSeen(userId: string, levelKey: string) {
  const level = LEVELS.find((l) => l.key === levelKey);
  if (!level) throw new BadRequestError('Unknown level.');
  await prisma.user.updateMany({
    where: { id: userId, OR: [{ shareLevelSeen: null }, { shareLevelSeen: { lt: level.min } }] },
    data: { shareLevelSeen: level.min },
  });
}

/** The Volunteer's photo. Only from our own storage: the server never opens other addresses. */
async function photo(url: string | null): Promise<Buffer | null> {
  const base = env.storage.publicUrl;
  if (!url || !base || !url.startsWith(`${base}/`)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > env.storage.maxUploadBytes * 2) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (err) {
    logger.warn('Share picture: could not load the profile photo', { error: (err as Error).message });
    return null;
  }
}

export async function sharePicture(userId: string, key: string, now = new Date()): Promise<Buffer> {
  const d = await load(userId, now);
  const card = d.cards.find((c) => c.key === key);
  if (!card) throw new NotFoundError('We couldn’t find this picture.');
  return drawSharePicture({ ...card.picture, photo: await photo(d.photoUrl) });
}
