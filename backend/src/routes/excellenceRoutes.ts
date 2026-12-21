import { Router } from 'express';
import { authenticatePortal } from '../middleware/portalAuthMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import * as x from '../controllers/excellenceController';
import * as s from '../utils/excellenceSchemas';

// Project Excellence Rating System (ZPERS), mounted at /portal/excellence.
const router = Router();
for (const p of ['projectId', 'objectiveId', 'revisionId', 'evidenceId', 'followUpId', 'clarificationId', 'assignmentId', 'flagId', 'meetingId', 'frameworkId', 'portalUserId', 'clubId', 'awardId', 'candidateId']) {
  router.param(p, requireUuidParam);
}
router.use(authenticatePortal);
const project = '/projects/:projectId';

// Catalogue, framework versions and the evaluation panel (super admin edits)
router.get('/catalogue', x.catalogue);
router.get('/frameworks', x.listFrameworks);
router.post('/frameworks', validateBody(s.frameworkDraftSchema), x.createFramework);
router.patch('/frameworks/:frameworkId', validateBody(s.frameworkUpdateSchema), x.updateFramework);
router.post('/frameworks/:frameworkId/activate', validateBody(s.frameworkActivateSchema), x.activateFramework);
router.post('/frameworks/:frameworkId/retire', x.retireFramework);
router.delete('/frameworks/:frameworkId', x.deleteFramework);
router.get('/panel', x.listPanel);
router.put('/panel/:portalUserId', validateBody(s.panelSchema), x.setPanel);

// Lists, dashboards and exports
router.get('/dashboard', validateQuery(s.analyticsQuerySchema), x.dashboard);
router.get('/projects', validateQuery(s.analyticsQuerySchema), x.projects);
router.get('/export/:kind', validateQuery(s.analyticsQuerySchema), x.exportCsv);
router.get('/clubs/:clubId/performance', x.clubPerformance);
router.get('/my-assignments', x.myAssignments);

// The Excellence report (club)
router.get(`${project}/report`, x.getReport);
router.put(`${project}/report`, validateBody(s.excellenceSaveSchema), x.saveReport);
router.put(`${project}/proposal`, validateBody(s.proposalSchema), x.saveProposal);
router.post(`${project}/report/submit`, validateBody(s.submitSchema), x.submitReport);
router.get(`${project}/report/versions/:version`, x.reportVersion);
router.put(`${project}/impacts`, validateBody(s.impactsSchema), x.saveImpacts);
router.post(`${project}/objectives`, validateBody(s.objectiveCreateSchema), x.addObjective);
router.patch('/objectives/:objectiveId', validateBody(s.objectiveUpdateSchema), x.updateObjective);
router.delete('/objectives/:objectiveId', validateBody(s.optionalReasonSchema), x.removeObjective);
router.post('/revisions/:revisionId/decide', validateBody(s.revisionDecisionSchema), x.decideRevision);
router.post(`${project}/evidence`, validateBody(s.evidenceSchema), x.addEvidence);
router.delete('/evidence/:evidenceId', x.removeEvidence);
router.get('/evidence/:evidenceId/download', x.evidenceDownload);
router.post(`${project}/follow-ups`, validateBody(s.followUpCreateSchema), x.addFollowUp);
router.patch('/follow-ups/:followUpId', validateBody(s.followUpUpdateSchema), x.updateFollowUp);
router.delete('/follow-ups/:followUpId', x.removeFollowUp);
router.post('/follow-ups/:followUpId/verify', validateBody(s.followUpVerifySchema), x.verifyFollowUp);

// Review workflow (national team)
router.post(`${project}/review/start`, x.startReview);
router.post(`${project}/clarifications`, validateBody(s.clarificationSchema), x.requestClarification);
router.post('/clarifications/:clarificationId/close', x.closeClarification);
router.post(`${project}/review/accept`, x.acceptReport);

// Evaluation
router.get(`${project}/case`, x.caseView);
router.get(`${project}/workspace`, x.evaluatorView);
router.post(`${project}/assignments`, validateBody(s.assignSchema), x.assign);
router.post('/assignments/:assignmentId/remove', validateBody(s.reasonSchema), x.removeAssignment);
router.post('/assignments/:assignmentId/conflict', validateBody(s.conflictSchema), x.declareConflict);
router.put('/assignments/:assignmentId/ratings', validateBody(s.ratingsSchema), x.saveRatings);
router.post('/assignments/:assignmentId/submit', x.submitEvaluation);
router.post('/moderation/:flagId/resolve', validateBody(s.moderationSchema), x.resolveModeration);
router.post(`${project}/meetings`, validateBody(s.meetingSchema), x.scheduleMeeting);
router.patch('/meetings/:meetingId', validateBody(s.meetingUpdateSchema), x.updateMeeting);
router.post(`${project}/verifications`, validateBody(s.verificationSchema), x.addVerification);
router.post(`${project}/material-change/ack`, x.acknowledgeChange);
router.post(`${project}/stage`, validateBody(s.stageSchema), x.setStage);
router.post(`${project}/approve`, validateBody(s.approvalSchema), x.approve);
router.post(`${project}/publish`, x.publish);
router.post(`${project}/reopen`, validateBody(s.reasonSchema), x.reopen);
router.get(`${project}/result`, x.result);
router.get(`${project}/result/pdf`, x.resultPdfFile);

// Compliance and investigations (national team only)
router.get('/compliance', validateQuery(s.complianceQuerySchema), x.listFlags);
router.post(`${project}/compliance`, validateBody(s.complianceSchema), x.raiseFlag);
router.patch('/compliance/:flagId', validateBody(s.complianceUpdateSchema), x.updateFlag);

// Awards and leaderboards
router.get('/awards', x.listAwards);
router.post('/awards', validateBody(s.awardSchema), x.createAward);
router.post('/awards/standard', validateBody(s.standardAwardsSchema), x.standardAwards);
router.get('/awards/:awardId', x.getAward);
router.patch('/awards/:awardId', validateBody(s.awardUpdateSchema), x.updateAward);
router.post('/awards/:awardId/shortlist', x.shortlist);
router.post('/candidates/:candidateId/decide', validateBody(s.candidateDecisionSchema), x.decideCandidate);

export default router;
