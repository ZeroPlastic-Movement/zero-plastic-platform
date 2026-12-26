import { Prisma, PublishBrand, PublishChannel } from '@prisma/client';
import sharp from 'sharp';
import { env } from '../config/env';
import { MakeFailed, MakeUnclear, askMake, makeReady } from '../config/make';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyPortalUsers } from './notificationService';
import { attendanceCounts, attendanceRows } from './participationService';
import { ClubSide, PortalAccess, projectSideWhere } from './portalAccess';
import { organiserName, scopeInclude } from './projectAccess';
import { uploadDirect } from './storageService';

// Publishing finished projects to Facebook, LinkedIn, Instagram and the website (founder, 26 Dec 2026).
// Once a report is approved, Make writes a caption and a blog post, a Social Media Manager checks
// them, and nothing is posted until they press Publish. Rules: docs/DECISIONS.md.

export const BRANDS = ['ZEROPLASTIC', 'IMPACT_CENTER'] as const;
export const CHANNELS = ['FACEBOOK', 'LINKEDIN', 'INSTAGRAM', 'WEBSITE'] as const;
const CHANNEL_NAME: Record<PublishChannel, string> = { FACEBOOK: 'Facebook', LINKEDIN: 'LinkedIn', INSTAGRAM: 'Instagram', WEBSITE: 'the website' };
/** The longest caption each network takes. */
const CAPTION_MAX: Partial<Record<PublishChannel, number>> = { LINKEDIN: 3000, INSTAGRAM: 2200 };
export const MAX_PUBLISH_PHOTOS = 10;
const SITE: Record<PublishBrand, string> = { ZEROPLASTIC: 'https://www.zeroplastic.lk', IMPACT_CENTER: 'https://impactcenter.zeroplastic.lk' };

/** Past this, an answer from Make isn't coming any more (the server may have restarted while waiting). */
const STALE_MS = 5 * 60 * 1000;
const COPY_FOLDER = 'publish-photos';

function requirePublisher(access: PortalAccess) {
  if (!access.publisher) throw new ForbiddenError('Only a Social Media Manager can publish projects.');
}

/** Finished projects with an approved report. Suspended, cancelled and deleted ones are left out. */
const PUBLISHABLE = { deletedAt: null, status: 'APPROVED', report: { is: { status: 'APPROVED' } } } satisfies Prisma.ProjectWhereInput;

const isDemo = (title: string | null) => (title ?? '').startsWith('Demo:');

// ---------- which pages are connected in Make ----------

let connected: { at: number; pages: Set<string> } | null = null;

/** For tests. */
export function forgetConnected() {
  connected = null;
}

/**
 * The scenario itself answers which pages it can post to ("ZEROPLASTIC:FACEBOOK,..."), so connecting
 * one more page in Make needs no change here. Kept for 10 minutes.
 */
async function connectedPages(): Promise<Set<string> | null> {
  if (!makeReady()) return null;
  if (connected && Date.now() - connected.at < 10 * 60 * 1000) return connected.pages;
  try {
    const answer = await askMake({ action: 'pages' }, 20_000);
    connected = { at: Date.now(), pages: new Set(answer.split(',').map((s) => s.trim())) };
    return connected.pages;
  } catch (err) {
    logger.warn(`Publishing: Make didn't list its pages (${(err as Error).message})`);
    return connected?.pages ?? null;
  }
}

// ---------- reading ----------

/** Requests whose answer never came: a text can simply be written again, a post has to be checked by a person. */
async function closeStale(now: Date) {
  const before = new Date(now.getTime() - STALE_MS);
  await prisma.publicationPost.updateMany({
    where: { status: 'POSTING', createdAt: { lt: before } },
    data: { status: 'UNSURE', error: 'Make took too long to answer.', finishedAt: now },
  });
  await prisma.projectPublication.updateMany({ where: { textStatus: 'WRITING', textStartedAt: { lt: before } }, data: { textStatus: 'FAILED' } });
}

type PostRow = { id: string; brand: PublishBrand; channel: PublishChannel; status: string; link: string | null; error: string | null; createdAt: Date; finishedAt: Date | null };

