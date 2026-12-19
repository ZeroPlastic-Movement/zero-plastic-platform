import app from './app';
import { env, missingRequiredEnv } from './config/env';
import { prisma } from './config/prisma';
import { logger } from './utils/logger';

const missing = missingRequiredEnv();
if (missing.length > 0) {
  logger.error(`Missing required environment variables: ${missing.join(', ')}`);
  if (env.nodeEnv === 'production') {
    process.exit(1);
  }
}

const server = app.listen(Number(env.port), () => {
  logger.info(`ZeroPlastic API listening on port ${env.port}`);
});

// Every container host (Azure, Cloud Run, ECS, Docker) stops containers with
// SIGTERM. Finish in-flight requests and close the DB pool before exiting.
function shutdown(signal: string): void {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
