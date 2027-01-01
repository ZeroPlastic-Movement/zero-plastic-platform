import express, { Router } from 'express';
import { env } from '../config/env';
import * as storage from '../services/storageService';
import { BadRequestError } from '../utils/errors';
import * as portal from '../controllers/portalController';
import * as clubs from '../controllers/clubController';
import * as projects from '../controllers/projectController';
import * as reports from '../controllers/reportController';
import * as points from '../controllers/pointsController';
import * as gems from '../controllers/gemController';
import * as awards from '../controllers/awardsController';
import * as notifications from '../controllers/notificationController';
import * as dashboards from '../controllers/dashboardController';
import * as rewards from '../controllers/rewardController';
import * as independent from '../controllers/independentController';
import * as messages from '../controllers/messageController';
import * as meetings from '../controllers/meetingController';
import { meetingsQuerySchema, excoAttendanceSchema, coordinatorsAttendanceSchema } from '../utils/schemas';
import * as positions from '../controllers/positionController';
import * as partners from '../controllers/partnerController';
import * as registrations from '../controllers/registrationController';
import * as founderInbox from '../controllers/founderInboxController';
import * as oldApp from '../controllers/oldAppController';
import * as joins from '../controllers/accountMergeController';
import * as auditLog from '../controllers/auditController';
import * as publishing from '../controllers/publishingController';
import excellenceRoutes from './excellenceRoutes';
import { authenticatePortal, limitSocialMedia, requireSuperAdmin } from '../middleware/portalAuthMiddleware';
import { requireUuidParam, validateBody, validateQuery, refreshSchema } from '../utils/validators';
import {
  appointLeaderSchema,
  appointeesQuerySchema,
  createPartnerSchema,
  updatePartnerSchema,
  listPartnersQuerySchema,
  projectPartnerSchema,
  projectPartnerEditSchema,
  partnerRejectSchema,
  committeeRoleSchema,
  updateCommitteeRoleSchema,
  bonusPointsSchema,
  oldAppCorrectSchema,
  oldAppLinkSchema,
  oldAppNotSameSchema,
  joinAccountsSchema,
  joinSearchSchema,
  oldAppInvitesSchema,
  oldAppLiveSchema,
  oldAppRestoreSchema,
  oldAppNotJoinedSchema,
  oldAppProjectSchema,
  oldAppReasonSchema,
  oldAppSearchSchema,
  oldAppUnlinkSchema,
  rejectBonusSchema,
  positionsQuerySchema,
  appointPositionSchema,
  updatePositionSchema,
  positionStatusSchema,
  blacklistSchema,
  clubMessageSchema,
  messageAudienceQuerySchema,
  movementMessageSchema,
  rejectMessageSchema,
  dashboardQuerySchema,
  retentionQuerySchema,
  rewardCreateSchema,
  rewardUpdateSchema,
  redemptionsQuerySchema,
  cancelRedemptionSchema,
  exportReportsQuerySchema,
  portalNotificationsQuerySchema,
  notificationChannelSchema,
  alertSwitchSchema,
  clubGemsQuerySchema,
  approveGemSchema,
  archiveGemActivitySchema,
  approveLetterSchema,
  candidatesQuerySchema,
  chooseWinnerSchema,
  monthAwardsQuerySchema,
  chapterMonthQuerySchema,
  letterListQuerySchema,
  rejectLetterSchema,
  settingsSchema,
  gemActivitySchema,
  approveProjectSchema,
  projectPointsSchema,
  rejectGemSchema,
  editGemsSchema,
  portalLoginSchema,
  portalForgotPasswordSchema,
  portalSetPasswordSchema,
  portalCreateUserSchema,
  portalUpdateUserSchema,
  portalSetRolesSchema,
  portalListUsersQuerySchema,
  createDistrictSchema,
  updateDistrictSchema,
  portalListClubsQuerySchema,
  createClubSchema,
  clubsShownInAppSchema,
  createSchoolClubSchema,
  useSchoolClubSchema,
  clubsPerformingSchema,
  allVolunteersSummaryQuerySchema,
  updateClubSchema,
  deactivateClubSchema,
  deleteClubSchema,
  listAllVolunteersQuerySchema,
  listClubVolunteersQuerySchema,
  rejectRequestSchema,
  verifyStudentSchema,
  verifyVolunteerSchema,
  optionalReasonSchema,
  moveVolunteerSchema,
  listReportsQuerySchema,
  reportFieldsSchema,
  approveReportSchema,
  marksDraftSchema,
  correctMarksSchema,
  sendBackSchema,
  fixAttendanceSchema,
  highlightSchema,
  addLeaderSchema,
  updateLeaderSchema,
  createProjectSchema,
  createNationalProjectSchema,
  projectDistrictsSchema,
  updateProjectSchema,
  rejectProjectSchema,
  cancelProjectSchema,
  suspensionSchema,
  scheduleChangeSchema,
  rsvpClosedSchema,
  portalListProjectsQuerySchema,
  signupLinkSchema,
  registrationSchema,
  tokenSchema,
  registrationsQuerySchema,
  approveRegistrationSchema,
  rejectRegistrationSchema,
  founderInboxQuerySchema,
  founderMessageUpdateSchema,
  auditQuerySchema,
  feedVisibilitySchema,
  listPublishingQuerySchema,
  savePublishingSchema,
  publishSchema,
  notPublishingSchema,
  checkPostSchema,
} from '../utils/schemas';

