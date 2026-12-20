import { Request, Response, NextFunction } from 'express';
import * as discoverService from '../services/discoverService';

export function discover(req: Request, res: Response, next: NextFunction): void {
  discoverService
    .discover(req.user!.sub, req.query as unknown as discoverService.DiscoverQuery)
    .then((r) => res.json(r))
    .catch(next);
}

export function options(_req: Request, res: Response): void {
  res.json(discoverService.options());
}
