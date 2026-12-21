import { FounderMessageKind, FounderMessageStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { NotFoundError } from '../utils/errors';
import { notifyPortalUsers } from './notificationService';
import { privateDownloadUrl } from './storageService';

// Complaints and suggestions sent straight to the founder. Only super admins can read them:
// these functions are only reached through routes guarded by requireSuperAdmin, and the
// alert sent on a new message names no one and says nothing of what was written.

interface Attachment {
  key: string;
  name: string;
}

export async function send(userId: string, input: { kind: FounderMessageKind; subject: string; body: string; attachments: Attachment[] }) {
  const msg = await prisma.founderMessage.create({
    data: {
      userId,
      kind: input.kind,
      subject: input.subject.trim(),
      body: input.body.trim(),
      attachments: input.attachments as unknown as Prisma.InputJsonValue,
    },
  });
  const admins = await prisma.portalUser.findMany({ where: { isSuperAdmin: true, status: 'ACTIVE' }, select: { id: true } });
  await notifyPortalUsers(
    admins.map((a) => a.id),
    'FOUNDER_MESSAGE',
    {
      title: input.kind === 'COMPLAINT' ? 'New complaint for the Founder' : 'New suggestion for the Founder',
      body: 'A Volunteer wrote to you. Open the Founder inbox to read it.',
      link: `/founder-inbox/?id=${msg.id}`,
    },
  );
  return mine(msg);
}

/** What the Volunteer sees of their own messages: never the founder's private note. */
function mine(m: { id: string; kind: string; subject: string; body: string; attachments: Prisma.JsonValue; status: FounderMessageStatus; createdAt: Date; readAt: Date | null; closedAt: Date | null }) {
  return {
    id: m.id,
    kind: m.kind,
    subject: m.subject,
    body: m.body,
    attachments: ((m.attachments as unknown as Attachment[]) ?? []).map((a) => ({ name: a.name })),
    status: m.status,
    createdAt: m.createdAt,
    readAt: m.readAt,
    closedAt: m.closedAt,
  };
}

export async function listMine(userId: string) {
  const rows = await prisma.founderMessage.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
  return rows.map(mine);
}

// ---------- founder (super admin) ----------

const sender = {
  select: {
    id: true,
    email: true,
    phone: true,
    profile: { select: { name: true } },
    memberships: {
      where: { status: 'ACTIVE' as const },
      select: { club: { select: { id: true, name: true, district: { select: { name: true } } } } },
      take: 1,
    },
  },
};

type Row = Prisma.FounderMessageGetPayload<{ include: { user: typeof sender } }>;

function forFounder(m: Row) {
  const club = m.user.memberships[0]?.club;
  return {
    id: m.id,
    kind: m.kind,
    subject: m.subject,
    body: m.body,
    attachments: ((m.attachments as unknown as Attachment[]) ?? []).map((a, index) => ({ index, name: a.name })),
    status: m.status,
    founderNote: m.founderNote,
    createdAt: m.createdAt,
    readAt: m.readAt,
    closedAt: m.closedAt,
    volunteer: {
      id: m.user.id,
      name: m.user.profile?.name ?? null,
      email: m.user.email,
      phone: m.user.phone,
      chapter: club ? { id: club.id, name: club.name, district: club.district.name } : null,
    },
  };
}

export async function inbox(filters: { status?: FounderMessageStatus; kind?: FounderMessageKind }) {
  const rows = await prisma.founderMessage.findMany({
    where: { ...(filters.status ? { status: filters.status } : {}), ...(filters.kind ? { kind: filters.kind } : {}) },
    orderBy: { createdAt: 'desc' },
    include: { user: sender },
  });
  const counts = await prisma.founderMessage.groupBy({ by: ['status'], _count: true });
  return {
    items: rows.map(forFounder),
    newCount: counts.find((c) => c.status === 'NEW')?._count ?? 0,
  };
}

/** Opening a new message marks it read. */
export async function open(id: string) {
  const m = await prisma.founderMessage.findUnique({ where: { id }, include: { user: sender } });
  if (!m) throw new NotFoundError('Message not found.');
  if (m.status === 'NEW') {
    return forFounder(await prisma.founderMessage.update({ where: { id }, data: { status: 'READ', readAt: new Date() }, include: { user: sender } }));
  }
  return forFounder(m);
}

export async function update(id: string, input: { status?: 'READ' | 'CLOSED'; founderNote?: string }) {
  const m = await prisma.founderMessage.findUnique({ where: { id } });
  if (!m) throw new NotFoundError('Message not found.');
  const updated = await prisma.founderMessage.update({
    where: { id },
    data: {
      founderNote: input.founderNote === undefined ? undefined : input.founderNote.trim() || null,
      ...(input.status
        ? { status: input.status, closedAt: input.status === 'CLOSED' ? new Date() : null, readAt: m.readAt ?? new Date() }
        : {}),
    },
    include: { user: sender },
  });
  return forFounder(updated);
}

export async function attachmentUrl(id: string, index: number) {
  const m = await prisma.founderMessage.findUnique({ where: { id } });
  const a = m ? ((m.attachments as unknown as Attachment[]) ?? [])[index] : undefined;
  if (!a) throw new NotFoundError('Attachment not found.');
  return { url: await privateDownloadUrl(a.key, a.name) };
}
