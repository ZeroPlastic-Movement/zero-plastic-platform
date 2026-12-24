import { Router } from 'express';
import * as authController from '../controllers/authController';
import { authenticate } from '../middleware/authMiddleware';
import {
  validateBody,
  emailCodeRequestSchema,
  emailCodeVerifySchema,
  googleSignInSchema,
  appleSignInSchema,
  refreshSchema,
} from '../utils/validators';

// Volunteer (mobile app) sign-in. The web portal has its own routes under /portal/auth.
const router = Router();

router.post('/email/request-code', validateBody(emailCodeRequestSchema), authController.requestEmailCode);
router.post('/email/verify', validateBody(emailCodeVerifySchema), authController.verifyEmailCode);
// Web page portal /delete-account/ (no app needed): emailed code, then the account is deleted.
router.post('/email/delete-account', validateBody(emailCodeVerifySchema), authController.deleteAccountWithEmailCode);
router.post('/google', validateBody(googleSignInSchema), authController.google);
router.post('/apple', validateBody(appleSignInSchema), authController.apple);
router.post('/refresh', validateBody(refreshSchema), authController.refresh);
router.post('/logout', validateBody(refreshSchema), authController.logout);
router.get('/me', authenticate, authController.me);

export default router;
