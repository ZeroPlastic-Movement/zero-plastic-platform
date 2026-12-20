import { Request, Response, NextFunction } from 'express';
import * as rewards from '../services/rewardService';
import { loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;
const asyncHandler = (fn: Handler) => (req: Request, res: Response, next: NextFunction): void => {
  fn(req, res, next).catch(next);
};
const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

// Volunteer app
export const list = asyncHandler(async (req, res) => {
  res.json(await rewards.listForVolunteer(req.user!.sub));
});
export const redeem = asyncHandler(async (req, res) => {
  res.status(201).json(await rewards.redeem(req.user!.sub, req.params.rewardId));
});
export const mine = asyncHandler(async (req, res) => {
  res.json(await rewards.myRedemptions(req.user!.sub));
});

// Super admin
export const adminList = asyncHandler(async (req, res) => {
  res.json(await rewards.adminList(await access(req)));
});
export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await rewards.createReward(await access(req), req.body));
});
export const update = asyncHandler(async (req, res) => {
  res.json(await rewards.updateReward(await access(req), req.params.rewardId, req.body));
});
export const redemptions = asyncHandler(async (req, res) => {
  res.json(await rewards.adminRedemptions(await access(req), req.query as never));
});
export const markUsed = asyncHandler(async (req, res) => {
  res.json(await rewards.markUsed(await access(req), req.params.redemptionId));
});
export const cancel = asyncHandler(async (req, res) => {
  res.json(await rewards.cancelRedemption(await access(req), req.params.redemptionId, req.body.reason));
});
