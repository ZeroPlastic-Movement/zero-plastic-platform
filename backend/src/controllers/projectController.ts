import { Request, Response, NextFunction } from 'express';
import * as projects from '../services/projectService';
import * as participation from '../services/participationService';
import * as suspension from '../services/suspensionService';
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

// ---------- web portal ----------

export const portalList = asyncHandler(async (req, res) => {
  res.json(await projects.listForPortal(await access(req), req.query as never));
});

export const portalGet = asyncHandler(async (req, res) => {
  res.json(await projects.getProject(await access(req), req.params.projectId));
});

export const create = asyncHandler(async (req, res) => {
  const { clubId, ...fields } = req.body;
  res.status(201).json(await projects.createDraft(await access(req), clubId, fields));
});

export const createNational = asyncHandler(async (req, res) => {
  const { districtIds, ...fields } = req.body;
  res.status(201).json(await projects.createNationalDraft(await access(req), districtIds, fields));
});

export const setDistricts = asyncHandler(async (req, res) => {
  res.json(await projects.setProjectDistricts(await access(req), req.params.projectId, req.body.districtIds));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await projects.updateDraft(await access(req), req.params.projectId, req.body));
});

export const remove = asyncHandler(async (req, res) => {
  await projects.deleteProject(await access(req), req.params.projectId);
  res.status(204).send();
});

export const submit = asyncHandler(async (req, res) => {
  res.json(await projects.submitForReview(await access(req), req.params.projectId));
});

export const withdraw = asyncHandler(async (req, res) => {
  res.json(await projects.withdraw(await access(req), req.params.projectId));
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await projects.approve(await access(req), req.params.projectId, req.body ?? {}));
});

export const setPoints = asyncHandler(async (req, res) => {
  res.json(await projects.setPoints(await access(req), req.params.projectId, req.body.fixedPoints));
});

export const reject = asyncHandler(async (req, res) => {
  res.json(await projects.reject(await access(req), req.params.projectId, req.body.reason, req.body.note));
});

export const cancel = asyncHandler(async (req, res) => {
  res.json(await projects.cancel(await access(req), req.params.projectId, req.body.reason, req.body.note));
});

export const suspend = asyncHandler(async (req, res) => {
  res.json(await suspension.suspendProject(await access(req), req.params.projectId, req.body.reason));
});

export const liftSuspension = asyncHandler(async (req, res) => {
  res.json(await suspension.liftSuspension(await access(req), req.params.projectId, req.body.reason));
});

export const setRsvp = asyncHandler(async (req, res) => {
  res.json(await projects.setRsvpClosed(await access(req), req.params.projectId, req.body.closed));
});

// ---------- volunteer app ----------

export const list = asyncHandler(async (req, res) => {
  res.json(await projects.listForVolunteer(req.user!.sub, req.query as never));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await projects.getForVolunteer(req.user!.sub, req.params.projectId));
});

// ---------- RSVP and event day ----------

export const rsvp = asyncHandler(async (req, res) => {
  res.json(await participation.setRsvp(req.user!.sub, req.params.projectId, req.body.status, req.body.cantGoReason, req.body.answers));
});

export const checkIn = asyncHandler(async (req, res) => {
  res.json(await participation.checkIn(req.user!.sub, req.params.projectId, req.body.latitude, req.body.longitude));
});

export const checkOut = asyncHandler(async (req, res) => {
  res.json(await participation.checkOut(req.user!.sub, req.params.projectId, req.body.confirmEarly, new Date(), { latitude: req.body.latitude, longitude: req.body.longitude }));
});

export const portalVolunteers = asyncHandler(async (req, res) => {
  res.json(await participation.projectVolunteers(await access(req), req.params.projectId));
});

export const markHere = asyncHandler(async (req, res) => {
  res.json(await participation.markHere(await access(req), req.params.projectId, req.params.userId));
});

export const searchVolunteers = asyncHandler(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
  res.json(await projects.searchVolunteers(await access(req), req.params.projectId, q || undefined));
});

export const changeSchedule = asyncHandler(async (req, res) => {
  res.json(await projects.changeSchedule(await access(req), req.params.projectId, req.body));
});

export const calendarIcs = asyncHandler(async (req, res) => {
  const { filename, ics } = await projects.projectIcs(req.params.projectId);
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(ics);
});
