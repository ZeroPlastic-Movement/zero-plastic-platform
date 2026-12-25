import { Request, Response, NextFunction } from 'express';
import * as messages from '../services/messageService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

export const list = asyncHandler(async (req, res) => {
  res.json(await messages.listClubMessages(await access(req), req.params.clubId));
});

export const send = asyncHandler(async (req, res) => {
  res.status(201).json(await messages.sendMessage(await access(req), req.params.clubId, req.body));
});

export const audience = asyncHandler(async (req, res) => {
  res.json(
    await messages.audiencePreview(await access(req), req.params.clubId, req.query.audience as never, req.query.projectId as string | undefined),
  );
});

export const approvals = asyncHandler(async (req, res) => {
  res.json(await messages.approvalsFor(await access(req)));
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await messages.approveMessage(await access(req), req.params.messageId));
});

export const reject = asyncHandler(async (req, res) => {
  res.json(await messages.rejectMessage(await access(req), req.params.messageId, req.body.reason));
});

export const mine = asyncHandler(async (req, res) => {
  res.json(await messages.myMessage(req.user!.sub, req.params.id));
});

export const movementList = asyncHandler(async (req, res) => {
  res.json(await messages.listMovementMessages(await access(req)));
});

export const movementSend = asyncHandler(async (req, res) => {
  res.status(201).json(await messages.sendMovementMessage(await access(req), req.body));
});