// Web portal: separate login from the volunteer app.
const router = Router();
router.param('clubId', requireUuidParam);
router.param('suggestionId', requireUuidParam);
router.param('membershipId', requireUuidParam);
router.param('districtId', requireUuidParam);
router.param('rewardId', requireUuidParam);
router.param('redemptionId', requireUuidParam);
router.param('id', requireUuidParam);
router.param('roleId', requireUuidParam);
router.param('projectId', requireUuidParam);
router.param('userId', requireUuidParam);
router.param('claimId', requireUuidParam);
router.param('feedbackId', requireUuidParam);
router.param('messageId', requireUuidParam);
router.param('activityId', requireUuidParam);
router.param('letterId', requireUuidParam);
router.param('awardId', requireUuidParam);
router.param('positionId', requireUuidParam);
router.param('bonusId', requireUuidParam);
router.param('partnerId', requireUuidParam);
router.param('linkId', requireUuidParam);
router.param('requestId', requireUuidParam);
router.param('entryId', requireUuidParam);
router.param('postId', requireUuidParam);

// Someone who is only a Social Media Manager gets the Publish page and nothing else.
router.use(limitSocialMedia);

router.post('/auth/login', validateBody(portalLoginSchema), portal.login);
router.post('/auth/refresh', validateBody(refreshSchema), portal.refresh);
router.post('/auth/logout', validateBody(refreshSchema), portal.logout);
router.post('/auth/forgot-password', validateBody(portalForgotPasswordSchema), portal.forgotPassword);
router.post('/auth/set-password', validateBody(portalSetPasswordSchema), portal.setPassword);
router.get('/auth/me', authenticatePortal, portal.me);

// Leader self-registration through a private link (no sign-in). Tokens go in the body, not the URL.
router.post('/register/check', validateBody(tokenSchema), registrations.checkLink);
router.post('/register', validateBody(registrationSchema), registrations.register);
router.post('/register/verify', validateBody(tokenSchema), registrations.verify);

