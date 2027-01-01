import { Request, Response, NextFunction } from 'express';
import * as oldApp from '../services/oldAppService';
import * as oldInvites from '../services/oldAppInviteService';
import { loadPortalAccess } from '../services/portalAccess';
import type { OldAppDump } from '../services/oldAppImport';
import { oldAppDumpSchema } from '../utils/schemas';
import { BadRequestError } from '../utils/errors';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

const access = (req: Request) => loadPortalAccess(req.portalUser!.sub);

function oldId(req: Request): number {
  const id = Number(req.params.oldId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new BadRequestError('This old record link isn’t valid.');
  return id;
}

/** The portal reads the old database file in the browser and sends only the records needed. ?save=true keeps them. */
export const importDump = asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw new BadRequestError('Choose the old app’s database file.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(req.body.toString('utf8'));
  } catch {
    throw new BadRequestError('This file couldn’t be read.');
  }
  const { value, error } = oldAppDumpSchema.validate(parsed, { convert: false });
  if (error) throw new BadRequestError(`This file couldn’t be read: ${error.message}`);
  res.json(await oldApp.importDump(value as OldAppDump, req.query.save === 'true', req.portalUser!.sub));
});

export const setLive = asyncHandler(async (req, res) => {
  res.json(await oldApp.setLive(req.body.live, req.portalUser!.sub));
});

export const deletedRecords = asyncHandler(async (_req, res) => {
  res.json(await oldApp.deletedRecords());
});

export const restoreDeleted = asyncHandler(async (req, res) => {
  const { person, reason } = req.body;
  // The audit log is permanent, so it gets the old number and the reason, never the personal details.
  req.body = { oldId: oldId(req), reason };
  await oldApp.restoreDeleted(oldId(req), person);
  res.status(204).end();
});

export const invites = asyncHandler(async (_req, res) => {
  res.json(await oldInvites.invitesPage());
});

export const setInvites = asyncHandler(async (req, res) => {
  res.json(await oldInvites.setInvites(req.body.on, req.portalUser!.sub));
});

export const testInvite = asyncHandler(async (req, res) => {
  res.json(await oldInvites.sendTestInvite(req.portalUser!.sub));
});

export const overview = asyncHandler(async (req, res) => {
  res.json(await oldApp.overview(await access(req)));
});

export const matches = asyncHandler(async (req, res) => {
  res.json(await oldApp.matches(await access(req)));
});

export const search = asyncHandler(async (req, res) => {
  res.json(await oldApp.search(await access(req), String(req.query.q)));
});

export const record = asyncHandler(async (req, res) => {
  res.json(await oldApp.record(await access(req), oldId(req)));
});

export const volunteer = asyncHandler(async (req, res) => {
  res.json(await oldApp.volunteerOldApp(await access(req), req.params.userId));
});

export const link = asyncHandler(async (req, res) => {
  res.json(await oldApp.linkByHand(await access(req), req.params.userId, req.body.oldId, req.body.note));
});

export const unlink = asyncHandler(async (req, res) => {
  res.json(await oldApp.unlink(await access(req), req.params.userId, req.body.oldId, req.body.reason));
});

export const notSame = asyncHandler(async (req, res) => {
  await oldApp.notSamePerson(await access(req), req.params.userId, req.body.oldId);
  res.status(204).end();
});

export const rejectRequest = asyncHandler(async (req, res) => {
  await oldApp.rejectRequest(await access(req), req.params.requestId, req.body.reason);
  res.status(204).end();
});

export const correctEntry = asyncHandler(async (req, res) => {
  await oldApp.correctEntry(await access(req), req.params.entryId, req.body.points, req.body.reason);
  res.status(204).end();
});

export const notJoined = asyncHandler(async (req, res) => {
  const { q, projects: which, page, pageSize } = req.query;
  res.json(await oldApp.notJoined(await access(req), { q: String(q ?? ''), withProjects: which !== 'any', page: Number(page ?? 1), pageSize: Number(pageSize ?? 25) }));
});

export const projects = asyncHandler(async (req, res) => {
  res.json(await oldApp.projects(await access(req)));
});

export const decideProject = asyncHandler(async (req, res) => {
  const id = Number(req.params.oldProjectId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new BadRequestError('Old project not found.');
  await oldApp.decideProject(await access(req), id, req.body.counted, req.body.reason);
  res.status(204).end();
});

// ---------- volunteer app ----------

export const ask = asyncHandler(async (req, res) => {
  res.status(201).json(await oldApp.askForHistory(req.user!.sub, req.body));
});
