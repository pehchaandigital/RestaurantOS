import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';

export function createCustomersRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/:restaurantId/customers',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier'], 'customer:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      const params: unknown[] = [restaurantId];
      let searchClause = '';
      if (q) {
        params.push(`%${q}%`);
        searchClause = `AND (full_name ILIKE $2 OR phone ILIKE $2 OR COALESCE(email,'') ILIKE $2)`;
      }

      const customers = await db.query(
        `SELECT * FROM customers
         WHERE restaurant_id = $1 ${searchClause}
         ORDER BY last_visit_at DESC NULLS LAST, total_spent DESC
         LIMIT 100`,
        params
      );

      res.json({ customers: customers.rows });
    })
  );

  router.get(
    '/:restaurantId/customers/:customerId',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'cashier'], 'customer:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const customerId = String(req.params.customerId);

      const customer = await db.queryOne(
        'SELECT * FROM customers WHERE id = $1 AND restaurant_id = $2',
        [customerId, restaurantId]
      );
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'Customer not found');

      const orders = await db.query(
        `SELECT id, order_number, order_type, status, grand_total, payment_status, created_at
         FROM orders
         WHERE customer_id = $1 AND restaurant_id = $2
         ORDER BY created_at DESC LIMIT 30`,
        [customerId, restaurantId]
      );

      const favorites = await db.query(
        `SELECT oi.item_name_snapshot AS name, SUM(oi.quantity)::int AS count
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.customer_id = $1 AND o.restaurant_id = $2
         GROUP BY oi.item_name_snapshot
         ORDER BY count DESC LIMIT 5`,
        [customerId, restaurantId]
      );

      res.json({ customer, orders: orders.rows, favoriteItems: favorites.rows });
    })
  );

  router.patch(
    '/:restaurantId/customers/:customerId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'customer:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const customerId = String(req.params.customerId);
      const body = z
        .object({
          notes: z.string().max(500).nullable().optional(),
          email: z.string().trim().email().nullable().optional(),
        })
        .parse(req.body);

      const updated = await db.queryOne(
        `UPDATE customers
         SET notes = COALESCE($1, notes), email = COALESCE($2, email), updated_at = NOW()
         WHERE id = $3 AND restaurant_id = $4 RETURNING *`,
        [body.notes ?? null, body.email ?? null, customerId, restaurantId]
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Customer not found');
      res.json({ customer: updated });
    })
  );

  return router;
}
