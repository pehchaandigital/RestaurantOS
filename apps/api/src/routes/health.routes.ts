import { Router } from 'express';
import type { DbClient } from '../db/client.js';
import { asyncHandler } from '../middleware/errorHandler.js';

export function createHealthRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const dbCheck = await db.queryOne<{ now: string }>('SELECT NOW()::text AS now');
      res.json({
        status: 'ok',
        service: 'pehchaan-restaurant-os-api',
        database: db.driver,
        dbTime: dbCheck?.now ?? null,
        timestamp: new Date().toISOString(),
      });
    })
  );

  return router;
}