/** The newest try for each page. */
function latest(posts: PostRow[]) {
  const seen = new Map<string, PostRow>();
  for (const p of [...posts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) seen.set(`${p.brand}:${p.channel}`, p);
  return [...seen.values()];
}

export type PublishTab = 'READY' | 'PUBLISHED' | 'NOT_PUBLISHING';

/** Published once something is online and nothing is left to sort out. */
function tabOf(notPublishing: boolean, posts: PostRow[]): PublishTab {
  const now = latest(posts);
  if (now.some((p) => p.status === 'FAILED' || p.status === 'UNSURE')) return 'READY';
  if (now.length) return 'PUBLISHED';
  return notPublishing ? 'NOT_PUBLISHING' : 'READY';
}

function postView(p: PostRow) {
  return { id: p.id, brand: p.brand, channel: p.channel, status: p.status, link: p.link, error: p.error, at: p.finishedAt ?? p.createdAt };
}

export async function listPublishing(
  access: PortalAccess,
  query: { tab: PublishTab; clubs?: ClubSide; q?: string; page: number; pageSize: number },
  now = new Date(),
) {
  requirePublisher(access);
  await closeStale(now);
  const projects = await prisma.project.findMany({
    where: { ...PUBLISHABLE, AND: [projectSideWhere(query.clubs)], ...(query.q ? { title: { contains: query.q, mode: 'insensitive' as const } } : {}) },
    select: {
      id: true, title: true, startAt: true, coverUrl: true,
      club: { select: { id: true, name: true } },
      report: { select: { approvedAt: true, photoUrls: true } },
      publication: { select: { brand: true, textStatus: true, notPublishing: true, photoUrls: true } },
      publishedPosts: true,
    },
    orderBy: [{ report: { approvedAt: 'desc' } }, { id: 'asc' }],
  });
  const rows = projects.map((p) => ({ p, tab: tabOf(p.publication?.notPublishing ?? false, p.publishedPosts) }));
  const counts = { READY: 0, PUBLISHED: 0, NOT_PUBLISHING: 0 };
  for (const r of rows) counts[r.tab] += 1;
  const mine = rows.filter((r) => r.tab === query.tab);
  return {
    connected: makeReady(),
    counts,
    total: mine.length,
    page: query.page,
    pageSize: query.pageSize,
    items: mine.slice((query.page - 1) * query.pageSize, query.page * query.pageSize).map(({ p }) => ({
      projectId: p.id,
      title: p.title,
      organiser: organiserName(p),
      startAt: p.startAt,
      approvedAt: p.report?.approvedAt ?? null,
      photoUrl: p.publication?.photoUrls[0] ?? p.coverUrl ?? p.report?.photoUrls[0] ?? null,
      brand: p.publication?.brand ?? 'ZEROPLASTIC',
      textStatus: p.publication?.textStatus ?? null,
      posts: latest(p.publishedPosts).map(postView),
    })),
  };
}

async function load(access: PortalAccess, projectId: string) {
  requirePublisher(access);
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...PUBLISHABLE },
    include: { ...scopeInclude, partners: true, report: true, publication: true, publishedPosts: { orderBy: { createdAt: 'desc' } } },
  });
  if (!project || !project.report) throw new NotFoundError('We couldn’t find a finished project with an approved report.');
  return { ...project, report: project.report };
}
type Loaded = Awaited<ReturnType<typeof load>>;

/** Only our own storage: links typed into old records are never opened or sent on. */
const isOurs = (url: string) => !!env.storage.publicUrl && url.startsWith(`${env.storage.publicUrl}/`);

/** The project's own photos to pick from. The report's come first: they show what happened. */
function photoChoices(p: Loaded): string[] {
  return [...new Set([...p.report.photoUrls, ...(p.coverUrl ? [p.coverUrl] : [])])].filter(isOurs);
}

function chosenPhotos(p: Loaded): string[] {
  return p.publication?.photoUrls.length ? p.publication.photoUrls : photoChoices(p).slice(0, MAX_PUBLISH_PHOTOS);
}

