import { Router } from 'express';
import {
  createRestaurantSchema,
  updateRestaurantSchema,
  type SubscriptionPlanCode,
} from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireSuperAdmin } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateQrToken, hashPassword } from '../utils/crypto.js';

const PLAN_PRICES: Record<SubscriptionPlanCode, { price: number; tables: number; staff: number }> = {
  TRIAL: { price: 0, tables: 10, staff: 10 },
  STARTER: { price: 1499, tables: 15, staff: 15 },
  GROWTH: { price: 2999, tables: 35, staff: 30 },
  ENTERPRISE: { price: 5999, tables: 100, staff: 100 },
};

export function createSuperAdminRouter(db: DbClient): Router {
  const router = Router();
  router.use(requireSuperAdmin);

  router.get(
    '/overview',
    asyncHandler(async (_req, res) => {
      const stats = await db.queryOne<{
        total_restaurants: string;
        active_restaurants: string;
        suspended_restaurants: string;
        demo_restaurants: string;
        total_orders: string;
        total_customers: string;
        platform_gmv: string;
      }>(`
        SELECT
          (SELECT COUNT(*)::text FROM restaurants) AS total_restaurants,
          (SELECT COUNT(*)::text FROM restaurants WHERE status = 'ACTIVE') AS active_restaurants,
          (SELECT COUNT(*)::text FROM restaurants WHERE status = 'SUSPENDED') AS suspended_restaurants,
          (SELECT COUNT(*)::text FROM restaurants WHERE is_demo = TRUE) AS demo_restaurants,
          (SELECT COUNT(*)::text FROM orders) AS total_orders,
          (SELECT COUNT(*)::text FROM customers) AS total_customers,
          (SELECT COALESCE(SUM(grand_total), 0)::text FROM orders WHERE status NOT IN ('CANCELLED', 'REJECTED')) AS platform_gmv
      `);

      const recentLogs = await db.query(
        `SELECT a.*, r.name AS restaurant_name
         FROM audit_logs a
         LEFT JOIN restaurants r ON r.id = a.restaurant_id
         ORDER BY a.created_at DESC
         LIMIT 25`
      );

      res.json({
        stats: {
          totalRestaurants: Number(stats?.total_restaurants ?? 0),
          activeRestaurants: Number(stats?.active_restaurants ?? 0),
          suspendedRestaurants: Number(stats?.suspended_restaurants ?? 0),
          demoRestaurants: Number(stats?.demo_restaurants ?? 0),
          totalOrders: Number(stats?.total_orders ?? 0),
          totalCustomers: Number(stats?.total_customers ?? 0),
          platformGmv: Number(stats?.platform_gmv ?? 0),
        },
        recentAuditLogs: recentLogs.rows,
      });
    })
  );

  router.get(
    '/restaurants',
    asyncHandler(async (_req, res) => {
      const result = await db.query(`
        SELECT r.*,
               s.plan_code, s.status AS subscription_status, s.monthly_price_inr, s.max_tables, s.max_staff, s.current_period_end,
               (SELECT COUNT(*)::int FROM orders o WHERE o.restaurant_id = r.id) AS total_orders,
               (SELECT COUNT(*)::int FROM restaurant_tables t WHERE t.restaurant_id = r.id) AS table_count,
               (SELECT COUNT(*)::int FROM memberships m WHERE m.restaurant_id = r.id AND m.is_active = TRUE) AS staff_count
        FROM restaurants r
        LEFT JOIN subscriptions s ON s.restaurant_id = r.id
        ORDER BY r.is_demo DESC, r.created_at DESC
      `);
      res.json({ restaurants: result.rows });
    })
  );

  router.post(
    '/restaurants',
    asyncHandler(async (req: RequestWithAuth, res) => {
      const data = createRestaurantSchema.parse(req.body);
      const planMeta = PLAN_PRICES[data.planCode];

      const created = await db.transaction(async (tx) => {
        const restaurant = await tx.queryOne<{ id: string; slug: string; name: string }>(
          `INSERT INTO restaurants (
            name, slug, subdomain, status, branding_mode, phone, email, address, city, state, pincode, gstin
          ) VALUES ($1, $2, $3, 'ACTIVE', $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING *`,
          [
            data.name,
            data.slug,
            data.subdomain ?? data.slug,
            data.brandingMode,
            data.phone,
            data.email,
            data.address,
            data.city,
            data.state,
            data.pincode,
            data.gstin ?? null,
          ]
        );
        if (!restaurant) throw new AppError(500, 'CREATE_FAILED', 'Failed to create restaurant');

        await tx.query('INSERT INTO restaurant_settings (restaurant_id) VALUES ($1)', [
          restaurant.id,
        ]);

        await tx.query(
          `INSERT INTO subscriptions (restaurant_id, plan_code, status, monthly_price_inr, max_tables, max_staff)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            restaurant.id,
            data.planCode,
            data.planCode === 'TRIAL' ? 'TRIALING' : 'ACTIVE',
            planMeta.price,
            planMeta.tables,
            planMeta.staff,
          ]
        );

        let assignedAdmin = null;
        if (data.adminEmail && data.adminName && data.adminPassword) {
          const existingProfile = await tx.queryOne<{ id: string; email: string; full_name: string }>(
            'SELECT id, email, full_name FROM profiles WHERE LOWER(email) = LOWER($1)',
            [data.adminEmail]
          );

          let profileId = existingProfile?.id;
          if (!profileId) {
            const newProfile = await tx.queryOne<{ id: string }>(
              `INSERT INTO profiles (email, full_name, phone, password_hash, is_super_admin, is_active)
               VALUES ($1, $2, $3, $4, FALSE, TRUE) RETURNING id`,
              [data.adminEmail.toLowerCase(), data.adminName, data.phone, hashPassword(data.adminPassword)]
            );
            profileId = newProfile!.id;
          }

          const mem = await tx.queryOne<{ id: string }>(
            `INSERT INTO memberships (profile_id, restaurant_id, role_code, is_active)
             VALUES ($1, $2, 'restaurant_admin', TRUE)
             ON CONFLICT (profile_id, restaurant_id) DO UPDATE SET role_code = 'restaurant_admin', is_active = TRUE
             RETURNING id`,
            [profileId, restaurant.id]
          );

          await tx.query(
            `INSERT INTO staff (restaurant_id, profile_id, membership_id, full_name, phone, email, role_code, assigned_section)
             VALUES ($1, $2, $3, $4, $5, $6, 'restaurant_admin', 'All')`,
            [restaurant.id, profileId, mem?.id ?? null, data.adminName, data.phone, data.adminEmail.toLowerCase()]
          );

          assignedAdmin = { profileId, email: data.adminEmail.toLowerCase(), fullName: data.adminName };
        }

        await writeAuditLog(tx, {
          restaurantId: restaurant.id,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'RESTAURANT_CREATED',
          entityType: 'restaurant',
          entityId: restaurant.id,
          metadata: {
            slug: data.slug,
            planCode: data.planCode,
            assignedAdmin: assignedAdmin?.email ?? null,
            initialTableCount: data.initialTableCount,
          },
          ipAddress: req.ip,
        });

        const tableCount = data.initialTableCount ?? 6;
        for (let i = 1; i <= tableCount; i += 1) {
          await tx.query(
            `INSERT INTO restaurant_tables (
              restaurant_id, table_number, floor_section, capacity, status, qr_token
            ) VALUES ($1, $2, 'Main Dining', 4, 'AVAILABLE', $3)`,
            [restaurant.id, `T${i}`, generateQrToken()]
          );
        }

        return { restaurant, assignedAdmin, createdTableCount: tableCount };
      });

      res.status(201).json(created);
    })
  );

  router.patch(
    '/restaurants/:restaurantId',
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const parsed = updateRestaurantSchema
        .extend({ isDemo: z.boolean().optional() })
        .parse(req.body);

      const fieldMap: Array<[keyof typeof parsed, string]> = [
        ['name', 'name'],
        ['status', 'status'],
        ['phone', 'phone'],
        ['email', 'email'],
        ['address', 'address'],
        ['city', 'city'],
        ['state', 'state'],
        ['pincode', 'pincode'],
        ['gstin', 'gstin'],
        ['brandingMode', 'branding_mode'],
        ['brandPrimaryColor', 'brand_primary_color'],
        ['brandSecondaryColor', 'brand_secondary_color'],
        ['brandFont', 'brand_font'],
        ['customerMenuTheme', 'customer_menu_theme'],
        ['subdomain', 'subdomain'],
        ['customDomain', 'custom_domain'],
        ['isDemo', 'is_demo'],
      ];

      const sets: string[] = [];
      const values: unknown[] = [];
      for (const [key, col] of fieldMap) {
        if (parsed[key] !== undefined) {
          values.push(parsed[key]);
          sets.push(`${col} = $${values.length}`);
        }
      }

      if (sets.length === 0) {
        throw new AppError(400, 'NO_CHANGES', 'No valid update fields supplied');
      }

      values.push(restaurantId);
      const updated = await db.queryOne(
        `UPDATE restaurants SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
        values
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'SUPER_ADMIN_RESTAURANT_UPDATED',
        entityType: 'restaurant',
        entityId: restaurantId,
        metadata: parsed as Record<string, unknown>,
        ipAddress: req.ip,
      });

      res.json({ restaurant: updated });
    })
  );

  router.post(
    '/restaurants/:restaurantId/assign-admin',
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          fullName: z.string().trim().min(2).max(100),
          email: z.string().trim().email(),
          phone: z.string().trim().max(20).optional().nullable(),
          password: z.string().min(8),
        })
        .parse(req.body);

      const result = await db.transaction(async (tx) => {
        const rest = await tx.queryOne<{ id: string }>('SELECT id FROM restaurants WHERE id = $1', [
          restaurantId,
        ]);
        if (!rest) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

        let profile = await tx.queryOne<{ id: string; email: string; full_name: string }>(
          'SELECT id, email, full_name FROM profiles WHERE LOWER(email) = LOWER($1)',
          [body.email]
        );
        if (!profile) {
          profile = await tx.queryOne<{ id: string; email: string; full_name: string }>(
            `INSERT INTO profiles (email, full_name, phone, password_hash, is_super_admin, is_active)
             VALUES ($1, $2, $3, $4, FALSE, TRUE)
             RETURNING id, email, full_name`,
            [body.email.toLowerCase(), body.fullName, body.phone ?? null, hashPassword(body.password)]
          );
        }

        const mem = await tx.queryOne<{ id: string }>(
          `INSERT INTO memberships (profile_id, restaurant_id, role_code, is_active)
           VALUES ($1, $2, 'restaurant_admin', TRUE)
           ON CONFLICT (profile_id, restaurant_id) DO UPDATE SET role_code = 'restaurant_admin', is_active = TRUE
           RETURNING id`,
          [profile!.id, restaurantId]
        );

        await tx.query(
          `INSERT INTO staff (restaurant_id, profile_id, membership_id, full_name, phone, email, role_code, assigned_section)
           VALUES ($1, $2, $3, $4, $5, $6, 'restaurant_admin', 'All')`,
          [restaurantId, profile!.id, mem?.id ?? null, body.fullName, body.phone ?? null, profile!.email]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'ADMIN_ASSIGNED',
          entityType: 'membership',
          entityId: mem?.id ?? null,
          metadata: { assignedEmail: profile!.email },
          ipAddress: req.ip,
        });

        return profile;
      });

      res.status(201).json({ admin: result });
    })
  );

  router.patch(
    '/restaurants/:restaurantId/subscription',
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          planCode: z.enum(['TRIAL', 'STARTER', 'GROWTH', 'ENTERPRISE']).optional(),
          status: z.enum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED']).optional(),
          monthlyPriceInr: z.number().min(0).optional(),
          maxTables: z.number().int().min(1).optional(),
          maxStaff: z.number().int().min(1).optional(),
          notes: z.string().max(400).nullable().optional(),
        })
        .parse(req.body);

      const sets: string[] = [];
      const values: unknown[] = [];

      if (body.planCode !== undefined) {
        values.push(body.planCode);
        sets.push(`plan_code = $${values.length}`);
        if (body.monthlyPriceInr === undefined) {
          values.push(PLAN_PRICES[body.planCode].price);
          sets.push(`monthly_price_inr = $${values.length}`);
        }
        if (body.maxTables === undefined) {
          values.push(PLAN_PRICES[body.planCode].tables);
          sets.push(`max_tables = $${values.length}`);
        }
        if (body.maxStaff === undefined) {
          values.push(PLAN_PRICES[body.planCode].staff);
          sets.push(`max_staff = $${values.length}`);
        }
      }
      if (body.status !== undefined) {
        values.push(body.status);
        sets.push(`status = $${values.length}`);
      }
      if (body.monthlyPriceInr !== undefined) {
        values.push(body.monthlyPriceInr);
        sets.push(`monthly_price_inr = $${values.length}`);
      }
      if (body.maxTables !== undefined) {
        values.push(body.maxTables);
        sets.push(`max_tables = $${values.length}`);
      }
      if (body.maxStaff !== undefined) {
        values.push(body.maxStaff);
        sets.push(`max_staff = $${values.length}`);
      }
      if (body.notes !== undefined) {
        values.push(body.notes);
        sets.push(`notes = $${values.length}`);
      }

      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No subscription updates provided');
      values.push(restaurantId);

      const sub = await db.queryOne(
        `UPDATE subscriptions SET ${sets.join(', ')}, updated_at = NOW() WHERE restaurant_id = $${values.length} RETURNING *`,
        values
      );
      if (!sub) throw new AppError(404, 'NOT_FOUND', 'Subscription not found');

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'SUBSCRIPTION_UPDATED',
        entityType: 'subscription',
        entityId: restaurantId,
        metadata: body as Record<string, unknown>,
      });

      res.json({ subscription: sub });
    })
  );

  router.get(
    '/settings',
    asyncHandler(async (_req, res) => {
      const settings = await db.queryOne('SELECT * FROM platform_settings LIMIT 1');
      res.json({ settings });
    })
  );

  router.patch(
    '/settings',
    asyncHandler(async (req: RequestWithAuth, res) => {
      const body = z
        .object({
          platformName: z.string().trim().min(2).max(100).optional(),
          poweredByText: z.string().trim().min(2).max(120).optional(),
          supportEmail: z.string().trim().email().optional(),
          supportPhone: z.string().trim().min(6).max(30).optional(),
          defaultTrialDays: z.number().int().min(0).max(90).optional(),
          maintenanceMode: z.boolean().optional(),
        })
        .parse(req.body);

      const sets: string[] = [];
      const values: unknown[] = [];
      const mapping: Array<[keyof typeof body, string]> = [
        ['platformName', 'platform_name'],
        ['poweredByText', 'powered_by_text'],
        ['supportEmail', 'support_email'],
        ['supportPhone', 'support_phone'],
        ['defaultTrialDays', 'default_trial_days'],
        ['maintenanceMode', 'maintenance_mode'],
      ];
      for (const [k, col] of mapping) {
        if (body[k] !== undefined) {
          values.push(body[k]);
          sets.push(`${col} = $${values.length}`);
        }
      }
      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No updates provided');

      const updated = await db.queryOne(
        `UPDATE platform_settings SET ${sets.join(', ')}, updated_at = NOW() RETURNING *`,
        values
      );

      await writeAuditLog(db, {
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'PLATFORM_SETTINGS_UPDATED',
        entityType: 'platform_settings',
        metadata: body as Record<string, unknown>,
      });

      res.json({ settings: updated });
    })
  );

  router.get(
    '/support-requests',
    asyncHandler(async (_req, res) => {
      const resRows = await db.query(`
        SELECT sr.*, r.name AS restaurant_name, r.slug AS restaurant_slug
        FROM support_requests sr
        JOIN restaurants r ON r.id = sr.restaurant_id
        ORDER BY sr.created_at DESC
      `);
      res.json({ supportRequests: resRows.rows });
    })
  );

  router.patch(
    '/support-requests/:id',
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const body = z
        .object({
          status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
          resolutionNotes: z.string().max(500).nullable().optional(),
        })
        .parse(req.body);

      const updated = await db.queryOne(
        `UPDATE support_requests SET status = $1, resolution_notes = COALESCE($2, resolution_notes), updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [body.status, body.resolutionNotes ?? null, id]
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Support request not found');
      res.json({ supportRequest: updated });
    })
  );

  router.get(
    '/audit-logs',
    asyncHandler(async (_req, res) => {
      const logs = await db.query(
        `SELECT a.*, r.name AS restaurant_name
         FROM audit_logs a
         LEFT JOIN restaurants r ON r.id = a.restaurant_id
         ORDER BY a.created_at DESC
         LIMIT 100`
      );
      res.json({ auditLogs: logs.rows });
    })
  );

  return router;
}
