import { Router } from 'express';
import {
  calculateElapsedSeconds,
  getOccupancyAlertLevel,
  tableSchema,
} from '@pehchaan/shared';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { realtimeHub } from '../realtime/hub.js';
import { ensureTableOccupancyActive } from '../services/orderService.js';
import { markTableAvailableAfterCleaning } from '../services/tableLifecycle.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateQrToken } from '../utils/crypto.js';
import { resolveMobileQrBaseUrl } from '../utils/network.js';
import {
  buildTableMenuUrl,
  generateAllTablesQrZip,
  generateQrDataUrl,
  generateQrPngBuffer,
} from '../utils/qr.js';

export function createTablesRouter(db: DbClient): Router {
  const router = Router();

  // Floor Management + Live Occupancy Timers + Active Order Aggregates
  router.get(
    '/:restaurantId/tables',
    requireRestaurantAccess(undefined, 'restaurant:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const restaurant = await db.queryOne<{ slug: string; name: string }>(
        'SELECT slug, name FROM restaurants WHERE id = $1',
        [restaurantId]
      );
      if (!restaurant) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

      const settings = await db.queryOne<{
        occupancy_warning_minutes: number;
        occupancy_overdue_minutes: number;
      }>(
        'SELECT occupancy_warning_minutes, occupancy_overdue_minutes FROM restaurant_settings WHERE restaurant_id = $1',
        [restaurantId]
      );

      const warningMins = settings?.occupancy_warning_minutes ?? 45;
      const overdueMins = settings?.occupancy_overdue_minutes ?? 60;

      const tablesRes = await db.query<{
        id: string;
        table_number: string;
        floor_section: string;
        capacity: number;
        status: string;
        qr_token: string;
        qr_version: number;
        assigned_waiter_id: string | null;
        assigned_waiter_name: string | null;
        current_customer_count: number | null;
        pos_x: number;
        pos_y: number;
        session_id: string | null;
        session_started_at: string | null;
        active_order_count: string;
        current_order_value: string;
        upcoming_reservation_id: string | null;
        upcoming_reservation_name: string | null;
        upcoming_reservation_time: string | null;
      }>(
        `SELECT t.*,
                s.full_name AS assigned_waiter_name,
                os.id AS session_id,
                os.started_at AS session_started_at,
                (
                  SELECT COUNT(*)::text FROM orders o
                  WHERE o.table_id = t.id AND o.restaurant_id = t.restaurant_id
                    AND o.status NOT IN ('COMPLETED', 'CANCELLED', 'REJECTED')
                ) AS active_order_count,
                (
                  SELECT COALESCE(SUM(o.grand_total), 0)::text FROM orders o
                  WHERE o.table_id = t.id AND o.restaurant_id = t.restaurant_id
                    AND o.status NOT IN ('CANCELLED', 'REJECTED')
                    AND (
                      (os.id IS NOT NULL AND o.occupancy_session_id = os.id)
                      OR (os.id IS NULL AND o.status NOT IN ('COMPLETED'))
                    )
                ) AS current_order_value,
                rsv.id AS upcoming_reservation_id,
                rsv.customer_name AS upcoming_reservation_name,
                rsv.reservation_time::text AS upcoming_reservation_time
         FROM restaurant_tables t
         LEFT JOIN staff s ON s.id = t.assigned_waiter_id
         LEFT JOIN occupancy_sessions os ON os.table_id = t.id AND os.status = 'ACTIVE'
         LEFT JOIN reservations rsv ON rsv.table_id = t.id
           AND rsv.reservation_date = CURRENT_DATE
           AND rsv.status IN ('CONFIRMED', 'PENDING')
         WHERE t.restaurant_id = $1 AND t.is_active = TRUE
         ORDER BY t.floor_section ASC, t.table_number ASC`,
        [restaurantId]
      );

      const now = new Date();
      const requestOrigin = resolveMobileQrBaseUrl(req);

      const tablesUnsorted = await Promise.all(
        tablesRes.rows.map(async (t) => {
          const qrUrl = buildTableMenuUrl(requestOrigin, restaurant.slug, t.id, t.qr_token);
          const elapsedSeconds = t.session_started_at
            ? calculateElapsedSeconds(t.session_started_at, now)
            : 0;
          const alertLevel =
            t.status === 'OCCUPIED' && t.session_started_at
              ? getOccupancyAlertLevel(elapsedSeconds, warningMins, overdueMins)
              : 'NORMAL';

          return {
            ...t,
            active_order_count: Number(t.active_order_count),
            current_order_value: Number(t.current_order_value),
            elapsed_seconds: elapsedSeconds,
            alert_level: alertLevel,
            qr_url: qrUrl,
            qr_data_url: await generateQrDataUrl(qrUrl),
          };
        })
      );

      const tables = tablesUnsorted.sort((a, b) => {
        const sec = a.floor_section.localeCompare(b.floor_section);
        if (sec !== 0) return sec;
        return a.table_number.localeCompare(b.table_number, undefined, { numeric: true });
      });

      res.json({
        serverNow: now.toISOString(),
        thresholds: { warningMinutes: warningMins, overdueMinutes: overdueMins },
        tables,
      });
    })
  );

  router.post(
    '/:restaurantId/tables',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = tableSchema.parse(req.body);
      const qrToken = generateQrToken();

      const table = await db.queryOne(
        `INSERT INTO restaurant_tables (
          restaurant_id, table_number, floor_section, capacity, status, qr_token, pos_x, pos_y
        ) VALUES ($1, $2, $3, $4, 'AVAILABLE', $5, $6, $7) RETURNING *`,
        [restaurantId, body.tableNumber, body.floorSection, body.capacity, qrToken, body.posX, body.posY]
      );

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'TABLE_CREATED',
        entityType: 'restaurant_table',
        entityId: (table as { id?: string })?.id ?? null,
        metadata: { tableNumber: body.tableNumber, floorSection: body.floorSection },
      });

      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { table } });
      res.status(201).json({ table });
    })
  );

  router.patch(
    '/:restaurantId/tables/:tableId',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);
      const body = tableSchema
        .partial()
        .extend({
          assignedWaiterId: z.string().uuid().nullable().optional(),
          currentCustomerCount: z.number().int().min(1).max(40).nullable().optional(),
          status: z.enum(['AVAILABLE', 'RESERVED', 'OCCUPIED', 'CLEANING']).optional(),
        })
        .parse(req.body);

      const sets: string[] = [];
      const vals: unknown[] = [];
      if (body.tableNumber !== undefined) {
        vals.push(body.tableNumber);
        sets.push(`table_number = $${vals.length}`);
      }
      if (body.floorSection !== undefined) {
        vals.push(body.floorSection);
        sets.push(`floor_section = $${vals.length}`);
      }
      if (body.capacity !== undefined) {
        vals.push(body.capacity);
        sets.push(`capacity = $${vals.length}`);
      }
      if (body.assignedWaiterId !== undefined) {
        vals.push(body.assignedWaiterId);
        sets.push(`assigned_waiter_id = $${vals.length}`);
      }
      if (body.currentCustomerCount !== undefined) {
        vals.push(body.currentCustomerCount);
        sets.push(`current_customer_count = $${vals.length}`);
      }
      if (body.status !== undefined) {
        vals.push(body.status);
        sets.push(`status = $${vals.length}`);
      }
      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No updates provided');
      vals.push(tableId, restaurantId);

      const updated = await db.queryOne(
        `UPDATE restaurant_tables SET ${sets.join(', ')}, updated_at = NOW()
         WHERE id = $${vals.length - 1} AND restaurant_id = $${vals.length} RETURNING *`,
        vals
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Table not found');

      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { tableId } });
      res.json({ table: updated });
    })
  );

  router.delete(
    '/:restaurantId/tables/:tableId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'table:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);

      const activeOcc = await db.queryOne(
        `SELECT id FROM occupancy_sessions WHERE table_id = $1 AND status = 'ACTIVE'`,
        [tableId]
      );
      if (activeOcc) {
        throw new AppError(400, 'TABLE_IN_USE', 'Cannot delete a table with an active occupancy session');
      }

      const activeOrd = await db.queryOne(
        `SELECT id FROM orders WHERE table_id = $1 AND status NOT IN ('COMPLETED', 'CANCELLED', 'REJECTED')`,
        [tableId]
      );
      if (activeOrd) {
        throw new AppError(400, 'TABLE_HAS_ORDERS', 'Cannot delete a table with active orders');
      }

      const updated = await db.queryOne(
        `UPDATE restaurant_tables SET is_active = FALSE, updated_at = NOW()
         WHERE id = $1 AND restaurant_id = $2 RETURNING id`,
        [tableId, restaurantId]
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Table not found');

      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { deletedTableId: tableId } });
      res.json({ ok: true });
    })
  );

  // QR Regeneration & Downloads
  router.post(
    '/:restaurantId/tables/:tableId/qr/regenerate',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);
      const newToken = generateQrToken();

      const updated = await db.queryOne(
        `UPDATE restaurant_tables
         SET qr_token = $1, qr_version = qr_version + 1, updated_at = NOW()
         WHERE id = $2 AND restaurant_id = $3 RETURNING *`,
        [newToken, tableId, restaurantId]
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Table not found');

      await writeAuditLog(db, {
        restaurantId,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        action: 'QR_REGENERATED',
        entityType: 'restaurant_table',
        entityId: tableId,
      });

      res.json({ table: updated });
    })
  );

  router.get(
    '/:restaurantId/tables/:tableId/qr/download',
    requireRestaurantAccess(undefined, 'table:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);

      const row = await db.queryOne<{
        id: string;
        table_number: string;
        qr_token: string;
        slug: string;
      }>(
        `SELECT t.id, t.table_number, t.qr_token, r.slug
         FROM restaurant_tables t
         JOIN restaurants r ON r.id = t.restaurant_id
         WHERE t.id = $1 AND t.restaurant_id = $2 AND t.is_active = TRUE`,
        [tableId, restaurantId]
      );
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Table not found');

      const requestOrigin = resolveMobileQrBaseUrl(req);
      const url = buildTableMenuUrl(requestOrigin, row.slug, row.id, row.qr_token);
      const png = await generateQrPngBuffer(url);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${row.slug}-table-${row.table_number}.png"`
      );
      res.send(png);
    })
  );

  router.get(
    '/:restaurantId/tables/qr/zip',
    requireRestaurantAccess(undefined, 'table:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const rest = await db.queryOne<{ name: string; slug: string }>(
        'SELECT name, slug FROM restaurants WHERE id = $1',
        [restaurantId]
      );
      if (!rest) throw new AppError(404, 'NOT_FOUND', 'Restaurant not found');

      const tables = await db.query<{
        id: string;
        table_number: string;
        floor_section: string;
        qr_token: string;
      }>(
        'SELECT id, table_number, floor_section, qr_token FROM restaurant_tables WHERE restaurant_id = $1 AND is_active = TRUE ORDER BY table_number ASC',
        [restaurantId]
      );

      const sortedTables = [...tables.rows].sort((a, b) =>
        a.table_number.localeCompare(b.table_number, undefined, { numeric: true })
      );
      const requestOrigin = resolveMobileQrBaseUrl(req);
      const zipBuf = await generateAllTablesQrZip(
        rest.name,
        rest.slug,
        requestOrigin,
        sortedTables
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${rest.slug}-qr-codes.zip"`);
      res.send(zipBuf);
    })
  );

  // SMART TABLE OCCUPANCY LIFECYCLE
  // 1) Manual occupancy start (for walk-in customers)
  router.post(
    '/:restaurantId/tables/:tableId/occupancy/start',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);
      const body = z
        .object({
          customerCount: z.number().int().min(1).max(40).optional(),
          notes: z.string().max(250).optional(),
        })
        .parse(req.body ?? {});

      const result = await db.transaction(async (tx) => {
        const table = await tx.queryOne<{ id: string; status: string }>(
          'SELECT id, status FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
          [tableId, restaurantId]
        );
        if (!table) throw new AppError(404, 'NOT_FOUND', 'Table not found');

        const existingActive = await tx.queryOne<{ id: string }>(
          `SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'`,
          [tableId, restaurantId]
        );
        if (existingActive) {
          throw new AppError(409, 'OCCUPANCY_ALREADY_ACTIVE', 'Table already has an active occupancy session');
        }

        const occ = await ensureTableOccupancyActive(tx, {
          restaurantId,
          tableId,
          startedByProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          notes: body.notes ?? 'Manual walk-in occupancy start',
        });

        if (body.customerCount !== undefined) {
          await tx.query(
            'UPDATE restaurant_tables SET current_customer_count = $1 WHERE id = $2',
            [body.customerCount, tableId]
          );
        }

        return occ;
      });

      realtimeHub.publish({ type: 'OCCUPANCY_UPDATED', restaurantId, payload: { tableId } });
      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { tableId } });
      res.status(201).json(result);
    })
  );

  // 2) Mark table as CLEANING (ends active occupancy session & records server-calculated duration_seconds)
  router.post(
    '/:restaurantId/tables/:tableId/occupancy/cleaning',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);

      const session = await db.transaction(async (tx) => {
        const table = await tx.queryOne<{ id: string }>(
          'SELECT id FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
          [tableId, restaurantId]
        );
        if (!table) throw new AppError(404, 'NOT_FOUND', 'Table not found');

        const active = await tx.queryOne<{ id: string; started_at: string }>(
          `SELECT id, started_at FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'`,
          [tableId, restaurantId]
        );

        let endedSession = null;
        if (active) {
          endedSession = await tx.queryOne(
            `UPDATE occupancy_sessions
             SET status = 'ENDED',
                 ended_at = NOW(),
                 duration_seconds = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)))::int),
                 ended_by = $1
             WHERE id = $2
             RETURNING *`,
            [req.actor?.id ?? null, active.id]
          );
        }

        await tx.query(
          `UPDATE restaurant_tables
           SET status = 'CLEANING', current_customer_count = NULL, updated_at = NOW()
           WHERE id = $1 AND restaurant_id = $2`,
          [tableId, restaurantId]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'TABLE_MARKED_CLEANING',
          entityType: 'restaurant_table',
          entityId: tableId,
          metadata: { occupancySessionId: active?.id ?? null },
        });

        return endedSession;
      });

      realtimeHub.publish({ type: 'OCCUPANCY_UPDATED', restaurantId, payload: { tableId } });
      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { tableId } });
      res.json({ ok: true, endedSession: session });
    })
  );

  // 3) Mark table as AVAILABLE after clearing/cleaning
  router.post(
    '/:restaurantId/tables/:tableId/occupancy/available',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'table:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);

      const outcome = await db.transaction(async (tx) =>
        markTableAvailableAfterCleaning(tx, {
          restaurantId,
          tableId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
        })
      );

      realtimeHub.publish({
        type: 'TABLE_UPDATED',
        restaurantId,
        tableId,
        payload: { tableId, status: 'AVAILABLE' },
      });
      if (outcome.resolvedRequests.length > 0) {
        realtimeHub.publish({
          type: 'SERVICE_REQUEST_UPDATED',
          restaurantId,
          tableId,
          payload: { tableId, resolvedRequests: outcome.resolvedRequests },
        });
      }
      res.json({ ok: true });
    })
  );

  // Waiter Service Requests (Waiter, Water, Bill)
  router.get(
    '/:restaurantId/service-requests',
    requireRestaurantAccess(undefined, 'restaurant:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const rows = await db.query(
        `SELECT sr.*, t.table_number, t.floor_section
         FROM service_requests sr
         JOIN restaurant_tables t ON t.id = sr.table_id
         WHERE sr.restaurant_id = $1
         ORDER BY CASE sr.status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 ELSE 2 END, sr.created_at DESC
         LIMIT 50`,
        [restaurantId]
      );
      res.json({ serviceRequests: rows.rows });
    })
  );

  router.patch(
    '/:restaurantId/service-requests/:reqId',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'waiter:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const reqId = String(req.params.reqId);
      const body = z.object({ status: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']) }).parse(req.body);

      const outcome = await db.transaction(async (tx) => {
        const updated = await tx.queryOne<{
          id: string;
          table_id: string;
          request_type: string;
          status: string;
        }>(
          `UPDATE service_requests
           SET status = $1,
               handled_by_profile_id = $2,
               resolved_at = CASE WHEN $1 = 'RESOLVED' THEN NOW() ELSE resolved_at END
           WHERE id = $3 AND restaurant_id = $4 RETURNING *`,
          [body.status, req.actor?.id ?? null, reqId, restaurantId]
        );
        if (!updated) throw new AppError(404, 'NOT_FOUND', 'Service request not found');

        let tableMarkedAvailable = false;
        if (updated.request_type === 'CLEANING' && body.status === 'RESOLVED') {
          const table = await tx.queryOne<{ status: string }>(
            'SELECT status FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2',
            [updated.table_id, restaurantId]
          );
          if (table && table.status === 'CLEANING') {
            await markTableAvailableAfterCleaning(tx, {
              restaurantId,
              tableId: updated.table_id,
              actorProfileId: req.actor?.id ?? null,
              actorEmail: req.actor?.email ?? null,
              viaServiceRequestId: updated.id,
            });
            tableMarkedAvailable = true;
          }
        }

        return { updated, tableMarkedAvailable };
      });

      realtimeHub.publish({
        type: 'SERVICE_REQUEST_UPDATED',
        restaurantId,
        tableId: outcome.updated.table_id,
        payload: { serviceRequest: outcome.updated },
      });
      if (outcome.tableMarkedAvailable) {
        realtimeHub.publish({
          type: 'TABLE_UPDATED',
          restaurantId,
          tableId: outcome.updated.table_id,
          payload: { tableId: outcome.updated.table_id, status: 'AVAILABLE' },
        });
      }
      res.json({
        serviceRequest: outcome.updated,
        tableMarkedAvailable: outcome.tableMarkedAvailable,
      });
    })
  );

  return router;
}
