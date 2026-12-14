import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import helmetPkg, { type HelmetOptions } from 'helmet';
import { env } from './config/env.js';
import type { DbClient } from './db/client.js';
import { isPrivateLanOrigin } from './utils/network.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { createAnalyticsRouter } from './routes/analytics.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCustomersRouter } from './routes/customers.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createInventoryRouter } from './routes/inventory.routes.js';
import { createMenuRouter } from './routes/menu.routes.js';
import { createOrdersRouter } from './routes/orders.routes.js';
import { createPosRouter } from './routes/pos.routes.js';
import { createPublicRouter } from './routes/public.routes.js';
import { createRealtimeRouter } from './routes/realtime.routes.js';
import { createReservationsRouter } from './routes/reservations.routes.js';
import { createRestaurantRouter } from './routes/restaurant.routes.js';
import { createSuperAdminRouter } from './routes/superAdmin.routes.js';
import { createTablesRouter } from './routes/tables.routes.js';

const applyHelmet = (
  typeof helmetPkg === 'function'
    ? helmetPkg
    : (helmetPkg as unknown as { default: (opts?: HelmetOptions) => express.RequestHandler })
        .default
) as (opts?: HelmetOptions) => express.RequestHandler;

export function createApp(db: DbClient): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    applyHelmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        const normalizedOrigin = origin.replace(/\/+$/, '');
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(normalizedOrigin)) {
          return cb(null, true);
        }
        if (!env.isProd && isPrivateLanOrigin(normalizedOrigin)) {
          return cb(null, true);
        }
        return cb(new Error('CORS origin not allowed'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(apiRateLimiter);

  try {
    fs.mkdirSync(env.uploadDir, { recursive: true });
  } catch {
    // ignore read-only upload directory fallback in serverless runtimes
  }
  app.use('/uploads', express.static(env.uploadDir));

  app.get(['/', '/api'], (_req, res) => {
    res.json({
      status: 'ok',
      service: 'pehchaan-restaurant-os-api',
      health: '/api/health',
    });
  });

  app.use(createAuthMiddleware(db));

  app.use('/api/health', createHealthRouter(db));
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/public', createPublicRouter(db));
  app.use('/api/super-admin', createSuperAdminRouter(db));
  app.use('/api/realtime', createRealtimeRouter());

  // Tenant-scoped restaurant routes
  app.use('/api/restaurants', createRestaurantRouter(db));
  app.use('/api/restaurants', createMenuRouter(db));
  app.use('/api/restaurants', createTablesRouter(db));
  app.use('/api/restaurants', createOrdersRouter(db));
  app.use('/api/restaurants', createPosRouter(db));
  app.use('/api/restaurants', createInventoryRouter(db));
  app.use('/api/restaurants', createReservationsRouter(db));
  app.use('/api/restaurants', createCustomersRouter(db));
  app.use('/api/restaurants', createAnalyticsRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found' } });
  });

  app.use(errorHandler);
  return app;
}
