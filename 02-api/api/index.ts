import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';
import { createApp } from '../src/app.js';
import { env, validateProdSecrets } from '../src/config/env.js';
import { createDbClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

let appPromise: Promise<express.Express> | null = null;

async function getApp(): Promise<express.Express> {
  validateProdSecrets();
  if (env.isVercel && !env.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required when running on Vercel');
  }
  const db = await createDbClient();
  await runMigrations(db);
  if (process.env.AUTO_SEED_DEMO !== 'false') {
    await seedDatabase(db);
  }
  return createApp(db);
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const cleanPath = rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`;
      const qs = parsed.searchParams.toString();
      req.url = qs ? `${cleanPath}?${qs}` : cleanPath;
    }

    if (!appPromise) {
      appPromise = getApp().catch((err) => {
        appPromise = null;
        throw err;
      });
    }
    const app = await appPromise;
    await new Promise<void>((resolve) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      app(req as express.Request, res as express.Response);
    });
  } catch (err) {
    console.error('[VERCEL API BOOT ERROR]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: {
            code: 'API_BOOTSTRAP_ERROR',
            message: err instanceof Error ? err.message : 'Serverless initialization failed',
          },
        })
      );
    }
  }
}
