import { Request } from 'express';
import morgan from 'morgan';
import { env } from '../config/env';

// Feed searches are other people's names. They are used to answer the request and never kept, not even in the log.
morgan.token('url', (req) => {
  const url = (req as Request).originalUrl || req.url || '';
  // Delivery reports carry their key in the address, and unsubscribe links belong to one person.
  if (url.startsWith('/public/email-events')) return '/public/email-events';
  if (url.startsWith('/public/unsubscribe')) return '/public/unsubscribe';
  return url.startsWith('/users/me/feed/search') ? '/users/me/feed/search' : url;
});

export const requestLogger = morgan(env.nodeEnv === 'development' ? 'dev' : 'combined');
