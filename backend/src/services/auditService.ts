import { createHash } from 'crypto';
import { AuditActorType, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { hashToken } from '../utils/jwt';

// Permanent audit log: who did what in the portal, to what, when, and what changed. Every successful
// change made with a portal account is recorded by the auditTrail middleware (see
// middleware/auditTrail.ts), plus portal sign-ins (also failed ones). The Volunteer app is not recorded. Rows are append-only (database triggers) and hash-chained.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------------------------
// Readable names for each action. Key: METHOD + route pattern. Anything missing falls back to the
// pattern itself, so a new route is still recorded before it gets a label here.

export const ACTION_LABELS: Record<string, string> = {
  // Project Excellence Rating System (ZPERS)
  'POST /portal/excellence/frameworks': 'Created a draft evaluation framework version',
  'PATCH /portal/excellence/frameworks/:frameworkId': 'Changed a draft evaluation framework',
  'POST /portal/excellence/frameworks/:frameworkId/activate': 'Activated an evaluation framework version',
  'POST /portal/excellence/frameworks/:frameworkId/retire': 'Retired an evaluation framework version',
  'DELETE /portal/excellence/frameworks/:frameworkId': 'Deleted a draft evaluation framework',
  'PUT /portal/excellence/panel/:portalUserId': 'Changed the evaluation panel',
  'PUT /portal/excellence/projects/:projectId/report': 'Saved an Excellence report',
  'PUT /portal/excellence/projects/:projectId/proposal': 'Saved a project proposal',
  'POST /portal/excellence/projects/:projectId/report/submit': 'Submitted an Excellence report',
  'PUT /portal/excellence/projects/:projectId/impacts': 'Saved the impact table',
  'POST /portal/excellence/projects/:projectId/objectives': 'Added a project objective',
  'PATCH /portal/excellence/objectives/:objectiveId': 'Changed a project objective (or asked to)',
  'DELETE /portal/excellence/objectives/:objectiveId': 'Removed a project objective (or asked to)',
  'POST /portal/excellence/revisions/:revisionId/decide': 'Decided on a change to an approved target',
  'POST /portal/excellence/projects/:projectId/evidence': 'Added evidence',
  'DELETE /portal/excellence/evidence/:evidenceId': 'Removed evidence',
  'POST /portal/excellence/projects/:projectId/follow-ups': 'Added a follow-up commitment',
  'PATCH /portal/excellence/follow-ups/:followUpId': 'Updated a follow-up commitment',
  'DELETE /portal/excellence/follow-ups/:followUpId': 'Removed a follow-up commitment',
  'POST /portal/excellence/follow-ups/:followUpId/verify': 'Verified a follow-up commitment',
  'POST /portal/excellence/projects/:projectId/review/start': 'Started reviewing an Excellence report',
  'POST /portal/excellence/projects/:projectId/clarifications': 'Asked a club for clarification or evidence',
  'POST /portal/excellence/clarifications/:clarificationId/close': 'Closed a clarification request',
  'POST /portal/excellence/projects/:projectId/review/accept': 'Accepted an Excellence report for evaluation',
  'POST /portal/excellence/projects/:projectId/assignments': 'Assigned an evaluator',
  'POST /portal/excellence/assignments/:assignmentId/remove': 'Removed an evaluator',
  'POST /portal/excellence/assignments/:assignmentId/conflict': 'Declared a conflict of interest (or none)',
  'PUT /portal/excellence/assignments/:assignmentId/ratings': 'Saved evaluation ratings (draft)',
  'POST /portal/excellence/assignments/:assignmentId/submit': 'Submitted an evaluation',
  'POST /portal/excellence/moderation/:flagId/resolve': 'Resolved a scoring disagreement (moderation)',
  'POST /portal/excellence/projects/:projectId/meetings': 'Scheduled an evaluation discussion',
  'PATCH /portal/excellence/meetings/:meetingId': 'Recorded an evaluation discussion',
  'POST /portal/excellence/projects/:projectId/verifications': 'Recorded an evidence verification',
  'POST /portal/excellence/projects/:projectId/material-change/ack': 'Reviewed a change to report figures',
  'POST /portal/excellence/projects/:projectId/stage': 'Changed an evaluation stage',
  'POST /portal/excellence/projects/:projectId/approve': 'Approved an evaluation result',
  'POST /portal/excellence/projects/:projectId/publish': 'Published an evaluation result',
  'POST /portal/excellence/projects/:projectId/reopen': 'Reopened an evaluation',
  'POST /portal/excellence/projects/:projectId/compliance': 'Raised a compliance flag',
  'PATCH /portal/excellence/compliance/:flagId': 'Changed a compliance investigation',
  'POST /portal/excellence/awards': 'Created an award',
  'POST /portal/excellence/awards/standard': 'Added the standard awards',
  'PATCH /portal/excellence/awards/:awardId': 'Changed an award',
  'POST /portal/excellence/awards/:awardId/shortlist': 'Generated an award shortlist',
  'POST /portal/excellence/candidates/:candidateId/decide': 'Decided on an award candidate',
  // Portal sign-in and accounts
  'POST /portal/auth/login': 'Signed in to the portal',
  'POST /portal/auth/login#failed': 'Failed portal sign-in',
  'POST /portal/auth/forgot-password': 'Asked for a password reset link',
  'POST /portal/auth/set-password': 'Set a portal password',
  'POST /portal/admin/users': 'Created a portal account',
  'PATCH /portal/admin/users/:id': 'Changed a portal account',
  'PUT /portal/admin/users/:id/roles': 'Changed portal access (roles)',
  'POST /portal/admin/users/:id/resend-link': 'Re-sent a set-password link',
  'POST /portal/admin/demo-data': 'Created demo data',
  'DELETE /portal/admin/demo-data': 'Removed demo data',
  'POST /portal/admin/signup-links': 'Created a leader signup link',
  'POST /portal/admin/signup-links/:linkId/revoke': 'Revoked a leader signup link',
  'POST /portal/admin/registrations/:id/approve': 'Approved a leader registration',
  'POST /portal/admin/registrations/:id/reject': 'Rejected a leader registration',
  'POST /portal/admin/rewards': 'Added a reward',
  'PATCH /portal/admin/rewards/:rewardId': 'Changed a reward',
  'POST /portal/admin/redemptions/:redemptionId/use': 'Marked a reward code as used',
  'POST /portal/admin/redemptions/:redemptionId/cancel': 'Cancelled a reward code',
  'PUT /portal/admin/settings': 'Changed award rules',
  'POST /portal/admin/gem-activities': 'Added a gem table activity',
  'PATCH /portal/admin/gem-activities/:activityId': 'Changed a gem table activity',
  'POST /portal/admin/gem-activities/:activityId/archive': 'Archived a gem table activity',
  'PATCH /portal/admin/founder-inbox/:id': 'Updated a founder inbox message',
  // Districts and chapters
  'POST /portal/districts': 'Created a district',
  'PATCH /portal/districts/:districtId': 'Changed a district',
  'POST /portal/clubs': 'Created a chapter',
  'PATCH /portal/clubs/:clubId': 'Changed a chapter',
  'POST /portal/school-suggestions/:suggestionId/create-club': 'Created a school club from a suggestion',
  'POST /portal/school-suggestions/:suggestionId/use-club': 'Moved students of a suggested school to its club',
  'POST /portal/school-suggestions/:suggestionId/dismiss': 'Dismissed a suggested school',
  'PUT /portal/clubs/performing': 'Marked clubs as active or pending',
  'PUT /portal/clubs/shown-in-app': 'Showed or hid clubs in the app',
  'POST /portal/clubs/:clubId/deactivate': 'Deactivated a chapter',
  'POST /portal/clubs/:clubId/activate': 'Activated a chapter',
  'DELETE /portal/clubs/:clubId': 'Deleted a chapter',
  'POST /portal/clubs/:clubId/leaders': 'Added a chapter leader',
  'POST /portal/admin/clubs/:clubId/leaders': 'Appointed a chapter Coordinator or Advisor',
  'DELETE /portal/admin/clubs/:clubId/leaders/:roleId': 'Removed a chapter Coordinator or Advisor',
  'PATCH /portal/clubs/:clubId/leaders/:roleId': 'Changed a chapter leader',
  'DELETE /portal/clubs/:clubId/leaders/:roleId': 'Removed a chapter leader',
  'PUT /portal/clubs/:clubId/alerts': 'Changed chapter alert settings',
  'PUT /portal/districts/:districtId/alerts': 'Changed district alert settings',
  // Volunteers in a chapter
  'POST /portal/clubs/:clubId/volunteers/:membershipId/approve': 'Approved a Volunteer joining',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/reject': 'Rejected a Volunteer joining',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/verify-student': 'Verified a student profile',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/reject-student-id': 'Did not verify a student ID',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/unverify-student': 'Took back a student verification',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/suspend': 'Suspended a Volunteer',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/activate': 'Re-activated a Volunteer',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/remove': 'Removed a Volunteer from a chapter',
  'PUT /portal/clubs/:clubId/volunteers/:membershipId/feed': 'Changed if a Volunteer shows in the Feed',
  'POST /portal/clubs/:clubId/volunteers/:membershipId/move': 'Moved a Volunteer to another chapter',
  'PUT /portal/volunteers/:userId/feed': 'Changed if a Volunteer shows in the Feed',
  'POST /portal/volunteers/:userId/suspend': 'Suspended an Independent Volunteer',
  'POST /portal/volunteers/:userId/activate': 'Re-activated an Independent Volunteer',
  'POST /portal/volunteers/:userId/independent': 'Made a Volunteer independent',
  'POST /portal/volunteers/:userId/place': 'Placed an Independent Volunteer in a club',
  'POST /portal/volunteers/without-club/messages': 'Sent a message to Independent Volunteers',
  'POST /portal/volunteers/:userId/verify': 'Verified a Volunteer by hand',
  'POST /portal/volunteers/:userId/unverify': 'Took back a verification by hand',
  'POST /portal/volunteers/:userId/blacklist': 'Blacklisted a Volunteer',
  'POST /portal/volunteers/:userId/unblacklist': 'Lifted a blacklist',
  'POST /users/:userId/suspend': 'Suspended a Volunteer account',
  'POST /users/:userId/activate': 'Re-activated a Volunteer account',
  'PATCH /users/:userId/tier': 'Changed a Volunteer tier',
  'DELETE /users/:userId': 'Deleted a Volunteer account',
  // Projects
  'POST /portal/projects': 'Created a project',
  'POST /portal/national-projects': 'Created a national project',
  'PUT /portal/projects/:projectId/districts': 'Changed national project districts',
  'PATCH /portal/projects/:projectId': 'Edited a project',
  'DELETE /portal/projects/:projectId': 'Deleted a project',
  'POST /portal/projects/:projectId/submit': 'Sent a project for review',
  'POST /portal/projects/:projectId/withdraw': 'Withdrew a project from review',
  'POST /portal/projects/:projectId/approve': 'Approved a project',
  'PUT /portal/projects/:projectId/points': 'Set project points',
  'POST /portal/projects/:projectId/reject': 'Rejected a project',
  'POST /portal/projects/:projectId/cancel': 'Cancelled a project',
  'POST /portal/projects/:projectId/suspend': 'Suspended a project',
  'POST /portal/projects/:projectId/lift-suspension': 'Lifted a project suspension',
  'PROJECT_SUSPENDED#points': 'Points reversed: project suspended',
  'PROJECT_SUSPENSION_LIFTED#points': 'Points given back: suspension lifted',
  'PUT /portal/projects/:projectId/schedule': 'Changed a project time or place',
  'PUT /portal/projects/:projectId/rsvp-closed': 'Opened or closed RSVPs',
  'POST /portal/projects/:projectId/volunteers/:userId/mark-here': 'Marked a Volunteer as here',
  // Reports and points
  'PUT /portal/projects/:projectId/report': 'Saved a project report',
  'POST /portal/projects/:projectId/report/submit': 'Sent a report for review',
  'POST /portal/projects/:projectId/report/send-back': 'Sent a report back',
  'POST /portal/projects/:projectId/report/approve': 'Approved a report (points given)',
  'PUT /portal/projects/:projectId/report/marks': 'Saved draft stars and committee ratings',
  'POST /portal/projects/:projectId/report/marks/correct': 'Corrected contribution marks',
  'PUT /portal/projects/:projectId/attendance/:userId': 'Fixed a Volunteer attendance (hours)',
  'PUT /portal/projects/:projectId/feedback/:feedbackId': 'Highlighted feedback',
  'POST /portal/clubs/:clubId/bonus-points': 'Added manual points',
  'POST /portal/volunteers/:userId/bonus-points': 'Added manual points',
  // Old app records
  'POST /portal/admin/old-app/import': 'Imported (or checked) the old app file',
  'PUT /portal/admin/old-app/live': 'Turned old app history on or off',
  'POST /portal/admin/old-app/deleted/:oldId/restore': 'Restored the old app record of a deleted account',
  'PUT /portal/admin/old-app/invites': 'Started or paused the email to old Volunteers',
  'POST /portal/admin/old-app/invites/test': 'Sent a test of the email to old Volunteers',
  'POST /portal/volunteers/:userId/join': 'Joined two accounts of one Volunteer',
  'POST /portal/volunteers/:userId/accounts/:joinId/undo': 'Undid the joining of two accounts',
  'POST /portal/volunteers/:userId/old-app/link': 'Linked an old app record to a Volunteer',
  'POST /portal/volunteers/:userId/old-app/unlink': 'Unlinked an old app record from a Volunteer',
  'POST /portal/volunteers/:userId/old-app/not-same': 'Said an old app record is someone else',
  'POST /portal/old-app/requests/:requestId/reject': 'Refused an old app history request',
  'PUT /portal/old-app/entries/:entryId': 'Corrected old app marks',
  'PUT /portal/old-app/projects/:oldProjectId': 'Counted or left out an old app project',
  'POST /portal/bonus-points/:bonusId/approve': 'Approved manual points',
  'POST /portal/bonus-points/:bonusId/reject': 'Rejected manual points',
  'POST /portal/bonus-points/:bonusId/delete': 'Deleted manual points',
  // Committee, Exco and board
  'POST /portal/projects/:projectId/committee': 'Added an organizing committee role',
  'PATCH /portal/committee/:roleId': 'Changed an organizing committee role',
  'DELETE /portal/committee/:roleId': 'Removed an organizing committee role',
  'POST /portal/clubs/:clubId/positions': 'Appointed an Exco or board position',
  'PUT /portal/meetings/exco/:date/clubs/:clubId': 'Recorded Exco meeting attendance',
  'PUT /portal/meetings/coordinators/:date': 'Recorded Coordinators meeting attendance',
  'PATCH /portal/positions/:positionId': 'Changed an Exco or board position',
  'POST /portal/positions/:positionId/status': 'Suspended, reinstated or removed an Exco or board position',
  // Gems, letters, awards
  'POST /portal/gem-claims/:claimId/approve': 'Approved a gem claim',
  'POST /portal/gem-claims/:claimId/reject': 'Rejected a gem claim',
  'POST /portal/gem-claims/:claimId/undo': 'Undid a gem decision',
  'PUT /portal/gem-claims/:claimId/gems': 'Changed gems on a claim',
  'POST /portal/letters/:letterId/approve': 'Approved a recommendation letter',
  'POST /portal/letters/:letterId/reject': 'Rejected a recommendation letter',
  'POST /portal/month/awards': 'Chose Volunteer of the month',
  'DELETE /portal/month/awards/:awardId': 'Removed Volunteer of the month',
  // Publishing to social media and the websites
  'PUT /portal/publishing/:projectId': 'Edited what is published about a project',
  'POST /portal/publishing/:projectId/write': 'Asked for the texts about a project to be written',
  'POST /portal/publishing/:projectId/publish': 'Published a project',
  'PUT /portal/publishing/:projectId/not-publishing': 'Marked a project as not for publishing, or put it back',
  'POST /portal/publication-posts/:postId/check': 'Said if a post is online',
  // Messages and partners
  'POST /portal/clubs/:clubId/messages': 'Sent a chapter message',
  'POST /portal/admin/messages': 'Sent a message to all Volunteers',
  'POST /portal/messages/:messageId/approve': 'Approved a push message',
  'POST /portal/messages/:messageId/reject': 'Rejected a push message',
  'POST /portal/partners': 'Registered a partner',
  'PATCH /portal/partners/:partnerId': 'Changed a partner',
  'POST /portal/partners/:partnerId/approve': 'Approved a partner',
  'POST /portal/partners/:partnerId/reject': 'Rejected a partner',
  'POST /portal/projects/:projectId/partners': 'Linked a partner to a project',
  'PUT /portal/project-partners/:linkId': 'Changed what a project partner brings',
  'DELETE /portal/project-partners/:linkId': 'Removed a project partner',
  'POST /portal/project-partners/:linkId/approve': 'Approved a project partner',
  'POST /portal/project-partners/:linkId/reject': 'Rejected a project partner',
  'PUT /portal/me/notification-channel': 'Changed own alert channel',
  'GET /portal/admin/audit/export': 'Downloaded the audit log',
};

// Portal writes that are noise, not decisions (token refresh, read receipts, file uploads), and
// people registering for access: they have none yet, so only the approval is recorded.
const SKIP: RegExp[] = [
  /^\/portal\/auth\/(refresh|logout)$/,
  /^\/portal\/register(\/|$)/,
  /^\/portal\/notifications(\/|$)/,
  /^\/portal\/media(\/|$)/,
];

/** Express ignores letter case and a slash at the end when it matches a route, so do the same. */
export function normalPath(path: string): string {
  return path.toLowerCase().replace(/\/+$/, '');
}

/**
 * Only the portal is recorded (founder, 26 Dec 2026), never what Volunteers do in their app. Portal
 * routes are under /portal, plus the super admin's /users/:userId ones.
 */
export function shouldSkip(path: string): boolean {
  const p = normalPath(path);
  if (!/^\/(portal|users)\//.test(p) || /^\/users\/me(\/|$)/.test(p)) return true;
  return SKIP.some((r) => r.test(p));
}

/** Route pattern with ids replaced, used when Express can't tell us the route. */
export function patternOf(path: string): string {
  return path
    .split('/')
    .map((s) => (UUID.test(s) ? ':id' : s))
    .join('/');
}

/**
 * Full route pattern ("/portal/projects/:projectId/approve") from the real path and the matched
 * route's own pattern. The router's mount point is whatever comes before the route's segments.
 */
export function routePattern(path: string, routePath?: string): string {
  if (!routePath || routePath.includes('*') || routePath.includes('(')) return patternOf(path);
  const segs = path.split('/').filter(Boolean);
  const routeSegs = routePath.split('/').filter(Boolean);
  if (routeSegs.length > segs.length) return patternOf(path);
  const mount = segs.slice(0, segs.length - routeSegs.length);
  return '/' + [...mount, ...routeSegs].join('/');
}

export function labelFor(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

// ---------------------------------------------------------------------------------------------
// Targets: what record an action touched, so we can show its name and what changed.

type AnyRecord = Record<string, unknown>;

interface Target {
  type: string;
  id: string;
  load: () => Promise<AnyRecord | null>;
}

type Loader = (id: string) => Promise<AnyRecord | null>;

const LOADERS: Record<string, Loader> = {
  project: (id) => prisma.project.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  schoolSuggestion: (id) => prisma.schoolSuggestion.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  club: (id) => prisma.club.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  district: (id) => prisma.district.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  portalUser: async (id) => {
    const u = await prisma.portalUser.findUnique({ where: { id }, include: { roles: true } });
    if (!u) return null;
    const { roles, ...rest } = u;
    return { ...rest, roles: await describeRoles(u.isSuperAdmin, roles) };
  },
  volunteer: (id) => prisma.user.findUnique({ where: { id }, include: { profile: { select: { name: true, independentAt: true, noClubSuspendedAt: true, noClubSuspendReason: true } } } }) as Promise<AnyRecord | null>,
  membership: (id) => prisma.clubMembership.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  leaderRole: (id) => prisma.portalRole.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  committeeRole: (id) => prisma.projectRole.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  position: (id) => prisma.clubPosition.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  bonusPoints: (id) => prisma.bonusPoints.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  oldAppEntry: (id) => prisma.oldAppEntry.findUnique({ where: { id }, include: { project: { select: { name: true } } } }) as Promise<AnyRecord | null>,
  oldAppRequest: (id) => prisma.oldAppRequest.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  partner: (id) => prisma.partner.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  projectPartner: (id) => prisma.projectPartner.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  gemClaim: (id) => prisma.gemClaim.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  gemActivity: (id) => prisma.gemActivity.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  letter: (id) => prisma.recommendationLetter.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  monthAward: (id) => prisma.monthAward.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  publication: (id) => prisma.projectPublication.findUnique({ where: { projectId: id } }) as Promise<AnyRecord | null>,
  publicationPost: (id) => prisma.publicationPost.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  message: (id) => prisma.clubMessage.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  reward: (id) => prisma.reward.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  redemption: (id) => prisma.rewardRedemption.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  signupLink: (id) => prisma.portalSignupLink.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  registration: (id) => prisma.portalRegistration.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  founderMessage: (id) => prisma.founderMessage.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  feedback: (id) => prisma.feedback.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  framework: async (id) => {
    const f = await prisma.evaluationFramework.findUnique({ where: { id } });
    return f ? ({ ...f, config: { pillars: (f.config as { pillars?: unknown }).pillars, classifications: (f.config as { classifications?: unknown }).classifications } } as AnyRecord) : null;
  },
  objective: (id) => prisma.projectObjective.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  objectiveRevision: (id) => prisma.objectiveRevision.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  evidence: (id) => prisma.evidenceFile.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  followUp: (id) => prisma.followUpCommitment.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  clarification: (id) => prisma.clarificationRequest.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  assignment: (id) => prisma.evaluatorAssignment.findUnique({ where: { id }, include: { ratings: { select: { criterionKey: true, rating: true, pending: true } } } }) as Promise<AnyRecord | null>,
  moderationFlag: (id) => prisma.moderationFlag.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  evaluationMeeting: (id) => prisma.evaluationMeeting.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  complianceFlag: (id) => prisma.complianceFlag.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  award: (id) => prisma.awardConfig.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  awardCandidate: (id) => prisma.awardCandidate.findUnique({ where: { id } }) as Promise<AnyRecord | null>,
  panelMember: async (id) => {
    const m = await prisma.evaluationPanelMember.findUnique({ where: { portalUserId: id } });
    return (m as AnyRecord | null) ?? { portalUserId: id, isEvaluator: false, isModerator: false };
  },
};

// Path segment before an id (or the collection a POST creates into) -> record type.
const COLLECTIONS: Record<string, string> = {
  projects: 'project',
  'national-projects': 'project',
  clubs: 'club',
  'school-suggestions': 'schoolSuggestion',
  districts: 'district',
  leaders: 'leaderRole',
  committee: 'committeeRole',
  positions: 'position',
  'bonus-points': 'bonusPoints',
  partners: 'partner',
  'project-partners': 'projectPartner',
  'gem-claims': 'gemClaim',
  claims: 'gemClaim',
  'gem-activities': 'gemActivity',
  letters: 'letter',
  awards: 'monthAward',
  messages: 'message',
  publishing: 'publication',
  'publication-posts': 'publicationPost',
  rewards: 'reward',
  redemptions: 'redemption',
  'signup-links': 'signupLink',
  registrations: 'registration',
  'founder-inbox': 'founderMessage',
  feedback: 'feedback',
  frameworks: 'framework',
  objectives: 'objective',
  revisions: 'objectiveRevision',
  evidence: 'evidence',
  'follow-ups': 'followUp',
  clarifications: 'clarification',
  assignments: 'assignment',
  moderation: 'moderationFlag',
  meetings: 'evaluationMeeting',
  compliance: 'complianceFlag',
  candidates: 'awardCandidate',
  panel: 'panelMember',
};

function loaderTarget(type: string, id: string): Target | null {
  const load = LOADERS[type];
  return load ? { type, id, load: () => load(id) } : null;
}

/** A POST into a collection creates something: the new record's id is in the response. */
export function createdTarget(path: string, responseBody: unknown): Target | null {
  const segs = path.split('/').filter(Boolean);
  const last = segs[segs.length - 1] ?? '';
  if (!responseBody || typeof responseBody !== 'object' || UUID.test(last)) return null;
  const body = responseBody as AnyRecord;
  const nested = (body.user ?? body.project ?? body.item) as AnyRecord | undefined;
  const newId = typeof body.id === 'string' ? body.id : typeof nested?.id === 'string' ? nested.id : null;
  let type = COLLECTIONS[last];
  if (last === 'users' && segs[segs.length - 2] === 'admin') type = 'portalUser';
  if (last === 'partners' && UUID.test(segs[segs.length - 2] ?? '')) type = 'projectPartner';
  return type && newId && UUID.test(newId) ? loaderTarget(type, newId) : null;
}

/** The existing record an action is about, from the ids in the URL (known before the handler runs). */
export function targetFromUrl(path: string): Target | null {
  const segs = path.split('/').filter(Boolean);
  let i = -1;
  for (let k = segs.length - 1; k >= 0; k--) {
    if (UUID.test(segs[k])) {
      i = k;
      break;
    }
  }
  // Old app projects keep their old number as id.
  if (segs[1] === 'old-app' && segs[2] === 'projects' && /^\d{1,9}$/.test(segs[3] ?? '')) {
    return { type: 'oldAppProject', id: segs[3], load: () => prisma.oldAppProject.findUnique({ where: { id: Number(segs[3]) } }) as Promise<AnyRecord | null> };
  }
  if (i < 1) return null;
  const id = segs[i];
  const before = segs[i - 1];
  const after = segs[i + 1];

  if (segs[1] === 'excellence') {
    if (before === 'projects' && (after === 'report' || after === 'impacts')) {
      return { type: 'excellenceReport', id, load: () => prisma.excellenceReport.findUnique({ where: { projectId: id } }) as Promise<AnyRecord | null> };
    }
    if (before === 'projects' && ['approve', 'publish', 'reopen', 'stage', 'review', 'material-change'].includes(after ?? '')) {
      return { type: 'evaluation', id, load: () => prisma.projectEvaluation.findUnique({ where: { projectId: id } }) as Promise<AnyRecord | null> };
    }
    if (before === 'awards') return loaderTarget('award', id);
  }
  if (before === 'projects' && after === 'report') {
    return { type: 'report', id, load: () => prisma.projectReport.findUnique({ where: { projectId: id } }) as Promise<AnyRecord | null> };
  }
  if ((before === 'attendance' || before === 'volunteers') && segs[i - 3] === 'projects' && UUID.test(segs[i - 2] ?? '')) {
    const projectId = segs[i - 2];
    return {
      type: 'attendance',
      id,
      load: () => prisma.attendance.findFirst({ where: { projectId, userId: id } }) as Promise<AnyRecord | null>,
    };
  }
  if (before === 'volunteers' && segs[i - 3] === 'clubs') return loaderTarget('membership', id);
  if (before === 'volunteers' || (before === 'users' && segs[i - 2] !== 'admin')) return loaderTarget('volunteer', id);
  if (before === 'users' && segs[i - 2] === 'admin') return loaderTarget('portalUser', id);
  if (segs[1] === 'old-app') return loaderTarget(before === 'entries' ? 'oldAppEntry' : 'oldAppRequest', id);
  const type = COLLECTIONS[before];
  return type ? loaderTarget(type, id) : null;
}

// ---------------------------------------------------------------------------------------------
// Snapshots and differences.

const HIDDEN = /^(passwordHash|tokenHash|codeHash|updatedAt|failedLoginAttempts|lockedUntil|lastLoginAt)$/;
const SECRET = /^(password|newPassword|currentPassword|token|refreshToken|accessToken|idToken|identityToken|code|otp|secret)$|hash$/i;
const MAX_STRING = 2000;
const MAX_JSON = 16_000;

/** Plain JSON: dates as ISO text, no secrets, long text cut. */
export function clean(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toString();
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`;
  if (typeof value === 'string') {
    const s = value.replace(/\u0000/g, '');
    return s.length > MAX_STRING ? `${s.slice(0, MAX_STRING)}…` : s;
  }
  if (typeof value !== 'object') return value;
  if (depth > 6) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => clean(v, depth + 1));
  const out: AnyRecord = {};
  for (const [k, v] of Object.entries(value as AnyRecord)) {
    if (HIDDEN.test(k)) continue;
    out[k] = SECRET.test(k) ? '[hidden]' : clean(v, depth + 1);
  }
  return out;
}

function capped(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0) return undefined;
  const text = JSON.stringify(value);
  if (text.length > MAX_JSON) return { truncated: true, preview: text.slice(0, 2000) };
  return value as Prisma.InputJsonValue;
}

export type Changes = Record<string, { from: unknown; to: unknown }>;

/** Fields that differ between two snapshots. A create has no "before"; a delete has no "after". */
export function diff(before: AnyRecord | null, after: AnyRecord | null): Changes | null {
  if (!before && !after) return null;
  const b = (clean(before) ?? {}) as AnyRecord;
  const a = (clean(after) ?? {}) as AnyRecord;
  const out: Changes = {};
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (key === 'createdAt' && before) continue;
    const from = key in b ? b[key] : null;
    const to = key in a ? a[key] : null;
    if (JSON.stringify(from) !== JSON.stringify(to) && !(from === null && to === null)) out[key] = { from, to };
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------------------------------------
// Names (snapshotted at the time, so the record reads the same years later).

async function volunteerName(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, profile: { select: { name: true } } } });
  return u ? (u.profile?.name ?? u.email ?? null) : null;
}

async function describeRoles(
  isSuperAdmin: boolean,
  roles: Array<{ scope: string; scopeId: string | null; title: string | null; isCoordinator: boolean; isAdvisor: boolean }>,
): Promise<string> {
  const parts: string[] = [];
  if (isSuperAdmin) parts.push('Super admin');
  for (const r of roles) {
    if (r.scope === 'NATIONAL') parts.push(r.title ?? 'National');
    else if (r.scope === 'SOCIAL_MEDIA') parts.push('Social Media Manager');
    else if (r.scope === 'DISTRICT') {
      const d = r.scopeId ? await prisma.district.findUnique({ where: { id: r.scopeId }, select: { name: true } }) : null;
      parts.push(`${r.title ?? 'District Director'}${d ? ` (${d.name})` : ''}`);
    } else if (r.scope === 'CLUB') {
      const c = r.scopeId ? await prisma.club.findUnique({ where: { id: r.scopeId }, select: { name: true } }) : null;
      const title = r.isCoordinator ? 'Coordinator' : r.isAdvisor ? 'Advisor' : (r.title ?? 'Chapter leader');
      parts.push(`${title}${c ? ` (${c.name})` : ''}`);
    } else if (r.scope === 'PROJECT') {
      const p = r.scopeId ? await prisma.project.findUnique({ where: { id: r.scopeId }, select: { title: true } }) : null;
      parts.push(`Project head${p ? ` (${p.title})` : ''}`);
    }
  }
  return parts.join(', ');
}

async function targetLabel(type: string, rec: AnyRecord | null): Promise<string | null> {
  if (!rec) return null;
  const parts: string[] = [];
  if (typeof rec.userId === 'string' && type !== 'volunteer') {
    const n = await volunteerName(rec.userId);
    if (n) parts.push(n);
  }
  if (type === 'leaderRole' && typeof rec.portalUserId === 'string') {
    const p = await prisma.portalUser.findUnique({ where: { id: rec.portalUserId }, select: { name: true } });
    if (p) parts.push(p.name);
  }
  if (type === 'volunteer') {
    const profile = rec.profile as { name?: string | null } | null;
    parts.push(String(profile?.name ?? rec.email ?? rec.id));
  } else if ((type === 'report' || ['excellenceReport', 'evaluation', 'objective', 'evidence', 'followUp', 'clarification', 'complianceFlag', 'publication', 'publicationPost'].includes(type)) && typeof rec.projectId === 'string') {
    const p = await prisma.project.findUnique({ where: { id: rec.projectId }, select: { title: true } });
    if (p?.title) parts.push(p.title);
  } else {
    const own = rec.title ?? rec.name ?? (type === 'portalUser' ? rec.email : null);
    if (typeof own === 'string') parts.push(own);
  }
  return parts.length ? parts.join(' · ') : null;
}

async function chapterOf(type: string, rec: AnyRecord | null, path: string): Promise<{ clubId: string | null; clubName: string | null }> {
  let clubId: string | null = null;
  if (rec) {
    if (type === 'club') clubId = rec.id as string;
    else if (typeof rec.clubId === 'string') clubId = rec.clubId;
    else if (typeof rec.projectId === 'string' || type === 'project') {
      const projectId = type === 'project' ? (rec.id as string) : (rec.projectId as string);
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { clubId: true } });
      clubId = p?.clubId ?? null;
    }
  }
  if (!clubId) {
    const m = path.match(/\/clubs\/([0-9a-f-]{36})(\/|$)/i);
    if (m && UUID.test(m[1])) clubId = m[1];
  }
  if (!clubId) return { clubId: null, clubName: null };
  const c = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true } });
  return { clubId, clubName: c?.name ?? null };
}

// ---------------------------------------------------------------------------------------------
// Writing an entry (hash-chained, one at a time).

export interface Actor {
  type: AuditActorType;
  id?: string | null;
  name?: string | null;
  email?: string | null;
  roles?: string | null;
}

export async function portalActor(portalUserId: string): Promise<Actor> {
  const u = await prisma.portalUser.findUnique({ where: { id: portalUserId }, include: { roles: true } });
  if (!u) return { type: 'PORTAL', id: portalUserId };
  return { type: 'PORTAL', id: u.id, name: u.name, email: u.email, roles: await describeRoles(u.isSuperAdmin, u.roles) };
}

/** Someone not signed in who typed a portal account's email. Null when no account has that email. */
export async function portalEmailActor(rawEmail: unknown): Promise<Actor | null> {
  if (typeof rawEmail !== 'string') return null;
  const email = rawEmail.trim().toLowerCase();
  const u = await prisma.portalUser.findUnique({ where: { email }, select: { id: true } });
  return u ? { type: 'PUBLIC', email } : null;
}

/** The portal account a set-password link was sent to. */
export async function passwordLinkActor(rawToken: unknown): Promise<Actor | null> {
  if (typeof rawToken !== 'string') return null;
  const t = await prisma.portalPasswordToken.findUnique({ where: { tokenHash: hashToken(rawToken) }, select: { portalUserId: true } });
  return t ? portalActor(t.portalUserId) : null;
}

export interface Entry {
  actor: Actor;
  action: string;
  label?: string;
  method: string;
  url: string;
  statusCode: number;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  clubId?: string | null;
  clubName?: string | null;
  changes?: unknown;
  details?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

/** Stable JSON (sorted keys), so the hash is the same after a round trip through JSONB. */
export function canonical(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value as AnyRecord;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

type HashedFields = Omit<Prisma.AuditLogCreateInput, 'hash' | 'id'>;

export function hashOf(row: HashedFields | AnyRecord): string {
  const r = row as AnyRecord;
  const createdAt = r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt);
  const fields = [
    r.prevHash ?? null,
    createdAt,
    r.actorType,
    r.actorId ?? null,
    r.actorName ?? null,
    r.actorEmail ?? null,
    r.actorRoles ?? null,
    r.action,
    r.label,
    r.method,
    r.url,
    r.statusCode,
    r.targetType ?? null,
    r.targetId ?? null,
    r.targetLabel ?? null,
    r.clubId ?? null,
    r.clubName ?? null,
    r.changes ?? null,
    r.details ?? null,
    r.ip ?? null,
    r.userAgent ?? null,
  ];
  return createHash('sha256').update(canonical(fields)).digest('hex');
}

// Any fixed number: serialises writers so each row links to the one before it.
const CHAIN_LOCK = 724_310_001;

export async function record(entry: Entry): Promise<void> {
  const data: HashedFields = {
    createdAt: new Date(),
    actorType: entry.actor.type,
    actorId: entry.actor.id && UUID.test(entry.actor.id) ? entry.actor.id : null,
    actorName: entry.actor.name ?? null,
    actorEmail: entry.actor.email ?? null,
    actorRoles: entry.actor.roles ?? null,
    action: entry.action,
    label: entry.label ?? labelFor(entry.action),
    method: entry.method,
    url: entry.url.slice(0, 500),
    statusCode: entry.statusCode,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    targetLabel: entry.targetLabel ?? null,
    clubId: entry.clubId && UUID.test(entry.clubId) ? entry.clubId : null,
    clubName: entry.clubName ?? null,
    changes: capped(clean(entry.changes)),
    details: capped(clean(entry.details)),
    ip: entry.ip ?? null,
    userAgent: entry.userAgent?.slice(0, 300) ?? null,
  };
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAIN_LOCK})`;
    const last = await tx.auditLog.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } });
    const row = { ...data, prevHash: last?.hash ?? null };
    await tx.auditLog.create({ data: { ...row, hash: hashOf(row) } });
  });
}

