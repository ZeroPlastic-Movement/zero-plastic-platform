import { Router } from 'express';
import * as n from '../controllers/notificationController';
import * as messages from '../controllers/messageController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { alertSwitchSchema, deletePushTokenSchema, myNotificationsQuerySchema, pushTokenSchema } from '../utils/schemas';

// Volunteer app: notification list, phone alert switches and push tokens.
const router = Router();
router.param('id', requireUuidParam);

router.get('/', authenticate, validateQuery(myNotificationsQuerySchema), n.myList);
router.post('/read-all', authenticate, n.myReadAll);
router.get('/settings', authenticate, n.mySettings);
router.put('/settings', authenticate, validateBody(alertSwitchSchema), n.setMySetting);
router.post('/push-token', authenticate, validateBody(pushTokenSchema), n.savePushToken);
router.delete('/push-token', authenticate, validateBody(deletePushTokenSchema), n.deletePushToken);
router.get('/messages/:id', authenticate, messages.mine);
router.post('/:id/read', authenticate, n.myReadOne);

export default router;
