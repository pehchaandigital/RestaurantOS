import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';
import { createApp } from '../dist/app.js';
import { createDbClient } from '../dist/db/client.js';
import { runMigrations } from '../dist/db/migrate.js';
import { seedDatabase } from '../dist/db/seed.js';

let appPromise: Promise<express.Express> | null = null;

async function getApp(): Promise<express.Express> {
  const db = await createDbClient();
  await runMigrations(db);
  if (process.env.AUTO_SEED_DEMO !== 'false') {
    await seedDatabase(db);
  }
  return createApp(db);
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!appPromise) {
    appPromise = getApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  const app = await appPromise;
  app(req as express.Request, res as express.Response);
}
