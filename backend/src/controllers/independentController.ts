import { Request, Response, NextFunction } from 'express';
import * as independent from '../services/independentService';
import * as messages from '../services/messageService';
import { loadPortalAccess } from '../services/portalAccess';
import { sendPdf } from './pointsController';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

export const summary = asyncHandler(async (req, res) => {
  res.json(await independent.withoutClubSummary(await access(req)));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await independent.getWithoutClub(await access(req), req.params.userId));
});

export const points = asyncHandler(async (req, res) => {
  res.json(await independent.pointsWithoutClub(await access(req), req.params.userId));
});

export const gems = asyncHandler(async (req, res) => {
  res.json(await independent.gemsWithoutClub(await access(req), req.params.userId));
});

export const certificate = asyncHandler(async (req, res) => {
  sendPdf(res, await independent.certificateWithoutClub(await access(req), req.params.userId));
});

export const setFeed = asyncHandler(async (req, res) => {
  res.json(await independent.feedWithoutClub(await access(req), req.params.userId, req.body));
});

export const suspend = asyncHandler(async (req, res) => {
  await independent.suspendWithoutClub(await access(req), req.params.userId, req.body.reason);
  res.status(204).end();
});

export const activate = asyncHandler(async (req, res) => {
  await independent.activateWithoutClub(await access(req), req.params.userId);
  res.status(204).end();
});

export const makeIndependent = asyncHandler(async (req, res) => {
  await independent.makeIndependent(await access(req), req.params.userId);
  res.status(204).end();
});

export const place = asyncHandler(async (req, res) => {
  res.json(await independent.placeInClub(await access(req), req.params.userId, req.body.toClubId));
});

// ---------- messages to Independent Volunteers ----------

export const messageList = asyncHandler(async (req, res) => {
  res.json(await messages.listWithoutClubMessages(await access(req)));
});

export const messageSend = asyncHandler(async (req, res) => {
  res.status(201).json(await messages.sendMessage(await access(req), null, req.body));
});

export const messageAudience = asyncHandler(async (req, res) => {
  res.json(await messages.audiencePreview(await access(req), null, req.query.audience as never, req.query.projectId as string | undefined));
});
