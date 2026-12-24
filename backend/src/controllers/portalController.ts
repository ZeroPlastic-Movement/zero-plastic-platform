import { Request, Response, NextFunction } from 'express';
import * as portalAuthService from '../services/portalAuthService';
import * as portalAdminService from '../services/portalAdminService';
import * as demoData from '../services/demoDataService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// ---- /portal/auth ----

export const login = asyncHandler(async (req, res) => {
  res.status(200).json(await portalAuthService.login(req.body.email, req.body.password));
});

export const refresh = asyncHandler(async (req, res) => {
  res.status(200).json(await portalAuthService.refreshTokens(req.body.refreshToken));
});

export const logout = asyncHandler(async (req, res) => {
  await portalAuthService.logout(req.body.refreshToken);
  res.status(204).send();
});

export const me = asyncHandler(async (req, res) => {
  res.status(200).json(await portalAuthService.getMe(req.portalUser!.sub));
});

export const forgotPassword = asyncHandler(async (req, res) => {
  await portalAuthService.requestPasswordReset(req.body.email);
  res.status(202).json({ message: 'If this email has a portal account, a reset link is on its way' });
});

export const setPassword = asyncHandler(async (req, res) => {
  await portalAuthService.setPasswordWithToken(req.body.token, req.body.password);
  res.status(204).send();
});

// ---- /portal/admin/users (super admin) ----

export const createUser = asyncHandler(async (req, res) => {
  const { user } = await portalAdminService.createPortalUser(req.portalUser!.sub, req.body);
  // The link is emailed, never returned over the API.
  res.status(201).json(user);
});

export const listUsers = asyncHandler(async (req, res) => {
  const { status, q } = req.query as { status?: 'ACTIVE' | 'DISABLED'; q?: string };
  res.status(200).json(await portalAdminService.listPortalUsers({ status, q }));
});

export const updateUser = asyncHandler(async (req, res) => {
  res.status(200).json(await portalAdminService.updatePortalUser(req.portalUser!.sub, req.params.id, req.body));
});

export const setRoles = asyncHandler(async (req, res) => {
  res.status(200).json(await portalAdminService.setPortalRoles(req.params.id, req.body.roles));
});

export const resendLink = asyncHandler(async (req, res) => {
  await portalAdminService.resendSetPasswordLink(req.params.id);
  res.status(202).json({ message: 'Link sent' });
});

/** The body carries the role id, so the audit log can name who was appointed. */
export const appointLeader = asyncHandler(async (req, res) => {
  res.status(201).json(await portalAdminService.appointClubLeader(req.portalUser!.sub, req.params.clubId, req.body));
});

export const removeLeader = asyncHandler(async (req, res) => {
  await portalAdminService.removeClubLeader(req.portalUser!.sub, req.params.clubId, req.params.roleId);
  res.status(204).send();
});

export const searchAppointees = asyncHandler(async (req, res) => {
  res.json(await portalAdminService.searchAppointees(String(req.query.q)));
});

export const demoStatus = asyncHandler(async (_req, res) => {
  res.json(await demoData.getDemoStatus());
});

export const createDemo = asyncHandler(async (req, res) => {
  res.status(201).json(await demoData.createDemoData(req.portalUser!.sub));
});

export const removeDemo = asyncHandler(async (req, res) => {
  await demoData.removeDemoData(req.portalUser!.sub);
  res.status(204).send();
});