export async function getPublishing(access: PortalAccess, projectId: string, now = new Date()) {
  requirePublisher(access);
  await closeStale(now);
  const p = await load(access, projectId);
  const pages = await connectedPages();
  const pub = p.publication;
  const photos = chosenPhotos(p);
  return {
    project: { id: p.id, title: p.title, organiser: organiserName(p), startAt: p.startAt, locationName: p.locationName, highlights: p.report.highlights, demo: isDemo(p.title) },
    brand: pub?.brand ?? 'ZEROPLASTIC',
    caption: pub?.caption ?? '',
    blogTitle: pub?.blogTitle ?? '',
    blogPost: pub?.blogPost ?? '',
    textStatus: pub?.textStatus ?? null,
    notPublishing: pub?.notPublishing ?? false,
    photoUrls: photos,
    photoChoices: [...new Set([...photoChoices(p), ...photos])],
    updatedAt: pub?.updatedAt ?? null,
    connected: makeReady(),
    /** Null: Make didn't answer, so we can't tell which pages are connected. */
    pages: pages ? BRANDS.flatMap((brand) => CHANNELS.filter((c) => pages.has(`${brand}:${c}`)).map((channel) => ({ brand, channel }))) : null,
    posts: latest(p.publishedPosts).map(postView),
  };
}

// ---------- editing ----------

export interface PublishingInput {
  brand: PublishBrand;
  caption: string;
  blogTitle: string;
  blogPost: string;
  photoUrls: string[];
}

export async function savePublishing(access: PortalAccess, projectId: string, input: PublishingInput, now = new Date()) {
  const p = await load(access, projectId);
  const allowed = new Set([...photoChoices(p), ...chosenPhotos(p)]);
  if (input.photoUrls.some((u) => !allowed.has(u) && !(isOurs(u) && u.startsWith(`${env.storage.publicUrl}/${COPY_FOLDER}/`)))) {
    throw new BadRequestError('Pick photos from this project, or upload them here.');
  }
  const data = {
    brand: input.brand,
    caption: input.caption.trim() || null,
    blogTitle: input.blogTitle.trim() || null,
    blogPost: input.blogPost.trim() || null,
    photoUrls: [...new Set(input.photoUrls)],
    updatedById: access.portalUserId,
  };
  await prisma.projectPublication.upsert({ where: { projectId }, create: { projectId }, update: {} });
  // Not while Make is writing: its texts would replace what was just typed.
  const saved = await prisma.projectPublication.updateMany({ where: { projectId, OR: [{ textStatus: null }, { textStatus: { not: 'WRITING' } }] }, data });
  if (!saved.count) throw new ConflictError('The texts are being written now. Wait a moment, then make your changes.');
  return getPublishing(access, projectId, now);
}

export async function setNotPublishing(access: PortalAccess, projectId: string, notPublishing: boolean, now = new Date()) {
  await load(access, projectId);
  await prisma.projectPublication.upsert({
    where: { projectId },
    create: { projectId, notPublishing, updatedById: access.portalUserId },
    update: { notPublishing, updatedById: access.portalUserId },
  });
  return getPublishing(access, projectId, now);
}

// ---------- the texts ----------

const colombo = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' });

/** What Make's prompts get to work with. Never the problems, the spending, or any Volunteer's name. */
async function projectFacts(projectId: string, now: Date) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, include: { ...scopeInclude, partners: true, report: true } });
  const counts = attendanceCounts(await attendanceRows(p, now));
  const came = counts.attended + counts.leftEarly;
  const r = p.report;
  const lines = [
    `Organised by: ${organiserName(p)}`,
    p.startAt ? `Date: ${colombo(p.startAt)}` : null,
    p.format === 'ONLINE' ? 'Place: online' : p.locationName ? `Place: ${p.locationName}` : null,
    p.description ? `About the project: ${p.description}` : null,
    r?.highlights ? `What happened: ${r.highlights}` : null,
    came ? `Volunteers who took part: ${came}` : null,
    r?.plasticKg && Number(r.plasticKg) > 0 ? `Waste collected: ${Number(r.plasticKg)} kg` : null,
    r?.bags ? `Bags filled: ${r.bags}` : null,
    r?.wasteSentTo ? `Waste sent to: ${r.wasteSentTo}` : null,
    r?.peopleReached ? `People reached: ${r.peopleReached}` : null,
  ];
  return {
    name: p.title ?? 'Untitled project',
    summary: lines.filter(Boolean).join('\n'),
    partners: p.partners.filter((x) => x.status === 'APPROVED').map((x) => x.name).join(', ') || 'None',
  };
}

