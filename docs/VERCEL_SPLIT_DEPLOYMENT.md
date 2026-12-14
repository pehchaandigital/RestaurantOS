# Deploying Pehchaan Restaurant OS Separately on Vercel

The repository is organized in exact deployment order:
1. **`01-backend-database/`** — Supabase PostgreSQL schema & migrations
2. **`02-api/`** — Vercel Serverless Backend API
3. **`03-frontend/`** — Vercel Frontend React/Vite App

---

## Step 1: Set Up PostgreSQL Database (`01-backend-database`)

1. Create a project in [Supabase](https://supabase.com/).
2. Open **Project Settings → Database → Connection string → URI** (Transaction or Session pooler).
3. Save `DATABASE_URL` (e.g. `postgresql://postgres.<ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`).

The API runs `01-backend-database/migrations/*.sql` and seeds demo restaurants (`THE URBAN FORK` & `SAFFRON SPICE`) automatically on cold start when `AUTO_SEED_DEMO=true`.

---

## Step 2: Deploy Backend API Project on Vercel (`02-api`)

1. Go to **Vercel → Add New → Project** and import `pehchaandigital/RestaurantOS`.
2. **Root Directory**: `02-api`
3. **Framework Preset**: `Other`
4. **Environment Variables**:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = `<your Supabase PostgreSQL URI>`
   - `JWT_SECRET` = `<random 32+ character string>`
   - `CORS_ORIGIN` = `http://localhost:5173` *(update after Step 3)*
   - `PUBLIC_APP_URL` = `http://localhost:5173` *(update after Step 3)*
   - `AUTO_SEED_DEMO` = `true`
5. Deploy and verify `https://<your-api>.vercel.app/api/health`.

---

## Step 3: Deploy Frontend Web Project on Vercel (`03-frontend`)

1. Go to **Vercel → Add New → Project** and import `pehchaandigital/RestaurantOS`.
2. **Root Directory**: `03-frontend`
3. **Framework Preset**: `Vite`
4. **Environment Variables**:
   - `VITE_API_URL` = `https://<your-api>.vercel.app/api`
   - `VITE_APP_NAME` = `Pehchaan Restaurant OS`
5. Deploy.

---

## Step 4: Connect Frontend Domain to Backend API

Update on **`02-api` Vercel Project → Environment Variables**:
- `CORS_ORIGIN` = `https://<your-frontend>.vercel.app`
- `PUBLIC_APP_URL` = `https://<your-frontend>.vercel.app`

Click **Redeploy** on `02-api`.