// Super admin: manage portal accounts.
router.use('/admin', authenticatePortal, requireSuperAdmin);
router.get('/admin/users', validateQuery(portalListUsersQuerySchema), portal.listUsers);
router.post('/admin/users', validateBody(portalCreateUserSchema), portal.createUser);
router.patch('/admin/users/:id', validateBody(portalUpdateUserSchema), portal.updateUser);
router.put('/admin/users/:id/roles', validateBody(portalSetRolesSchema), portal.setRoles);
router.post('/admin/users/:id/resend-link', portal.resendLink);
// A chapter's Coordinator and (university clubs) Advisor.
router.get('/admin/appointees', validateQuery(appointeesQuerySchema), portal.searchAppointees);
router.post('/admin/clubs/:clubId/leaders', validateBody(appointLeaderSchema), portal.appointLeader);
router.delete('/admin/clubs/:clubId/leaders/:roleId', portal.removeLeader);
router.get('/admin/demo-data', portal.demoStatus);
router.post('/admin/demo-data', portal.createDemo);
router.delete('/admin/demo-data', portal.removeDemo);
router.get('/admin/signup-links', registrations.listLinks);
router.post('/admin/signup-links', validateBody(signupLinkSchema), registrations.createLink);
router.post('/admin/signup-links/:linkId/revoke', registrations.revokeLink);
router.get('/admin/registrations', validateQuery(registrationsQuerySchema), registrations.list);
router.post('/admin/registrations/:id/approve', validateBody(approveRegistrationSchema), registrations.approve);
router.post('/admin/registrations/:id/reject', validateBody(rejectRegistrationSchema), registrations.reject);
// Founder inbox: super admin only (guarded by the /admin middleware above).
// Rewards marketplace (super admin): rewards Volunteers get with gems, and the codes given out.
router.get('/admin/rewards', rewards.adminList);
router.post('/admin/rewards', validateBody(rewardCreateSchema), rewards.create);
router.patch('/admin/rewards/:rewardId', validateBody(rewardUpdateSchema), rewards.update);
router.get('/admin/redemptions', validateQuery(redemptionsQuerySchema), rewards.redemptions);
router.post('/admin/redemptions/:redemptionId/use', rewards.markUsed);
router.post('/admin/redemptions/:redemptionId/cancel', validateBody(cancelRedemptionSchema), rewards.cancel);
// Old app history (super admin): import the old database's records, then switch linking on.
router.post('/admin/old-app/import', express.raw({ type: 'application/vnd.zp-old-app', limit: '25mb' }), oldApp.importDump);
router.put('/admin/old-app/live', validateBody(oldAppLiveSchema), oldApp.setLive);
// Old records of people who deleted their account, and giving one back when its owner asks.
router.get('/admin/old-app/deleted', oldApp.deletedRecords);
router.post('/admin/old-app/deleted/:oldId/restore', validateBody(oldAppRestoreSchema), oldApp.restoreDeleted);
// The email to old Volunteers about the new app: progress, a test to yourself, start and pause.
router.get('/admin/old-app/invites', oldApp.invites);
router.put('/admin/old-app/invites', validateBody(oldAppInvitesSchema), oldApp.setInvites);
router.post('/admin/old-app/invites/test', oldApp.testInvite);
// Award rules (super admin): what a recommendation letter needs.
router.get('/admin/settings', awards.getSettings);
router.put('/admin/settings', validateBody(settingsSchema), awards.putSettings);
// Gem table (super admin): change values, add and remove activities, mark compulsory ones.
router.get('/admin/gem-activities', gems.listActivities);
router.post('/admin/gem-activities', validateBody(gemActivitySchema.fork(['name', 'gems'], (x) => x.required())), gems.createActivity);
router.patch('/admin/gem-activities/:activityId', validateBody(gemActivitySchema), gems.updateActivity);
router.post('/admin/gem-activities/:activityId/archive', validateBody(archiveGemActivitySchema), gems.archiveActivity);
router.get('/admin/founder-inbox', validateQuery(founderInboxQuerySchema), founderInbox.list);
router.get('/admin/founder-inbox/:id', founderInbox.open);
router.patch('/admin/founder-inbox/:id', validateBody(founderMessageUpdateSchema), founderInbox.update);
router.get('/admin/founder-inbox/:id/attachments/:index', founderInbox.attachment);
// Messages to every Volunteer with the app (super admin): in the app's list and as a phone push.
router.get('/admin/messages', messages.movementList);
router.post('/admin/messages', validateBody(movementMessageSchema), messages.movementSend);
// Audit log (super admin): the permanent record of who did what. Read only: nothing can change or delete it.
router.get('/admin/audit', validateQuery(auditQuerySchema), auditLog.list);
router.get('/admin/audit/filters', auditLog.filters);
router.get('/admin/audit/export', validateQuery(auditQuerySchema), auditLog.exportCsv);
router.get('/admin/audit/verify', auditLog.verify);

// Districts and chapters. Access is checked per call against the caller's portal roles:
// national/super admin, District Director (district), chapter leader (club).
router.get('/districts', authenticatePortal, clubs.portalListDistricts);
router.post('/districts', authenticatePortal, validateBody(createDistrictSchema), clubs.portalCreateDistrict);
router.patch('/districts/:districtId', authenticatePortal, validateBody(updateDistrictSchema), clubs.portalUpdateDistrict);

router.get('/clubs', authenticatePortal, validateQuery(portalListClubsQuerySchema), clubs.portalListClubs);
router.post('/clubs', authenticatePortal, validateBody(createClubSchema), clubs.portalCreateClub);
router.get('/clubs/sides', authenticatePortal, clubs.portalClubSides);
router.put('/clubs/shown-in-app', authenticatePortal, validateBody(clubsShownInAppSchema), clubs.portalSetClubsShownInApp);
router.put('/clubs/performing', authenticatePortal, validateBody(clubsPerformingSchema), clubs.portalSetClubsPerforming);
router.get('/clubs/:clubId', authenticatePortal, clubs.portalGetClub);
router.patch('/clubs/:clubId', authenticatePortal, validateBody(updateClubSchema), clubs.portalUpdateClub);
router.post('/clubs/:clubId/deactivate', authenticatePortal, validateBody(deactivateClubSchema), clubs.portalDeactivateClub);
router.post('/clubs/:clubId/activate', authenticatePortal, clubs.portalActivateClub);
router.delete('/clubs/:clubId', authenticatePortal, validateBody(deleteClubSchema), clubs.portalDeleteClub);