/** Builds and writes the entry for one API request. Never throws (the response is already sent). */
export async function recordRequest(input: {
  actor: Actor;
  action: string;
  label?: string;
  method: string;
  url: string;
  statusCode: number;
  target: Target | null;
  before: AnyRecord | null;
  body: unknown;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  const { target } = input;
  const path = input.url.split('?')[0];
  const after = target && input.method !== 'DELETE' ? await target.load() : null;
  const rec = after ?? input.before;
  const label = target ? await targetLabel(target.type, rec) : null;
  const chapter = await chapterOf(target?.type ?? '', rec, path);
  await record({
    actor: input.actor,
    action: input.action,
    label: input.label,
    method: input.method,
    url: input.url,
    statusCode: input.statusCode,
    targetType: target?.type ?? null,
    targetId: target?.id ?? null,
    targetLabel: label,
    clubId: chapter.clubId,
    clubName: chapter.clubName,
    changes: target ? diff(input.before, after) : null,
    details: input.body,
    ip: input.ip,
    userAgent: input.userAgent,
  });
}

// ---------------------------------------------------------------------------------------------
// Reading (super admin only).

export interface AuditQuery {
  from?: Date;
  to?: Date;
  actorId?: string;
  actorType?: AuditActorType;
  clubId?: string;
  targetId?: string;
  action?: string;
  q?: string;
  before?: string;
  limit?: number;
}

/**
 * Until 26 Dec 2026 the Volunteer app and leader registrations were recorded too. Those entries can't
 * be deleted (the log is permanent), so they are left out of everything the super admin sees.
 */
const SHOWN: Prisma.AuditLogWhereInput = {
  OR: [
    { actorType: { in: ['PORTAL', 'SYSTEM'] } },
    { actorType: 'PUBLIC', action: { startsWith: 'POST /portal/auth/' } },
  ],
};

function whereOf(q: AuditQuery): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [SHOWN];
  if (q.from) and.push({ createdAt: { gte: q.from } });
  if (q.to) and.push({ createdAt: { lte: q.to } });
  if (q.actorId) and.push({ actorId: q.actorId });
  if (q.actorType) and.push({ actorType: q.actorType });
  if (q.clubId) and.push({ clubId: q.clubId });
  if (q.targetId) and.push({ targetId: q.targetId });
  if (q.action) and.push({ action: q.action });
  if (q.q) {
    const contains = { contains: q.q, mode: 'insensitive' as const };
    and.push({
      OR: [{ actorName: contains }, { actorEmail: contains }, { targetLabel: contains }, { label: contains }, { clubName: contains }],
    });
  }
  return { AND: and };
}

