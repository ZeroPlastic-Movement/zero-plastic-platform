import { Router } from 'express';
import * as projects from '../controllers/projectController';
import * as reports from '../controllers/reportController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { checkInSchema, checkOutSchema, discoverQuerySchema, feedbackSchema, listProjectsQuerySchema, rsvpSchema } from '../utils/schemas';
import * as discoverCtl from '../controllers/discoverController';

// Volunteer app: browsing approved projects, RSVP and event-day check-in.
const router = Router();
router.param('projectId', requireUuidParam);

router.get('/', authenticate, validateQuery(listProjectsQuerySchema), projects.list);
// Discover: every chapter's upcoming projects with filters; the lists behind the pickers.
router.get('/discover', authenticate, validateQuery(discoverQuerySchema), discoverCtl.discover);
router.get('/options', discoverCtl.options);
router.get('/:projectId/calendar.ics', authenticate, projects.calendarIcs);
router.get('/:projectId', authenticate, projects.get);
router.put('/:projectId/rsvp', authenticate, validateBody(rsvpSchema), projects.rsvp);
router.post('/:projectId/check-in', authenticate, validateBody(checkInSchema), projects.checkIn);
router.post('/:projectId/check-out', authenticate, validateBody(checkOutSchema), projects.checkOut);
router.post('/:projectId/feedback', authenticate, validateBody(feedbackSchema), reports.feedback);

export default router;
