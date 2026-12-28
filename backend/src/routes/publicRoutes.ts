import { Router } from 'express';
import { publicProjects } from '../services/publicProjectService';
import { deliveryReports, unsubscribe, unsubscribePage } from '../services/oldAppInviteService';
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

// The unsubscribe link in the email to old Volunteers. Opening it only shows a button, because mail
// scanners open every link; the button, and the one in Gmail or Apple Mail, send the POST.
router.get('/unsubscribe/:id', (req, res, next) => {
  unsubscribePage(req.params.id)
    .then((html) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).type('html').send(html))
    .catch(next);
});
router.post('/unsubscribe/:id', (req, res, next) => {
  unsubscribe(req.params.id)
    .then((html) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).type('html').send(html))
    .catch(next);
});

// Delivery reports from the email service (Azure Event Grid). The key in the address proves who sends them.
router.post('/email-events', (req, res, next) => {
  deliveryReports(req.query.key, req.body)
    .then((r) => res.json(r))
    .catch(next);
});

export default router;
