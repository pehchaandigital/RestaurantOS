# Pehchaan Restaurant OS — Deployment Order

Organized cleanly in exact deployment sequence:

1. **`01-backend-database/`** — PostgreSQL schema, Row Level Security (RLS), and SQL migrations for Supabase.
2. **`02-api/`** — Node.js / Express REST API + Vercel Serverless entrypoint (`Root Directory: 02-api`).
3. **`03-frontend/`** — React + Vite multi-tenant SaaS UI (`Root Directory: 03-frontend`).
4. **`packages/shared/`** — Shared TypeScript types, INR pricing helpers, and Zod schemas.

See each folder's `README.md` or [docs/VERCEL_SPLIT_DEPLOYMENT.md](./docs/VERCEL_SPLIT_DEPLOYMENT.md) for copy-paste Vercel settings.

## Local Development

```bash
npm install
npm run dev
```

- Frontend Web: `http://localhost:5173`
- Backend API: `http://localhost:4000/api/health`
