import { Request, Response, NextFunction } from 'express';
import * as points from '../services/pointsService';
import { loadPortalAccess } from '../services/portalAccess';
import { myVerification as volunteerVerification } from '../services/volunteerVerificationService';
import { requireVerifiedStudent } from '../services/studentVerificationService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

export function sendPdf(res: Response, file: { filename: string; pdf: Buffer }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  // Lets the portal read the file name across origins.
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.pdf);
}

// ---------- volunteer app ----------

export const myPoints = asyncHandler(async (req, res) => {
  res.json(await points.pointsOverview(req.user!.sub, new Date(), req.query.oldApp === 'apart'));
});

/** Verified Volunteer or not, and how many check-ins are left. */
export const myVerification = asyncHandler(async (req, res) => {
  res.json(await volunteerVerification(req.user!.sub));
});

export const myCertificateSeen = asyncHandler(async (req, res) => {
  await points.markCertificateSeen(req.user!.sub);
  res.status(204).end();
});

export const myCertificate = asyncHandler(async (req, res) => {
  // University chapter Volunteers verify their student profile first (Nish, 21 Dec 2026).
  await requireVerifiedStudent(req.user!.sub, 'download your certificate');
  sendPdf(res, await points.certificatePdf(req.user!.sub));
});

// ---------- portal ----------

export const volunteerPoints = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  res.json(await points.portalVolunteerPoints(access, req.params.clubId, req.params.membershipId));
});

export const volunteerCertificate = asyncHandler(async (req, res) => {
  const access = await loadPortalAccess(req.portalUser!.sub);
  sendPdf(res, await points.portalCertificatePdf(access, req.params.clubId, req.params.membershipId));
});
