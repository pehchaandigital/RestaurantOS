import { createApp } from './app.js';
import { env, validateProdSecrets } from './config/env.js';
import { createDbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';

async function start() {
  validateProdSecrets();
  const db = await createDbClient();
  const applied = await runMigrations(db);
  if (applied.length > 0) {
    console.log(`[DB] Applied migrations: ${applied.join(', ')}`);
  }

  const seeded = await seedDatabase(db);
  if (seeded) {
    console.log('[DB] Auto-seeded demo restaurant: THE URBAN FORK & SAFFRON SPICE');
  }

  const app = createApp(db);
  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`[API] Pehchaan Restaurant OS API running at http://0.0.0.0:${env.port}`);
    console.log(`[DB] Driver: ${db.driver}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
