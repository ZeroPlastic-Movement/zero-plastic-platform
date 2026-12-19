import { Router } from 'express';
import * as projects from '../controllers/projectController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateQuery } from '../utils/validators';
import { listProjectsQuerySchema } from '../utils/schemas';

// Volunteer app: browsing approved projects.
const router = Router();
router.param('projectId', requireUuidParam);

router.get('/', authenticate, validateQuery(listProjectsQuerySchema), projects.list);
router.get('/:projectId', authenticate, projects.get);

export default router;