function toDto(r: Prisma.AuditLogGetPayload<object>) {
  return { ...r, id: r.id.toString() };
}

export async function list(q: AuditQuery) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
  const where = whereOf(q);
  const rows = await prisma.auditLog.findMany({
    where: q.before ? { AND: [where, { id: { lt: BigInt(q.before) } }] } : where,
    orderBy: { id: 'desc' },
    take: limit + 1,
  });
  const more = rows.length > limit;
  const items = rows.slice(0, limit).map(toDto);
  return { items, nextBefore: more ? items[items.length - 1].id : null };
}

export async function actions() {
  const rows = await prisma.auditLog.groupBy({ by: ['action', 'label'], where: SHOWN, _count: { _all: true }, orderBy: { label: 'asc' } });
  return rows.map((r) => ({ action: r.action, label: r.label, count: r._count._all }));
}

export async function actors() {
  const rows = await prisma.auditLog.groupBy({
    by: ['actorId', 'actorName', 'actorEmail'],
    where: { AND: [SHOWN, { actorId: { not: null } }] },
    _count: { _all: true },
    orderBy: { actorName: 'asc' },
  });
  // One line per person (their name may have changed over time: keep the latest seen).
  const seen = new Map<string, { actorId: string; name: string | null; email: string | null; count: number }>();
  for (const r of rows) {
    const prev = seen.get(r.actorId!);
    if (prev) prev.count += r._count._all;
    else seen.set(r.actorId!, { actorId: r.actorId!, name: r.actorName, email: r.actorEmail, count: r._count._all });
  }
  return [...seen.values()];
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
}

