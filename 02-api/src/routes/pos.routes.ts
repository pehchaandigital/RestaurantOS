import { Router } from 'express';
import { recordPaymentSchema, roundCurrency } from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { realtimeHub } from '../realtime/hub.js';
import { getOrderWithItems } from '../services/orderService.js';
import {
  maybeMoveTableToCleaningAfterSettlement,
  publishCleaningLifecycleEvents,
} from '../services/tableLifecycle.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateBillNumber } from '../utils/crypto.js';

export function createPosRouter(db: DbClient): Router {
  const router = Router();

  // Printable Receipt / Bill Payload (single order)
  router.get(
    '/:restaurantId/pos/orders/:orderId/receipt',
    requireRestaurantAccess(undefined, 'order:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const orderId = String(req.params.orderId);

      const restaurant = await db.queryOne(
        'SELECT id, name, address, city, state, pincode, phone, email, gstin, logo_url, branding_mode FROM restaurants WHERE id = $1',
        [restaurantId]
      );
      const settings = await db.queryOne(
        'SELECT currency, tax_label, tax_rate_percent, service_charge_enabled, service_charge_percent FROM restaurant_settings WHERE restaurant_id = $1',
        [restaurantId]
      );
      const order = await getOrderWithItems(db, restaurantId, orderId);
      if (!order) throw new AppError(404, 'NOT_FOUND', 'Order not found');

      res.json({
        receipt: {
          restaurant,
          settings,
          order,
          generatedAt: new Date().toISOString(),
        },
      });
    })
  );

  // Consolidated Table Session Bill & Receipt (combines all orders placed during the table session into ONE bill)
  router.get(
    '/:restaurantId/pos/tables/:tableId/bill',
    requireRestaurantAccess(undefined, 'order:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);
      const billNumberParam =
        typeof req.query.billNumber === 'string' ? req.query.billNumber.trim() : undefined;

      const restaurant = await db.queryOne(
        'SELECT id, name, address, city, state, pincode, phone, email, gstin, logo_url, branding_mode FROM restaurants WHERE id = $1',
        [restaurantId]
      );
      const settings = await db.queryOne(
        'SELECT currency, tax_label, tax_rate_percent, service_charge_enabled, service_charge_percent FROM restaurant_settings WHERE restaurant_id = $1',
        [restaurantId]
      );
      const table = await db.queryOne<{
        id: string;
        table_number: string;
        floor_section: string;
        status: string;
      }>(
        'SELECT id, table_number, floor_section, status FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2',
        [tableId, restaurantId]
      );
      if (!table) throw new AppError(404, 'NOT_FOUND', 'Table not found');

      const activeSession = await db.queryOne<{ id: string; started_at: string }>(
        "SELECT id, started_at FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'",
        [tableId, restaurantId]
      );

      let ordersRows: Array<{
        id: string;
        order_number: string;
        status: string;
        subtotal: string;
        discount_amount: string;
        tax_amount: string;
        service_charge_amount: string;
        grand_total: string;
        payment_status: string;
        payment_method: string | null;
        created_at: string;
      }> = [];

      if (billNumberParam) {
        const resByBill = await db.query<typeof ordersRows[number]>(
          `SELECT DISTINCT o.id, o.order_number, o.status, o.subtotal::text, o.discount_amount::text,
                  o.tax_amount::text, o.service_charge_amount::text, o.grand_total::text,
                  o.payment_status, o.payment_method, o.created_at
           FROM orders o
           JOIN payments p ON p.order_id = o.id
           WHERE o.restaurant_id = $1 AND o.table_id = $2
             AND (p.bill_number = $3 OR p.bill_number LIKE $4)
           ORDER BY o.created_at ASC`,
          [restaurantId, tableId, billNumberParam, `${billNumberParam}-%`]
        );
        ordersRows = resByBill.rows;
      } else {
        const resOpen = await db.query<typeof ordersRows[number]>(
          `SELECT id, order_number, status, subtotal::text, discount_amount::text,
                  tax_amount::text, service_charge_amount::text, grand_total::text,
                  payment_status, payment_method, created_at
           FROM orders
           WHERE restaurant_id = $1
             AND table_id = $2
             AND status NOT IN ('CANCELLED', 'REJECTED')
             AND payment_status = 'PENDING'
             AND (
               $3::uuid IS NULL
               OR occupancy_session_id = $3::uuid
               OR occupancy_session_id IS NULL
             )
           ORDER BY created_at ASC`,
          [restaurantId, tableId, activeSession?.id ?? null]
        );
        ordersRows = resOpen.rows;
      }

      const orderIds = ordersRows.map((o) => o.id);
      const itemsRows =
        orderIds.length > 0
          ? (
              await db.query(
                `SELECT oi.*, o.order_number
                 FROM order_items oi
                 JOIN orders o ON o.id = oi.order_id
                 WHERE oi.order_id = ANY($1::uuid[]) AND oi.restaurant_id = $2
                 ORDER BY oi.created_at ASC`,
                [orderIds, restaurantId]
              )
            ).rows
          : [];

      const subtotal = roundCurrency(ordersRows.reduce((s, o) => s + Number(o.subtotal), 0));
      const discountAmount = roundCurrency(
        ordersRows.reduce((s, o) => s + Number(o.discount_amount), 0)
      );
      const taxAmount = roundCurrency(ordersRows.reduce((s, o) => s + Number(o.tax_amount), 0));
      const serviceChargeAmount = roundCurrency(
        ordersRows.reduce((s, o) => s + Number(o.service_charge_amount), 0)
      );
      const grandTotal = roundCurrency(
        ordersRows.reduce((s, o) => s + Number(o.grand_total), 0)
      );

      res.json({
        consolidatedBill: {
          restaurant,
          settings,
          table,
          billNumber: billNumberParam || null,
          sessionStartedAt: activeSession?.started_at ?? null,
          orders: ordersRows,
          items: itemsRows,
          totals: {
            subtotal,
            discountAmount,
            taxAmount,
            serviceChargeAmount,
            grandTotal,
          },
          generatedAt: new Date().toISOString(),
        },
      });
    })
  );

  // Settle ALL unpaid orders on a table with ONE consolidated payment
  router.post(
    '/:restaurantId/pos/tables/:tableId/pay',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier', 'waiter'], 'payment:record'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const tableId = String(req.params.tableId);
      const body = z
        .object({
          paymentMethod: z.enum(['CASH', 'UPI_MANUAL', 'CARD_OFFLINE', 'OTHER_OFFLINE']),
          markVerified: z.boolean().optional().default(true),
          referenceCode: z.string().trim().max(80).optional().nullable(),
          notes: z.string().trim().max(300).optional().nullable(),
        })
        .parse(req.body);

      const outcome = await db.transaction(async (tx) => {
        const settings = await tx.queryOne<{
          allow_upi_manual: boolean;
          allow_other_offline_payments: boolean;
        }>(
          'SELECT allow_upi_manual, allow_other_offline_payments FROM restaurant_settings WHERE restaurant_id = $1',
          [restaurantId]
        );

        if (body.paymentMethod === 'UPI_MANUAL' && settings && !settings.allow_upi_manual) {
          throw new AppError(400, 'METHOD_DISABLED', 'Manual UPI payments are disabled in restaurant settings');
        }
        if (
          (body.paymentMethod === 'CARD_OFFLINE' || body.paymentMethod === 'OTHER_OFFLINE') &&
          settings &&
          !settings.allow_other_offline_payments
        ) {
          throw new AppError(400, 'METHOD_DISABLED', 'Other offline payment methods are disabled');
        }

        const activeSession = await tx.queryOne<{ id: string }>(
          "SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'",
          [tableId, restaurantId]
        );

        const unpaidOrders = await tx.query<{
          id: string;
          order_number: string;
          status: string;
          grand_total: string;
        }>(
          `SELECT id, order_number, status, grand_total::text
           FROM orders
           WHERE restaurant_id = $1
             AND table_id = $2
             AND status NOT IN ('CANCELLED', 'REJECTED')
             AND payment_status = 'PENDING'
             AND (
               $3::uuid IS NULL
               OR occupancy_session_id = $3::uuid
               OR occupancy_session_id IS NULL
             )
           ORDER BY created_at ASC`,
          [restaurantId, tableId, activeSession?.id ?? null]
        );

        if (unpaidOrders.rows.length === 0) {
          throw new AppError(400, 'NO_UNPAID_ORDERS', 'No unpaid orders found for this table');
        }

        const billNumber = generateBillNumber();
        const paymentStatus = body.markVerified ? 'VERIFIED' : 'RECORDED';
        let totalPaid = 0;

        for (const [idx, ord] of unpaidOrders.rows.entries()) {
          const amount = Number(ord.grand_total);
          totalPaid += amount;
          const rowBillNum =
            unpaidOrders.rows.length === 1 ? billNumber : `${billNumber}-${idx + 1}`;

          await tx.query(
            `INSERT INTO payments (
              restaurant_id, order_id, bill_number, amount, payment_method, payment_status,
              recorded_by_profile_id, verified_by_profile_id, verified_at, reference_code, notes
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
            )`,
            [
              restaurantId,
              ord.id,
              rowBillNum,
              amount,
              body.paymentMethod,
              paymentStatus,
              req.actor?.id ?? null,
              body.markVerified ? req.actor?.id ?? null : null,
              body.markVerified ? new Date().toISOString() : null,
              body.referenceCode ?? null,
              body.notes || `Consolidated Bill ${billNumber}`,
            ]
          );

          const nextOrderStatus = ord.status === 'SERVED' ? 'COMPLETED' : ord.status;
          await tx.query(
            `UPDATE orders
             SET payment_status = $1,
                 payment_method = $2,
                 status = $3,
                 completed_at = CASE WHEN $3 = 'COMPLETED' AND completed_at IS NULL THEN NOW() ELSE completed_at END,
                 updated_at = NOW()
             WHERE id = $4 AND restaurant_id = $5`,
            [paymentStatus, body.paymentMethod, nextOrderStatus, ord.id, restaurantId]
          );
        }

        totalPaid = roundCurrency(totalPaid);

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'TABLE_BILL_SETTLED',
          entityType: 'restaurant_table',
          entityId: tableId,
          metadata: {
            billNumber,
            totalPaid,
            orderIds: unpaidOrders.rows.map((o) => o.id),
            method: body.paymentMethod,
            paymentStatus,
          },
        });

        const cleaning =
          paymentStatus === 'VERIFIED'
            ? await maybeMoveTableToCleaningAfterSettlement(tx, {
                restaurantId,
                tableId,
                billNumber,
                actorProfileId: req.actor?.id ?? null,
                actorEmail: req.actor?.email ?? null,
              })
            : { movedToCleaning: false, endedSessionId: null, cleaningRequest: null };

        return {
          billNumber,
          totalPaid,
          settledOrderCount: unpaidOrders.rows.length,
          settledOrderIds: unpaidOrders.rows.map((o) => o.id),
          tableId,
          tableMovedToCleaning: cleaning.movedToCleaning,
          cleaning,
        };
      });

      realtimeHub.publish({
        type: 'PAYMENT_UPDATED',
        restaurantId,
        tableId,
        payload: {
          billNumber: outcome.billNumber,
          totalPaid: outcome.totalPaid,
          settledOrderCount: outcome.settledOrderCount,
          settledOrderIds: outcome.settledOrderIds,
          tableId: outcome.tableId,
          tableMovedToCleaning: outcome.tableMovedToCleaning,
        },
      });
      publishCleaningLifecycleEvents(restaurantId, tableId, outcome.cleaning);

      res.status(201).json({
        billNumber: outcome.billNumber,
        totalPaid: outcome.totalPaid,
        settledOrderCount: outcome.settledOrderCount,
        settledOrderIds: outcome.settledOrderIds,
        tableId: outcome.tableId,
        tableMovedToCleaning: outcome.tableMovedToCleaning,
      });
    })
  );

  // Record Manual Payment (CASH / UPI_MANUAL / CARD_OFFLINE / OTHER_OFFLINE) for single order
  // NOTE: Settling the table's final order moves the table to CLEANING and notifies waiters.
  router.post(
    '/:restaurantId/pos/payments',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier', 'waiter'], 'payment:record'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = recordPaymentSchema.parse(req.body);

      const result = await db.transaction(async (tx) => {
        const order = await tx.queryOne<{
          id: string;
          table_id: string | null;
          status: string;
          grand_total: string;
          payment_status: string;
        }>(
          'SELECT id, table_id, status, grand_total::text, payment_status FROM orders WHERE id = $1 AND restaurant_id = $2',
          [body.orderId, restaurantId]
        );
        if (!order) throw new AppError(404, 'NOT_FOUND', 'Order not found');
        if (['CANCELLED', 'REJECTED'].includes(order.status)) {
          throw new AppError(400, 'ORDER_VOID', 'Cannot record payment for cancelled or rejected order');
        }

        const settings = await tx.queryOne<{
          allow_upi_manual: boolean;
          allow_other_offline_payments: boolean;
        }>(
          'SELECT allow_upi_manual, allow_other_offline_payments FROM restaurant_settings WHERE restaurant_id = $1',
          [restaurantId]
        );

        if (body.paymentMethod === 'UPI_MANUAL' && settings && !settings.allow_upi_manual) {
          throw new AppError(400, 'METHOD_DISABLED', 'Manual UPI payments are disabled in restaurant settings');
        }
        if (
          (body.paymentMethod === 'CARD_OFFLINE' || body.paymentMethod === 'OTHER_OFFLINE') &&
          settings &&
          !settings.allow_other_offline_payments
        ) {
          throw new AppError(400, 'METHOD_DISABLED', 'Other offline payment methods are disabled');
        }

        const billNumber = generateBillNumber();
        const paymentStatus = body.markVerified ? 'VERIFIED' : 'RECORDED';

        const payment = await tx.queryOne(
          `INSERT INTO payments (
            restaurant_id, order_id, bill_number, amount, payment_method, payment_status,
            recorded_by_profile_id, verified_by_profile_id, verified_at, reference_code, notes
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
          ) RETURNING *`,
          [
            restaurantId,
            order.id,
            billNumber,
            body.amount,
            body.paymentMethod,
            paymentStatus,
            req.actor?.id ?? null,
            body.markVerified ? req.actor?.id ?? null : null,
            body.markVerified ? new Date().toISOString() : null,
            body.referenceCode ?? null,
            body.notes ?? null,
          ]
        );

        const nextOrderStatus = order.status === 'SERVED' ? 'COMPLETED' : order.status;
        await tx.query(
          `UPDATE orders
           SET payment_status = $1,
               payment_method = $2,
               status = $3,
               completed_at = CASE WHEN $3 = 'COMPLETED' AND completed_at IS NULL THEN NOW() ELSE completed_at END,
               updated_at = NOW()
           WHERE id = $4 AND restaurant_id = $5`,
          [paymentStatus, body.paymentMethod, nextOrderStatus, order.id, restaurantId]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'PAYMENT_RECORDED',
          entityType: 'payment',
          entityId: (payment as { id?: string })?.id ?? null,
          metadata: {
            orderId: order.id,
            billNumber,
            amount: body.amount,
            method: body.paymentMethod,
            paymentStatus,
          },
        });

        const cleaning =
          paymentStatus === 'VERIFIED'
            ? await maybeMoveTableToCleaningAfterSettlement(tx, {
                restaurantId,
                tableId: order.table_id,
                billNumber,
                actorProfileId: req.actor?.id ?? null,
                actorEmail: req.actor?.email ?? null,
              })
            : { movedToCleaning: false, endedSessionId: null, cleaningRequest: null };

        return {
          payment,
          orderId: order.id,
          tableId: order.table_id,
          tableMovedToCleaning: cleaning.movedToCleaning,
          cleaning,
        };
      });

      realtimeHub.publish({
        type: 'PAYMENT_UPDATED',
        restaurantId,
        orderId: result.orderId,
        tableId: result.tableId,
        payload: { payment: result.payment, tableMovedToCleaning: result.tableMovedToCleaning },
      });
      publishCleaningLifecycleEvents(restaurantId, result.tableId, result.cleaning);

      res.status(201).json({
        payment: result.payment,
        orderId: result.orderId,
        tableId: result.tableId,
        tableMovedToCleaning: result.tableMovedToCleaning,
      });
    })
  );

  // Independently verify a previously recorded payment
  router.post(
    '/:restaurantId/pos/payments/:paymentId/verify',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier'], 'payment:verify'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const paymentId = String(req.params.paymentId);

      const updated = await db.transaction(async (tx) => {
        const pay = await tx.queryOne<{ id: string; order_id: string }>(
          `UPDATE payments
           SET payment_status = 'VERIFIED',
               verified_by_profile_id = $1,
               verified_at = NOW()
           WHERE id = $2 AND restaurant_id = $3
           RETURNING *`,
          [req.actor?.id ?? null, paymentId, restaurantId]
        );
        if (!pay) throw new AppError(404, 'NOT_FOUND', 'Payment record not found');

        const ord = await tx.queryOne<{ table_id: string | null }>(
          `UPDATE orders SET payment_status = 'VERIFIED', updated_at = NOW()
           WHERE id = $1 AND restaurant_id = $2 RETURNING table_id`,
          [pay.order_id, restaurantId]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'PAYMENT_VERIFIED',
          entityType: 'payment',
          entityId: paymentId,
        });

        const cleaning = await maybeMoveTableToCleaningAfterSettlement(tx, {
          restaurantId,
          tableId: ord?.table_id ?? null,
          billNumber: (pay as { bill_number?: string }).bill_number ?? null,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
        });

        return {
          pay,
          tableId: ord?.table_id ?? null,
          tableMovedToCleaning: cleaning.movedToCleaning,
          cleaning,
        };
      });

      realtimeHub.publish({
        type: 'PAYMENT_UPDATED',
        restaurantId,
        orderId: updated.pay.order_id,
        tableId: updated.tableId,
        payload: { payment: updated.pay, tableMovedToCleaning: updated.tableMovedToCleaning },
      });
      publishCleaningLifecycleEvents(restaurantId, updated.tableId, updated.cleaning);
      res.json({
        payment: updated.pay,
        tableMovedToCleaning: updated.tableMovedToCleaning,
      });
    })
  );

  // Daily Cash & Payment Summary
  router.get(
    '/:restaurantId/pos/daily-summary',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier'], 'pos:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const dateStr =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : new Date().toISOString().slice(0, 10);

      const breakdown = await db.query(
        `SELECT payment_method, payment_status, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::float AS total
         FROM payments
         WHERE restaurant_id = $1 AND created_at::date = $2::date
         GROUP BY payment_method, payment_status
         ORDER BY payment_method ASC`,
        [restaurantId, dateStr]
      );

      const recentPayments = await db.query(
        `SELECT p.*, o.order_number, o.order_type
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.restaurant_id = $1 AND p.created_at::date = $2::date
         ORDER BY p.created_at DESC
         LIMIT 50`,
        [restaurantId, dateStr]
      );

      res.json({
        date: dateStr,
        breakdown: breakdown.rows,
        payments: recentPayments.rows,
      });
    })
  );

  return router;
}
