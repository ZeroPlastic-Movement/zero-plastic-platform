import { Request, Response, NextFunction } from 'express';
import { loadPortalAccess, PortalAccess } from '../services/portalAccess';
import * as report from '../services/excellence/reportService';
import * as evaluation from '../services/excellence/evaluationService';
import * as framework from '../services/excellence/frameworkService';
import * as analytics from '../services/excellence/analyticsService';
import * as awards from '../services/excellence/awardsService';
import * as compliance from '../services/excellence/complianceService';
import { resultPdf } from '../services/excellence/pdfService';
import { BadRequestError } from '../utils/errors';

// Project Excellence Rating System (ZPERS) endpoints under /portal/excellence.
// Every handler loads the caller's portal access; permissions are checked in the services.

type Handler = (req: Request, res: Response, access: PortalAccess) => Promise<unknown>;

function handle(fn: Handler, status = 200) {
  return (req: Request, res: Response, next: NextFunction): void => {
    loadPortalAccess(req.portalUser!.sub)
      .then((access) => fn(req, res, access))
      .then((body) => {
        if (body !== undefined && !res.headersSent) res.status(status).json(body);
      })
      .catch(next);
  };
}

const P = (req: Request) => req.params.projectId;
const filters = (req: Request): analytics.Filters => {
  const q = req.query as Record<string, unknown>;
  const u = q.universities;
  return { ...(q as analytics.Filters), universities: u === undefined ? undefined : Array.isArray(u) ? (u as string[]) : [u as string] };
};

// catalogue, framework and panel
export const catalogue = handle((_req, _res, a) => framework.catalogue(a));
export const listFrameworks = handle((_req, _res, a) => framework.listFrameworks(a));
export const createFramework = handle((req, _res, a) => framework.createDraft(a, req.body), 201);
export const updateFramework = handle((req, _res, a) => framework.updateDraft(a, req.params.frameworkId, req.body));
export const activateFramework = handle((req, _res, a) => framework.activate(a, req.params.frameworkId, req.body.effectiveFrom));
export const retireFramework = handle((req, _res, a) => framework.retire(a, req.params.frameworkId));
export const deleteFramework = handle((req, _res, a) => framework.deleteDraft(a, req.params.frameworkId));
export const listPanel = handle((_req, _res, a) => evaluation.listPanel(a));
export const setPanel = handle((req, _res, a) => evaluation.setPanelMember(a, req.params.portalUserId, req.body));

// the report (club)
export const getReport = handle((req, _res, a) => report.getExcellence(a, P(req)));
export const saveReport = handle((req, _res, a) => report.saveReport(a, P(req), req.body));
export const saveProposal = handle((req, _res, a) => report.saveProposal(a, P(req), req.body));
export const addObjective = handle((req, _res, a) => report.addObjective(a, P(req), req.body), 201);
export const updateObjective = handle((req, _res, a) => report.updateObjective(a, req.params.objectiveId, req.body));
export const removeObjective = handle((req, _res, a) => report.removeObjective(a, req.params.objectiveId, req.body?.reason));
export const decideRevision = handle((req, _res, a) => report.decideRevision(a, req.params.revisionId, req.body.approve, req.body.note));
export const saveImpacts = handle((req, _res, a) => report.saveImpacts(a, P(req), req.body.rows));
export const addEvidence = handle((req, _res, a) => report.addEvidence(a, P(req), req.body), 201);
export const removeEvidence = handle((req, _res, a) => report.removeEvidence(a, req.params.evidenceId));
export const evidenceDownload = handle((req, _res, a) => report.evidenceDownload(a, req.params.evidenceId));
export const addFollowUp = handle((req, _res, a) => report.addFollowUp(a, P(req), req.body), 201);
export const updateFollowUp = handle((req, _res, a) => report.updateFollowUp(a, req.params.followUpId, req.body));
export const removeFollowUp = handle((req, _res, a) => report.removeFollowUp(a, req.params.followUpId));
export const verifyFollowUp = handle((req, _res, a) => report.verifyFollowUp(a, req.params.followUpId, req.body));
export const submitReport = handle((req, _res, a) => report.submitReport(a, P(req), req.body));
export const reportVersion = handle((req, _res, a) => {
  const v = Number(req.params.version);
  if (!Number.isInteger(v) || v < 1) throw new BadRequestError('Bad version');
  return report.reportVersion(a, P(req), v);
});

