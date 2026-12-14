# Step 2: Deploy Backend API on Vercel (`02-api`)

1. Go to **Vercel → Add New → Project** and import `pehchaandigital/RestaurantOS`.
2. Set **Root Directory** to `02-api`.
3. Set **Framework Preset** to `Other`.
4. Add **Environment Variables**:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = `<your Supabase Postgres URI from 01-backend-database>`
   - `JWT_SECRET` = `<random 32+ character string>`
   - `CORS_ORIGIN` = `http://localhost:5173` *(update with your `03-frontend` Vercel URL after Step 3)*
   - `PUBLIC_APP_URL` = `http://localhost:5173` *(update with your `03-frontend` Vercel URL after Step 3)*
   - `AUTO_SEED_DEMO` = `true`
5. Click **Deploy** and test `https://<your-api-domain>.vercel.app/api/health`.
