import { Router } from 'express';
import { publicProjects } from '../services/publicProjectService';
import { publicProfile } from '../services/publicProfileService';

// No login: the public projects map page.
const router = Router();

router.get('/projects', (_req, res, next) => {
  publicProjects()
    .then((r) => {
      res.set('Cache-Control', 'public, max-age=300');
      res.json(r);
    })
    .catch(next);
});

// Public Volunteer profile (shared link). No phone number or private data.
router.get('/volunteers/:code', (req, res, next) => {
  publicProfile(req.params.code)
    .then((r) => {
      res.set('Cache-Control', 'public, max-age=300');
      res.set('X-Robots-Tag', 'noindex');
      res.json(r);
    })
    .catch(next);
});

export default router;
