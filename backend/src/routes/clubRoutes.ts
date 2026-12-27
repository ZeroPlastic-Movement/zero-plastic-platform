import { Router } from 'express';
import * as clubs from '../controllers/clubController';
import { authenticate } from '../middleware/authMiddleware';
import { requireUuidParam, validateBody, validateQuery } from '../utils/validators';
import { joinClubSchema, listClubsQuerySchema, suggestSchoolSchema, studentEmailCodeSchema, studentEmailSchema, studentIdSchema } from '../utils/schemas';

// Volunteer app: picking, joining and viewing clubs.
const router = Router();
router.param('clubId', requireUuidParam);

router.get('/districts', authenticate, clubs.listDistricts);
router.get('/clubs', authenticate, validateQuery(listClubsQuerySchema), clubs.listClubs);
router.get('/clubs/me', authenticate, clubs.myClub);
router.get('/clubs/me/state', authenticate, clubs.myState);
router.delete('/clubs/me/request', authenticate, clubs.cancelRequest);
// No club: take part independently, or wait for the student's school to get its club.
router.post('/clubs/me/independent', authenticate, clubs.goIndependent);
router.post('/clubs/me/school', authenticate, validateBody(suggestSchoolSchema), clubs.suggestSchool);
// Verified student profile (university chapters): university email code, or student ID for leaders to check.
router.get('/clubs/me/student-verification', authenticate, clubs.myStudentVerification);
router.post('/clubs/me/student-verification/email', authenticate, validateBody(studentEmailSchema), clubs.requestStudentEmailCode);
router.post('/clubs/me/student-verification/email/confirm', authenticate, validateBody(studentEmailCodeSchema), clubs.confirmStudentEmailCode);
router.post('/clubs/me/student-verification/student-id', authenticate, validateBody(studentIdSchema), clubs.submitStudentId);
router.get('/clubs/:clubId', authenticate, clubs.getClub);
router.post('/clubs/:clubId/join', authenticate, validateBody(joinClubSchema), clubs.join);

export default router;
