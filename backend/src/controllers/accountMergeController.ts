import { Request, Response, NextFunction } from 'express';
import { loadPortalAccess } from '../services/portalAccess';
import * as merges from '../services/accountMergeService';
import { BadRequestError } from '../utils/errors';

type Handler = (req: Request, res: Response) => Promise<void>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction): void => {
  fn(req, res).catch(next);
};
const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id = (v: string) => {
  if (!UUID.test(v)) throw new BadRequestError('This link isn’t valid.');
  return v;
};

/** Accounts already joined into this one, and others that may be the same person (or found by `?q=`). */
export const accounts = handle(async (req, res) => {
  res.json(await merges.accountsOf(await access(req), id(req.params.userId), String(req.query.q ?? '')));
});

export const compare = handle(async (req, res) => {
  res.json(await merges.compareAccounts(await access(req), id(req.params.userId), id(req.params.otherId)));
});

export const join = handle(async (req, res) => {
  const { otherId, keepId, note } = req.body;
  res.json(await merges.joinAccounts(await access(req), id(req.params.userId), otherId, keepId, note));
});

export const undo = handle(async (req, res) => {
  await merges.undoJoin(await access(req), id(req.params.userId), id(req.params.joinId), req.body.reason);
  res.status(204).end();
});
