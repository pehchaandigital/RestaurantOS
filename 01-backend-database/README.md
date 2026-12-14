# Step 1: Backend Database Setup (Supabase PostgreSQL)

1. Create a free project in [Supabase](https://supabase.com/).
2. Open **Project Settings → Database → Connection string → URI** (choose **Transaction** or **Session** pooler) and copy `DATABASE_URL`:
   `postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`
3. SQL migrations in `./migrations/` (`001_initial_schema.sql`, `002_rls_policies.sql`, `003_cleaning_request_type.sql`) run **automatically** on first startup of `02-api` (or you can run them manually in Supabase SQL Editor in numeric order `001` → `002` → `003`).
