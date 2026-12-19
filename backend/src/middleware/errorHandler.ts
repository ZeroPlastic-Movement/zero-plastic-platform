import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import { env } from '../config/env';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    logger.warn(`${err.code} on ${req.method} ${req.path}: ${err.message}`);
    res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
    return;
  }

  // Body parser errors (too large, broken JSON) are the caller's mistake, not a server fault.
  const parserError = err as { type?: string; status?: number };
  if (parserError?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The file or request is too large' } });
    return;
  }
  if (parserError?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'The request body is not valid JSON' } });
    return;
  }

  const message = err instanceof Error ? err.message : 'Unknown error';
  logger.error(`Unhandled error on ${req.method} ${req.path}: ${message}`, {
    stack: err instanceof Error ? err.stack : undefined,
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.nodeEnv === 'development' ? message : 'Something went wrong',
    },
  });
}
