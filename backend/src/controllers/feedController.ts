import { Request, Response, NextFunction } from 'express';
import * as feedService from '../services/feedService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export const feed = asyncHandler(async (req, res) => {
  const { offset, limit } = req.query as unknown as { offset: number; limit: number };
  res.json(await feedService.myFeed(req.user!.sub, Number(offset), Number(limit)));
});

export const search = asyncHandler(async (req, res) => {
  res.json(await feedService.searchFeed(req.user!.sub, String(req.query.q)));
});

export const settings = asyncHandler(async (req, res) => {
  res.json(await feedService.mySettings(req.user!.sub));
});

export const changeSettings = asyncHandler(async (req, res) => {
  res.json(await feedService.changeMySettings(req.user!.sub, req.body.show));
});

export const person = asyncHandler(async (req, res) => {
  res.json(await feedService.personProfile(req.user!.sub, req.params.personId));
});

export const sayThanks = asyncHandler(async (req, res) => {
  await feedService.sayThanks(req.user!.sub, req.params.personId, req.body.kind);
  res.status(204).end();
});

export const report = asyncHandler(async (req, res) => {
  await feedService.reportPerson(req.user!.sub, req.params.personId, req.body);
  res.status(204).end();
});

export const unblock = asyncHandler(async (req, res) => {
  await feedService.unblock(req.user!.sub, req.params.personId);
  res.status(204).end();
});
