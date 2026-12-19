process.env.STORAGE_PUBLIC_URL = 'https://media.example.org';
process.env.STORAGE_ACCESS_KEY_ID = 'test-key';
process.env.STORAGE_SECRET_ACCESS_KEY = 'test-secret';
process.env.STORAGE_MAX_UPLOAD_MB = '1';


import request from 'supertest';
import { S3Client } from '@aws-sdk/client-s3';
import app from '../../app';
import * as storage from '../../services/storageService';
import { signPortalAccessToken } from '../../utils/jwt';

describe('portal uploads through the API', () => {
  const sent: Array<{ Key?: string; ContentType?: string; Body?: unknown }> = [];
  const auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: '00000000-0000-4000-8000-000000000001', superAdmin: false })}` };

  beforeEach(() => {
    sent.length = 0;
    storage.setClient({ send: async (cmd: { input: (typeof sent)[number] }) => sent.push(cmd.input) } as unknown as S3Client);
  });
  afterAll(() => storage.setClient(null));

  it('stores an image and returns its public URL', async () => {
    const res = await request(app)
      .post('/portal/media/upload?folder=project-photos')
      .set(auth)
      .set('Content-Type', 'image/png')
      .send(Buffer.from([137, 80, 78, 71, 1, 2, 3]));
    expect(res.status).toBe(201);
    expect(res.body.key).toMatch(/^project-photos\/[0-9a-f-]{36}\.png$/);
    expect(res.body.publicUrl).toBe(`https://media.example.org/${res.body.key}`);
    expect(sent[0]).toEqual(expect.objectContaining({ Key: res.body.key, ContentType: 'image/png' }));
  });

  it('refuses a wrong folder, a wrong type, no sign-in, and files over the limit', async () => {
    const png = Buffer.from([1, 2, 3]);
    expect((await request(app).post('/portal/media/upload?folder=profile-photos').set(auth).set('Content-Type', 'image/png').send(png)).status).toBe(400);
    expect((await request(app).post('/portal/media/upload?folder=project-photos').set(auth).set('Content-Type', 'application/pdf').send(png)).status).toBe(400);
    expect((await request(app).post('/portal/media/upload?folder=project-photos').set('Content-Type', 'image/png').send(png)).status).toBe(401);
    const big = Buffer.alloc(1024 * 1024 + 10);
    expect((await request(app).post('/portal/media/upload?folder=project-photos').set(auth).set('Content-Type', 'image/png').send(big)).status).toBe(413);
    expect(sent).toHaveLength(0);
  });
});
