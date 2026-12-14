import type { NextFunction, Response } from 'express';
import { ROLE_PERMISSIONS, type PlatformRoleCode } from '@pehchaan/shared';
import type { RequestWithAuth } from './auth.js';
import { AppError } from './errorHandler.js';

export function requireAuth(req: RequestWithAuth, _res: Response, next: NextFunction): void {
  if (!req.actor) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
  }
  next();
}

export function requireSuperAdmin(req: RequestWithAuth, _res: Response, next: NextFunction): void {
  if (!req.actor) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
  }
  if (!req.actor.isSuperAdmin) {
    return next(new AppError(403, 'FORBIDDEN', 'Platform Super Admin access required'));
  }
  next();
}

export function getActorRestaurantRole(
  req: RequestWithAuth,
  restaurantId: string
): PlatformRoleCode | null {
  if (!req.actor) return null;
  if (req.actor.isSuperAdmin) return 'super_admin';
  const membership = req.actor.memberships.find((m) => m.restaurantId === restaurantId);
  return membership?.roleCode ?? null;
}

export function requireRestaurantAccess(
  allowedRoles?: PlatformRoleCode[],
  requiredPermission?: string
) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction): void => {
    if (!req.actor) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
    }

    const rawId = req.params.restaurantId;
    const restaurantId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!restaurantId) {
      return next(new AppError(400, 'BAD_REQUEST', 'Restaurant ID is required'));
    }

    if (req.actor.isSuperAdmin) {
      return next();
    }

    const membership = req.actor.memberships.find((m) => m.restaurantId === restaurantId);
    if (!membership) {
      return next(
        new AppError(403, 'TENANT_FORBIDDEN', 'You do not have access to this restaurant')
      );
    }

    if (allowedRoles && !allowedRoles.includes(membership.roleCode)) {
      return next(
        new AppError(403, 'ROLE_FORBIDDEN', 'Your role does not permit this operation')
      );
    }

    if (requiredPermission) {
      const perms = ROLE_PERMISSIONS[membership.roleCode] ?? [];
      if (!perms.includes('*') && !perms.includes(requiredPermission)) {
        return next(
          new AppError(403, 'PERMISSION_FORBIDDEN', `Missing permission: ${requiredPermission}`)
        );
      }
    }

    next();
  };
}
