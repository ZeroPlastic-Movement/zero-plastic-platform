import { Request, Response, NextFunction } from 'express';
import * as invites from '../services/inviteService';
import * as activity from '../services/activityService';
import * as publicProfiles from '../services/publicProfileService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

/** "Share my profile": the Volunteer's public profile link and a ready-to-send message. */
export const myPublicProfile = asyncHandler(async (req, res) => {
  res.json(await publicProfiles.myPublicProfileLink(req.user!.sub));
});

export const myInvite = asyncHandler(async (req, res) => {
  res.json(await invites.myInvite(req.user!.sub));
});

export const useInviteCode = asyncHandler(async (req, res) => {
  res.json(await invites.useInviteCode(req.user!.sub, req.body.code));
});

export const myProjects = asyncHandler(async (req, res) => {
  res.json(await activity.myProjects(req.user!.sub, (req.query.when as 'UPCOMING' | 'PAST' | 'ALL') ?? 'ALL'));
});

export const leaderboards = asyncHandler(async (req, res) => {
  res.json(await activity.leaderboards(req.user!.sub, req.query.year ? Number(req.query.year) : undefined));
});