// Schools suggested by students at sign-up: District Directors (their district) and the national team.
router.get('/school-suggestions', authenticatePortal, clubs.listSchoolSuggestions);
router.post('/school-suggestions/:suggestionId/create-club', authenticatePortal, validateBody(createSchoolClubSchema), clubs.createSchoolClub);
router.post('/school-suggestions/:suggestionId/use-club', authenticatePortal, validateBody(useSchoolClubSchema), clubs.useSchoolClub);
router.post('/school-suggestions/:suggestionId/dismiss', authenticatePortal, clubs.dismissSchool);

// Volunteers of every club the caller can see, newest registration first.
router.get('/volunteers', authenticatePortal, validateQuery(listAllVolunteersQuerySchema), clubs.portalListAllVolunteers);
router.get('/volunteers/summary', authenticatePortal, validateQuery(allVolunteersSummaryQuerySchema), clubs.portalAllVolunteersSummary);

// Independent Volunteers: everyone without a club, looked after by the head office.
router.get('/volunteers/without-club/summary', authenticatePortal, independent.summary);
router.get('/volunteers/without-club/messages', authenticatePortal, independent.messageList);
router.post('/volunteers/without-club/messages', authenticatePortal, validateBody(clubMessageSchema), independent.messageSend);
router.get('/volunteers/without-club/messages/audience', authenticatePortal, validateQuery(messageAudienceQuerySchema), independent.messageAudience);
router.get('/volunteers/:userId', authenticatePortal, independent.get);
router.get('/volunteers/:userId/points', authenticatePortal, independent.points);
router.get('/volunteers/:userId/gems', authenticatePortal, independent.gems);
router.get('/volunteers/:userId/certificate', authenticatePortal, independent.certificate);
router.put('/volunteers/:userId/feed', authenticatePortal, validateBody(feedVisibilitySchema), independent.setFeed);
router.post('/volunteers/:userId/suspend', authenticatePortal, validateBody(optionalReasonSchema), independent.suspend);
router.post('/volunteers/:userId/activate', authenticatePortal, independent.activate);
router.post('/volunteers/:userId/independent', authenticatePortal, independent.makeIndependent);
router.post('/volunteers/:userId/place', authenticatePortal, validateBody(moveVolunteerSchema), independent.place);

// Any Volunteer, in a club or not: the head office verifies them by hand, with a comment, or takes it back.
router.post('/volunteers/:userId/verify', authenticatePortal, validateBody(verifyVolunteerSchema), clubs.verifyVolunteer);
router.post('/volunteers/:userId/unverify', authenticatePortal, validateBody(rejectRequestSchema), clubs.unverifyVolunteer);

const member = '/clubs/:clubId/volunteers/:membershipId';
router.get('/clubs/:clubId/volunteers', authenticatePortal, validateQuery(listClubVolunteersQuerySchema), clubs.portalListVolunteers);
router.get(member, authenticatePortal, clubs.portalGetVolunteer);
router.get(`${member}/points`, authenticatePortal, points.volunteerPoints);
router.get(`${member}/gems`, authenticatePortal, gems.volunteerGems);
router.get(`${member}/certificate`, authenticatePortal, points.volunteerCertificate);
router.post(`${member}/approve`, authenticatePortal, clubs.approve);
router.post(`${member}/reject`, authenticatePortal, validateBody(rejectRequestSchema), clubs.reject);
// Verified student profiles: leaders confirm a student ID, or send it back with a reason.
router.post(`${member}/verify-student`, authenticatePortal, validateBody(verifyStudentSchema), clubs.verifyStudent);
router.post(`${member}/reject-student-id`, authenticatePortal, validateBody(rejectRequestSchema), clubs.rejectStudentId);
router.post(`${member}/unverify-student`, authenticatePortal, validateBody(rejectRequestSchema), clubs.unverifyStudent);
router.post(`${member}/suspend`, authenticatePortal, validateBody(optionalReasonSchema), clubs.suspend);
router.post(`${member}/activate`, authenticatePortal, clubs.activate);
router.post(`${member}/remove`, authenticatePortal, validateBody(optionalReasonSchema), clubs.remove);
// Hide a Volunteer from the app's Feed with a reason, or let them show again (Coordinator and above).
router.put(`${member}/feed`, authenticatePortal, validateBody(feedVisibilitySchema), clubs.setFeedVisibility);
router.post(`${member}/move`, authenticatePortal, validateBody(moveVolunteerSchema), clubs.move);

