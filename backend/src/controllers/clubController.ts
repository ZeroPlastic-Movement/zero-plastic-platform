import { ClubType } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import * as clubService from '../services/clubService';
import * as feed from '../services/feedService';
import * as clubAdmin from '../services/clubAdminService';
import { loadPortalAccess } from '../services/portalAccess';
import * as schools from '../services/schoolService';
import * as studentVerify from '../services/studentVerificationService';
import * as volunteerVerify from '../services/volunteerVerificationService';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// ---------- volunteer app ----------

export const listDistricts = asyncHandler(async (_req, res) => {
  res.json(await clubService.listDistricts());
});

export const listClubs = asyncHandler(async (req, res) => {
  const { type, districtId, q } = req.query as { type?: ClubType; districtId?: string; q?: string };
  res.json(await clubService.listJoinableClubs({ type, districtId, q }));
});

export const getClub = asyncHandler(async (req, res) => {
  res.json(await clubService.getClubDetails(req.params.clubId));
});

export const myState = asyncHandler(async (req, res) => {
  res.json(await clubService.getMyClubState(req.user!.sub));
});

export const myClub = asyncHandler(async (req, res) => {
  res.json(await clubService.getMyClub(req.user!.sub));
});

export const join = asyncHandler(async (req, res) => {
  const result = await clubService.joinClub(req.user!.sub, req.params.clubId, req.body);
  res.status(result.status === 'ACTIVE' ? 201 : 202).json(result);
});

export const goIndependent = asyncHandler(async (req, res) => {
  res.json(await clubService.goIndependent(req.user!.sub));
});

export const suggestSchool = asyncHandler(async (req, res) => {
  res.status(201).json(await clubService.suggestSchool(req.user!.sub, req.body));
});

export const cancelRequest = asyncHandler(async (req, res) => {
  await clubService.cancelJoinRequest(req.user!.sub);
  res.status(204).send();
});

// ---------- web portal ----------

async function access(req: Request) {
  return loadPortalAccess(req.portalUser!.sub);
}

export const portalListDistricts = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listDistricts(await access(req)));
});

export const portalCreateDistrict = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.createDistrict(await access(req), req.body));
});

export const portalUpdateDistrict = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.updateDistrict(await access(req), req.params.districtId, req.body));
});

export const portalListClubs = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listClubs(await access(req), req.query as never));
});

export const portalClubSides = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.clubSides(await access(req)));
});

export const portalCreateClub = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.createClub(await access(req), req.body));
});

// Schools suggested by students, waiting for a club.
export const listSchoolSuggestions = asyncHandler(async (req, res) => {
  res.json(await schools.listSuggestions(await access(req)));
});

export const createSchoolClub = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.createClub(await access(req), { ...req.body, type: 'SCHOOL' }, req.params.suggestionId));
});

export const useSchoolClub = asyncHandler(async (req, res) => {
  res.json(await schools.useExistingClub(await access(req), req.params.suggestionId, req.body.clubId));
});

export const dismissSchool = asyncHandler(async (req, res) => {
  await schools.dismissSuggestion(await access(req), req.params.suggestionId);
  res.status(204).send();
});

export const portalGetClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.getClub(await access(req), req.params.clubId));
});

export const portalUpdateClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.updateClub(await access(req), req.params.clubId, req.body));
});

export const portalSetClubsShownInApp = asyncHandler(async (req, res) => {
  const result = await clubAdmin.setClubsShownInApp(await access(req), req.body);
  // The audit log keeps the request body: add the names so the entry is readable.
  req.body = { ...req.body, clubNames: result.clubs.map((c) => c.name) };
  res.json(result);
});

export const portalSetClubsPerforming = asyncHandler(async (req, res) => {
  const result = await clubAdmin.setClubsPerforming(await access(req), req.body);
  req.body = { ...req.body, clubNames: result.clubs.map((c) => c.name) };
  res.json(result);
});

export const portalDeactivateClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.deactivateClub(await access(req), req.params.clubId, req.body));
});

export const portalActivateClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.activateClub(await access(req), req.params.clubId));
});

