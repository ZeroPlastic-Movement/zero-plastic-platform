import { Router } from 'express';
import * as gems from '../controllers/gemController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { gemClaimSchema, myGemsQuerySchema } from '../utils/schemas';

// Volunteer app, Gems tab (Kindness Quest).
const router = Router();
router.param('claimId', requireUuidParam);

router.get('/', authenticate, validateQuery(myGemsQuerySchema), gems.myGems);
// The gem table: what earns gems, what the Volunteer has done, and award eligibility.
router.get('/activities', authenticate, gems.myActivities);
// The app showed the welcome bonus celebration.
router.post('/welcome/seen', authenticate, gems.welcomeSeen);
router.post('/claims', authenticate, validateBody(gemClaimSchema), gems.submit);
router.get('/claims/:claimId', authenticate, gems.myClaim);

export default router;