/** Plain text only: no quotation marks around it and no markdown signs. */
function tidy(text: string): string {
  return text.replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^["“](.+)["”]$/s, '$1').trim();
}

/** Marks the texts as being written. False: that was already going on. */
async function startWriting(projectId: string, now: Date, onlyIfEmpty: boolean): Promise<boolean> {
  await prisma.projectPublication.upsert({ where: { projectId }, create: { projectId }, update: {} });
  const { count } = await prisma.projectPublication.updateMany({
    where: {
      projectId,
      OR: [{ textStatus: null }, { textStatus: { not: 'WRITING' } }],
      ...(onlyIfEmpty ? { caption: null, blogTitle: null, blogPost: null } : {}),
    },
    data: { textStatus: 'WRITING', textStartedAt: now },
  });
  return count > 0;
}

/** Asks for the three texts and keeps them. On any failure the earlier texts stay as they were. */
async function writeTexts(projectId: string, startedAt: Date): Promise<boolean> {
  const mine = { projectId, textStatus: 'WRITING' as const, textStartedAt: startedAt };
  try {
    const facts = await projectFacts(projectId, startedAt);
    const [caption, blogTitle, blogPost] = (
      await Promise.all(['write-caption', 'write-title', 'write-article'].map((action) => askMake({ action, ...facts })))
    ).map(tidy);
    if (!caption || !blogTitle || !blogPost) throw new MakeUnclear('One of the texts came back empty.');
    await prisma.projectPublication.updateMany({ where: mine, data: { caption, blogTitle: blogTitle.replace(/\s+/g, ' ').slice(0, 200), blogPost, textStatus: 'READY' } });
    return true;
  } catch (err) {
    logger.error(`Publishing: texts for project ${projectId} not written: ${(err as Error).message}`);
    await prisma.projectPublication.updateMany({ where: mine, data: { textStatus: 'FAILED' } }).catch(() => undefined);
    return false;
  }
}

/** Work that goes on after the answer went out. Kept so tests can wait for it. */
const running = new Set<Promise<unknown>>();
function inBackground(work: Promise<unknown>) {
  const p = work.catch((err) => logger.error(`Publishing: ${err instanceof Error ? err.message : String(err)}`)).finally(() => running.delete(p));
  running.add(p);
}
export async function publishingIdle(): Promise<void> {
  while (running.size) await Promise.all(running);
}

export async function writeAgain(access: PortalAccess, projectId: string, now = new Date()) {
  await load(access, projectId);
  if (!makeReady()) throw new BadRequestError('Publishing isn’t connected to Make yet.');
  if (await startWriting(projectId, now, false)) inBackground(writeTexts(projectId, now));
  return getPublishing(access, projectId, now);
}

/** A report was approved: get the texts ready, then tell the people who publish. */
export function prepareAfterApproval(projectId: string, now = new Date()): void {
  inBackground(
    (async () => {
      if (!makeReady()) return;
      const project = await prisma.project.findUnique({ where: { id: projectId }, include: { club: { select: { name: true } } } });
      if (!project || isDemo(project.title)) return;
      if (!(await startWriting(projectId, now, true))) return;
      const written = await writeTexts(projectId, now);
      const managers = await prisma.portalRole.findMany({ where: { scope: 'SOCIAL_MEDIA' }, select: { portalUserId: true } });
      await notifyPortalUsers(managers.map((m) => m.portalUserId), 'PUBLISH_READY', {
        title: 'A project is ready to publish',
        body: `${project.title ?? 'A project'} by ${organiserName(project)} has an approved report.${written ? ' The caption and blog post are written for you to check.' : ''}`,
        link: `/publish/project/?id=${projectId}`,
      });
    })(),
  );
}

