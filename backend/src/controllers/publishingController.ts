import { Request, Response, NextFunction } from 'express';
import * as publishing from '../services/publishingService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

export const list = asyncHandler(async (req, res) => {
  res.json(await publishing.listPublishing(await access(req), req.query as never));
});

export const get = asyncHandler(async (req, res) => {
  res.json(await publishing.getPublishing(await access(req), req.params.projectId));
});

export const save = asyncHandler(async (req, res) => {
  res.json(await publishing.savePublishing(await access(req), req.params.projectId, req.body));
});

export const write = asyncHandler(async (req, res) => {
  res.json(await publishing.writeAgain(await access(req), req.params.projectId));
});

export const publish = asyncHandler(async (req, res) => {
  res.json(await publishing.publish(await access(req), req.params.projectId, req.body));
});

export const notPublishing = asyncHandler(async (req, res) => {
  res.json(await publishing.setNotPublishing(await access(req), req.params.projectId, req.body.notPublishing));
});

export const checkPost = asyncHandler(async (req, res) => {
  res.json(await publishing.checkPost(await access(req), req.params.postId, req.body.online));
});
