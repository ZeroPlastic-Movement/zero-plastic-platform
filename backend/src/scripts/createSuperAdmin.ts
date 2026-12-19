/**
 * Creates the first web portal super admin. Run once on a new server:
 *   node dist/scripts/createSuperAdmin.js you@example.org "Your Name"
 * (or `npm run create-super-admin -- you@example.org "Your Name"` in development)
 * Prints a one-time "set your password" link and also emails it.
 */
import { prisma } from '../config/prisma';
import { createPortalUser } from '../services/portalAdminService';

async function main(): Promise<void> {
  const [email, ...nameParts] = process.argv.slice(2);
  const name = nameParts.join(' ').trim();
  if (!email || !name) {
    console.error('Usage: createSuperAdmin <email> "<full name>"');
    process.exit(1);
  }
  const { user, setPasswordLink } = await createPortalUser(null, { email, name, isSuperAdmin: true });
  console.log(`Super admin created: ${user.email}`);
  console.log(`Set the password here (works for 72 hours):\n${setPasswordLink}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
