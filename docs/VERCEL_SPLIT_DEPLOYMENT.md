# Deploying Pehchaan Restaurant OS Separately on Vercel (Backend API + Frontend Web)

This guide covers deploying **Pehchaan Restaurant OS** from `https://github.com/pehchaandigital/RestaurantOS.git` using **two separate Vercel projects**:
1. **Backend API Project** (`apps/api`)
2. **Frontend Web Project** (`apps/web`)
3. **Database**: PostgreSQL (Supabase PostgreSQL recommended for persistent production data)

---

## Step 1: Push Your Code to GitHub

From the repository root:

```bash
git init
git remote add origin https://github.com/pehchaandigital/RestaurantOS.git
git add .
git commit -m "Prepare Pehchaan Restaurant OS for split Vercel deployment"
git branch -M main
git push -u origin main
```

---

## Step 2: Create a Free PostgreSQL Database (Supabase)

Vercel serverless functions are stateless, so production data requires an external PostgreSQL database (`DATABASE_URL`):

1. Create a project in [Supabase](https://supabase.com/).
2. Open **Project Settings -> Database -> Connection string -> URI** (use the **Transaction** pooler URI on port `6543`, or Session pooler URI).
3. Copy your `DATABASE_URL` (for example: `postgresql://postgres.<ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`).

*(Optional)* Note: The API automatically runs `supabase/migrations/*.sql` and seeds demo restaurant data (`THE URBAN FORK` & `SAFFRON SPICE`) on first cold start unless you set `AUTO_SEED_DEMO=false`.

---

## Step 3: Deploy the Backend API Project on Vercel (`apps/api`)

1. Go to [Vercel Dashboard](https://vercel.com/new) -> **Import Git Repository** -> select `pehchaandigital/RestaurantOS`.
2. **Project Name**: e.g. `pehchaan-restaurant-api`
3. **Root Directory**: Click **Edit** and set to `apps/api`.
4. Leave **Framework Preset** as `Other` (`apps/api/vercel.json` handles `npm run vercel-build` and routes all paths to `api/index.ts`).
5. Under **Environment Variables**, add:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = `<your Supabase PostgreSQL connection string>`
   - `JWT_SECRET` = `<long random 32+ character secret>`
   - `CORS_ORIGIN` = `https://pehchaan-restaurant-web.vercel.app` *(update with your Step 4 frontend domain once deployed)*
   - `PUBLIC_APP_URL` = `https://pehchaan-restaurant-web.vercel.app`
   - `AUTO_SEED_DEMO` = `true`
6. Click **Deploy**.
7. Verify your API works by visiting:
   `https://<your-api-domain>.vercel.app/api/health`
   Expected JSON: `{"status":"ok","service":"pehchaan-restaurant-os-api","database":"pg",...}`

---

## Step 4: Deploy the Frontend Web Project on Vercel (`apps/web`)

1. Go back to **Add New -> Project** -> import the **same** repo `pehchaandigital/RestaurantOS`.
2. **Project Name**: e.g. `pehchaan-restaurant-web`
3. **Root Directory**: Click **Edit** and set to `apps/web`.
4. **Framework Preset**: `Vite` (`apps/web/vercel.json` builds `@pehchaan/shared` first and handles SPA routing).
5. Under **Environment Variables**, add:
   - `VITE_API_URL` = `https://<your-api-domain>.vercel.app/api`
   - `VITE_APP_NAME` = `Pehchaan Restaurant OS`
6. Click **Deploy**.

---

## Step 5: Link Frontend Domain Back to API (`CORS_ORIGIN` & `PUBLIC_APP_URL`)

1. Copy the live Frontend URL (e.g. `https://pehchaan-restaurant-web.vercel.app`).
2. In the **Backend API Vercel Project -> Settings -> Environment Variables**, set:
   - `CORS_ORIGIN` = `https://pehchaan-restaurant-web.vercel.app`
   - `PUBLIC_APP_URL` = `https://pehchaan-restaurant-web.vercel.app`
3. Click **Redeploy** on the Backend API project so CORS and generated table QR URLs use your live frontend domain.

---

## Step 6: Post-Deploy Verification Checklist

- `GET https://<api-domain>.vercel.app/api/health` returns `"status": "ok"` and `"database": "pg"`.
- Open `https://<web-domain>.vercel.app/qr-codes` -> all 6 QR codes encode `https://<web-domain>.vercel.app/menu?table=1..6`.
- Open `/menu?table=3` -> add items (`- 1 +` stepper), submit order -> order appears in Kitchen Display & Admin Orders (live sync uses polling fallback + SSE).
- Settle Table 3 bill in **Cashier & POS** -> table moves to `CLEANING` and notifies **Waiter App** -> click **Cleaned & Make Available** -> Table 3 becomes `AVAILABLE`.
