import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function findRepoRoot(startDir: string): string {
  let cursor = startDir;
  for (let i = 0; i < 6; i += 1) {
    if (
      fs.existsSync(path.join(cursor, '01-backend-database')) ||
      fs.existsSync(path.join(cursor, 'packages', 'shared'))
    ) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(startDir, '../../..');
}

const currentDir =
  typeof import.meta !== 'undefined' && import.meta.url
    ? path.dirname(fileURLToPath(import.meta.url))
    : typeof __dirname !== 'undefined'
    ? __dirname
    : process.cwd();
const repoRoot = findRepoRoot(currentDir);

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const isVercel = Boolean(process.env.VERCEL);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProd,
  isVercel,
  port: Number(process.env.PORT ?? 4000),
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  publicAppUrl: (process.env.PUBLIC_APP_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  databaseUrl: process.env.DATABASE_URL ?? '',
  localPgDataDir: process.env.LOCAL_PGDATA_DIR
    ? path.resolve(repoRoot, process.env.LOCAL_PGDATA_DIR)
    : isVercel
    ? '/tmp/pehchaan-pgdata'
    : path.join(repoRoot, '.data', 'pgdata'),
  jwtSecret:
    process.env.JWT_SECRET ??
    (isProd ? '' : 'dev-only-change-in-production-pehchaan-secret-key-min-32-chars'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET ?? '',
  supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'restaurant-assets',
  storageDriver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 'supabase',
  uploadDir: process.env.UPLOAD_DIR
    ? path.resolve(repoRoot, process.env.UPLOAD_DIR)
    : isVercel
    ? '/tmp/pehchaan-uploads'
    : path.join(repoRoot, 'uploads'),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 5),
  repoRoot,
};

export function validateProdSecrets(): void {
  if (env.isProd && !env.jwtSecret && !env.supabaseJwtSecret) {
    throw new Error('Production requires JWT_SECRET or SUPABASE_JWT_SECRET to be configured');
  }
}
