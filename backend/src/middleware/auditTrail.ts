import { Request, Response, NextFunction } from 'express';
import * as audit from '../services/auditService';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOGIN = '/portal/auth/login';
const FORGOT_PASSWORD = '/portal/auth/forgot-password';
const SET_PASSWORD = '/portal/auth/set-password';

/**
 * Records every successful change made with a portal account in the permanent audit log, with who
 * did it, what it was about, and what changed. Portal sign-ins are recorded too, failed ones
 * included. What Volunteers do in their app is not recorded.
 * Mounted once, before the routers. The entry is written just before the response goes out, so
 * when the caller sees success the record exists. A failure to record never breaks the request.
 */
export function auditTrail(req: Request, res: Response, next: NextFunction): void {
  const path = req.path;
  if (!WRITES.has(req.method) || audit.shouldSkip(path)) {
    next();
    return;
  }

  let responseBody: unknown;
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    responseBody = body;
    return json(body);
  };

  const preTarget = audit.targetFromUrl(path);
  let before: Record<string, unknown> | null = null;

  const write = async (): Promise<void> => {
    const status = res.statusCode;
    const route = audit.normalPath(path);
    const isLogin = route === LOGIN;
    if (status >= 400 && !(isLogin && (status === 401 || status === 423 || status === 403))) return;
    await (async () => {
      const routePath = req.route?.path as string | undefined;
      let action = `${req.method} ${audit.routePattern(path, routePath)}`;
      if (isLogin && status >= 400) action = `${action}#failed`;

      let actor: audit.Actor | null = null;
      if (req.portalUser?.sub) actor = await audit.portalActor(req.portalUser.sub);
      else if (isLogin && status < 400 && (responseBody as { user?: { id?: string } })?.user?.id) {
        actor = await audit.portalActor((responseBody as { user: { id: string } }).user.id);
      } else if (isLogin || route === FORGOT_PASSWORD) actor = await audit.portalEmailActor(req.body?.email);
      else if (route === SET_PASSWORD) actor = await audit.passwordLinkActor(req.body?.token);
      // Not a portal account: nothing to record.
      if (!actor) return;

      const created = req.method === 'POST' ? audit.createdTarget(path, responseBody) : null;
      const target = created ?? preTarget;
      await audit.recordRequest({
        actor,
        action,
        method: req.method,
        url: req.originalUrl,
        statusCode: status,
        ip: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
        target,
        before: created ? null : before,
        body: Buffer.isBuffer(req.body) ? undefined : req.body,
      });
    })().catch((err) => {
      // The action itself succeeded; make the missing entry loud in the server log.
      console.error('[audit] could not record', req.method, req.originalUrl, err);
    });
  };

  // Hold the response until the entry is written.
  const end = res.end.bind(res) as (...args: unknown[]) => Response;
  let held = false;
  res.end = ((...args: unknown[]) => {
    if (held) return end(...args);
    held = true;
    void write().finally(() => end(...args));
    return res;
  }) as typeof res.end;

  // Read the record as it is now, before the handler changes it.
  if (!preTarget) {
    next();
    return;
  }
  preTarget
    .load()
    .then((rec) => {
      before = rec;
    })
    .catch(() => undefined)
    .finally(() => next());
}