export const portalDeleteClub = asyncHandler(async (req, res) => {
  await clubAdmin.deleteClub(await access(req), req.params.clubId, req.body.confirmName);
  res.status(204).send();
});

export const portalListVolunteers = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listClubVolunteers(await access(req), req.params.clubId, req.query as never));
});

export const portalListAllVolunteers = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listAllVolunteers(await access(req), req.query as never));
});

export const portalAllVolunteersSummary = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.allVolunteersSummary(await access(req), req.query as never));
});

export const portalGetVolunteer = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.getClubVolunteer(await access(req), req.params.clubId, req.params.membershipId));
});

export const setFeedVisibility = asyncHandler(async (req, res) => {
  res.json(await feed.setFeedVisibility(await access(req), req.params.clubId, req.params.membershipId, req.body));
});

type MembershipAction = (a: Awaited<ReturnType<typeof loadPortalAccess>>, clubId: string, id: string, body: Record<string, string>) => Promise<void>;

function membershipAction(fn: MembershipAction) {
  return asyncHandler(async (req, res) => {
    await fn(await access(req), req.params.clubId, req.params.membershipId, req.body ?? {});
    res.status(204).send();
  });
}

export const approve = membershipAction((a, c, id) => clubAdmin.approveRequest(a, c, id));
export const reject = membershipAction((a, c, id, b) => clubAdmin.rejectRequest(a, c, id, b.reason));
export const suspend = membershipAction((a, c, id, b) => clubAdmin.suspendVolunteer(a, c, id, b.reason));
export const activate = membershipAction((a, c, id) => clubAdmin.activateVolunteer(a, c, id));
export const remove = membershipAction((a, c, id, b) => clubAdmin.removeVolunteer(a, c, id, b.reason));
export const move = membershipAction((a, c, id, b) => clubAdmin.moveVolunteer(a, c, id, b.toClubId));
// Verified student profiles (university chapters).
export const verifyStudent = membershipAction((a, c, id, b) => studentVerify.verifyStudent(a, c, id, b.note, b.studentId));
export const rejectStudentId = membershipAction((a, c, id, b) => studentVerify.rejectStudentId(a, c, id, b.reason));
export const unverifyStudent = membershipAction((a, c, id, b) => studentVerify.unverifyStudent(a, c, id, b.reason));

// Any Volunteer, verified by hand by the head office.
export const verifyVolunteer = asyncHandler(async (req, res) => {
  await volunteerVerify.verifyByHand(await loadPortalAccess(req.portalUser!.sub), req.params.userId, req.body.note);
  res.status(204).end();
});

export const unverifyVolunteer = asyncHandler(async (req, res) => {
  await volunteerVerify.unverifyByHand(await loadPortalAccess(req.portalUser!.sub), req.params.userId, req.body.reason);
  res.status(204).end();
});

// ---------- Volunteer app: verify my student profile ----------

export const myStudentVerification = asyncHandler(async (req, res) => {
  res.json(await studentVerify.getMyVerification(req.user!.sub));
});

export const requestStudentEmailCode = asyncHandler(async (req, res) => {
  res.json(await studentVerify.requestStudentEmailCode(req.user!.sub, req.body.email));
});

export const confirmStudentEmailCode = asyncHandler(async (req, res) => {
  res.json(await studentVerify.confirmStudentEmailCode(req.user!.sub, req.body.code));
});

export const submitStudentId = asyncHandler(async (req, res) => {
  res.json(await studentVerify.submitStudentId(req.user!.sub, req.body.studentId));
});

export const portalListLeaders = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listLeaders(await access(req), req.params.clubId));
});

export const portalAddLeader = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.addLeader(await access(req), req.params.clubId, req.body));
});

export const portalUpdateLeader = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.updateLeader(await access(req), req.params.clubId, req.params.roleId, req.body));
});

export const portalRemoveLeader = asyncHandler(async (req, res) => {
  await clubAdmin.removeLeader(await access(req), req.params.clubId, req.params.roleId);
  res.status(204).send();
});
