# Pehchaan Restaurant OS — Production Deployment Guide

Architecture:
- **Database, Auth & Storage:** Supabase (PostgreSQL + RLS + Supabase Storage)
- **Backend API:** Render (`apps/api`)
- **Frontend Web:** Vercel (`apps/web`)

## 1. Supabase Setup

1. Create a new Supabase project (`ap-south-1` Mumbai recommended for Indian restaurants).
2. Run the SQL migrations in order in the Supabase SQL Editor (or via Supabase CLI):
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_policies.sql`
3. Create a public Storage bucket named `restaurant-assets` (for logos, covers, and dish images).
4. Copy your project values:
   - `DATABASE_URL` (Transaction or Session pooler Postgres connection string)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (Backend ONLY — never expose in `apps/web`)
   - `SUPABASE_JWT_SECRET`
5. Seed initial roles/platform settings/demo restaurant (optional in staging) by running:
   ```bash
   DATABASE_URL="postgresql://..." npm run db:migrate
   DATABASE_URL="postgresql://..." SEED_DEMO_PASSWORD="YourStrongPassword" npm run db:seed
   ```

## 2. Backend Deployment on Render (`apps/api`)

1. Connect the repository to Render or use `render.yaml` at the repo root.
2. Configure environment variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=<supabase-postgres-connection-string>`
   - `JWT_SECRET=<32+-char-random-secret>`
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`
   - `STORAGE_DRIVER=supabase`
   - `SUPABASE_STORAGE_BUCKET=restaurant-assets`
   - `CORS_ORIGIN=https://app.pehchaandigital.in,https://your-vercel-app.vercel.app`
   - `PUBLIC_APP_URL=https://app.pehchaandigital.in`
3. Render Health Check path: `/api/health` (returns `{ status: "ok", database: "pg" }`).

## 3. Frontend Deployment on Vercel (`apps/web`)

1. Set Root Directory to `apps/web` (or configure monorepo build command `cd ../.. && npm run build:shared && npm run build:web` with Output Directory `dist`).
2. `apps/web/vercel.json` is pre-configured to rewrite all SPA routes to `/index.html`.
3. Set Environment Variables in Vercel:
   - `VITE_API_URL=https://your-render-api.onrender.com/api`
   - `VITE_SUPABASE_URL=<your-supabase-url>`
   - `VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>`

## 4. Backup & Recovery Guidance

- Enable Supabase Daily Automated Backups & Point-in-Time Recovery (PITR) on production databases.
- Export periodic logical snapshots with `pg_dump "$DATABASE_URL" -Fc -f pehchaan-backup.dump`.
- Audit logs (`audit_logs`) and `order_status_history` provide immutable operational trails.

## 5. Troubleshooting

- **CORS Errors:** Verify `CORS_ORIGIN` on Render includes the exact `https://` Vercel domain with no trailing slash.
- **SSE Realtime Stream Drops Behind Proxy:** Render supports persistent HTTP streams; ensure reverse proxies do not buffer `text/event-stream` responses (`Cache-Control: no-cache` is already set).
- **QR Links Pointing to `localhost`:** Update `PUBLIC_APP_URL` in Render to your production Vercel URL and reload Floor Manager.