// review workflow (national team)
export const startReview = handle((req, _res, a) => report.startReview(a, P(req)));
export const requestClarification = handle((req, _res, a) => report.requestClarification(a, P(req), req.body), 201);
export const closeClarification = handle((req, _res, a) => report.closeClarification(a, req.params.clarificationId));
export const acceptReport = handle((req, _res, a) => report.acceptReport(a, P(req)));

// evaluation
export const caseView = handle((req, _res, a) => evaluation.caseView(a, P(req)));
export const evaluatorView = handle((req, _res, a) => evaluation.evaluatorView(a, P(req)));
export const myAssignments = handle((_req, _res, a) => evaluation.myAssignments(a));
export const assign = handle((req, _res, a) => evaluation.assignEvaluator(a, P(req), req.body), 201);
export const removeAssignment = handle((req, _res, a) => evaluation.removeAssignment(a, req.params.assignmentId, req.body.reason));
export const declareConflict = handle((req, _res, a) => evaluation.declareConflict(a, req.params.assignmentId, req.body));
export const saveRatings = handle((req, _res, a) => evaluation.saveRatings(a, req.params.assignmentId, req.body));
export const submitEvaluation = handle((req, _res, a) => evaluation.submitEvaluation(a, req.params.assignmentId));
export const resolveModeration = handle((req, _res, a) => evaluation.resolveModeration(a, req.params.flagId, req.body));
export const scheduleMeeting = handle((req, _res, a) => evaluation.scheduleMeeting(a, P(req), req.body), 201);
export const updateMeeting = handle((req, _res, a) => evaluation.updateMeeting(a, req.params.meetingId, req.body));
export const addVerification = handle((req, _res, a) => evaluation.addVerification(a, P(req), req.body), 201);
export const acknowledgeChange = handle((req, _res, a) => evaluation.acknowledgeMaterialChange(a, P(req)));
export const setStage = handle((req, _res, a) => evaluation.setStage(a, P(req), req.body.stage, req.body.reason));
export const approve = handle((req, _res, a) => evaluation.approveEvaluation(a, P(req), req.body));
export const publish = handle((req, _res, a) => evaluation.publishEvaluation(a, P(req)));
export const reopen = handle((req, _res, a) => evaluation.reopenEvaluation(a, P(req), req.body.reason));
export const result = handle((req, _res, a) => evaluation.clubResult(a, P(req)));
export const resultPdfFile = handle(async (req, res, a) => {
  const file = await resultPdf(a, P(req));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.pdf);
  return undefined;
});

// compliance
export const listFlags = handle((req, _res, a) => compliance.listFlags(a, req.query.status as never));
export const raiseFlag = handle((req, _res, a) => compliance.raiseFlag(a, P(req), req.body), 201);
export const updateFlag = handle((req, _res, a) => compliance.updateFlag(a, req.params.flagId, req.body));

// analytics and exports
export const dashboard = handle((req, _res, a) => analytics.dashboard(a, filters(req)));
export const projects = handle((req, _res, a) => analytics.projectList(a, filters(req)));
export const clubPerformance = handle((req, _res, a) => analytics.clubPerformance(a, req.params.clubId));
export const exportCsv = handle(async (req, res, a) => {
  const kind = String(req.params.kind) as analytics.ExportKind;
  if (!(analytics.EXPORTS as readonly string[]).includes(kind)) throw new BadRequestError(`Export must be one of: ${analytics.EXPORTS.join(', ')}.`);
  const file = await analytics.exportCsv(a, kind, filters(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.csv);
  return undefined;
});

// awards
export const listAwards = handle((_req, _res, a) => awards.listAwards(a));
export const createAward = handle((req, _res, a) => awards.createAward(a, req.body), 201);
export const standardAwards = handle((req, _res, a) => awards.addStandardAwards(a, req.body.year), 201);
export const getAward = handle((req, _res, a) => awards.getAward(a, req.params.awardId));
export const updateAward = handle((req, _res, a) => awards.updateAward(a, req.params.awardId, req.body));
export const shortlist = handle((req, _res, a) => awards.generateShortlist(a, req.params.awardId));
export const decideCandidate = handle((req, _res, a) => awards.decideCandidate(a, req.params.candidateId, req.body));
