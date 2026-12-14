# Pehchaan Restaurant OS — Local Setup & Commercial Demo Guide

**Developed by:** Pehchaan Digital

## 1. Quick Local Start (Zero External Credentials Required)

Pehchaan Restaurant OS runs out-of-the-box using an embedded PostgreSQL engine (`@electric-sql/pglite`) stored in `.data/pgdata/`, local JWT authentication, built-in SSE real-time streams, and local image storage—while staying 100% compatible with Supabase PostgreSQL, RLS, and Storage in production.

```bash
npm install
npm run build:shared
npm run dev
```

- **Frontend Web App:** `http://localhost:5173`
- **Backend API & Health Check:** `http://localhost:4000/api/health`

On startup, the API automatically executes SQL migrations in `supabase/migrations/` and seeds the demo environment if the database is empty.

## 2. Demo Credentials (Password: `DemoPassword!123`)

| Role | Email | Portal |
| --- | --- | --- |
| Platform Super Admin (Pehchaan Digital) | `superadmin@pehchaan.demo` | `/super-admin` |
| THE URBAN FORK — Owner / Admin | `admin@urbanfork.demo` | `/admin/11111111-1111-4111-8111-111111111111` |
| THE URBAN FORK — Manager | `manager@urbanfork.demo` | `/admin/11111111-1111-4111-8111-111111111111` |
| THE URBAN FORK — Kitchen Display (KDS) | `kitchen@urbanfork.demo` | `/kds/11111111-1111-4111-8111-111111111111` |
| THE URBAN FORK — Floor Waiter | `waiter@urbanfork.demo` | `/waiter/11111111-1111-4111-8111-111111111111` |
| THE URBAN FORK — Cashier & POS | `cashier@urbanfork.demo` | `/pos/11111111-1111-4111-8111-111111111111` |
| SAFFRON SPICE — Independent Tenant Admin | `owner@saffronspice.demo` | `/admin/22222222-2222-4222-8222-222222222222` |

> **Demo Mode Isolation:** `THE URBAN FORK` is flagged `is_demo = true` and displays a `DEMO MODE` banner across customer and admin views. `SAFFRON SPICE` is a separate white-label tenant verifying strict multi-tenant isolation.

## 3. End-to-End Commercial Demo Script

1. **QR Menu & Table Ordering:** Open `/admin/.../floor`, click **QR Card** on an `AVAILABLE` table (e.g., `T1`), and open its Customer QR URL (`/r/the-urban-fork?table=...&token=...`). Notice scanning alone keeps `T1` **Available**.
2. **Customer Cart & Order:** Filter by Veg/Vegan/Non-Veg, customize variants/addons, submit order. Track status in real time on `/r/the-urban-fork/order/:orderId`.
3. **Kitchen Display (KDS):** Open `/kds/...`. Accept the `NEW` order -> **Smart Occupancy Timer (`HH:MM:SS`) automatically starts on `T1`** and persists across page refreshes. Move order `ACCEPTED -> PREPARING -> READY`.
4. **Waiter Service:** Open `/waiter/...`, resolve guest Water/Waiter/Bill requests, mark order `SERVED`.
5. **Cashier POS & Manual Payment:** Open `/pos/...`, view Open Bills, record `CASH` or staff-verified `UPI_MANUAL` payment, print GST Receipt. Notice payment does **not** auto-clear the table.
6. **Table Clearing:** On Floor Manager or Waiter Hub, mark `T1` as **Cleaning** (closes occupancy session and saves `duration_seconds`), then **Available**.
7. **Analytics & Exports:** Open `/admin/.../analytics` for revenue trends, best sellers, table turnover, and CSV export.
8. **Super Admin Onboarding:** Log in as `superadmin@pehchaan.demo`, onboard a new restaurant, assign an admin, and switch between `PEHCHAAN_BRANDED` and `WHITE_LABEL`.
