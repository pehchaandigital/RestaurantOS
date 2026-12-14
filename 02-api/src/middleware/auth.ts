import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthUser, PlatformRoleCode } from '@pehchaan/shared';
import { env } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import { AppError } from './errorHandler.js';

export interface RequestWithAuth extends Request {
  actor?: AuthUser;
}

interface JwtPayload {
  sub: string;
  email?: string;
}

export function signAuthToken(user: { id: string; email: string }): string {
  const secret = env.jwtSecret || env.supabaseJwtSecret;
  return jwt.sign({ sub: user.id, email: user.email }, secret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAuthToken(token: string): JwtPayload {
  const secrets = [env.supabaseJwtSecret, env.jwtSecret].filter(Boolean);
  let lastError: unknown = null;
  for (const secret of secrets) {
    try {
      const decoded = jwt.verify(token, secret) as JwtPayload;
      if (decoded?.sub) return decoded;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error('Invalid token');
}

export async function loadActorByProfileId(
  db: DbClient,
  profileId: string
): Promise<AuthUser | null> {
  const profile = await db.queryOne<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    is_super_admin: boolean;
    is_active: boolean;
  }>(
    `SELECT id, email, full_name, phone, is_super_admin, is_active
     FROM profiles
     WHERE id = $1`,
    [profileId]
  );

  if (!profile || !profile.is_active) return null;

  const membershipsRes = await db.query<{
    restaurant_id: string;
    restaurant_name: string;
    restaurant_slug: string;
    role_code: PlatformRoleCode;
    is_demo: boolean;
  }>(
    `SELECT m.restaurant_id, r.name AS restaurant_name, r.slug AS restaurant_slug, m.role_code, r.is_demo
     FROM memberships m
     JOIN restaurants r ON r.id = m.restaurant_id
     WHERE m.profile_id = $1 AND m.is_active = TRUE
     ORDER BY r.is_demo ASC, r.name ASC`,
    [profile.id]
  );

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    phone: profile.phone,
    isSuperAdmin: profile.is_super_admin,
    memberships: membershipsRes.rows.map((m) => ({
      restaurantId: m.restaurant_id,
      restaurantName: m.restaurant_name,
      restaurantSlug: m.restaurant_slug,
      roleCode: m.role_code,
      isDemo: m.is_demo,
    })),
  };
}

export function createAuthMiddleware(db: DbClient) {
  return async (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const sseQueryToken =
      req.path.startsWith('/api/realtime/') && typeof req.query.authToken === 'string'
        ? req.query.authToken
        : undefined;
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : sseQueryToken;

    if (!rawToken) {
      return next();
    }

    try {
      const payload = verifyAuthToken(rawToken);
      const actor = await loadActorByProfileId(db, payload.sub);
      if (actor) {
        req.actor = actor;
      }
      next();
    } catch {
      next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication token'));
    }
  };
}
