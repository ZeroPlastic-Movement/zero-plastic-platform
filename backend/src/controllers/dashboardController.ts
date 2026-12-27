import { Request, Response, NextFunction } from 'express';
import * as dashboards from '../services/dashboardService';
import { ClubSide, loadPortalAccess } from '../services/portalAccess';
import * as retentionService from '../services/retentionService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export const club = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  res.json(await dashboards.clubDashboard(access, req.params.clubId, req.query.month as string | undefined));
});

export const district = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  res.json(await dashboards.districtDashboard(access, req.query.districtId as string | undefined, req.query.month as string | undefined, new Date(), req.query.clubs as ClubSide | undefined));
});

export const reportsCsv = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  const file = await dashboards.reportsCsv(access, req.query as never);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.csv);
});

export const retention = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  res.json(await retentionService.retention(access, req.query as never));
});
