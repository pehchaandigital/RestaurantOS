import { Router } from 'express';
import type { DbClient } from '../db/client.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';

export function createAnalyticsRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/:restaurantId/analytics',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'analytics:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const days = Math.min(90, Math.max(1, Number(req.query.days ?? 30)));

      const restaurant = await db.queryOne<{ is_demo: boolean; name: string }>(
        'SELECT is_demo, name FROM restaurants WHERE id = $1',
        [restaurantId]
      );

      const summary = await db.queryOne<{
        total_revenue: string;
        total_orders: string;
        avg_order_value: string;
        today_revenue: string;
        weekly_revenue: string;
        monthly_revenue: string;
      }>(
        `SELECT
          COALESCE(SUM(grand_total) FILTER (WHERE created_at >= NOW() - ($2::int * INTERVAL '1 day')), 0)::text AS total_revenue,
          COUNT(*) FILTER (WHERE created_at >= NOW() - ($2::int * INTERVAL '1 day'))::text AS total_orders,
          COALESCE(AVG(grand_total) FILTER (WHERE created_at >= NOW() - ($2::int * INTERVAL '1 day')), 0)::text AS avg_order_value,
          COALESCE(SUM(grand_total) FILTER (WHERE created_at::date = CURRENT_DATE), 0)::text AS today_revenue,
          COALESCE(SUM(grand_total) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days'), 0)::text AS weekly_revenue,
          COALESCE(SUM(grand_total) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days'), 0)::text AS monthly_revenue
         FROM orders
         WHERE restaurant_id = $1 AND status NOT IN ('CANCELLED', 'REJECTED')`,
        [restaurantId, days]
      );

      const dailyRevenue = await db.query(
        `SELECT created_at::date::text AS date,
                COUNT(*)::int AS orders,
                COALESCE(SUM(grand_total), 0)::float AS revenue
         FROM orders
         WHERE restaurant_id = $1
           AND status NOT IN ('CANCELLED', 'REJECTED')
           AND created_at >= NOW() - ($2::int * INTERVAL '1 day')
         GROUP BY created_at::date
         ORDER BY date ASC`,
        [restaurantId, days]
      );

      const bestSelling = await db.query(
        `SELECT oi.item_name_snapshot AS name,
                SUM(oi.quantity)::int AS quantity,
                COALESCE(SUM(oi.line_total), 0)::float AS revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.restaurant_id = $1
           AND o.status NOT IN ('CANCELLED', 'REJECTED')
           AND o.created_at >= NOW() - ($2::int * INTERVAL '1 day')
         GROUP BY oi.item_name_snapshot
         ORDER BY quantity DESC
         LIMIT 8`,
        [restaurantId, days]
      );

      const leastSelling = await db.query(
        `SELECT m.name,
                COALESCE(SUM(oi.quantity), 0)::int AS quantity,
                COALESCE(SUM(oi.line_total), 0)::float AS revenue
         FROM menu_items m
         LEFT JOIN order_items oi ON oi.menu_item_id = m.id
         LEFT JOIN orders o ON o.id = oi.order_id AND o.status NOT IN ('CANCELLED', 'REJECTED')
         WHERE m.restaurant_id = $1
         GROUP BY m.id, m.name
         ORDER BY quantity ASC, m.name ASC
         LIMIT 5`,
        [restaurantId]
      );

      const categoryPerformance = await db.query(
        `SELECT mc.name AS category,
                COALESCE(SUM(oi.quantity), 0)::int AS items_sold,
                COALESCE(SUM(oi.line_total), 0)::float AS revenue
         FROM menu_categories mc
         LEFT JOIN menu_items mi ON mi.category_id = mc.id
         LEFT JOIN order_items oi ON oi.menu_item_id = mi.id
         LEFT JOIN orders o ON o.id = oi.order_id AND o.status NOT IN ('CANCELLED', 'REJECTED')
         WHERE mc.restaurant_id = $1
         GROUP BY mc.id, mc.name
         ORDER BY revenue DESC`,
        [restaurantId]
      );

      const peakHours = await db.query(
        `SELECT EXTRACT(HOUR FROM created_at)::int AS hour,
                COUNT(*)::int AS orders
         FROM orders
         WHERE restaurant_id = $1 AND status NOT IN ('CANCELLED', 'REJECTED')
         GROUP BY EXTRACT(HOUR FROM created_at)
         ORDER BY hour ASC`,
        [restaurantId]
      );

      const paymentBreakdown = await db.query(
        `SELECT payment_method, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::float AS total
         FROM payments
         WHERE restaurant_id = $1 AND payment_status IN ('RECORDED', 'VERIFIED')
         GROUP BY payment_method`,
        [restaurantId]
      );

      const occupancyStats = await db.queryOne<{
        avg_duration_seconds: string;
        total_sessions: string;
        active_sessions: string;
      }>(
        `SELECT
          COALESCE(AVG(duration_seconds) FILTER (WHERE status = 'ENDED'), 0)::text AS avg_duration_seconds,
          COUNT(*)::text AS total_sessions,
          COUNT(*) FILTER (WHERE status = 'ACTIVE')::text AS active_sessions
         FROM occupancy_sessions
         WHERE restaurant_id = $1`,
        [restaurantId]
      );

      const longestSessions = await db.query(
        `SELECT os.id, t.table_number, os.started_at, os.ended_at, os.status,
                COALESCE(os.duration_seconds, FLOOR(EXTRACT(EPOCH FROM (NOW() - os.started_at)))::int) AS duration_seconds
         FROM occupancy_sessions os
         JOIN restaurant_tables t ON t.id = os.table_id
         WHERE os.restaurant_id = $1
         ORDER BY duration_seconds DESC
         LIMIT 5`,
        [restaurantId]
      );

      const tableCountRes = await db.queryOne<{ total: string; occupied: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'OCCUPIED')::text AS occupied
         FROM restaurant_tables WHERE restaurant_id = $1 AND is_active = TRUE`,
        [restaurantId]
      );
      const totalTables = Math.max(1, Number(tableCountRes?.total ?? 1));
      const occupiedTables = Number(tableCountRes?.occupied ?? 0);

      const lowStock = await db.query(
        `SELECT id, name, unit, current_stock, reorder_level
         FROM inventory_items
         WHERE restaurant_id = $1 AND current_stock <= reorder_level
         ORDER BY current_stock ASC`,
        [restaurantId]
      );

      res.json({
        isDemoData: Boolean(restaurant?.is_demo),
        summary: {
          totalRevenue: Number(summary?.total_revenue ?? 0),
          totalOrders: Number(summary?.total_orders ?? 0),
          avgOrderValue: Number(summary?.avg_order_value ?? 0),
          todayRevenue: Number(summary?.today_revenue ?? 0),
          weeklyRevenue: Number(summary?.weekly_revenue ?? 0),
          monthlyRevenue: Number(summary?.monthly_revenue ?? 0),
        },
        dailyRevenue: dailyRevenue.rows,
        bestSelling: bestSelling.rows,
        leastSelling: leastSelling.rows,
        categoryPerformance: categoryPerformance.rows,
        peakHours: peakHours.rows,
        paymentBreakdown: paymentBreakdown.rows,
        occupancy: {
          avgDurationSeconds: Math.round(Number(occupancyStats?.avg_duration_seconds ?? 0)),
          totalSessions: Number(occupancyStats?.total_sessions ?? 0),
          activeSessions: Number(occupancyStats?.active_sessions ?? 0),
          turnoverPerTable: Math.round((Number(occupancyStats?.total_sessions ?? 0) / totalTables) * 100) / 100,
          currentOccupancyRatePercent: Math.round((occupiedTables / totalTables) * 100),
          longestSessions: longestSessions.rows,
        },
        lowStockAlerts: lowStock.rows,
      });
    })
  );

  // CSV Export of Orders & Revenue
  router.get(
    '/:restaurantId/analytics/export.csv',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'analytics:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const rows = await db.query<{
        order_number: string;
        order_type: string;
        status: string;
        customer_name: string | null;
        subtotal: string;
        discount_amount: string;
        tax_amount: string;
        service_charge_amount: string;
        grand_total: string;
        payment_method: string | null;
        payment_status: string;
        created_at: string;
      }>(
        `SELECT order_number, order_type, status, customer_name,
                subtotal::text, discount_amount::text, tax_amount::text,
                service_charge_amount::text, grand_total::text,
                payment_method, payment_status, created_at::text
         FROM orders
         WHERE restaurant_id = $1
         ORDER BY created_at DESC`,
        [restaurantId]
      );

      const header = [
        'Order Number',
        'Type',
        'Status',
        'Customer',
        'Subtotal (INR)',
        'Discount (INR)',
        'Tax (INR)',
        'Service Charge (INR)',
        'Grand Total (INR)',
        'Payment Method',
        'Payment Status',
        'Created At',
      ].join(',');

      const escapeCsv = (v: unknown) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };

      const lines = rows.rows.map((r) =>
        [
          r.order_number,
          r.order_type,
          r.status,
          r.customer_name ?? '',
          r.subtotal,
          r.discount_amount,
          r.tax_amount,
          r.service_charge_amount,
          r.grand_total,
          r.payment_method ?? '',
          r.payment_status,
          r.created_at,
        ]
          .map(escapeCsv)
          .join(',')
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pehchaan-orders-export.csv"');
      res.send([header, ...lines].join('\n'));
    })
  );

  return router;
}
