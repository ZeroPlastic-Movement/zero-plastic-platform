import { prisma } from '../../config/prisma';

/** Database tests only run when TEST_DATABASE_URL points at a throwaway database. */
export const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

export async function resetDatabase(): Promise<void> {
  const tables = [
    'auth_identities',
    'email_codes',
    'refresh_tokens',
    'profiles',
    'users',
    'founder_messages',
    'gem_awards',
    'portal_registrations',
    'portal_signup_links',
    'portal_password_tokens',
    'portal_refresh_tokens',
    'portal_roles',
    'portal_users',
    'club_memberships',
    'clubs',
    'project_events',
    'project_reviews',
    'project_documents',
    'project_partners',
    'projects',
    'districts',
  ];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`);
}
