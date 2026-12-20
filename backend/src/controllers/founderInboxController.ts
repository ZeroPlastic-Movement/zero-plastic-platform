import { Request, Response, NextFunction } from 'express';
import { FounderMessageKind, FounderMessageStatus } from '@prisma/client';
import * as inbox from '../services/founderInboxService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// ---- Volunteer app: /users/me/founder-messages ----

export const send = asyncHandler(async (req, res) => {
  res.status(201).json(await inbox.send(req.user!.sub, req.body));
});

export const mine = asyncHandler(async (req, res) => {
  res.json(await inbox.listMine(req.user!.sub));
});

// ---- Founder (super admin only): /portal/admin/founder-inbox ----

export const list = asyncHandler(async (req, res) => {
  res.json(await inbox.inbox(req.query as { status?: FounderMessageStatus; kind?: FounderMessageKind }));
});

export const open = asyncHandler(async (req, res) => {
  res.json(await inbox.open(req.params.id));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await inbox.update(req.params.id, req.body));
});

export const attachment = asyncHandler(async (req, res) => {
  const index = Number(req.params.index);
  res.json(await inbox.attachmentUrl(req.params.id, Number.isInteger(index) && index >= 0 ? index : -1));
});
