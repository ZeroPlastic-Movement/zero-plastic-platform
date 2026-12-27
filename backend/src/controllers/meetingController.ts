import { Request, Response, NextFunction } from 'express';
import * as meetings from '../services/meetingService';
import { ClubSide, loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);
const districtOf = (req: Request) => (req.query.districtId as string | undefined) || undefined;
const sideOf = (req: Request) => req.query.clubs as ClubSide | undefined;

export const overview = asyncHandler(async (req, res) => {
  res.json(await meetings.overview(await access(req), req.query.type === 'COORDINATORS' ? 'COORDINATORS' : 'EXCO', districtOf(req), sideOf(req)));
});

export const exco = asyncHandler(async (req, res) => {
  res.json(await meetings.excoMeeting(await access(req), req.params.date, districtOf(req), sideOf(req)));
});

export const excoClub = asyncHandler(async (req, res) => {
  res.json(await meetings.excoClubRecord(await access(req), req.params.date, req.params.clubId));
});

export const saveExcoClub = asyncHandler(async (req, res) => {
  res.json(await meetings.saveExcoClub(await access(req), req.params.date, req.params.clubId, req.body));
});

export const coordinators = asyncHandler(async (req, res) => {
  res.json(await meetings.coordinatorsMeeting(await access(req), req.params.date, districtOf(req), sideOf(req)));
});

export const saveCoordinators = asyncHandler(async (req, res) => {
  res.json(await meetings.saveCoordinators(await access(req), req.params.date, req.body.districtId, req.body.entries));
});

export const clubRecord = asyncHandler(async (req, res) => {
  const term = req.query.term ? Number(req.query.term) : undefined;
  res.json(await meetings.clubMeetingRecord(await access(req), req.params.clubId, term));
});