router.get('/clubs/:clubId/leaders', authenticatePortal, clubs.portalListLeaders);
router.post('/clubs/:clubId/leaders', authenticatePortal, validateBody(addLeaderSchema), clubs.portalAddLeader);
router.patch('/clubs/:clubId/leaders/:roleId', authenticatePortal, validateBody(updateLeaderSchema), clubs.portalUpdateLeader);
router.delete('/clubs/:clubId/leaders/:roleId', authenticatePortal, clubs.portalRemoveLeader);
// Projects: chapter leaders draft and send; District Directors approve or reject.
const project = '/projects/:projectId';
router.get('/projects', authenticatePortal, validateQuery(portalListProjectsQuerySchema), projects.portalList);
router.post('/projects', authenticatePortal, validateBody(createProjectSchema), projects.create);
router.post('/national-projects', authenticatePortal, validateBody(createNationalProjectSchema), projects.createNational);
router.get('/projects/:projectId/volunteer-search', authenticatePortal, projects.searchVolunteers);
router.put('/projects/:projectId/districts', authenticatePortal, validateBody(projectDistrictsSchema), projects.setDistricts);
router.get(project, authenticatePortal, projects.portalGet);
router.patch(project, authenticatePortal, validateBody(updateProjectSchema), projects.update);
router.delete(project, authenticatePortal, projects.remove);
router.post(`${project}/submit`, authenticatePortal, projects.submit);
router.post(`${project}/withdraw`, authenticatePortal, projects.withdraw);
router.post(`${project}/approve`, authenticatePortal, validateBody(approveProjectSchema), projects.approve);
router.put(`${project}/points`, authenticatePortal, validateBody(projectPointsSchema), projects.setPoints);
router.post(`${project}/reject`, authenticatePortal, validateBody(rejectProjectSchema), projects.reject);
router.post(`${project}/cancel`, authenticatePortal, validateBody(cancelProjectSchema), projects.cancel);
// District Director or above: suspend a fake or unethical project (points reversed), or lift it.
router.post(`${project}/suspend`, authenticatePortal, validateBody(suspensionSchema), projects.suspend);
router.post(`${project}/lift-suspension`, authenticatePortal, validateBody(suspensionSchema), projects.liftSuspension);
// Move the time or place of an approved project (Volunteers going and the District Director are told).
router.put(`${project}/schedule`, authenticatePortal, validateBody(scheduleChangeSchema), projects.changeSchedule);
router.put(`${project}/rsvp-closed`, authenticatePortal, validateBody(rsvpClosedSchema), projects.setRsvp);
router.get(`${project}/volunteers`, authenticatePortal, projects.portalVolunteers);
router.post(`${project}/volunteers/:userId/mark-here`, authenticatePortal, projects.markHere);

// Reports (chapter leader journey 5, District Director journey 3)
router.get('/reports/export', authenticatePortal, validateQuery(exportReportsQuerySchema), dashboards.reportsCsv);
router.get('/reports', authenticatePortal, validateQuery(listReportsQuerySchema), reports.list);
router.get(`${project}/report`, authenticatePortal, reports.get);
router.get(`${project}/report/pdf`, authenticatePortal, reports.pdf);
router.put(`${project}/report`, authenticatePortal, validateBody(reportFieldsSchema), reports.save);
router.post(`${project}/report/submit`, authenticatePortal, reports.submit);
router.post(`${project}/report/send-back`, authenticatePortal, validateBody(sendBackSchema), reports.sendBack);
router.post(`${project}/report/approve`, authenticatePortal, validateBody(approveReportSchema), reports.approve);
router.put(`${project}/report/marks`, authenticatePortal, validateBody(marksDraftSchema), reports.saveMarks);
router.post(`${project}/report/marks/correct`, authenticatePortal, validateBody(correctMarksSchema), reports.correctMarks);
router.put(`${project}/attendance/:userId`, authenticatePortal, validateBody(fixAttendanceSchema), reports.fixAttendance);
router.put(`${project}/feedback/:feedbackId`, authenticatePortal, validateBody(highlightSchema), reports.highlight);

