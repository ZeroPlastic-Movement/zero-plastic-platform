import { Request, Response, NextFunction } from 'express';
import * as gems from '../services/gemService';
import { loadPortalAccess } from '../services/portalAccess';
import * as activities from '../services/gemActivityService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

async function access(req: Request) {
  return loadPortalAccess(req.portalUser!.sub);
}

// ---------- volunteer app ----------

export const myGems = asyncHandler(async (req, res) => {
  res.json(await gems.myGems(req.user!.sub, req.query.status as never));
});

export const myClaim = asyncHandler(async (req, res) => {
  res.json(await gems.myClaim(req.user!.sub, req.params.claimId));
});

export const submit = asyncHandler(async (req, res) => {
  res.status(201).json(await gems.submitClaim(req.user!.sub, req.body));
});

export const welcomeSeen = asyncHandler(async (req, res) => {
  await activities.welcomeBonusSeen(req.user!.sub);
  res.status(204).end();
});

// ---------- portal ----------

export const clubGems = asyncHandler(async (req, res) => {
  res.json(await gems.clubGems(await access(req), req.params.clubId, req.query as never));
});

export const noClubGems = asyncHandler(async (req, res) => {
  res.json(await gems.clubGems(await access(req), null, req.query as never));
});

export const getClaim = asyncHandler(async (req, res) => {
  res.json(await gems.getClaim(await access(req), req.params.claimId));
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await gems.approveClaim(await access(req), req.params.claimId, req.body.gems));
});

export const reject = asyncHandler(async (req, res) => {
  res.json(await gems.rejectClaim(await access(req), req.params.claimId, req.body.reason, req.body.note));
});

export const undo = asyncHandler(async (req, res) => {
  res.json(await gems.undoReview(await access(req), req.params.claimId));
});

export const editGems = asyncHandler(async (req, res) => {
  res.json(await gems.editGems(await access(req), req.params.claimId, req.body.gems, req.body.reason));
});

export const volunteerGems = asyncHandler(async (req, res) => {
  res.json(await gems.volunteerGems(await access(req), req.params.clubId, req.params.membershipId));
});

// ---------- gem table ----------

export const myActivities = asyncHandler(async (req, res) => {
  res.json(await activities.myActivities(req.user!.sub));
});

export const listActivities = asyncHandler(async (req, res) => {
  res.json({ activities: await activities.listActivities(req.query.archived === 'true') });
});

export const createActivity = asyncHandler(async (req, res) => {
  res.status(201).json(await activities.createActivity(req.body));
});

export const updateActivity = asyncHandler(async (req, res) => {
  res.json(await activities.updateActivity(req.params.activityId, req.body));
});

export const archiveActivity = asyncHandler(async (req, res) => {
  res.json(await activities.archiveActivity(req.params.activityId, req.body.archived));
});
