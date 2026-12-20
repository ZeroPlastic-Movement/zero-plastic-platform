import { Router } from 'express';
import { publicProjects } from '../services/publicProjectService';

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

export default router;
