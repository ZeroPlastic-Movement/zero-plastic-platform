import { createHmac } from 'crypto';
import { env } from '../../config/env';
import { EmailRefused, sendBulkEmail } from '../../config/bulkMailer';

const email = { id: '11111111-1111-4111-8111-111111111111', to: 'amaya@example.org', subject: 'Hi', text: 'Hi', html: '<p>Hi</p>', unsubscribeUrl: 'https://api.example.org/u/1' };

describe('sendBulkEmail', () => {
  const answer = (status: number, body = '') => jest.spyOn(global, 'fetch').mockResolvedValue(new Response(body, { status }));
  beforeEach(() => {
    env.bulkEmail.connectionString = 'endpoint=https://zp.communication.azure.com/;accesskey=c2VjcmV0';
    env.bulkEmail.from = 'hello@news.example.org';
  });
  afterEach(() => jest.restoreAllMocks());

  it('signs the request and asks only once', async () => {
    const fetched = answer(202, '{}');
    await sendBulkEmail(email);
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as [URL, RequestInit];
    const h = init.headers as Record<string, string>;
    expect(url.href).toBe('https://zp.communication.azure.com/emails:send?api-version=2023-03-31');
    expect(h['Operation-Id']).toBe(email.id);
    const sign = createHmac('sha256', 'secret').update(`POST\n/emails:send?api-version=2023-03-31\n${h['x-ms-date']};zp.communication.azure.com;${h['x-ms-content-sha256']}`).digest('base64');
    expect(h.Authorization.endsWith(`&Signature=${sign}`)).toBe(true);
    expect(JSON.parse(init.body as string).headers['List-Unsubscribe']).toBe('<https://api.example.org/u/1>');
  });

  it('knows a refusal from an unclear answer', async () => {
    answer(429);
    await expect(sendBulkEmail(email)).rejects.toMatchObject({ tooMany: true, badAddress: false });
    answer(400, '{"error":{"message":"Invalid recipient"}}');
    await expect(sendBulkEmail(email)).rejects.toMatchObject({ tooMany: false, badAddress: true });
    answer(401);
    await expect(sendBulkEmail(email)).rejects.toBeInstanceOf(EmailRefused);
    answer(503);
    await expect(sendBulkEmail(email)).rejects.not.toBeInstanceOf(EmailRefused);
  });
});
