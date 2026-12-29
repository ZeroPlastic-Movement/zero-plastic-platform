import app from './app';
import { env, missingRequiredEnv } from './config/env';
import { checkApns } from './config/apns';
import { prisma } from './config/prisma';
import { logger } from './utils/logger';
import { setUpClubPresidentAccess } from './services/clubPresidentAccess';
import { addPastProjects } from './services/pastProjects';
import { startReminderJob } from './services/reminderService';
import { giveMissingNumbers } from './services/volunteerNumberService';
import { logVerifiedCounts } from './services/volunteerVerificationService';

const missing = missingRequiredEnv();
if (missing.length > 0) {
  logger.error(`Missing required environment variables: ${missing.join(', ')}`);
  if (env.nodeEnv === 'production') {
    process.exit(1);
  }
}

const server = app.listen(Number(env.port), () => {
  logger.info(`ZeroPlastic API listening on port ${env.port}`);
  // Event reminders (3 days, 1 day, 2 hours before; feedback after). Set REMINDERS_OFF=1 to stop them.
  if (!process.env.REMINDERS_OFF) startReminderJob();
  // Says in the log whether Apple accepts the push key. Sends nothing to any phone.
  void checkApns();
  logVerifiedCounts().catch(() => undefined);
  giveMissingNumbers().catch((err) => logger.error(`Volunteer numbers failed: ${err instanceof Error ? err.message : String(err)}`));
  // One-time: the university clubs' own email addresses get President access. Finished clubs are skipped.
  if (env.nodeEnv === 'production') {
    setUpClubPresidentAccess().catch((err) => logger.error(`Club access setup failed: ${err instanceof Error ? err.message : String(err)}`));
    // One-time: projects held before the portal, ready to publish.
    void addPastProjects();
  }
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
