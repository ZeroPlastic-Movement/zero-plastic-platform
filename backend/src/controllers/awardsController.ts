import { Request, Response, NextFunction } from 'express';
import * as letters from '../services/letterService';
import * as settings from '../services/settingsService';
import { loadPortalAccess } from '../services/portalAccess';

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