// Publishing finished projects to social media and the websites (Social Media Managers, super admin).
router.get('/publishing', authenticatePortal, validateQuery(listPublishingQuerySchema), publishing.list);
router.get('/publishing/:projectId', authenticatePortal, publishing.get);
router.put('/publishing/:projectId', authenticatePortal, validateBody(savePublishingSchema), publishing.save);
router.post('/publishing/:projectId/write', authenticatePortal, publishing.write);
router.post('/publishing/:projectId/publish', authenticatePortal, validateBody(publishSchema), publishing.publish);
router.put('/publishing/:projectId/not-publishing', authenticatePortal, validateBody(notPublishingSchema), publishing.notPublishing);
router.post('/publication-posts/:postId/check', authenticatePortal, validateBody(checkPostSchema), publishing.checkPost);

// Portal uploads (project cover, partner logos, documents): the file is the raw request body.
const PORTAL_UPLOAD_FOLDERS = ['project-photos', 'project-flyers', 'report-photos', 'report-files', 'partner-logos', 'excellence-evidence', 'excellence-private', 'publish-photos'] as const;
router.post(
  '/media/upload',
  authenticatePortal,
  express.raw({ type: ['image/*', 'application/pdf', 'application/msword', 'application/vnd.*', 'text/csv', 'video/mp4'], limit: env.storage.maxUploadBytes }),
  (req, res, next) => {
    const folder = String(req.query.folder ?? '');
    if (!(PORTAL_UPLOAD_FOLDERS as readonly string[]).includes(folder)) {
      next(new BadRequestError(`folder must be one of: ${PORTAL_UPLOAD_FOLDERS.join(', ')}.`));
      return;
    }
    if (!Buffer.isBuffer(req.body)) {
      next(new BadRequestError('Send the file as the request body with its Content-Type'));
      return;
    }
    storage
      .uploadDirect(folder as storage.MediaFolder, String(req.headers['content-type'] ?? '').split(';')[0], req.body)
      // Restricted evidence: no public URL, only "private:<key>" that the API signs on request.
      .then((file) => res.status(201).json(storage.isPrivateFolder(folder as storage.MediaFolder) ? { key: file.key, publicUrl: `private:${file.key}` } : file))
      .catch(next);
  },
);

// Gems (chapter leader journey 8). Leaders review; District Directors only view.
// Recommendation letters: the chapter's leaders approve; District Directors and national view.
router.get('/letters', authenticatePortal, validateQuery(letterListQuerySchema), awards.listLetters);
router.get('/letters/:letterId', authenticatePortal, awards.getLetter);
router.post('/letters/:letterId/approve', authenticatePortal, validateBody(approveLetterSchema), awards.approveLetter);
router.post('/letters/:letterId/reject', authenticatePortal, validateBody(rejectLetterSchema), awards.rejectLetter);
router.get('/letters/:letterId/pdf', authenticatePortal, awards.letterPdf);
// Volunteer of the month: District Directors (or national) pick from ranked candidates.
router.get('/month/candidates', authenticatePortal, validateQuery(candidatesQuerySchema), awards.candidates);
router.get('/month/chapter', authenticatePortal, validateQuery(chapterMonthQuerySchema), awards.chapterMonth);
router.get('/month/awards', authenticatePortal, validateQuery(monthAwardsQuerySchema), awards.listMonthAwards);
router.post('/month/awards', authenticatePortal, validateBody(chooseWinnerSchema), awards.chooseWinner);
router.delete('/month/awards/:awardId', authenticatePortal, awards.removeWinner);
// Leaders see the gem table when reviewing claims.
router.get('/gem-activities', authenticatePortal, gems.listActivities);
// Volunteers without a club: the head office reviews their claims.
router.get('/gems/no-club', authenticatePortal, validateQuery(clubGemsQuerySchema), gems.noClubGems);
router.get('/clubs/:clubId/gems', authenticatePortal, validateQuery(clubGemsQuerySchema), gems.clubGems);
router.get('/gem-claims/:claimId', authenticatePortal, gems.getClaim);
router.post('/gem-claims/:claimId/approve', authenticatePortal, validateBody(approveGemSchema), gems.approve);
router.post('/gem-claims/:claimId/reject', authenticatePortal, validateBody(rejectGemSchema), gems.reject);
router.post('/gem-claims/:claimId/undo', authenticatePortal, gems.undo);
router.put('/gem-claims/:claimId/gems', authenticatePortal, validateBody(editGemsSchema), gems.editGems);

