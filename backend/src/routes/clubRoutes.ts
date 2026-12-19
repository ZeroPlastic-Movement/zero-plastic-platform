import { Router } from 'express';
import * as clubs from '../controllers/clubController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { joinClubSchema, listClubsQuerySchema } from '../utils/schemas';

// Volunteer app: picking, joining and viewing clubs.
const router = Router();
router.param('clubId', requireUuidParam);

router.get('/districts', authenticate, clubs.listDistricts);
router.get('/clubs', authenticate, validateQuery(listClubsQuerySchema), clubs.listClubs);
router.get('/clubs/me', authenticate, clubs.myClub);
router.get('/clubs/me/state', authenticate, clubs.myState);
router.delete('/clubs/me/request', authenticate, clubs.cancelRequest);
router.get('/clubs/:clubId', authenticate, clubs.getClub);
router.post('/clubs/:clubId/join', authenticate, validateBody(joinClubSchema), clubs.join);

export default router;
