import { Router } from 'express';
import { loginSchema } from '@pehchaan/shared';
import type { DbClient } from '../db/client.js';
import {
  loadActorByProfileId,
  signAuthToken,
  type RequestWithAuth,
} from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { verifyPassword } from '../utils/crypto.js';

export function createAuthRouter(db: DbClient): Router {
  const router = Router();

  router.post(
    '/login',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const { email, password } = loginSchema.parse(req.body);
      const profile = await db.queryOne<{
        id: string;
        email: string;
        password_hash: string;
        is_active: boolean;
      }>(
        `SELECT id, email, password_hash, is_active
         FROM profiles
         WHERE LOWER(email) = LOWER($1)`,
        [email]
      );

      if (!profile || !verifyPassword(password, profile.password_hash)) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }
      if (!profile.is_active) {
        throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been deactivated');
      }

      const actor = await loadActorByProfileId(db, profile.id);
      if (!actor) {
        throw new AppError(403, 'ACCOUNT_DISABLED', 'User profile is unavailable');
      }

      const token = signAuthToken({ id: actor.id, email: actor.email });
      await writeAuditLog(db, {
        actorProfileId: actor.id,
        actorEmail: actor.email,
        action: 'AUTH_LOGIN',
        entityType: 'profile',
        entityId: actor.id,
        ipAddress: req.ip,
      });

      res.json({ token, user: actor });
    })
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req: RequestWithAuth, res) => {
      res.json({ user: req.actor });
    })
  );

  router.post(
    '/logout',
    requireAuth,
    asyncHandler(async (req: RequestWithAuth, res) => {
      await writeAuditLog(db, {
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'AUTH_LOGOUT',
        entityType: 'profile',
        entityId: req.actor?.id ?? null,
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    })
  );

  return router;
}