export const EXPORT_LIMIT = 100_000;

export async function exportCsv(q: AuditQuery): Promise<{ filename: string; csv: string; count: number }> {
  const rows = await prisma.auditLog.findMany({ where: whereOf(q), orderBy: { id: 'desc' }, take: EXPORT_LIMIT });
  const header = ['#', 'When (UTC)', 'Who', 'Email', 'Roles', 'What', 'About', 'Chapter', 'Changes', 'Details', 'Request', 'IP', 'Hash'];
  const lines = rows.map((r) =>
    [
      r.id.toString(),
      r.createdAt.toISOString(),
      r.actorName,
      r.actorEmail,
      r.actorRoles,
      r.label,
      r.targetLabel,
      r.clubName,
      r.changes,
      r.details,
      `${r.method} ${r.url}`,
      r.ip,
      r.hash,
    ]
      .map(csvCell)
      .join(','),
  );
  const date = new Date().toISOString().slice(0, 10);
  return { filename: `audit-log-${date}.csv`, csv: '\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n'), count: rows.length };
}

/** Re-computes every hash in order. Any edit made to the table outside the app breaks the chain. */
export async function verify(): Promise<{ ok: boolean; checked: number; brokenAt: string | null; lastHash: string | null }> {
  let prev: string | null = null;
  let cursor: bigint | null = null;
  let checked = 0;
  for (;;) {
    const rows: Array<Prisma.AuditLogGetPayload<object>> = await prisma.auditLog.findMany({
      where: cursor === null ? {} : { id: { gt: cursor } },
      orderBy: { id: 'asc' },
      take: 1000,
    });
    if (!rows.length) break;
    for (const r of rows) {
      if (r.prevHash !== prev || hashOf(r as unknown as AnyRecord) !== r.hash) {
        return { ok: false, checked, brokenAt: r.id.toString(), lastHash: prev };
      }
      prev = r.hash;
      checked++;
    }
    cursor = rows[rows.length - 1].id;
  }
  return { ok: true, checked, brokenAt: null, lastHash: prev };
}
