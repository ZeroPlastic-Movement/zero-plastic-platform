import { Request, Response, NextFunction } from 'express';
import * as positions from '../services/positionService';
import * as blacklist from '../services/blacklistService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

export const list = asyncHandler(async (req, res) => {
  const term = req.query.term ? Number(req.query.term) : undefined;
  res.json(await positions.listPositions(await access(req), req.params.clubId, term));
});

export const appoint = asyncHandler(async (req, res) => {
  res.status(201).json(await positions.appointPosition(await access(req), req.params.clubId, req.body));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await positions.updatePosition(await access(req), req.params.positionId, req.body));
});

export const setStatus = asyncHandler(async (req, res) => {
  res.json(await positions.setPositionStatus(await access(req), req.params.positionId, req.body.status, req.body.reason));
});

export const mine = asyncHandler(async (req, res) => {
  res.json(await positions.positionsForUser(req.user!.sub));
});

export const blacklistList = asyncHandler(async (req, res) => {
  res.json(await blacklist.listBlacklist(await access(req)));
});

export const blacklistAdd = asyncHandler(async (req, res) => {
  await blacklist.blacklistVolunteer(await access(req), req.params.userId, req.body.reason);
  res.status(204).end();
});

export const blacklistLift = asyncHandler(async (req, res) => {
  await blacklist.liftBlacklist(await access(req), req.params.userId);
  res.status(204).end();
});

// ---------- project committee and manual points ----------

import * as committee from '../services/committeeService';
import * as bonus from '../services/bonusService';

export const addCommitteeRole = asyncHandler(async (req, res) => {
  res.status(201).json(await committee.addRole(await access(req), req.params.projectId, req.body));
});

export const updateCommitteeRole = asyncHandler(async (req, res) => {
  res.json(await committee.updateRole(await access(req), req.params.roleId, req.body));
});

export const removeCommitteeRole = asyncHandler(async (req, res) => {
  await committee.removeRole(await access(req), req.params.roleId);
  res.status(204).end();
});

export const awardBonus = asyncHandler(async (req, res) => {
  res.status(201).json(await bonus.awardBonus(await access(req), req.params.clubId, req.body));
});

export const awardBonusWithoutClub = asyncHandler(async (req, res) => {
  res.status(201).json(await bonus.awardBonus(await access(req), null, { ...req.body, userId: req.params.userId }));
});

export const bonusesWithoutClub = asyncHandler(async (req, res) => {
  res.json(await bonus.bonusesWithoutClub(await access(req), req.params.userId));
});

export const bonusApprovals = asyncHandler(async (req, res) => {
  res.json(await bonus.bonusApprovals(await access(req)));
});

export const approveBonus = asyncHandler(async (req, res) => {
  await bonus.approveBonus(await access(req), req.params.bonusId);
  res.status(204).end();
});

export const rejectBonus = asyncHandler(async (req, res) => {
  await bonus.rejectBonus(await access(req), req.params.bonusId, req.body.reason);
  res.status(204).end();
});

export const deleteBonus = asyncHandler(async (req, res) => {
  await bonus.deleteBonus(await access(req), req.params.bonusId, req.body.reason);
  res.status(204).end();
});
