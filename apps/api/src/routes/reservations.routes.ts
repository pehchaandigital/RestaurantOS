import { Router } from 'express';
import { reservationSchema } from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { realtimeHub } from '../realtime/hub.js';
import { ensureTableOccupancyActive } from '../services/orderService.js';

export function createReservationsRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/:restaurantId/reservations',
    requireRestaurantAccess(undefined, 'reservation:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const date = typeof req.query.date === 'string' ? req.query.date : undefined;

      const params: unknown[] = [restaurantId];
      const dateFilter = date ? `AND r.reservation_date = $2::date` : '';
      if (date) params.push(date);

      const rows = await db.query(
        `SELECT r.*, t.table_number, t.floor_section, t.capacity
         FROM reservations r
         LEFT JOIN restaurant_tables t ON t.id = r.table_id
         WHERE r.restaurant_id = $1 ${dateFilter}
         ORDER BY r.reservation_date ASC, r.reservation_time ASC`,
        params
      );
      res.json({ reservations: rows.rows });
    })
  );

  router.post(
    '/:restaurantId/reservations',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'reservation:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = reservationSchema.parse(req.body);

      const reservation = await db.transaction(async (tx) => {
        if (body.tableId) {
          const table = await tx.queryOne<{ id: string }>(
            'SELECT id FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
            [body.tableId, restaurantId]
          );
          if (!table) throw new AppError(400, 'INVALID_TABLE', 'Selected table not found');

          // Prevent conflicting reservations on the same table within overlapping time window
          const conflict = await tx.queryOne<{ id: string; reservation_time: string }>(
            `SELECT id, reservation_time::text
             FROM reservations
             WHERE restaurant_id = $1
               AND table_id = $2
               AND reservation_date = $3::date
               AND status IN ('PENDING', 'CONFIRMED', 'SEATED')
               AND (
                 ($4::time, ($4::time + ($5::int * INTERVAL '1 minute')))
                 OVERLAPS
                 (reservation_time, (reservation_time + (duration_minutes * INTERVAL '1 minute')))
               )`,
            [
              restaurantId,
              body.tableId,
              body.reservationDate,
              body.reservationTime,
              body.durationMinutes,
            ]
          );
          if (conflict) {
            throw new AppError(
              409,
              'RESERVATION_CONFLICT',
              `Table is already reserved at ${conflict.reservation_time.slice(0, 5)} on ${body.reservationDate}`
            );
          }
        }

        const created = await tx.queryOne(
          `INSERT INTO reservations (
            restaurant_id, table_id, customer_name, customer_phone, party_size,
            reservation_date, reservation_time, duration_minutes, status, special_requests, created_by_profile_id
          ) VALUES ($1, $2, $3, $4, $5, $6::date, $7::time, $8, 'CONFIRMED', $9, $10)
          RETURNING *`,
          [
            restaurantId,
            body.tableId ?? null,
            body.customerName,
            body.customerPhone,
            body.partySize,
            body.reservationDate,
            body.reservationTime,
            body.durationMinutes,
            body.specialRequests ?? null,
            req.actor?.id ?? null,
          ]
        );

        // If reserved for today and table is currently AVAILABLE, mark RESERVED on floor manager
        if (body.tableId && body.reservationDate === new Date().toISOString().slice(0, 10)) {
          await tx.query(
            `UPDATE restaurant_tables SET status = 'RESERVED', updated_at = NOW()
             WHERE id = $1 AND restaurant_id = $2 AND status = 'AVAILABLE'`,
            [body.tableId, restaurantId]
          );
        }

        return created;
      });

      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { reservation } });
      res.status(201).json({ reservation });
    })
  );

  router.patch(
    '/:restaurantId/reservations/:reservationId/status',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter'], 'reservation:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const reservationId = String(req.params.reservationId);
      const body = z
        .object({
          status: z.enum(['PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']),
        })
        .parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const existing = await tx.queryOne<{
          id: string;
          table_id: string | null;
          party_size: number;
          status: string;
        }>(
          'SELECT id, table_id, party_size, status FROM reservations WHERE id = $1 AND restaurant_id = $2',
          [reservationId, restaurantId]
        );
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Reservation not found');

        const rsv = await tx.queryOne(
          'UPDATE reservations SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
          [body.status, reservationId]
        );

        if (existing.table_id) {
          if (body.status === 'SEATED') {
            await ensureTableOccupancyActive(tx, {
              restaurantId,
              tableId: existing.table_id,
              startedByProfileId: req.actor?.id ?? null,
              actorEmail: req.actor?.email ?? null,
              notes: 'Seated from reservation',
            });
            await tx.query(
              'UPDATE restaurant_tables SET current_customer_count = $1 WHERE id = $2',
              [existing.party_size, existing.table_id]
            );
          } else if (body.status === 'CANCELLED' || body.status === 'NO_SHOW') {
            await tx.query(
              `UPDATE restaurant_tables SET status = 'AVAILABLE', updated_at = NOW()
               WHERE id = $1 AND restaurant_id = $2 AND status = 'RESERVED'`,
              [existing.table_id, restaurantId]
            );
          }
        }

        return rsv;
      });

      realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, payload: { reservation: updated } });
      res.json({ reservation: updated });
    })
  );

  return router;
}
