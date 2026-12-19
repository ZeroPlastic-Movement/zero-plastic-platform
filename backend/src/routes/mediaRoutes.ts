import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authMiddleware';
import { validateBody } from '../utils/validators';
import { uploadUrlSchema } from '../utils/schemas';
import * as storageService from '../services/storageService';

const router = Router();

// Returns a short-lived URL the app PUTs the file to directly, plus the
// public URL to save on the profile/project once the upload succeeds.
router.post(
  '/upload-url',
  authenticate,
  validateBody(uploadUrlSchema),
  (req: Request, res: Response, next: NextFunction) => {
    storageService
      .createUploadUrl(req.body)
      .then((ticket) => res.status(201).json(ticket))
      .catch(next);
  },
);

export default router;
