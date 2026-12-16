import { Router, type CookieOptions, type Response } from 'express';
import { loginRequestSchema, registerRequestSchema } from '@orbit/shared';
import type { Config } from '../../config/env';
import { getAuth } from '../../lib/context';
import { requireAuth } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/security';
import type { AuthService } from './auth.service';
import { SESSION_COOKIE } from './sessions';

export function authRouter(auth: AuthService, config: Config): Router {
  const router = Router();
  const limiter = authRateLimiter(config.authRateLimit);

  /**
   * httpOnly: JavaScript can't read the cookie, so an XSS bug can't steal the session.
   * sameSite=lax: the browser won't send it on cross-site POSTs (CSRF protection).
   * secure: HTTPS only, in production.
   */
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
  };
  const setSessionCookie = (res: Response, token: string, expiresAt: Date) =>
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });

  router.post('/register', limiter, async (req, res) => {
    const input = registerRequestSchema.parse(req.body);
    const { user, token, expiresAt } = await auth.register(input);
    setSessionCookie(res, token, expiresAt);
    res.status(201).json({ user });
  });

  router.post('/login', limiter, async (req, res) => {
    const input = loginRequestSchema.parse(req.body);
    const { user, token, expiresAt } = await auth.login(input);
    setSessionCookie(res, token, expiresAt);
    res.json({ user });
  });

  router.post('/logout', requireAuth, async (req, res) => {
    await auth.logout(getAuth(req).sessionId);
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  /** Public: lets visitors of the public demo sign in with one click. Off unless configured. */
  router.get('/demo', async (_req, res) => {
    res.json({ demo: config.showDemoAccounts ? await auth.demoAccounts() : null });
  });

  router.get('/me', requireAuth, async (req, res) => {
    res.json(await auth.me(getAuth(req).userId));
  });

  return router;
}