// Notifications: bell list, personal channel (in-app or email), chapter and district alert switches.
router.get('/notifications', authenticatePortal, validateQuery(portalNotificationsQuerySchema), notifications.portalList);
router.post('/notifications/read-all', authenticatePortal, notifications.portalReadAll);
router.post('/notifications/:id/read', authenticatePortal, notifications.portalReadOne);
router.get('/me/notification-channel', authenticatePortal, notifications.getChannel);
router.put('/me/notification-channel', authenticatePortal, validateBody(notificationChannelSchema), notifications.setChannel);
router.get('/clubs/:clubId/alerts', authenticatePortal, notifications.getClubAlerts);
router.put('/clubs/:clubId/alerts', authenticatePortal, validateBody(alertSwitchSchema), notifications.setClubAlert);
router.get('/districts/:districtId/alerts', authenticatePortal, notifications.getDistrictAlerts);
router.put('/districts/:districtId/alerts', authenticatePortal, validateBody(alertSwitchSchema), notifications.setDistrictAlert);

// Dashboards: chapter leader (one chapter) and District Director (district, or all for national).
router.get('/dashboard/clubs/:clubId', authenticatePortal, validateQuery(dashboardQuerySchema), dashboards.club);
router.get('/dashboard/district', authenticatePortal, validateQuery(dashboardQuerySchema), dashboards.district);
router.get('/retention', authenticatePortal, validateQuery(retentionQuerySchema), dashboards.retention);

// Chapter messages to its own Volunteers; push messages need the coordinator's approval.
router.get('/clubs/:clubId/messages', authenticatePortal, messages.list);
router.post('/clubs/:clubId/messages', authenticatePortal, validateBody(clubMessageSchema), messages.send);
router.get('/clubs/:clubId/messages/audience', authenticatePortal, validateQuery(messageAudienceQuerySchema), messages.audience);
router.get('/message-approvals', authenticatePortal, messages.approvals);
router.post('/messages/:messageId/approve', authenticatePortal, messages.approve);
router.post('/messages/:messageId/reject', authenticatePortal, validateBody(rejectMessageSchema), messages.reject);

// Exco and board per term (coordinator and above appoint), and the blacklist (District Director and above).
router.get('/clubs/:clubId/positions', authenticatePortal, validateQuery(positionsQuerySchema), positions.list);
router.post('/clubs/:clubId/positions', authenticatePortal, validateBody(appointPositionSchema), positions.appoint);
router.patch('/positions/:positionId', authenticatePortal, validateBody(updatePositionSchema), positions.update);
router.post('/positions/:positionId/status', authenticatePortal, validateBody(positionStatusSchema), positions.setStatus);
router.get('/blacklist', authenticatePortal, positions.blacklistList);
router.post('/volunteers/:userId/blacklist', authenticatePortal, validateBody(blacklistSchema), positions.blacklistAdd);
router.post('/volunteers/:userId/unblacklist', authenticatePortal, positions.blacklistLift);

// Project organizing committee (chapter leaders), manual points (coordinator and above; over 100 needs the DD).
router.post(`${project}/committee`, authenticatePortal, validateBody(committeeRoleSchema), positions.addCommitteeRole);
router.patch('/committee/:roleId', authenticatePortal, validateBody(updateCommitteeRoleSchema), positions.updateCommitteeRole);
router.delete('/committee/:roleId', authenticatePortal, positions.removeCommitteeRole);
router.post('/clubs/:clubId/bonus-points', authenticatePortal, validateBody(bonusPointsSchema), positions.awardBonus);
// Volunteers without a club: the head office gives them.
router.get('/volunteers/:userId/bonus-points', authenticatePortal, positions.bonusesWithoutClub);
router.post('/volunteers/:userId/bonus-points', authenticatePortal, validateBody(bonusPointsSchema), positions.awardBonusWithoutClub);
router.get('/bonus-approvals', authenticatePortal, positions.bonusApprovals);
router.post('/bonus-points/:bonusId/approve', authenticatePortal, positions.approveBonus);
router.post('/bonus-points/:bonusId/reject', authenticatePortal, validateBody(rejectBonusSchema), positions.rejectBonus);
router.post('/bonus-points/:bonusId/delete', authenticatePortal, requireSuperAdmin, validateBody(rejectBonusSchema), positions.deleteBonus);

