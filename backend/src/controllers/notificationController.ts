import { Request, Response, NextFunction } from 'express';
import * as notifications from '../services/notificationService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

async function access(req: Request) {
  return loadPortalAccess(req.portalUser!.sub);
}

function before(req: Request): string | undefined {
  const b = req.query.before as unknown;
  if (!b) return undefined;
  return b instanceof Date ? b.toISOString() : String(b);
}

// ---------- portal ----------

export const portalList = asyncHandler(async (req, res) => {
  res.json(await notifications.portalList(req.portalUser!.sub, (req.query.filter as 'all' | 'action') ?? 'all', before(req)));
});

export const portalReadAll = asyncHandler(async (req, res) => {
  await notifications.portalMarkRead(req.portalUser!.sub, null);
  res.status(204).end();
});

export const portalReadOne = asyncHandler(async (req, res) => {
  await notifications.portalMarkRead(req.portalUser!.sub, req.params.id);
  res.status(204).end();
});

export const getChannel = asyncHandler(async (req, res) => {
  res.json(await notifications.getPortalChannel(req.portalUser!.sub));
});

export const setChannel = asyncHandler(async (req, res) => {
  res.json(await notifications.setPortalChannel(req.portalUser!.sub, req.body.channel));
});

export const getClubAlerts = asyncHandler(async (req, res) => {
  res.json(await notifications.getClubAlerts(await access(req), req.params.clubId));
});

export const setClubAlert = asyncHandler(async (req, res) => {
  res.json(await notifications.setClubAlert(await access(req), req.params.clubId, req.body.type, req.body.on));
});

export const getDistrictAlerts = asyncHandler(async (req, res) => {
  res.json(await notifications.getDistrictAlerts(await access(req), req.params.districtId));
});

export const setDistrictAlert = asyncHandler(async (req, res) => {
  res.json(await notifications.setDistrictAlert(await access(req), req.params.districtId, req.body.type, req.body.on));
});

// ---------- volunteer app ----------

export const myList = asyncHandler(async (req, res) => {
  res.json(await notifications.myList(req.user!.sub, before(req)));
});

export const myReadAll = asyncHandler(async (req, res) => {
  await notifications.myMarkRead(req.user!.sub, null);
  res.status(204).end();
});

export const myReadOne = asyncHandler(async (req, res) => {
  await notifications.myMarkRead(req.user!.sub, req.params.id);
  res.status(204).end();
});

export const mySettings = asyncHandler(async (req, res) => {
  res.json(await notifications.getMySettings(req.user!.sub, req.query.feed === '1'));
});

export const setMySetting = asyncHandler(async (req, res) => {
  res.json(await notifications.setMySetting(req.user!.sub, req.body.type, req.body.on, req.query.feed === '1'));
});

export const savePushToken = asyncHandler(async (req, res) => {
  await notifications.savePushToken(req.user!.sub, req.body.token, req.body.platform);
  res.status(204).end();
});

export const deletePushToken = asyncHandler(async (req, res) => {
  await notifications.deletePushToken(req.user!.sub, req.body.token);
  res.status(204).end();
});
