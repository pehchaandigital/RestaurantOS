import { createDbClient } from './client.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

async function main() {
  const db = await createDbClient();
  try {
    await runMigrations(db);
    const seeded = await seedDatabase(db);
    console.log(seeded ? 'Database seeded successfully (THE URBAN FORK + SAFFRON SPICE).' : 'Database already contains restaurants; skipped seed.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
