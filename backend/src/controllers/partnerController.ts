import { Request, Response, NextFunction } from 'express';
import * as partners from '../services/partnerService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

export const list = asyncHandler(async (req, res) => {
  res.json(await partners.listPartners(await access(req), req.query as never));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await partners.createPartner(await access(req), req.body));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await partners.updatePartner(await access(req), req.params.partnerId, req.body));
});

export const approve = asyncHandler(async (req, res) => {
  await partners.approvePartner(await access(req), req.params.partnerId);
  res.status(204).end();
});

export const reject = asyncHandler(async (req, res) => {
  await partners.rejectPartner(await access(req), req.params.partnerId, req.body.reason);
  res.status(204).end();
});

export const approvals = asyncHandler(async (req, res) => {
  res.json(await partners.partnerApprovals(await access(req)));
});

export const addToProject = asyncHandler(async (req, res) => {
  res.status(201).json(await partners.addProjectPartner(await access(req), req.params.projectId, req.body));
});

export const updateOnProject = asyncHandler(async (req, res) => {
  res.json(await partners.updateProjectPartner(await access(req), req.params.linkId, req.body));
});

export const removeFromProject = asyncHandler(async (req, res) => {
  await partners.removeProjectPartner(await access(req), req.params.linkId);
  res.status(204).end();
});

export const approveLink = asyncHandler(async (req, res) => {
  await partners.reviewProjectPartner(await access(req), req.params.linkId, true);
  res.status(204).end();
});

export const rejectLink = asyncHandler(async (req, res) => {
  await partners.reviewProjectPartner(await access(req), req.params.linkId, false, req.body.reason);
  res.status(204).end();
});
