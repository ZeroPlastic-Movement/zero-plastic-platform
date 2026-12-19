import { Router } from 'express';
import * as projects from '../controllers/projectController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { checkInSchema, checkOutSchema, listProjectsQuerySchema, rsvpSchema } from '../utils/schemas';

// Volunteer app: browsing approved projects, RSVP and event-day check-in.
const router = Router();
router.param('projectId', requireUuidParam);

router.get('/', authenticate, validateQuery(listProjectsQuerySchema), projects.list);
router.get('/:projectId', authenticate, projects.get);
router.put('/:projectId/rsvp', authenticate, validateBody(rsvpSchema), projects.rsvp);
router.post('/:projectId/check-in', authenticate, validateBody(checkInSchema), projects.checkIn);
router.post('/:projectId/check-out', authenticate, validateBody(checkOutSchema), projects.checkOut);

export default router;
