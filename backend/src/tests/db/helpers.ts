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
    'old_app_projects',
    'old_app_volunteers',
    'old_app_invites',
    'email_opt_outs',
    'founder_messages',
    'gem_awards',
    'project_reminders',
    'project_leader_reminders',
    'app_settings',
    'recommendation_letters',
    'month_nominations',
    'month_awards',
    'chapter_month_awards',
    'reward_redemptions',
    'rewards',
    'portal_registrations',
    'portal_signup_links',
    'portal_password_tokens',
    'portal_refresh_tokens',
    'portal_roles',
    'portal_users',
    'student_email_codes',
    'club_memberships',
    'clubs',
    'project_events',
    'project_reviews',
    'project_documents',
    'project_partners',
    'projects',
    'districts',
    'meetings',
  ];
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`);
}

/** The gem table is seeded by a migration (not truncated): put it back to the starting values. */
export const SEED_GEM_TABLE: Array<[string, number]> = [
  ['Welcome bonus', 25],
  ['Complete volunteer profile', 10],
  ['Complete orientation', 25],
  ['Complete a training course', 30],
  ['Organise an approved event', 100],
  ['Conduct an awareness programme', 75],
  ['Submit a verified pollution report', 15],
  ['Recruit a volunteer who completes an event', 25],
  ['Complete a monthly challenge', 50],
  ['Mentor a new volunteer', 50],
  ['Other act of kindness', 5],
];

export async function resetGemTable(): Promise<void> {
  await prisma.gemActivity.deleteMany({ where: { name: { notIn: SEED_GEM_TABLE.map(([n]) => n) } } });
  for (const [name, gems] of SEED_GEM_TABLE) {
    await prisma.gemActivity.updateMany({ where: { name }, data: { gems, compulsory: false, archivedAt: null } });
  }
}

/** Makes a project created through the API one from before 25 Dec 2026. The guard that blocks this in real use is lifted for one statement. */
export async function useEarlierRules(projectId: string): Promise<void> {
  await prisma.$transaction([
    prisma.$executeRaw`ALTER TABLE "projects" DISABLE TRIGGER "projects_marking_policy_guard"`,
    prisma.project.update({ where: { id: projectId }, data: { markingPolicy: 1 } }),
    prisma.$executeRaw`ALTER TABLE "projects" ENABLE TRIGGER "projects_marking_policy_guard"`,
  ]);
}
