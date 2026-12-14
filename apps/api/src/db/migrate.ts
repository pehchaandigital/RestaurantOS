import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import type { DbClient } from './client.js';

function resolveMigrationsDir(): string {
  const currentDir =
    typeof import.meta !== 'undefined' && import.meta.url
      ? path.dirname(fileURLToPath(import.meta.url))
      : typeof __dirname !== 'undefined'
      ? __dirname
      : process.cwd();

  const fallback = path.join(env.repoRoot, 'supabase', 'migrations');
  const candidates = [
    fallback,
    path.resolve(currentDir, '../supabase/migrations'),
    path.resolve(currentDir, '../../supabase/migrations'),
    path.resolve(currentDir, '../../../supabase/migrations'),
    path.resolve(process.cwd(), 'supabase', 'migrations'),
    path.resolve(process.cwd(), 'apps', 'api', 'supabase', 'migrations'),
    path.resolve(process.cwd(), '../../supabase/migrations'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(
    `Could not locate supabase/migrations directory. Checked: ${candidates.join(', ')}`
  );
}

export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const migrationsDir = resolveMigrationsDir();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];

  for (const file of files) {
    const existing = await db.queryOne<{ filename: string }>(
      'SELECT filename FROM _schema_migrations WHERE filename = $1',
      [file]
    );
    if (existing) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.exec(sql);
    await db.query('INSERT INTO _schema_migrations (filename) VALUES ($1)', [file]);
    applied.push(file);
  }

  return applied;
}
