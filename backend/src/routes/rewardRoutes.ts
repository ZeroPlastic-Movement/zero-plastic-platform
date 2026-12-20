import { Router } from 'express';
import * as rewards from '../controllers/rewardController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam } from '../utils/validators';

// Volunteer app: rewards marketplace (spends gems).
const router = Router();
router.param('rewardId', requireUuidParam);

router.get('/', authenticate, rewards.list);
router.post('/:rewardId/redeem', authenticate, rewards.redeem);

export default router;