// ---------- posting ----------

async function readPhoto(url: string): Promise<Buffer> {
  if (!isOurs(url)) throw new MakeFailed('One of the photos isn’t in our storage.');
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
    if (!res.ok) throw new Error(String(res.status));
    return Buffer.from(await res.arrayBuffer());
  } catch {
    throw new MakeFailed('One of the photos couldn’t be opened. Take it out or choose another.');
  }
}

/**
 * Copies for posting: JPEG, turned the right way up, without the place and phone details hidden in
 * photos. Instagram gets the portrait shape its feed shows in full, the others keep the photo's own.
 */
async function photoCopies(urls: string[], portrait: boolean): Promise<string[]> {
  const out: string[] = [];
  for (const url of urls) {
    const raw = await readPhoto(url);
    let jpeg: Buffer;
    try {
      const img = sharp(raw).rotate().flatten({ background: '#ffffff' });
      jpeg = await (portrait
        ? img.resize({ width: 1080, height: 1350, fit: 'cover' })
        : img.resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      )
        .jpeg({ quality: 85 })
        .toBuffer();
    } catch {
      throw new MakeFailed('One of the photos is damaged. Take it out or choose another.');
    }
    out.push((await uploadDirect(COPY_FOLDER, 'image/jpeg', jpeg)).publicUrl);
  }
  return out;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The blog post as web page text: paragraphs, then the photos after the main one. */
export function articleHtml(text: string, title: string, morePhotos: string[]): string {
  const paragraphs = text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  return [
    ...paragraphs.map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br>')}</p>`),
    ...morePhotos.map((url) => `<figure class="wp-block-image size-large"><img src="${escapeHtml(url)}" alt="${escapeHtml(title)}" loading="lazy"></figure>`),
  ].join('\n');
}

/** LinkedIn reads these signs as its own markup, and cuts the text at them unless they are escaped. */
export function linkedInText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>*_~]/g, (c) => `\\${c}`);
}

/** The public address of a post, from what Make sends back. Null: posted, but no usable link. */
function linkFrom(channel: PublishChannel, brand: PublishBrand, answer: string): string | null {
  const a = answer.trim();
  if (channel === 'FACEBOOK') return /^[\w-]+$/.test(a) ? `https://www.facebook.com/${a}` : null;
  if (channel === 'LINKEDIN') return /^urn:li:\w+:\d+$/.test(a) ? `https://www.linkedin.com/feed/update/${a}/` : null;
  if (channel === 'INSTAGRAM') return /^https:\/\/www\.instagram\.com\/\S+$/.test(a) ? a : null;
  return /^[a-z0-9%-]+$/i.test(a) ? `${SITE[brand]}/${a}/` : null;
}

interface PostJob {
  id: string;
  brand: PublishBrand;
  channel: PublishChannel;
  title: string | null;
  text: string;
  photoUrls: string[];
}

async function post(job: PostJob): Promise<void> {
  const finish = (data: Prisma.PublicationPostUpdateManyMutationInput) =>
    // A late answer still counts, unless a person already said how it ended.
    prisma.publicationPost.updateMany({ where: { id: job.id, status: { in: ['POSTING', 'UNSURE'] } }, data: { ...data, finishedAt: new Date() } });
  let sent = false;
  try {
    const wanted = job.channel === 'LINKEDIN' ? job.photoUrls.slice(0, 1) : job.photoUrls;
    const photos = await photoCopies(wanted, job.channel === 'INSTAGRAM');
    const payload = {
      action: `post-${job.channel.toLowerCase()}`,
      brand: job.brand,
      text: job.channel === 'WEBSITE' ? articleHtml(job.text, job.title ?? '', photos.slice(1)) : job.channel === 'LINKEDIN' ? linkedInText(job.text) : job.text,
      title: job.title ?? '',
      photo: photos[0],
      photoCount: photos.length,
      // Each network's module in Make names the address of a photo its own way.
      photos: photos.map((url) => ({ type: 'url', url })),
      files: photos.map((url) => ({ media_type: 'IMAGE', image_url: url })),
    };
    sent = true;
    const answer = await askMake(payload);
    await finish({ status: 'POSTED', link: linkFrom(job.channel, job.brand, answer), error: null });
    logger.info(`Publishing: ${job.brand} ${job.channel} posted (${job.id})`);
  } catch (err) {
    const known = err instanceof MakeFailed || err instanceof MakeUnclear;
    const certain = !sent || err instanceof MakeFailed;
    logger.error(`Publishing: ${job.brand} ${job.channel} ${certain ? 'failed' : 'unclear'} (${job.id}): ${(err as Error).message}`);
    await finish({ status: certain ? 'FAILED' : 'UNSURE', error: known ? (err as Error).message : 'Something went wrong on our side.' });
  }
}

