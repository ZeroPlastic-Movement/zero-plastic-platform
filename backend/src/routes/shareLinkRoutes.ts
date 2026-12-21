import { Router } from 'express';
import { shareLinkPage } from '../services/publicProfileService';
import { NotFoundError } from '../utils/errors';

// Short shared link for a Volunteer's public profile: /v/<code>.
// Gives link previews their title and photo, then opens the profile page on the portal.
const router = Router();

router.get('/:code', (req, res, next) => {
  shareLinkPage(req.params.code)
    .then((html) => {
      res.set('Cache-Control', 'public, max-age=300');
      res.set('X-Robots-Tag', 'noindex');
      res.type('html').send(html);
    })
    .catch((err) => {
      if (!(err instanceof NotFoundError)) return next(err);
      // A person clicked the link: a plain page, not JSON.
      res
        .status(404)
        .type('html')
        .send(
          '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Profile not found</title></head>' +
            '<body style="font-family:system-ui,sans-serif;padding:24px"><h1>Profile not found</h1><p>This Volunteer profile link is not valid any more.</p></body></html>',
        );
    });
});

export default router;
