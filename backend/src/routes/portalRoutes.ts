import { Router } from 'express';
import * as portal from '../controllers/portalController';
import * as clubs from '../controllers/clubController';
import * as projects from '../controllers/projectController';
import { authenticatePortal, requireSuperAdmin } from '../middleware/portalAuthMiddleware';
import { requireUuidParam, validateBody, validateQuery, refreshSchema } from '../utils/validators';
import {
  portalLoginSchema,
  portalForgotPasswordSchema,
  portalSetPasswordSchema,
  portalCreateUserSchema,
  portalUpdateUserSchema,
  portalSetRolesSchema,
  portalListUsersQuerySchema,
  createDistrictSchema,
  updateDistrictSchema,
  portalListClubsQuerySchema,
  createClubSchema,
  updateClubSchema,
  deactivateClubSchema,
  deleteClubSchema,
  listClubVolunteersQuerySchema,
  rejectRequestSchema,
  optionalReasonSchema,
  moveVolunteerSchema,
  addLeaderSchema,
  updateLeaderSchema,
  createProjectSchema,
  updateProjectSchema,
  rejectProjectSchema,
  cancelProjectSchema,
  rsvpClosedSchema,
  portalListProjectsQuerySchema,
} from '../utils/schemas';

// Web portal: separate login from the volunteer app.
const router = Router();
router.param('clubId', requireUuidParam);
router.param('membershipId', requireUuidParam);
router.param('districtId', requireUuidParam);
router.param('id', requireUuidParam);
router.param('roleId', requireUuidParam);
router.param('projectId', requireUuidParam);

router.post('/auth/login', validateBody(portalLoginSchema), portal.login);
router.post('/auth/refresh', validateBody(refreshSchema), portal.refresh);
router.post('/auth/logout', validateBody(refreshSchema), portal.logout);
router.post('/auth/forgot-password', validateBody(portalForgotPasswordSchema), portal.forgotPassword);
router.post('/auth/set-password', validateBody(portalSetPasswordSchema), portal.setPassword);
router.get('/auth/me', authenticatePortal, portal.me);

// Super admin: manage portal accounts.
router.use('/admin', authenticatePortal, requireSuperAdmin);
router.get('/admin/users', validateQuery(portalListUsersQuerySchema), portal.listUsers);
router.post('/admin/users', validateBody(portalCreateUserSchema), portal.createUser);
router.patch('/admin/users/:id', validateBody(portalUpdateUserSchema), portal.updateUser);
router.put('/admin/users/:id/roles', validateBody(portalSetRolesSchema), portal.setRoles);
router.post('/admin/users/:id/resend-link', portal.resendLink);
router.get('/admin/demo-data', portal.demoStatus);
router.post('/admin/demo-data', portal.createDemo);
router.delete('/admin/demo-data', portal.removeDemo);

// Districts and chapters. Access is checked per call against the caller's portal roles:
// national/super admin, District Director (district), chapter leader (club).
router.get('/districts', authenticatePortal, clubs.portalListDistricts);
router.post('/districts', authenticatePortal, validateBody(createDistrictSchema), clubs.portalCreateDistrict);
router.patch('/districts/:districtId', authenticatePortal, validateBody(updateDistrictSchema), clubs.portalUpdateDistrict);

router.get('/clubs', authenticatePortal, validateQuery(portalListClubsQuerySchema), clubs.portalListClubs);
router.post('/clubs', authenticatePortal, validateBody(createClubSchema), clubs.portalCreateClub);
router.get('/clubs/:clubId', authenticatePortal, clubs.portalGetClub);
router.patch('/clubs/:clubId', authenticatePortal, validateBody(updateClubSchema), clubs.portalUpdateClub);
router.post('/clubs/:clubId/deactivate', authenticatePortal, validateBody(deactivateClubSchema), clubs.portalDeactivateClub);
router.post('/clubs/:clubId/activate', authenticatePortal, clubs.portalActivateClub);
router.delete('/clubs/:clubId', authenticatePortal, validateBody(deleteClubSchema), clubs.portalDeleteClub);

const member = '/clubs/:clubId/volunteers/:membershipId';
router.get('/clubs/:clubId/volunteers', authenticatePortal, validateQuery(listClubVolunteersQuerySchema), clubs.portalListVolunteers);
router.get(member, authenticatePortal, clubs.portalGetVolunteer);
router.post(`${member}/approve`, authenticatePortal, clubs.approve);
router.post(`${member}/reject`, authenticatePortal, validateBody(rejectRequestSchema), clubs.reject);
router.post(`${member}/suspend`, authenticatePortal, validateBody(optionalReasonSchema), clubs.suspend);
router.post(`${member}/activate`, authenticatePortal, clubs.activate);
router.post(`${member}/remove`, authenticatePortal, validateBody(optionalReasonSchema), clubs.remove);
router.post(`${member}/move`, authenticatePortal, validateBody(moveVolunteerSchema), clubs.move);

router.get('/clubs/:clubId/leaders', authenticatePortal, clubs.portalListLeaders);
router.post('/clubs/:clubId/leaders', authenticatePortal, validateBody(addLeaderSchema), clubs.portalAddLeader);
router.patch('/clubs/:clubId/leaders/:roleId', authenticatePortal, validateBody(updateLeaderSchema), clubs.portalUpdateLeader);
router.delete('/clubs/:clubId/leaders/:roleId', authenticatePortal, clubs.portalRemoveLeader);
// Projects: chapter leaders draft and send; District Directors approve or reject.
const project = '/projects/:projectId';
router.get('/projects', authenticatePortal, validateQuery(portalListProjectsQuerySchema), projects.portalList);
router.post('/projects', authenticatePortal, validateBody(createProjectSchema), projects.create);
router.get(project, authenticatePortal, projects.portalGet);
router.patch(project, authenticatePortal, validateBody(updateProjectSchema), projects.update);
router.delete(project, authenticatePortal, projects.remove);
router.post(`${project}/submit`, authenticatePortal, projects.submit);
router.post(`${project}/withdraw`, authenticatePortal, projects.withdraw);
router.post(`${project}/approve`, authenticatePortal, projects.approve);
router.post(`${project}/reject`, authenticatePortal, validateBody(rejectProjectSchema), projects.reject);
router.post(`${project}/cancel`, authenticatePortal, validateBody(cancelProjectSchema), projects.cancel);
router.put(`${project}/rsvp-closed`, authenticatePortal, validateBody(rsvpClosedSchema), projects.setRsvp);

export default router;
