import { Router } from 'express';
import { createOrderSchema } from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import {
  createOrderTransaction,
  transitionOrderStatusTransaction,
} from '../services/orderService.js';

export function createOrdersRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/:restaurantId/orders',
    requireRestaurantAccess(undefined, 'order:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const orderType = typeof req.query.orderType === 'string' ? req.query.orderType : undefined;
      const tableId = typeof req.query.tableId === 'string' ? req.query.tableId : undefined;

      const conditions = ['o.restaurant_id = $1'];
      const vals: unknown[] = [restaurantId];

      if (status) {
        vals.push(status);
        conditions.push(`o.status = $${vals.length}`);
      }
      if (orderType) {
        vals.push(orderType);
        conditions.push(`o.order_type = $${vals.length}`);
      }
      if (tableId) {
        vals.push(tableId);
        conditions.push(`o.table_id = $${vals.length}`);
      }

      const ordersRes = await db.query<{ id: string }>(
        `SELECT o.*, t.table_number, t.floor_section, os.started_at AS occupancy_started_at
         FROM orders o
         LEFT JOIN restaurant_tables t ON t.id = o.table_id
         LEFT JOIN occupancy_sessions os ON os.id = o.occupancy_session_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY o.priority DESC, o.created_at DESC
         LIMIT 150`,
        vals
      );

      const orderIds = ordersRes.rows.map((r) => r.id);
      let itemsRows: Array<Record<string, unknown>> = [];
      let paymentsRows: Array<Record<string, unknown>> = [];

      if (orderIds.length > 0) {
        const itemsRes = await db.query(
          'SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) AND restaurant_id = $2 ORDER BY created_at ASC',
          [orderIds, restaurantId]
        );
        itemsRows = itemsRes.rows;

        const payRes = await db.query(
          'SELECT * FROM payments WHERE order_id = ANY($1::uuid[]) AND restaurant_id = $2 ORDER BY created_at DESC',
          [orderIds, restaurantId]
        );
        paymentsRows = payRes.rows;
      }

      const orders = ordersRes.rows.map((o) => ({
        ...o,
        items: itemsRows.filter((i) => i.order_id === o.id),
        payments: paymentsRows.filter((p) => p.order_id === o.id),
      }));

      res.json({ orders });
    })
  );

  // Staff / POS / Waiter creates an order
  router.post(
    '/:restaurantId/orders',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'waiter', 'cashier'], 'order:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = createOrderSchema
        .extend({
          autoAccept: z.boolean().optional().default(true),
        })
        .parse(req.body);

      const outcome = await createOrderTransaction(db, {
        restaurantId,
        orderType: body.orderType,
        tableId: body.tableId,
        idempotencyKey: body.idempotencyKey,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        specialInstructions: body.specialInstructions,
        discountCode: body.discountCode,
        manualDiscountAmount: body.discountAmount,
        discountReason: body.discountReason,
        autoAccept: body.autoAccept,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
        items: body.items.map((i) => ({
          menuItemId: i.menuItemId,
          variantId: i.variantId,
          addonIds: i.addonIds ?? [],
          quantity: i.quantity,
          specialInstructions: i.specialInstructions,
        })),
      });

      res.status(outcome.deduplicated ? 200 : 201).json({
        order: outcome.order,
        deduplicated: outcome.deduplicated,
      });
    })
  );

  // Transition order status (Kitchen / Waiter / Admin / Cashier)
  router.patch(
    '/:restaurantId/orders/:orderId/status',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'kitchen', 'waiter', 'cashier']),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const orderId = String(req.params.orderId);
      const body = z
        .object({
          status: z.enum([
            'ACCEPTED',
            'PREPARING',
            'READY',
            'SERVED',
            'COMPLETED',
            'REJECTED',
            'CANCELLED',
          ]),
          reason: z.string().max(300).optional().nullable(),
          priority: z.boolean().optional(),
        })
        .parse(req.body);

      const updated = await transitionOrderStatusTransaction(db, {
        restaurantId,
        orderId,
        nextStatus: body.status,
        reason: body.reason,
        priority: body.priority,
        actorProfileId: req.actor?.id ?? null,
        actorEmail: req.actor?.email ?? null,
      });

      res.json({ order: updated });
    })
  );

  return router;
}