export async function publish(access: PortalAccess, projectId: string, input: { channels: PublishChannel[] }, now = new Date()) {
  await closeStale(now);
  const p = await load(access, projectId);
  const pub = p.publication;
  if (isDemo(p.title)) throw new BadRequestError('This is a demo project, so it can’t be published.');
  if (!makeReady()) throw new BadRequestError('Publishing isn’t connected to Make yet.');
  if (pub?.textStatus === 'WRITING') throw new ConflictError('The texts are being written now. Wait a moment, then check them.');
  if (!pub) throw new BadRequestError('Write the caption and blog post first.');
  const channels = CHANNELS.filter((c) => input.channels.includes(c));
  const social = channels.filter((c) => c !== 'WEBSITE');
  if (social.length && !pub.caption) throw new BadRequestError('Write the caption first.');
  if (channels.includes('WEBSITE') && (!pub.blogTitle || !pub.blogPost)) throw new BadRequestError('Write the blog title and blog post first.');
  const photos = chosenPhotos(p);
  if (!photos.length) throw new BadRequestError('Choose at least one photo.');
  for (const c of social) {
    const max = CAPTION_MAX[c];
    if (max && pub.caption!.length > max) throw new BadRequestError(`The caption is too long for ${CHANNEL_NAME[c]}. It can have up to ${max.toLocaleString('en-US')} characters.`);
  }
  const pages = await connectedPages();
  if (!pages) throw new ConflictError('Make didn’t answer. Check that the scenario is switched on, then try again.');
  const missing = channels.find((c) => !pages.has(`${pub.brand}:${c}`));
  if (missing) throw new BadRequestError(`${pub.brand === 'IMPACT_CENTER' ? 'Impact Center' : 'ZeroPlastic'} isn’t connected to ${CHANNEL_NAME[missing]} in Make yet.`);

  let rows: PostJob[];
  try {
    rows = await prisma.$transaction(
      channels.map((channel) =>
        prisma.publicationPost.create({
          data: {
            projectId,
            brand: pub.brand,
            channel,
            title: channel === 'WEBSITE' ? pub.blogTitle : null,
            text: channel === 'WEBSITE' ? pub.blogPost! : pub.caption!,
            photoUrls: photos,
            createdById: access.portalUserId,
          },
        }),
      ),
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('This project was already posted to one of these pages. Reload the page to see where.');
    }
    throw err;
  }
  for (const row of rows) inBackground(post(row));
  return getPublishing(access, projectId, now);
}

/** A person looked at the page after an unclear answer: it is online, or it isn't and can be tried again. */
export async function checkPost(access: PortalAccess, postId: string, online: boolean, now = new Date()) {
  requirePublisher(access);
  const row = await prisma.publicationPost.findUnique({ where: { id: postId } });
  if (!row) throw new NotFoundError('We couldn’t find this post.');
  const { count } = await prisma.publicationPost.updateMany({
    where: { id: postId, status: 'UNSURE' },
    data: { status: online ? 'POSTED' : 'FAILED', error: online ? null : 'Checked: it isn’t online.', finishedAt: now },
  });
  if (!count) throw new ConflictError('This was already sorted out. Reload the page.');
  return getPublishing(access, row.projectId, now);
}
