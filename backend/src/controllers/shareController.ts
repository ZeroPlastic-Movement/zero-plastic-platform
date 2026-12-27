import { Request, Response, NextFunction } from 'express';
import * as share from '../services/shareService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export const mine = asyncHandler(async (req, res) => {
  res.json(await share.myShare(req.user!.sub));
});

export const seen = asyncHandler(async (req, res) => {
  await share.markShareSeen(req.user!.sub, req.body.level);
  res.status(204).end();
});

export const picture = asyncHandler(async (req, res) => {
  const jpeg = await share.sharePicture(req.user!.sub, req.params.card, req.query.ask === 'photo');
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(jpeg);
});