// Old app history: Coordinators and above find old records and link them to a Volunteer; District
// Directors unlink; the national team corrects marks.
router.get('/old-app', authenticatePortal, oldApp.overview);
router.get('/old-app/matches', authenticatePortal, oldApp.matches);
router.get('/old-app/volunteers', authenticatePortal, validateQuery(oldAppSearchSchema), oldApp.search);
router.get('/old-app/volunteers/:oldId', authenticatePortal, oldApp.record);
router.post('/old-app/requests/:requestId/reject', authenticatePortal, validateBody(oldAppReasonSchema), oldApp.rejectRequest);
router.put('/old-app/entries/:entryId', authenticatePortal, validateBody(oldAppCorrectSchema), oldApp.correctEntry);
router.get('/old-app/not-joined', authenticatePortal, validateQuery(oldAppNotJoinedSchema), oldApp.notJoined);
router.get('/old-app/projects', authenticatePortal, oldApp.projects);
router.put('/old-app/projects/:oldProjectId', authenticatePortal, validateBody(oldAppProjectSchema), oldApp.decideProject);
// Two accounts of one person: District Directors and the head office join them, the head office can undo it.
router.get('/volunteers/:userId/accounts', authenticatePortal, validateQuery(joinSearchSchema), joins.accounts);
router.get('/volunteers/:userId/accounts/:otherId', authenticatePortal, joins.compare);
router.post('/volunteers/:userId/join', authenticatePortal, validateBody(joinAccountsSchema), joins.join);
router.post('/volunteers/:userId/accounts/:joinId/undo', authenticatePortal, validateBody(oldAppReasonSchema), joins.undo);

router.get('/volunteers/:userId/old-app', authenticatePortal, oldApp.volunteer);
router.post('/volunteers/:userId/old-app/link', authenticatePortal, validateBody(oldAppLinkSchema), oldApp.link);
router.post('/volunteers/:userId/old-app/unlink', authenticatePortal, validateBody(oldAppUnlinkSchema), oldApp.unlink);
router.post('/volunteers/:userId/old-app/not-same', authenticatePortal, validateBody(oldAppNotSameSchema), oldApp.notSame);

// Partner registry (President+ registers and edits, the District Director approves) and project partners.
router.get('/partners', authenticatePortal, validateQuery(listPartnersQuerySchema), partners.list);
router.post('/partners', authenticatePortal, validateBody(createPartnerSchema), partners.create);
router.get('/partner-approvals', authenticatePortal, partners.approvals);
router.patch('/partners/:partnerId', authenticatePortal, validateBody(updatePartnerSchema), partners.update);
router.post('/partners/:partnerId/approve', authenticatePortal, partners.approve);
router.post('/partners/:partnerId/reject', authenticatePortal, validateBody(partnerRejectSchema), partners.reject);
router.post(`${project}/partners`, authenticatePortal, validateBody(projectPartnerSchema), partners.addToProject);
router.put('/project-partners/:linkId', authenticatePortal, validateBody(projectPartnerEditSchema), partners.updateOnProject);
router.delete('/project-partners/:linkId', authenticatePortal, partners.removeFromProject);
router.post('/project-partners/:linkId/approve', authenticatePortal, partners.approveLink);
router.post('/project-partners/:linkId/reject', authenticatePortal, validateBody(partnerRejectSchema), partners.rejectLink);

// Compulsory meetings: Saturday Exco (chapter Coordinator and above record) and Sunday
// Coordinators (District Director records). Dates are YYYY-MM-DD, checked in the service.
router.get('/meetings', authenticatePortal, validateQuery(meetingsQuerySchema), meetings.overview);
router.get('/meetings/exco/:date', authenticatePortal, validateQuery(meetingsQuerySchema), meetings.exco);
router.get('/meetings/exco/:date/clubs/:clubId', authenticatePortal, meetings.excoClub);
router.put('/meetings/exco/:date/clubs/:clubId', authenticatePortal, validateBody(excoAttendanceSchema), meetings.saveExcoClub);
router.get('/meetings/coordinators/:date', authenticatePortal, validateQuery(meetingsQuerySchema), meetings.coordinators);
router.put('/meetings/coordinators/:date', authenticatePortal, validateBody(coordinatorsAttendanceSchema), meetings.saveCoordinators);
router.get('/clubs/:clubId/meetings', authenticatePortal, validateQuery(meetingsQuerySchema), meetings.clubRecord);

// Project Excellence Rating System (ZPERS).
router.use('/excellence', excellenceRoutes);

export default router;
