import { Router } from 'express';
import * as gems from '../controllers/gemController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { gemClaimSchema, myGemsQuerySchema } from '../utils/schemas';

// Volunteer app, Gems tab (Kindness Quest).
const router = Router();
router.param('claimId', requireUuidParam);

router.get('/', authenticate, validateQuery(myGemsQuerySchema), gems.myGems);
router.post('/claims', authenticate, validateBody(gemClaimSchema), gems.submit);
router.get('/claims/:claimId', authenticate, gems.myClaim);

export default router;
