import { Request, Response, NextFunction } from 'express';
import { RegistrationStatus } from '@prisma/client';
import * as registration from '../services/registrationService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// ---- public: /portal/register ----

export const checkLink = asyncHandler(async (req, res) => {
  res.json(await registration.checkLink(req.body.token));
});

export const register = asyncHandler(async (req, res) => {
  const { token, ...input } = req.body;
  res.status(201).json(await registration.register(token, input));
});

export const verify = asyncHandler(async (req, res) => {
  res.json(await registration.verifyEmail(req.body.token));
});

// ---- super admin: /portal/admin ----

export const listLinks = asyncHandler(async (_req, res) => {
  res.json(await registration.listLinks());
});

export const createLink = asyncHandler(async (req, res) => {
  res.status(201).json(await registration.createLink(req.portalUser!.sub, req.body));
});

export const revokeLink = asyncHandler(async (req, res) => {
  res.json(await registration.revokeLink(req.params.linkId));
});

export const list = asyncHandler(async (req, res) => {
  res.json(await registration.listRegistrations(req.query.status as RegistrationStatus | undefined));
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await registration.approve(req.portalUser!.sub, req.params.id, req.body));
});

export const reject = asyncHandler(async (req, res) => {
  await registration.reject(req.portalUser!.sub, req.params.id, req.body.reason);
  res.status(204).end();
});
