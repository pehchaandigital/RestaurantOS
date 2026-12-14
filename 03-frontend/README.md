# Step 3: Deploy Frontend Web App on Vercel (`03-frontend`)

1. Go to **Vercel → Add New → Project** and import `pehchaandigital/RestaurantOS`.
2. Set **Root Directory** to `03-frontend`.
3. Set **Framework Preset** to `Vite`.
4. Add **Environment Variables**:
   - `VITE_API_URL` = `https://<your-api-domain-from-step-2>.vercel.app/api`
   - `VITE_APP_NAME` = `Pehchaan Restaurant OS`
5. Click **Deploy**.
6. Return to your **`02-api` Vercel Project → Settings → Environment Variables**, update `CORS_ORIGIN` and `PUBLIC_APP_URL` to your new live frontend URL (`https://<your-frontend-domain>.vercel.app`), and click **Redeploy** on `02-api`.
