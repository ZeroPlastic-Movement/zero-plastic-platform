import { Router } from 'express';
import * as portal from '../controllers/portalController';
import { authenticatePortal, requireSuperAdmin } from '../middleware/portalAuthMiddleware';
import { validateBody, validateQuery, refreshSchema } from '../utils/validators';
import {
  portalLoginSchema,
  portalForgotPasswordSchema,
  portalSetPasswordSchema,
  portalCreateUserSchema,
  portalUpdateUserSchema,
  portalSetRolesSchema,
  portalListUsersQuerySchema,
} from '../utils/schemas';

// Web portal: separate login from the volunteer app.
const router = Router();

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

export default router;
