import { Router, type Request } from 'express';
import { createOrderSchema, serviceRequestSchema } from '@pehchaan/shared';
import { env } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { publicOrderRateLimiter } from '../middleware/rateLimit.js';
import { realtimeHub } from '../realtime/hub.js';
import { createOrderTransaction } from '../services/orderService.js';
import { resolveMobileQrBaseUrl } from '../utils/network.js';
import { generateQrDataUrl } from '../utils/qr.js';
import {
  signTableSessionToken,
  verifyTableSessionToken,
  type TableSessionClaims,
} from '../utils/tableSession.js';

function readTableSessionHeader(req: Request, restaurantId: string): TableSessionClaims | null {
  const raw = req.headers['x-table-session'];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const claims = verifyTableSessionToken(raw.trim());
  if (!claims || claims.restaurantId !== restaurantId) return null;
  return claims;
}

function formatTableLabel(rawNumber: string): string {
  const stripped = rawNumber.replace(/^T(\d+)$/i, '$1');
  return `Table ${stripped}`;
}

export function createPublicRouter(db: DbClient): Router {
  const router = Router();

  // Generate real scannable per-table QR codes for any restaurant (?slug=...)
  router.get(
    '/qr-codes',
    asyncHandler(async (req, res) => {
      const slug =
        typeof req.query.slug === 'string' && req.query.slug.trim()
          ? req.query.slug.trim()
          : 'the-urban-fork';
      const base = resolveMobileQrBaseUrl(req);

      const restaurant = await db.queryOne<{
        id: string;
        name: string;
        slug: string;
        logo_url: string | null;
        status: string;
      }>('SELECT id, name, slug, logo_url, status FROM restaurants WHERE slug = $1', [slug]);

      if (!restaurant || restaurant.status !== 'ACTIVE') {
        throw new AppError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant storefront is not available');
      }

      const tablesRes = await db.query<{
        id: string;
        table_number: string;
        floor_section: string;
        capacity: number;
        qr_token: string;
      }>(
        `SELECT id, table_number, floor_section, capacity, qr_token
         FROM restaurant_tables
         WHERE restaurant_id = $1 AND is_active = TRUE`,
        [restaurant.id]
      );

      const sortedTables = [...tablesRes.rows].sort((a, b) =>
        a.table_number.localeCompare(b.table_number, undefined, { numeric: true })
      );

      const cards = await Promise.all(
        sortedTables.map(async (t) => {
          const cleanLabel = t.table_number.replace(/^T(\d+)$/i, '$1');
          const relativeUrl = `/r/${encodeURIComponent(restaurant.slug)}?table=${encodeURIComponent(
            t.id
          )}&token=${encodeURIComponent(t.qr_token)}`;
          const url = `${base}${relativeUrl}`;
          return {
            tableId: t.id,
            tableNumber: t.table_number,
            label: `TABLE ${cleanLabel}`,
            floorSection: t.floor_section,
            capacity: t.capacity,
            relativeUrl,
            url,
            qrDataUrl: await generateQrDataUrl(url),
          };
        })
      );

      res.json({
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          slug: restaurant.slug,
          logo_url: restaurant.logo_url,
        },
        baseUrl: base,
        cards,
      });
    })
  );

  // List public demo / active restaurants for directory landing
  router.get(
    '/restaurants',
    asyncHandler(async (_req, res) => {
      const rows = await db.query(
        `SELECT id, name, slug, is_demo, branding_mode, logo_url, cover_image_url, city, state, customer_menu_theme
         FROM restaurants
         WHERE status = 'ACTIVE'
         ORDER BY is_demo DESC, name ASC`
      );
      res.json({ restaurants: rows.rows });
    })
  );

  // Resolve restaurant menu + strict QR-based automatic table detection & session locking
  router.get(
    '/restaurants/:slug',
    asyncHandler(async (req, res) => {
      const slug = String(req.params.slug);
      const tableParam = typeof req.query.table === 'string' ? req.query.table.trim() : undefined;
      const tokenParam = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;

      const restaurant = await db.queryOne<{
        id: string;
        name: string;
        slug: string;
        status: string;
        is_demo: boolean;
        branding_mode: string;
        logo_url: string | null;
        cover_image_url: string | null;
        favicon_url: string | null;
        brand_primary_color: string;
        brand_secondary_color: string;
        brand_font: string;
        customer_menu_theme: string;
        phone: string;
        email: string;
        address: string;
        city: string;
        state: string;
        opening_hours: Record<string, string>;
      }>('SELECT * FROM restaurants WHERE slug = $1', [slug]);

      if (!restaurant || restaurant.status !== 'ACTIVE') {
        throw new AppError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant storefront is not available');
      }

      const existingSession = readTableSessionHeader(req, restaurant.id);

      let resolvedTable: {
        id: string;
        table_number: string;
        display_label: string;
        floor_section: string;
        capacity: number;
        status: string;
      } | null = null;
      let issuedSessionToken: string | null = null;
      let sessionConflict: {
        lockedTableId: string;
        lockedTableNumber: string;
        attemptedTableNumber: string;
        message: string;
      } | null = null;

      if (tableParam) {
        const isUuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tableParam);

        let tableRow: {
          id: string;
          restaurant_id: string;
          table_number: string;
          floor_section: string;
          capacity: number;
          status: string;
          qr_token: string;
          qr_version: number;
          is_active: boolean;
        } | null = null;

        if (isUuid) {
          tableRow = await db.queryOne('SELECT * FROM restaurant_tables WHERE id = $1', [tableParam]);
          if (!tableRow || tableRow.restaurant_id !== restaurant.id || !tableRow.is_active) {
            throw new AppError(
              403,
              'CROSS_RESTAURANT_TABLE',
              'This table QR code does not belong to this restaurant'
            );
          }
          if (!tokenParam || tableRow.qr_token !== tokenParam) {
            throw new AppError(
              403,
              'QR_TOKEN_INVALID',
              'Invalid or regenerated QR code; please scan the physical QR card on your table'
            );
          }
        } else {
          // Support clean /menu?table=1 .. /menu?table=6 URLs
          const upper = tableParam.toUpperCase();
          const candidates = Array.from(new Set([upper, `T${upper}`]));
          tableRow = await db.queryOne(
            `SELECT * FROM restaurant_tables
             WHERE restaurant_id = $1 AND is_active = TRUE AND UPPER(table_number) = ANY($2::text[])`,
            [restaurant.id, candidates]
          );
          if (!tableRow) {
            throw new AppError(
              404,
              'TABLE_NOT_FOUND',
              `Table "${tableParam}" does not exist for this restaurant`
            );
          }
          if (tokenParam && tableRow.qr_token !== tokenParam) {
            throw new AppError(
              403,
              'QR_TOKEN_INVALID',
              'Invalid or regenerated QR code; please scan the physical QR card on your table'
            );
          }
        }

        // Strict Table Lock: once a customer has an active session on a table, reject switching via URL tampering
        if (existingSession && existingSession.tableId !== tableRow.id) {
          const lockedTable = await db.queryOne<{
            id: string;
            table_number: string;
            floor_section: string;
            capacity: number;
            status: string;
            qr_version: number;
            is_active: boolean;
          }>(
            'SELECT * FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
            [existingSession.tableId, restaurant.id]
          );

          if (lockedTable && lockedTable.qr_version === existingSession.qrVersion) {
            resolvedTable = {
              id: lockedTable.id,
              table_number: lockedTable.table_number,
              display_label: formatTableLabel(lockedTable.table_number),
              floor_section: lockedTable.floor_section,
              capacity: lockedTable.capacity,
              status: lockedTable.status,
            };
            issuedSessionToken = String(req.headers['x-table-session']);
            sessionConflict = {
              lockedTableId: lockedTable.id,
              lockedTableNumber: lockedTable.table_number,
              attemptedTableNumber: tableRow.table_number,
              message: `Your session is locked to ${formatTableLabel(lockedTable.table_number)}. Manual table changes are not allowed.`,
            };
          }
        }

        if (!sessionConflict) {
          resolvedTable = {
            id: tableRow.id,
            table_number: tableRow.table_number,
            display_label: formatTableLabel(tableRow.table_number),
            floor_section: tableRow.floor_section,
            capacity: tableRow.capacity,
            status: tableRow.status,
          };
          issuedSessionToken = signTableSessionToken({
            restaurantId: restaurant.id,
            slug: restaurant.slug,
            tableId: tableRow.id,
            tableNumber: tableRow.table_number,
            floorSection: tableRow.floor_section,
            qrVersion: tableRow.qr_version,
          });
        }
      } else if (existingSession) {
        // Restore locked table across page refreshes and navigation
        const lockedTable = await db.queryOne<{
          id: string;
          table_number: string;
          floor_section: string;
          capacity: number;
          status: string;
          qr_version: number;
          is_active: boolean;
        }>(
          'SELECT * FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
          [existingSession.tableId, restaurant.id]
        );

        if (lockedTable && lockedTable.qr_version === existingSession.qrVersion) {
          resolvedTable = {
            id: lockedTable.id,
            table_number: lockedTable.table_number,
            display_label: formatTableLabel(lockedTable.table_number),
            floor_section: lockedTable.floor_section,
            capacity: lockedTable.capacity,
            status: lockedTable.status,
          };
          issuedSessionToken = String(req.headers['x-table-session']);
        }
      }

      const settings = await db.queryOne(
        `SELECT currency, tax_enabled, tax_label, tax_rate_percent,
                service_charge_enabled, service_charge_percent, takeaway_enabled
         FROM restaurant_settings WHERE restaurant_id = $1`,
        [restaurant.id]
      );
      const platformSettings = await db.queryOne(
        'SELECT platform_name, powered_by_text, support_email, support_phone FROM platform_settings LIMIT 1'
      );

      const categories = await db.query(
        'SELECT * FROM menu_categories WHERE restaurant_id = $1 AND is_active = TRUE ORDER BY sort_order ASC, name ASC',
        [restaurant.id]
      );
      const items = await db.query(
        'SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC',
        [restaurant.id]
      );
      const variants = await db.query(
        'SELECT * FROM menu_variants WHERE restaurant_id = $1 AND is_available = TRUE ORDER BY sort_order ASC',
        [restaurant.id]
      );
      const addons = await db.query(
        'SELECT * FROM addons WHERE restaurant_id = $1 AND is_available = TRUE ORDER BY name ASC',
        [restaurant.id]
      );
      const offers = await db.query(
        'SELECT code, title, discount_type, discount_value, min_order_amount FROM offers WHERE restaurant_id = $1 AND is_active = TRUE',
        [restaurant.id]
      );

      let tableOrders: Array<Record<string, unknown>> = [];
      let tableRunningTotal = 0;

      if (resolvedTable) {
        const activeSession = await db.queryOne<{ id: string }>(
          "SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'",
          [resolvedTable.id, restaurant.id]
        );

        const ordRes = await db.query<{
          id: string;
          order_number: string;
          status: string;
          grand_total: string;
          payment_status: string;
          payment_method: string | null;
          created_at: string;
        }>(
          `SELECT id, order_number, status, grand_total::text, payment_status, payment_method, created_at
           FROM orders
           WHERE restaurant_id = $1
             AND table_id = $2
             AND status NOT IN ('CANCELLED', 'REJECTED')
             AND (
               ($3::uuid IS NOT NULL AND occupancy_session_id = $3::uuid)
               OR payment_status = 'PENDING'
             )
           ORDER BY created_at DESC`,
          [restaurant.id, resolvedTable.id, activeSession?.id ?? null]
        );

        const ordIds = ordRes.rows.map((o) => o.id);
        const ordItems =
          ordIds.length > 0
            ? (
                await db.query<{
                  order_id: string;
                  id: string;
                  item_name_snapshot: string;
                  variant_name_snapshot: string | null;
                  quantity: number;
                  line_total: string;
                }>(
                  'SELECT id, order_id, item_name_snapshot, variant_name_snapshot, quantity, line_total::text FROM order_items WHERE order_id = ANY($1::uuid[]) AND restaurant_id = $2 ORDER BY created_at ASC',
                  [ordIds, restaurant.id]
                )
              ).rows
            : [];

        tableOrders = ordRes.rows.map((o) => ({
          ...o,
          grand_total: Number(o.grand_total),
          items: ordItems.filter((i) => i.order_id === o.id),
        }));
        tableRunningTotal = ordRes.rows.reduce((sum, o) => sum + Number(o.grand_total), 0);
      }

      res.json({
        restaurant,
        settings,
        platformSettings,
        table: resolvedTable,
        tableSessionToken: issuedSessionToken,
        sessionConflict,
        tableOrders,
        tableRunningTotal,
        offers: offers.rows,
        categories: categories.rows,
        items: items.rows.map((item) => ({
          ...item,
          variants: variants.rows.filter((v) => v.menu_item_id === item.id),
          addons: addons.rows.filter((a) => a.menu_item_id === item.id),
        })),
      });
    })
  );

  // Customer submits an order — server strictly enforces locked table session as source of truth
  router.post(
    '/restaurants/:slug/orders',
    publicOrderRateLimiter,
    asyncHandler(async (req, res) => {
      const slug = String(req.params.slug);
      const restaurant = await db.queryOne<{ id: string; status: string }>(
        'SELECT id, status FROM restaurants WHERE slug = $1',
        [slug]
      );
      if (!restaurant || restaurant.status !== 'ACTIVE') {
        throw new AppError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');
      }

      const body = createOrderSchema.parse(req.body);
      const tableSession = readTableSessionHeader(req, restaurant.id);

      let authoritativeTableId = body.tableId;
      let effectiveQrToken = body.qrToken;

      if (body.orderType === 'DINE_IN') {
        if (tableSession) {
          if (body.tableId && body.tableId !== tableSession.tableId) {
            throw new AppError(
              409,
              'TABLE_SESSION_LOCKED',
              `Your session is locked to ${formatTableLabel(tableSession.tableNumber)}. Cannot place an order for another table.`
            );
          }
          const tableRow = await db.queryOne<{ id: string; qr_token: string; qr_version: number }>(
            'SELECT id, qr_token, qr_version FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
            [tableSession.tableId, restaurant.id]
          );
          if (!tableRow || tableRow.qr_version !== tableSession.qrVersion) {
            throw new AppError(403, 'QR_TOKEN_INVALID', 'Table QR has been regenerated; please re-scan');
          }
          authoritativeTableId = tableRow.id;
          effectiveQrToken = tableRow.qr_token;
        } else if (body.tableId && body.qrToken) {
          authoritativeTableId = body.tableId;
          effectiveQrToken = body.qrToken;
        } else {
          throw new AppError(
            403,
            'QR_REQUIRED',
            'Please scan your table QR code before placing a Dine-In order'
          );
        }
      }

      const outcome = await createOrderTransaction(db, {
        restaurantId: restaurant.id,
        orderType: body.orderType,
        tableId: authoritativeTableId,
        qrToken: effectiveQrToken,
        idempotencyKey: body.idempotencyKey,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        specialInstructions: body.specialInstructions,
        discountCode: body.discountCode,
        autoAccept: false,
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

  // Customer tracks their submitted order
  router.get(
    '/orders/:orderId',
    asyncHandler(async (req, res) => {
      const orderId = String(req.params.orderId);
      const order = await db.queryOne(
        `SELECT o.id, o.restaurant_id, o.order_number, o.order_type, o.status, o.customer_name,
                o.subtotal, o.discount_amount, o.tax_amount, o.service_charge_amount, o.grand_total,
                o.payment_status, o.payment_method, o.created_at, o.accepted_at, o.preparing_at,
                o.ready_at, o.served_at, o.completed_at,
                t.table_number, r.name AS restaurant_name, r.slug AS restaurant_slug
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         LEFT JOIN restaurant_tables t ON t.id = o.table_id
         WHERE o.id = $1`,
        [orderId]
      );
      if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

      const items = await db.query(
        'SELECT id, item_name_snapshot, variant_name_snapshot, unit_price_snapshot, quantity, addons_snapshot, line_total FROM order_items WHERE order_id = $1 ORDER BY created_at ASC',
        [orderId]
      );

      res.json({ order: { ...order, items: items.rows } });
    })
  );

  // Customer requests waiter assistance, water, or bill (strictly locked to scanned table session)
  router.post(
    '/restaurants/:slug/service-requests',
    publicOrderRateLimiter,
    asyncHandler(async (req, res) => {
      const slug = String(req.params.slug);
      const restaurant = await db.queryOne<{ id: string }>(
        "SELECT id FROM restaurants WHERE slug = $1 AND status = 'ACTIVE'",
        [slug]
      );
      if (!restaurant) throw new AppError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');

      const body = serviceRequestSchema.parse(req.body);
      const tableSession = readTableSessionHeader(req, restaurant.id);

      const targetTableId = tableSession ? tableSession.tableId : body.tableId;
      if (tableSession && body.tableId && body.tableId !== tableSession.tableId) {
        throw new AppError(
          409,
          'TABLE_SESSION_LOCKED',
          `Your session is locked to ${formatTableLabel(tableSession.tableNumber)}. Cannot send requests for another table.`
        );
      }

      const table = await db.queryOne<{
        id: string;
        restaurant_id: string;
        table_number: string;
        qr_token: string;
        qr_version: number;
      }>(
        'SELECT id, restaurant_id, table_number, qr_token, qr_version FROM restaurant_tables WHERE id = $1 AND is_active = TRUE',
        [targetTableId]
      );
      if (!table || table.restaurant_id !== restaurant.id) {
        throw new AppError(403, 'INVALID_TABLE', 'Table does not belong to this restaurant');
      }

      if (tableSession) {
        if (tableSession.qrVersion !== table.qr_version) {
          throw new AppError(403, 'QR_TOKEN_INVALID', 'Table QR has been regenerated');
        }
      } else if (!body.qrToken || table.qr_token !== body.qrToken) {
        throw new AppError(403, 'QR_REQUIRED', 'Please scan your table QR code first');
      }

      const created = await db.queryOne(
        `INSERT INTO service_requests (restaurant_id, table_id, request_type, message, status)
         VALUES ($1, $2, $3, $4, 'OPEN') RETURNING *`,
        [restaurant.id, table.id, body.requestType, body.message ?? null]
      );

      realtimeHub.publish({
        type: 'SERVICE_REQUEST_CREATED',
        restaurantId: restaurant.id,
        payload: { serviceRequest: { ...created, table_number: table.table_number } },
      });

      res.status(201).json({ serviceRequest: created });
    })
  );

  return router;
}
