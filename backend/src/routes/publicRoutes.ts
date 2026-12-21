import { Router } from 'express';
import { publicProjects } from '../services/publicProjectService';
import { publicProfile } from '../services/publicProfileService';

// No login: the public projects map page.
const router = Router();

router.get('/projects', (req, res, next) => {
  const shared = typeof req.query.project === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.query.project) ? req.query.project : undefined;
  publicProjects(new Date(), shared)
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
