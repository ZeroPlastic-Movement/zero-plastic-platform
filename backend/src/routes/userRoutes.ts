import * as positionsCtl from '../controllers/positionController';
import * as founderInbox from '../controllers/founderInboxController';
import * as activity from '../controllers/activityController';
import { Router } from 'express';
import * as userController from '../controllers/userController';
import * as points from '../controllers/pointsController';
import * as awards from '../controllers/awardsController';
import * as feed from '../controllers/feedController';
import * as share from '../controllers/shareController';
import * as rewards from '../controllers/rewardController';
import * as oldApp from '../controllers/oldAppController';
import { letterRequestSchema, monthAwardsQuerySchema, nominationSchema } from '../utils/schemas';
import { authenticate } from '../middleware/authMiddleware';
import { authenticatePortal, requireSuperAdmin } from '../middleware/portalAuthMiddleware';
import { emailCodeRequestSchema, emailCodeVerifySchema, requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import {
  updateProfileSchema,
  completeDetailsSchema,
  listUsersQuerySchema,
  searchUsersQuerySchema,
  updateTierSchema,
  founderMessageSchema,
  inviteCodeSchema,
  oldAppAskSchema,
  shareSeenSchema,
  myProjectsQuerySchema,
  leaderboardQuerySchema,
  feedQuerySchema,
  feedReportSchema,
  feedSearchSchema,
  feedSettingsSchema,
  feedThanksSchema,
} from '../utils/schemas';

// Volunteer admin actions are done from the web portal (separate login), by the super admin
// for now. Chapter leader / District Director scoping comes with the Clubs module.
const portalAdmin = [authenticatePortal, requireSuperAdmin];

const router = Router();

router.get('/me', authenticate, userController.getMe);
router.patch('/me', authenticate, validateBody(updateProfileSchema), userController.updateMe);
// Signed in with Apple's hidden email: add a normal one, confirmed with a code.
router.post('/me/email/request-code', authenticate, validateBody(emailCodeRequestSchema), userController.requestEmailCode);
router.post('/me/email/verify', authenticate, validateBody(emailCodeVerifySchema), userController.addEmail);
// The Volunteer deletes their own account (app stores require this).
router.delete('/me', authenticate, userController.deleteMe);
// Points and levels (design journey 6). The certificate unlocks at 500 points.
router.get('/me/points', authenticate, points.myPoints);
router.get('/me/verification', authenticate, points.myVerification);
// Not linked by itself: ask the club's leaders to find my history in the old app.
router.post('/me/old-app', authenticate, validateBody(oldAppAskSchema), oldApp.ask);
router.get('/me/positions', authenticate, positionsCtl.mine);
// Invite a friend (gems when they finish signing up), my projects, leaderboards.
router.get('/me/invite', authenticate, activity.myInvite);
router.get('/me/public-profile', authenticate, activity.myPublicProfile);
// Pictures to share on social media: my level, my hours, when I started, and the pop-up at a new level.
router.get('/me/share', authenticate, share.mine);
router.post('/me/share/seen', authenticate, validateBody(shareSeenSchema), share.seen);
router.get('/me/share/:card/picture', authenticate, share.picture);
router.post('/me/invite-code', authenticate, validateBody(inviteCodeSchema), activity.useInviteCode);
router.get('/me/projects', authenticate, validateQuery(myProjectsQuerySchema), activity.myProjects);
router.get('/me/leaderboards', authenticate, validateQuery(leaderboardQuerySchema), activity.leaderboards);
// Feed: Volunteers I've met at projects, never their phone, email or birthday.
router.param('personId', requireUuidParam);
router.get('/me/feed', authenticate, validateQuery(feedQuerySchema), feed.feed);
router.get('/me/feed/search', authenticate, validateQuery(feedSearchSchema), feed.search);
router.get('/me/feed/settings', authenticate, feed.settings);
router.put('/me/feed/settings', authenticate, validateBody(feedSettingsSchema), feed.changeSettings);
router.get('/me/feed/people/:personId', authenticate, feed.person);
router.post('/me/feed/people/:personId/thanks', authenticate, validateBody(feedThanksSchema), feed.sayThanks);
router.post('/me/feed/people/:personId/report', authenticate, validateBody(feedReportSchema), feed.report);
router.delete('/me/feed/blocks/:personId', authenticate, feed.unblock);
// Complaints and suggestions to the founder (only the founder can read them).
router.get('/me/founder-messages', authenticate, founderInbox.mine);
router.post('/me/founder-messages', authenticate, validateBody(founderMessageSchema), founderInbox.send);
router.get('/me/certificate', authenticate, points.myCertificate);
// Rewards I got with gems (codes to show partners) and my gem balance.
router.get('/me/rewards', authenticate, rewards.mine);
// Recommendation letters: rules, my requests, ask for one, download.
router.get('/me/letters', authenticate, awards.myLetters);
router.post('/me/letters', authenticate, validateBody(letterRequestSchema), awards.requestLetter);
router.param('letterId', requireUuidParam);
// Volunteer of the month: nominate someone in my chapter (once a month), and see the winners.
router.get('/me/nomination', authenticate, awards.myNomination);
router.put('/me/nomination', authenticate, validateBody(nominationSchema), awards.nominate);
router.get('/me/chapter-volunteers', authenticate, awards.chapterVolunteers);
router.get('/me/month-awards', authenticate, validateQuery(monthAwardsQuerySchema), awards.appMonthAwards);
router.get('/me/letters/:letterId/pdf', authenticate, awards.myLetterPdf);
router.post('/me/certificate/seen', authenticate, points.myCertificateSeen);
router.post('/me/details', authenticate, validateBody(completeDetailsSchema), userController.completeDetails);

router.get(
  '/search',
  ...portalAdmin,
  validateQuery(searchUsersQuerySchema),
  userController.searchUsers,
);
router.get(
  '/',
  ...portalAdmin,
  validateQuery(listUsersQuerySchema),
  userController.listUsers,
);
router.get('/:userId', ...portalAdmin, userController.getUserById);
router.post('/:userId/suspend', ...portalAdmin, userController.suspendUser);
router.post('/:userId/activate', ...portalAdmin, userController.activateUser);
router.patch(
  '/:userId/tier',
  ...portalAdmin,
  validateBody(updateTierSchema),
  userController.setTier,
);
router.delete('/:userId', ...portalAdmin, userController.deleteUser);

export default router;
