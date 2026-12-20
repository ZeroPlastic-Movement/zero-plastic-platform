import { Request, Response, NextFunction } from 'express';
import * as clubService from '../services/clubService';
import * as clubAdmin from '../services/clubAdminService';
import { loadPortalAccess } from '../services/portalAccess';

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
  const { type, districtId, q } = req.query as { type?: 'DISTRICT' | 'UNIVERSITY'; districtId?: string; q?: string };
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

export const portalCreateDistrictClubs = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.createDistrictClubs(await access(req), req.params.districtId, req.body.names));
});

export const portalUpdateDistrict = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.updateDistrict(await access(req), req.params.districtId, req.body));
});

export const portalListClubs = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.listClubs(await access(req), req.query as never));
});

export const portalCreateClub = asyncHandler(async (req, res) => {
  res.status(201).json(await clubAdmin.createClub(await access(req), req.body));
});

export const portalGetClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.getClub(await access(req), req.params.clubId));
});

export const portalUpdateClub = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.updateClub(await access(req), req.params.clubId, req.body));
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

export const portalGetVolunteer = asyncHandler(async (req, res) => {
  res.json(await clubAdmin.getClubVolunteer(await access(req), req.params.clubId, req.params.membershipId));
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
