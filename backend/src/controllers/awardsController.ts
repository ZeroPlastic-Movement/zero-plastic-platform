import { Request, Response, NextFunction } from 'express';
import * as letters from '../services/letterService';
import * as settings from '../services/settingsService';
import * as month from '../services/monthService';
import { ClubSide, loadPortalAccess } from '../services/portalAccess';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;
const asyncHandler = (fn: Handler) => (req: Request, res: Response, next: NextFunction): void => {
  fn(req, res, next).catch(next);
};
const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

function sendPdf(res: Response, file: { filename: string; pdf: Buffer }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.pdf);
}

// ---------- volunteer app ----------
export const myLetters = asyncHandler(async (req, res) => {
  res.json(await letters.myLetters(req.user!.sub));
});
export const requestLetter = asyncHandler(async (req, res) => {
  res.status(201).json(await letters.requestLetter(req.user!.sub, req.body));
});
export const myLetterPdf = asyncHandler(async (req, res) => {
  sendPdf(res, await letters.myLetterPdf(req.user!.sub, req.params.letterId));
});

// ---------- portal ----------
export const listLetters = asyncHandler(async (req, res) => {
  res.json(await letters.listLetters(await access(req), req.query as never));
});
export const getLetter = asyncHandler(async (req, res) => {
  res.json(await letters.getLetter(await access(req), req.params.letterId));
});
export const approveLetter = asyncHandler(async (req, res) => {
  res.json(await letters.approveLetter(await access(req), req.params.letterId, req.body.note));
});
export const rejectLetter = asyncHandler(async (req, res) => {
  res.json(await letters.rejectLetter(await access(req), req.params.letterId, req.body.reason));
});
export const letterPdf = asyncHandler(async (req, res) => {
  sendPdf(res, await letters.portalLetterPdf(await access(req), req.params.letterId));
});

// ---------- super admin ----------
export const getSettings = asyncHandler(async (_req, res) => {
  res.json({ settings: await settings.listSettings() });
});
export const putSettings = asyncHandler(async (req, res) => {
  res.json({ settings: await settings.setSettings(req.body.values, req.portalUser!.sub) });
});

// ---------- Volunteer of the month ----------
export const myNomination = asyncHandler(async (req, res) => {
  res.json(await month.myNomination(req.user!.sub));
});
export const nominate = asyncHandler(async (req, res) => {
  res.json(await month.nominate(req.user!.sub, req.body.nomineeId, req.body.reason));
});
export const chapterVolunteers = asyncHandler(async (req, res) => {
  res.json({ volunteers: await month.chapterVolunteers(req.user!.sub, req.query.q as string | undefined) });
});
export const appMonthAwards = asyncHandler(async (req, res) => {
  res.json(await month.appAwards(req.user!.sub, req.query.month as string | undefined));
});
export const chapterMonth = asyncHandler(async (req, res) => {
  const q = req.query as { clubId: string; month?: string };
  res.json(await month.chapterMonth(await access(req), q.clubId, q.month ?? month.previousMonth()));
});
export const candidates = asyncHandler(async (req, res) => {
  const q = req.query as { districtId: string; month?: string; clubs?: ClubSide };
  res.json(await month.candidates(await access(req), q.districtId, q.month ?? month.previousMonth(), 20, q.clubs));
});
export const listMonthAwards = asyncHandler(async (req, res) => {
  res.json({ awards: await month.listAwards(req.query as never) });
});
export const chooseWinner = asyncHandler(async (req, res) => {
  res.status(201).json(await month.chooseWinner(await access(req), req.body));
});
export const removeWinner = asyncHandler(async (req, res) => {
  res.json(await month.removeWinner(await access(req), req.params.awardId));
});
