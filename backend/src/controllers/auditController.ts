import { Request, Response, NextFunction } from 'express';
import * as audit from '../services/auditService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// Super admin only (mounted under /portal/admin).

export const list = asyncHandler(async (req, res) => {
  res.json(await audit.list(req.query as audit.AuditQuery));
});

export const filters = asyncHandler(async (_req, res) => {
  const [actions, actors] = await Promise.all([audit.actions(), audit.actors()]);
  res.json({ actions, actors });
});

export const exportCsv = asyncHandler(async (req, res) => {
  const file = await audit.exportCsv(req.query as audit.AuditQuery);
  // Taking a copy of the log is itself recorded.
  await audit.record({
    actor: await audit.portalActor(req.portalUser!.sub),
    action: 'GET /portal/admin/audit/export',
    method: 'GET',
    url: req.originalUrl,
    statusCode: 200,
    details: { ...(req.query as object), rows: file.count },
    ip: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.csv);
});

export const verify = asyncHandler(async (_req, res) => {
  res.json(await audit.verify());
});
