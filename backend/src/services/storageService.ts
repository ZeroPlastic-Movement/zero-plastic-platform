import { randomUUID } from 'crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';
import { BadRequestError } from '../utils/errors';

/**
 * Provider-neutral file storage. Talks the S3 API, so the same code works with
 * Cloudflare R2, AWS S3, Google Cloud Storage (interop mode) and MinIO — moving
 * clouds is a config change (STORAGE_* env vars), not a code change.
 *
 * Uploads go straight from the mobile app to the bucket via a short-lived
 * presigned URL, so photos never pass through (or load) the API server.
 */

export type MediaFolder = 'profile-photos' | 'project-photos' | 'project-flyers' | 'report-photos' | 'report-files' | 'gem-photos' | 'partner-logos' | 'founder-inbox' | 'excellence-evidence' | 'excellence-private' | 'publish-photos';

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const ALLOWED_TYPES: Record<string, Record<string, string>> = {
  'profile-photos': IMAGE_TYPES,
  'project-photos': IMAGE_TYPES,
  'project-flyers': { ...IMAGE_TYPES, 'application/pdf': 'pdf' },
  'report-photos': IMAGE_TYPES,
  // Extra photos for social media, and the copies made for posting.
  'publish-photos': IMAGE_TYPES,
  'gem-photos': IMAGE_TYPES,
  'partner-logos': IMAGE_TYPES,
  // Complaints and suggestions to the founder: private, never given a public URL.
  'founder-inbox': {
    ...IMAGE_TYPES,
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  },
  // Budget report: Word, PDF or Excel (chapter leader journey 5).
  'report-files': {
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  },
};

// Excellence report evidence (ZPERS): photos, documents, spreadsheets and short videos. Restricted
// evidence (finance, attendance, personal records) goes to the private folder.
const EVIDENCE_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/csv': 'csv',
  'video/mp4': 'mp4',
};
ALLOWED_TYPES['excellence-evidence'] = EVIDENCE_TYPES;
ALLOWED_TYPES['excellence-private'] = EVIDENCE_TYPES;

const UPLOAD_URL_TTL_SECONDS = 10 * 60;

let client: S3Client | null = null;

export function getClient(): S3Client {
  if (!client) {
    client = new S3Client({
      region: env.storage.region,
      endpoint: env.storage.endpoint || undefined,
      // Path-style addressing is what MinIO needs and R2/S3 both accept.
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.storage.accessKeyId,
        secretAccessKey: env.storage.secretAccessKey,
      },
    });
  }
  return client;
}

/** For tests. */
export function setClient(c: S3Client | null): void {
  client = c;
}

export function publicUrlFor(key: string): string {
  return `${env.storage.publicUrl}/${key}`;
}

export interface UploadRequest {
  folder: MediaFolder;
  contentType: string;
  sizeBytes: number;
}

export interface UploadTicket {
  key: string;
  uploadUrl: string;
  publicUrl: string;
  expiresInSeconds: number;
}

export async function createUploadUrl(req: UploadRequest): Promise<UploadTicket> {
  const allowed = ALLOWED_TYPES[req.folder];
  if (!allowed) {
    throw new BadRequestError(`Unknown upload folder: ${req.folder}.`);
  }
  const ext = allowed[req.contentType];
  if (!ext) {
    throw new BadRequestError(
      `File type ${req.contentType} is not allowed here. Allowed: ${Object.keys(allowed).join(', ')}.`,
    );
  }
  if (!Number.isInteger(req.sizeBytes) || req.sizeBytes <= 0) {
    throw new BadRequestError('sizeBytes must be a positive whole number');
  }
  if (req.sizeBytes > env.storage.maxUploadBytes) {
    throw new BadRequestError(
      `File is too large. Maximum is ${Math.round(env.storage.maxUploadBytes / 1024 / 1024)} MB.`,
    );
  }

  const key = `${req.folder}/${randomUUID()}.${ext}`;
  const command = new PutObjectCommand({
    Bucket: env.storage.bucket,
    Key: key,
    ContentType: req.contentType,
    ContentLength: req.sizeBytes,
  });
  const uploadUrl = await getSignedUrl(getClient(), command, { expiresIn: UPLOAD_URL_TTL_SECONDS });

  // Private folders get no public URL: the file is only fetched through the API.
  const publicUrl = PRIVATE_FOLDERS.has(req.folder) ? '' : publicUrlFor(key);
  return { key, uploadUrl, publicUrl, expiresInSeconds: UPLOAD_URL_TTL_SECONDS };
}

const PRIVATE_FOLDERS = new Set<MediaFolder>(['founder-inbox', 'excellence-private']);

export function isPrivateFolder(folder: MediaFolder): boolean {
  return PRIVATE_FOLDERS.has(folder);
}

/** Short-lived download link for a private file, for the one person allowed to see it. */
export async function privateDownloadUrl(key: string, filename: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: env.storage.bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
  });
  return getSignedUrl(getClient(), command, { expiresIn: 5 * 60 });
}

export async function deleteObject(key: string): Promise<void> {
  await getClient().send(new DeleteObjectCommand({ Bucket: env.storage.bucket, Key: key }));
}

/**
 * Web portal uploads go through the API instead of a presigned URL, so the bucket needs
 * no browser CORS rule for the portal's address. Files are small (cover images, PDFs).
 */
export async function uploadDirect(folder: MediaFolder, contentType: string, body: Buffer): Promise<{ key: string; publicUrl: string }> {
  const allowed = ALLOWED_TYPES[folder];
  if (!allowed) throw new BadRequestError(`Unknown upload folder: ${folder}.`);
  const ext = allowed[contentType];
  if (!ext) {
    throw new BadRequestError(`File type ${contentType} is not allowed here. Allowed: ${Object.keys(allowed).join(', ')}.`);
  }
  if (!body.length) throw new BadRequestError('The file is empty.');
  if (body.length > env.storage.maxUploadBytes) {
    throw new BadRequestError(`File is too large. Maximum is ${Math.round(env.storage.maxUploadBytes / 1024 / 1024)} MB.`);
  }
  const key = `${folder}/${randomUUID()}.${ext}`;
  await getClient().send(
    new PutObjectCommand({ Bucket: env.storage.bucket, Key: key, ContentType: contentType, Body: body, ContentLength: body.length }),
  );
  return { key, publicUrl: publicUrlFor(key) };
}
