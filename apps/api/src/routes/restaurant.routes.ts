import { Router } from 'express';
import {
  updateRestaurantSchema,
  updateRestaurantSettingsSchema,
} from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { persistUploadedImage, uploadSingleImage } from '../middleware/upload.js';
import { writeAuditLog } from '../utils/audit.js';
import { hashPassword } from '../utils/crypto.js';

export function createRestaurantRouter(db: DbClient): Router {
  const router = Router();

  // Dashboard Overview + Restaurant Context
  router.get(
    '/:restaurantId/dashboard',
    requireRestaurantAccess(undefined, 'restaurant:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);

      const restaurant = await db.queryOne('SELECT * FROM restaurants WHERE id = $1', [restaurantId]);
      if (!restaurant) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

      const settings = await db.queryOne(
        'SELECT * FROM restaurant_settings WHERE restaurant_id = $1',
        [restaurantId]
      );
      const subscription = await db.queryOne(
        'SELECT * FROM subscriptions WHERE restaurant_id = $1',
        [restaurantId]
      );
      const platformSettings = await db.queryOne('SELECT * FROM platform_settings LIMIT 1');

      const kpis = await db.queryOne<{
        today_revenue: string;
        today_orders: string;
        pending_orders: string;
        completed_orders: string;
        avg_order_value: string;
        occupied_tables: string;
        available_tables: string;
        active_reservations: string;
      }>(
        `SELECT
          COALESCE((SELECT SUM(grand_total) FROM orders WHERE restaurant_id = $1 AND created_at::date = CURRENT_DATE AND status NOT IN ('CANCELLED','REJECTED')), 0)::text AS today_revenue,
          (SELECT COUNT(*) FROM orders WHERE restaurant_id = $1 AND created_at::date = CURRENT_DATE)::text AS today_orders,
          (SELECT COUNT(*) FROM orders WHERE restaurant_id = $1 AND status IN ('NEW','ACCEPTED','PREPARING','READY','SERVED'))::text AS pending_orders,
          (SELECT COUNT(*) FROM orders WHERE restaurant_id = $1 AND status = 'COMPLETED' AND created_at::date = CURRENT_DATE)::text AS completed_orders,
          COALESCE((SELECT AVG(grand_total) FROM orders WHERE restaurant_id = $1 AND status NOT IN ('CANCELLED','REJECTED')), 0)::text AS avg_order_value,
          (SELECT COUNT(*) FROM restaurant_tables WHERE restaurant_id = $1 AND status = 'OCCUPIED' AND is_active = TRUE)::text AS occupied_tables,
          (SELECT COUNT(*) FROM restaurant_tables WHERE restaurant_id = $1 AND status = 'AVAILABLE' AND is_active = TRUE)::text AS available_tables,
          (SELECT COUNT(*) FROM reservations WHERE restaurant_id = $1 AND reservation_date = CURRENT_DATE AND status IN ('PENDING','CONFIRMED','SEATED'))::text AS active_reservations`,
        [restaurantId]
      );

      res.json({
        restaurant,
        settings,
        subscription,
        platformSettings,
        stats: {
          todayRevenue: Number(kpis?.today_revenue ?? 0),
          todayOrders: Number(kpis?.today_orders ?? 0),
          pendingOrders: Number(kpis?.pending_orders ?? 0),
          completedOrders: Number(kpis?.completed_orders ?? 0),
          avgOrderValue: Number(kpis?.avg_order_value ?? 0),
          occupiedTables: Number(kpis?.occupied_tables ?? 0),
          availableTables: Number(kpis?.available_tables ?? 0),
          activeReservations: Number(kpis?.active_reservations ?? 0),
        },
      });
    })
  );

  // Update Restaurant Profile & White-Label Theme (restaurant_admin / manager)
  router.patch(
    '/:restaurantId/profile',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'restaurant:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      // Restaurant admins cannot change status, branding_mode, or is_demo (super admin only)
      const parsed = updateRestaurantSchema.omit({ status: true, brandingMode: true }).parse(req.body);

      const current = await db.queryOne<{ branding_mode: string }>(
        'SELECT branding_mode FROM restaurants WHERE id = $1',
        [restaurantId]
      );
      if (!current) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

      const sets: string[] = [];
      const values: unknown[] = [];

      const allowedPairs: Array<[keyof typeof parsed, string]> = [
        ['name', 'name'],
        ['phone', 'phone'],
        ['email', 'email'],
        ['address', 'address'],
        ['city', 'city'],
        ['state', 'state'],
        ['pincode', 'pincode'],
        ['gstin', 'gstin'],
        ['logoUrl', 'logo_url'],
        ['coverImageUrl', 'cover_image_url'],
        ['faviconUrl', 'favicon_url'],
        ['brandPrimaryColor', 'brand_primary_color'],
        ['brandSecondaryColor', 'brand_secondary_color'],
        ['brandFont', 'brand_font'],
        ['customerMenuTheme', 'customer_menu_theme'],
        ['subdomain', 'subdomain'],
        ['customDomain', 'custom_domain'],
      ];

      for (const [k, col] of allowedPairs) {
        if (parsed[k] !== undefined) {
          values.push(parsed[k]);
          sets.push(`${col} = $${values.length}`);
        }
      }
      if (parsed.openingHours !== undefined) {
        values.push(JSON.stringify(parsed.openingHours));
        sets.push(`opening_hours = $${values.length}::jsonb`);
      }

      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No fields to update');
      values.push(restaurantId);

      const updated = await db.queryOne(
        `UPDATE restaurants SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
        values
      );

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'RESTAURANT_PROFILE_UPDATED',
        entityType: 'restaurant',
        entityId: restaurantId,
        metadata: parsed as Record<string, unknown>,
      });

      res.json({ restaurant: updated });
    })
  );

  // Update Restaurant Settings (tax, occupancy thresholds, payments, KDS)
  router.patch(
    '/:restaurantId/settings',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'restaurant:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const parsed = updateRestaurantSettingsSchema.parse(req.body);

      if (
        parsed.occupancyWarningMinutes !== undefined &&
        parsed.occupancyOverdueMinutes !== undefined &&
        parsed.occupancyWarningMinutes >= parsed.occupancyOverdueMinutes
      ) {
        throw new AppError(
          400,
          'INVALID_THRESHOLDS',
          'Warning threshold must be smaller than overdue threshold'
        );
      }

      const sets: string[] = [];
      const values: unknown[] = [];

      const mapping: Array<[keyof typeof parsed, string]> = [
        ['taxEnabled', 'tax_enabled'],
        ['taxLabel', 'tax_label'],
        ['taxRatePercent', 'tax_rate_percent'],
        ['serviceChargeEnabled', 'service_charge_enabled'],
        ['serviceChargePercent', 'service_charge_percent'],
        ['occupancyWarningMinutes', 'occupancy_warning_minutes'],
        ['occupancyOverdueMinutes', 'occupancy_overdue_minutes'],
        ['allowUpiManual', 'allow_upi_manual'],
        ['allowOtherOfflinePayments', 'allow_other_offline_payments'],
        ['autoDeductInventoryOnAccept', 'auto_deduct_inventory_on_accept'],
        ['kdsSoundEnabled', 'kds_sound_enabled'],
        ['takeawayEnabled', 'takeaway_enabled'],
      ];

      for (const [k, col] of mapping) {
        if (parsed[k] !== undefined) {
          values.push(parsed[k]);
          sets.push(`${col} = $${values.length}`);
        }
      }
      if (parsed.alertThresholdsMinutes !== undefined) {
        values.push(JSON.stringify(parsed.alertThresholdsMinutes));
        sets.push(`alert_thresholds_minutes = $${values.length}::jsonb`);
      }

      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No settings updates provided');
      values.push(restaurantId);

      const updated = await db.queryOne(
        `UPDATE restaurant_settings SET ${sets.join(', ')}, updated_at = NOW() WHERE restaurant_id = $${values.length} RETURNING *`,
        values
      );

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'RESTAURANT_SETTINGS_UPDATED',
        entityType: 'restaurant_settings',
        entityId: restaurantId,
        metadata: parsed as Record<string, unknown>,
      });

      res.json({ settings: updated });
    })
  );

  // Secure image upload (logo, cover, dish photo)
  router.post(
    '/:restaurantId/upload',
    requireRestaurantAccess(['restaurant_admin', 'manager']),
    uploadSingleImage,
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      if (!req.file) {
        throw new AppError(400, 'FILE_REQUIRED', 'Image file is required');
      }
      const url = await persistUploadedImage(restaurantId, req.file);
      res.status(201).json({ url });
    })
  );

  // Staff Management
  router.get(
    '/:restaurantId/staff',
    requireRestaurantAccess(undefined, 'restaurant:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const rows = await db.query(
        `SELECT s.*, p.is_active AS account_active
         FROM staff s
         LEFT JOIN profiles p ON p.id = s.profile_id
         WHERE s.restaurant_id = $1
         ORDER BY s.created_at ASC`,
        [restaurantId]
      );
      res.json({ staff: rows.rows });
    })
  );

  router.post(
    '/:restaurantId/staff',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'staff:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          fullName: z.string().trim().min(2).max(100),
          email: z.string().trim().email(),
          phone: z.string().trim().max(20).optional().nullable(),
          roleCode: z.enum(['restaurant_admin', 'manager', 'kitchen', 'waiter', 'cashier']),
          assignedSection: z.string().trim().max(60).optional().default('Main Dining'),
          password: z.string().min(8),
        })
        .parse(req.body);

      const staffRow = await db.transaction(async (tx) => {
        let profile = await tx.queryOne<{ id: string }>(
          'SELECT id FROM profiles WHERE LOWER(email) = LOWER($1)',
          [body.email]
        );
        if (!profile) {
          profile = await tx.queryOne<{ id: string }>(
            `INSERT INTO profiles (email, full_name, phone, password_hash, is_super_admin, is_active)
             VALUES ($1, $2, $3, $4, FALSE, TRUE) RETURNING id`,
            [body.email.toLowerCase(), body.fullName, body.phone ?? null, hashPassword(body.password)]
          );
        }

        const membership = await tx.queryOne<{ id: string }>(
          `INSERT INTO memberships (profile_id, restaurant_id, role_code, is_active)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (profile_id, restaurant_id) DO UPDATE SET role_code = EXCLUDED.role_code, is_active = TRUE
           RETURNING id`,
          [profile!.id, restaurantId, body.roleCode]
        );

        const created = await tx.queryOne(
          `INSERT INTO staff (restaurant_id, profile_id, membership_id, full_name, phone, email, role_code, assigned_section, is_on_duty)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE) RETURNING *`,
          [
            restaurantId,
            profile!.id,
            membership?.id ?? null,
            body.fullName,
            body.phone ?? null,
            body.email.toLowerCase(),
            body.roleCode,
            body.assignedSection,
          ]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'STAFF_CREATED',
          entityType: 'staff',
          entityId: (created as { id?: string })?.id ?? null,
          metadata: { email: body.email.toLowerCase(), roleCode: body.roleCode },
        });

        return created;
      });

      res.status(201).json({ staff: staffRow });
    })
  );

  router.patch(
    '/:restaurantId/staff/:staffId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'staff:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const staffId = String(req.params.staffId);
      const body = z
        .object({
          roleCode: z.enum(['restaurant_admin', 'manager', 'kitchen', 'waiter', 'cashier']).optional(),
          assignedSection: z.string().trim().max(60).optional(),
          isOnDuty: z.boolean().optional(),
        })
        .parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const existing = await tx.queryOne<{ id: string; membership_id: string | null }>(
          'SELECT id, membership_id FROM staff WHERE id = $1 AND restaurant_id = $2',
          [staffId, restaurantId]
        );
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Staff member not found');

        const sets: string[] = [];
        const vals: unknown[] = [];
        if (body.roleCode !== undefined) {
          vals.push(body.roleCode);
          sets.push(`role_code = $${vals.length}`);
          if (existing.membership_id) {
            await tx.query('UPDATE memberships SET role_code = $1 WHERE id = $2', [
              body.roleCode,
              existing.membership_id,
            ]);
          }
        }
        if (body.assignedSection !== undefined) {
          vals.push(body.assignedSection);
          sets.push(`assigned_section = $${vals.length}`);
        }
        if (body.isOnDuty !== undefined) {
          vals.push(body.isOnDuty);
          sets.push(`is_on_duty = $${vals.length}`);
        }
        if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No updates provided');
        vals.push(staffId, restaurantId);

        return tx.queryOne(
          `UPDATE staff SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length - 1} AND restaurant_id = $${vals.length} RETURNING *`,
          vals
        );
      });

      res.json({ staff: updated });
    })
  );

  // Offers & Discounts
  router.get(
    '/:restaurantId/offers',
    requireRestaurantAccess(undefined, 'restaurant:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const offers = await db.query(
        'SELECT * FROM offers WHERE restaurant_id = $1 ORDER BY created_at DESC',
        [restaurantId]
      );
      res.json({ offers: offers.rows });
    })
  );

  router.post(
    '/:restaurantId/offers',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          code: z.string().trim().min(2).max(30).transform((s) => s.toUpperCase()),
          title: z.string().trim().min(2).max(120),
          discountType: z.enum(['PERCENT', 'FLAT']),
          discountValue: z.number().min(0),
          minOrderAmount: z.number().min(0).default(0),
          isActive: z.boolean().default(true),
        })
        .parse(req.body);

      const offer = await db.queryOne(
        `INSERT INTO offers (restaurant_id, code, title, discount_type, discount_value, min_order_amount, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          restaurantId,
          body.code,
          body.title,
          body.discountType,
          body.discountValue,
          body.minOrderAmount,
          body.isActive,
        ]
      );
      res.status(201).json({ offer });
    })
  );

  router.patch(
    '/:restaurantId/offers/:offerId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const offerId = String(req.params.offerId);
      const body = z.object({ isActive: z.boolean() }).parse(req.body);
      const offer = await db.queryOne(
        'UPDATE offers SET is_active = $1 WHERE id = $2 AND restaurant_id = $3 RETURNING *',
        [body.isActive, offerId, restaurantId]
      );
      if (!offer) throw new AppError(404, 'NOT_FOUND', 'Offer not found');
      res.json({ offer });
    })
  );

  // Support Requests from Restaurant Admin to Pehchaan Digital
  router.post(
    '/:restaurantId/support-requests',
    requireRestaurantAccess(['restaurant_admin', 'manager']),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          subject: z.string().trim().min(3).max(150),
          message: z.string().trim().min(5).max(1500),
          priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
        })
        .parse(req.body);

      const row = await db.queryOne(
        `INSERT INTO support_requests (restaurant_id, submitted_by_profile_id, subject, message, priority)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [restaurantId, req.actor?.id ?? null, body.subject, body.message, body.priority]
      );
      res.status(201).json({ supportRequest: row });
    })
  );

  router.get(
    '/:restaurantId/audit-logs',
    requireRestaurantAccess(['restaurant_admin', 'manager']),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const rows = await db.query(
        `SELECT * FROM audit_logs WHERE restaurant_id = $1 ORDER BY created_at DESC LIMIT 80`,
        [restaurantId]
      );
      res.json({ auditLogs: rows.rows });
    })
  );

  return router;
}
