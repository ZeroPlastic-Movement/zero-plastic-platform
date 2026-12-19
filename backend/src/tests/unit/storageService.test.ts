process.env.STORAGE_PUBLIC_URL = 'https://media.example.org/';
process.env.STORAGE_ACCESS_KEY_ID = 'test-key';
process.env.STORAGE_SECRET_ACCESS_KEY = 'test-secret';
process.env.STORAGE_ENDPOINT = 'https://account.r2.cloudflarestorage.com';
process.env.STORAGE_MAX_UPLOAD_MB = '5';

import * as storage from '../../services/storageService';
import { BadRequestError } from '../../utils/errors';

describe('storageService', () => {
  afterEach(() => storage.setClient(null));

  it('creates a presigned upload URL for a profile photo', async () => {
    const ticket = await storage.createUploadUrl({
      folder: 'profile-photos',
      contentType: 'image/jpeg',
      sizeBytes: 250_000,
    });
    expect(ticket.key).toMatch(/^profile-photos\/[0-9a-f-]{36}\.jpg$/);
    expect(ticket.publicUrl).toBe(`https://media.example.org/${ticket.key}`);
    expect(ticket.uploadUrl).toContain('X-Amz-Signature=');
    expect(ticket.uploadUrl).toContain(ticket.key);
    expect(ticket.expiresInSeconds).toBe(600);
  });

  it('allows PDF flyers but not PDF profile photos', async () => {
    const flyer = await storage.createUploadUrl({
      folder: 'project-flyers',
      contentType: 'application/pdf',
      sizeBytes: 1_000_000,
    });
    expect(flyer.key).toMatch(/\.pdf$/);

    await expect(
      storage.createUploadUrl({ folder: 'profile-photos', contentType: 'application/pdf', sizeBytes: 1000 }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('rejects files over the size limit', async () => {
    await expect(
      storage.createUploadUrl({ folder: 'project-photos', contentType: 'image/png', sizeBytes: 6 * 1024 * 1024 }),
    ).rejects.toThrow(/too large/);
  });

  it('rejects invalid sizes and unknown folders', async () => {
    await expect(
      storage.createUploadUrl({ folder: 'project-photos', contentType: 'image/png', sizeBytes: 0 }),
    ).rejects.toBeInstanceOf(BadRequestError);
    await expect(
      storage.createUploadUrl({ folder: 'other' as storage.MediaFolder, contentType: 'image/png', sizeBytes: 10 }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('deletes an object through the S3 client', async () => {
    const send = jest.fn().mockResolvedValue({});
    storage.setClient({ send } as unknown as import('@aws-sdk/client-s3').S3Client);
    await storage.deleteObject('project-photos/abc.jpg');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'zeroplastic-media', Key: 'project-photos/abc.jpg' });
  });
});

describe('missingRequiredEnv', () => {
  it('lists the variables a host must provide', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { missingRequiredEnv } = require('../../config/env');
    expect(missingRequiredEnv({})).toEqual(
      expect.arrayContaining(['DATABASE_URL', 'JWT_ACCESS_SECRET', 'STORAGE_PUBLIC_URL']),
    );
    expect(
      missingRequiredEnv({
        DATABASE_URL: 'x', JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x', STORAGE_ENDPOINT: 'x',
        STORAGE_ACCESS_KEY_ID: 'x', STORAGE_SECRET_ACCESS_KEY: 'x', STORAGE_PUBLIC_URL: 'x',
        SMTP_HOST: 'x', EMAIL_FROM: 'x', PORTAL_URL: 'x',
      }),
    ).toEqual([]);
  });
});
