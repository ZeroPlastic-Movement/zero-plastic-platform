import { Request, Response, NextFunction } from 'express';
import * as reports from '../services/reportService';
import { reportPdf } from '../services/reportPdfService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

async function access(req: Request) {
  return loadPortalAccess(req.portalUser!.sub);
}

export const list = asyncHandler(async (req, res) => {
  res.json(await reports.listReports(await access(req), req.query as never));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await reports.getReport(await access(req), req.params.projectId));
});

export const save = asyncHandler(async (req, res) => {
  res.json(await reports.saveReport(await access(req), req.params.projectId, req.body));
});

export const submit = asyncHandler(async (req, res) => {
  res.json(await reports.submitReport(await access(req), req.params.projectId));
});

export const sendBack = asyncHandler(async (req, res) => {
  res.json(await reports.sendBack(await access(req), req.params.projectId, req.body));
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await reports.approveReport(await access(req), req.params.projectId, req.body));
});

export const saveMarks = asyncHandler(async (req, res) => {
  res.json(await reports.saveMarksDraft(await access(req), req.params.projectId, req.body));
});

export const correctMarks = asyncHandler(async (req, res) => {
  res.json(await reports.correctReportMarks(await access(req), req.params.projectId, req.body));
});

export const fixAttendance = asyncHandler(async (req, res) => {
  res.json(await reports.fixAttendance(await access(req), req.params.projectId, req.params.userId, req.body));
});

export const highlight = asyncHandler(async (req, res) => {
  res.json(await reports.setFeedbackHighlighted(await access(req), req.params.projectId, req.params.feedbackId, req.body.highlighted));
});

// Volunteer app
export const feedback = asyncHandler(async (req, res) => {
  res.status(201).json(await reports.giveFeedback(req.user!.sub, req.params.projectId, req.body));
});

export const pdf = asyncHandler(async (req, res) => {
  const file = await reportPdf(await access(req), req.params.projectId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.pdf);
});
