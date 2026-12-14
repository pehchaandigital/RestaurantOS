import {
  calculateOrderTotals,
  VALID_ORDER_TRANSITIONS,
  type OrderStatus,
  type OrderType,
} from '@pehchaan/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { realtimeHub } from '../realtime/hub.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateOrderNumber } from '../utils/crypto.js';

export interface CreateOrderInput {
  restaurantId: string;
  orderType: OrderType;
  tableId?: string | null;
  qrToken?: string | null;
  idempotencyKey: string;
  customerName?: string | null;
  customerPhone?: string | null;
  specialInstructions?: string | null;
  discountCode?: string | null;
  manualDiscountAmount?: number;
  discountReason?: string | null;
  autoAccept?: boolean;
  actorProfileId?: string | null;
  actorEmail?: string | null;
  items: Array<{
    menuItemId: string;
    variantId?: string | null;
    addonIds: string[];
    quantity: number;
    specialInstructions?: string | null;
  }>;
}

export async function ensureTableOccupancyActive(
  tx: DbExecutor,
  params: {
    restaurantId: string;
    tableId: string;
    startedByProfileId?: string | null;
    actorEmail?: string | null;
    notes?: string;
  }
): Promise<{ sessionId: string; createdNew: boolean }> {
  const existing = await tx.queryOne<{ id: string }>(
    `SELECT id FROM occupancy_sessions
     WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'`,
    [params.tableId, params.restaurantId]
  );

  if (existing) {
    // Ensure table status reflects OCCUPIED, never reset started_at
    await tx.query(
      `UPDATE restaurant_tables SET status = 'OCCUPIED', updated_at = NOW()
       WHERE id = $1 AND restaurant_id = $2 AND status != 'OCCUPIED'`,
      [params.tableId, params.restaurantId]
    );
    return { sessionId: existing.id, createdNew: false };
  }

  const session = await tx.queryOne<{ id: string }>(
    `INSERT INTO occupancy_sessions (restaurant_id, table_id, started_at, status, started_by, notes)
     VALUES ($1, $2, NOW(), 'ACTIVE', $3, $4)
     RETURNING id`,
    [
      params.restaurantId,
      params.tableId,
      params.startedByProfileId ?? null,
      params.notes ?? 'Table occupied',
    ]
  );

  await tx.query(
    `UPDATE restaurant_tables SET status = 'OCCUPIED', updated_at = NOW()
     WHERE id = $1 AND restaurant_id = $2`,
    [params.tableId, params.restaurantId]
  );

  await writeAuditLog(tx, {
    restaurantId: params.restaurantId,
    actorProfileId: params.startedByProfileId ?? null,
    actorEmail: params.actorEmail ?? null,
    action: 'OCCUPANCY_STARTED',
    entityType: 'occupancy_session',
    entityId: session!.id,
    metadata: { tableId: params.tableId, notes: params.notes ?? null },
  });

  return { sessionId: session!.id, createdNew: true };
}

async function applyRecipeConsumptionForOrder(
  tx: DbExecutor,
  restaurantId: string,
  orderId: string,
  mode: 'DEDUCT' | 'RESTORE',
  actorProfileId?: string | null
): Promise<void> {
  const orderItems = await tx.query<{ menu_item_id: string | null; quantity: number }>(
    'SELECT menu_item_id, quantity FROM order_items WHERE order_id = $1 AND restaurant_id = $2',
    [orderId, restaurantId]
  );

  for (const oi of orderItems.rows) {
    if (!oi.menu_item_id) continue;
    const ingredients = await tx.query<{
      inventory_item_id: string;
      quantity_required: string;
    }>(
      `SELECT ri.inventory_item_id, ri.quantity_required::text
       FROM recipes r
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       WHERE r.menu_item_id = $1 AND r.restaurant_id = $2`,
      [oi.menu_item_id, restaurantId]
    );

    for (const ing of ingredients.rows) {
      const qtyChange = Number(ing.quantity_required) * oi.quantity;
      const inv = await tx.queryOne<{ current_stock: string; cost_per_unit: string }>(
        'SELECT current_stock::text, cost_per_unit::text FROM inventory_items WHERE id = $1 AND restaurant_id = $2',
        [ing.inventory_item_id, restaurantId]
      );
      if (!inv) continue;

      const currentStock = Number(inv.current_stock);
      const delta = mode === 'DEDUCT' ? -Math.min(currentStock, qtyChange) : qtyChange;
      if (delta === 0) continue;
      const balanceAfter = Math.max(0, currentStock + delta);

      await tx.query(
        'UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2',
        [balanceAfter, ing.inventory_item_id]
      );

      await tx.query(
        `INSERT INTO stock_movements (
          restaurant_id, inventory_item_id, movement_type, quantity_delta, balance_after,
          unit_cost, reference_order_id, notes, created_by_profile_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          restaurantId,
          ing.inventory_item_id,
          mode === 'DEDUCT' ? 'CONSUMPTION' : 'RETURN',
          delta,
          balanceAfter,
          Number(inv.cost_per_unit),
          orderId,
          mode === 'DEDUCT' ? 'Recipe consumption on order accept' : 'Stock restored on order cancellation',
          actorProfileId ?? null,
        ]
      );
    }
  }
}

export async function createOrderTransaction(db: DbClient, input: CreateOrderInput) {
  const result = await db.transaction(async (tx) => {
    // 1. Idempotency check (duplicate submission protection)
    const duplicate = await tx.queryOne<{ id: string }>(
      `SELECT id FROM orders WHERE restaurant_id = $1 AND idempotency_key = $2`,
      [input.restaurantId, input.idempotencyKey]
    );
    if (duplicate) {
      const fullDup = await getOrderWithItems(tx, input.restaurantId, duplicate.id);
      return { order: fullDup, deduplicated: true, occupancyChanged: false };
    }

    // 2. Load restaurant & settings
    const restaurant = await tx.queryOne<{ id: string; status: string }>(
      'SELECT id, status FROM restaurants WHERE id = $1',
      [input.restaurantId]
    );
    if (!restaurant || restaurant.status !== 'ACTIVE') {
      throw new AppError(403, 'RESTAURANT_UNAVAILABLE', 'Restaurant is currently not accepting orders');
    }

    const settings = await tx.queryOne<{
      tax_enabled: boolean;
      tax_rate_percent: string;
      service_charge_enabled: boolean;
      service_charge_percent: string;
      takeaway_enabled: boolean;
      auto_deduct_inventory_on_accept: boolean;
    }>('SELECT * FROM restaurant_settings WHERE restaurant_id = $1', [input.restaurantId]);

    if (input.orderType === 'TAKEAWAY') {
      if (settings && !settings.takeaway_enabled) {
        throw new AppError(400, 'TAKEAWAY_DISABLED', 'Takeaway ordering is disabled for this restaurant');
      }
      if (!input.customerName?.trim() || !input.customerPhone?.trim()) {
        throw new AppError(
          400,
          'CUSTOMER_DETAILS_REQUIRED',
          'Customer name and contact phone are required for takeaway orders'
        );
      }
    }

    // 3. Validate Table Ownership (prevent cross-restaurant table access)
    let activeSessionId: string | null = null;
    if (input.orderType === 'DINE_IN') {
      if (!input.tableId) {
        throw new AppError(400, 'TABLE_REQUIRED', 'Table selection is required for dine-in orders');
      }
      const table = await tx.queryOne<{
        id: string;
        restaurant_id: string;
        qr_token: string;
        is_active: boolean;
      }>('SELECT id, restaurant_id, qr_token, is_active FROM restaurant_tables WHERE id = $1', [
        input.tableId,
      ]);

      if (!table || table.restaurant_id !== input.restaurantId || !table.is_active) {
        throw new AppError(403, 'INVALID_TABLE', 'Table does not belong to this restaurant');
      }
      if (input.qrToken && table.qr_token !== input.qrToken) {
        throw new AppError(403, 'QR_EXPIRED', 'QR code has been regenerated; please re-scan table QR');
      }

      const existingSession = await tx.queryOne<{ id: string }>(
        `SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'`,
        [table.id, input.restaurantId]
      );
      activeSessionId = existingSession?.id ?? null;
    }

    // 4. Resolve authoritative prices from database
    const resolvedLines: Array<{
      menuItemId: string;
      itemNameSnapshot: string;
      variantId: string | null;
      variantNameSnapshot: string | null;
      unitPriceSnapshot: number;
      quantity: number;
      addonsSnapshot: Array<{ id: string; name: string; price: number }>;
      addonsTotal: number;
      specialInstructions: string | null;
      lineTotal: number;
    }> = [];

    for (const reqItem of input.items) {
      const menuItem = await tx.queryOne<{
        id: string;
        restaurant_id: string;
        name: string;
        base_price: string;
        is_available: boolean;
      }>(
        'SELECT id, restaurant_id, name, base_price::text, is_available FROM menu_items WHERE id = $1 AND restaurant_id = $2',
        [reqItem.menuItemId, input.restaurantId]
      );
      if (!menuItem) {
        throw new AppError(400, 'INVALID_MENU_ITEM', 'Menu item not found for this restaurant');
      }
      if (!menuItem.is_available) {
        throw new AppError(400, 'ITEM_UNAVAILABLE', `${menuItem.name} is currently out of stock`);
      }

      let unitPrice = Number(menuItem.base_price);
      let variantName: string | null = null;
      let variantId: string | null = null;

      if (reqItem.variantId) {
        const variant = await tx.queryOne<{
          id: string;
          name: string;
          price_delta: string;
          is_available: boolean;
        }>(
          'SELECT id, name, price_delta::text, is_available FROM menu_variants WHERE id = $1 AND menu_item_id = $2 AND restaurant_id = $3',
          [reqItem.variantId, menuItem.id, input.restaurantId]
        );
        if (!variant || !variant.is_available) {
          throw new AppError(400, 'INVALID_VARIANT', `Selected variant unavailable for ${menuItem.name}`);
        }
        variantId = variant.id;
        variantName = variant.name;
        unitPrice = Math.max(0, unitPrice + Number(variant.price_delta));
      }

      const addonsSnapshot: Array<{ id: string; name: string; price: number }> = [];
      let addonsTotalPerUnit = 0;

      if (reqItem.addonIds.length > 0) {
        for (const addonId of reqItem.addonIds) {
          const addon = await tx.queryOne<{
            id: string;
            name: string;
            price: string;
            is_available: boolean;
          }>(
            'SELECT id, name, price::text, is_available FROM addons WHERE id = $1 AND menu_item_id = $2 AND restaurant_id = $3',
            [addonId, menuItem.id, input.restaurantId]
          );
          if (!addon || !addon.is_available) {
            throw new AppError(400, 'INVALID_ADDON', `Selected addon unavailable for ${menuItem.name}`);
          }
          const addonPrice = Number(addon.price);
          addonsSnapshot.push({ id: addon.id, name: addon.name, price: addonPrice });
          addonsTotalPerUnit += addonPrice;
        }
      }

      const lineTotal = Math.round((unitPrice + addonsTotalPerUnit) * reqItem.quantity * 100) / 100;
      resolvedLines.push({
        menuItemId: menuItem.id,
        itemNameSnapshot: menuItem.name,
        variantId,
        variantNameSnapshot: variantName,
        unitPriceSnapshot: unitPrice,
        quantity: reqItem.quantity,
        addonsSnapshot,
        addonsTotal: addonsTotalPerUnit,
        specialInstructions: reqItem.specialInstructions ?? null,
        lineTotal,
      });
    }

    // 5. Calculate discounts & server-side totals
    const preliminarySubtotal = resolvedLines.reduce((sum, l) => sum + l.lineTotal, 0);
    let discountAmount = Math.max(0, input.manualDiscountAmount ?? 0);
    let discountReason = input.discountReason ?? null;

    if (input.discountCode) {
      const offer = await tx.queryOne<{
        code: string;
        title: string;
        discount_type: 'PERCENT' | 'FLAT';
        discount_value: string;
        min_order_amount: string;
        is_active: boolean;
      }>(
        'SELECT code, title, discount_type, discount_value::text, min_order_amount::text, is_active FROM offers WHERE restaurant_id = $1 AND UPPER(code) = UPPER($2)',
        [input.restaurantId, input.discountCode]
      );
      if (!offer || !offer.is_active) {
        throw new AppError(400, 'INVALID_OFFER', 'Promo code is invalid or inactive');
      }
      if (preliminarySubtotal < Number(offer.min_order_amount)) {
        throw new AppError(
          400,
          'OFFER_MIN_NOT_MET',
          `Minimum order of Rs. ${offer.min_order_amount} required for ${offer.code}`
        );
      }
      discountAmount =
        offer.discount_type === 'PERCENT'
          ? (preliminarySubtotal * Number(offer.discount_value)) / 100
          : Number(offer.discount_value);
      discountReason = `Offer: ${offer.code}`;
    }

    const totals = calculateOrderTotals({
      lines: resolvedLines.map((l) => ({
        unitPrice: l.unitPriceSnapshot,
        quantity: l.quantity,
        addonsTotalPerUnit: l.addonsTotal,
      })),
      discountAmount,
      taxEnabled: settings?.tax_enabled ?? true,
      taxRatePercent: Number(settings?.tax_rate_percent ?? 5),
      serviceChargeEnabled:
        input.orderType === 'DINE_IN' && Boolean(settings?.service_charge_enabled),
      serviceChargePercent: Number(settings?.service_charge_percent ?? 0),
    });

    // 6. Upsert customer if phone supplied
    let customerId: string | null = null;
    if (input.customerPhone?.trim()) {
      const cleanPhone = input.customerPhone.trim();
      const cleanName = input.customerName?.trim() || 'Guest';
      const existingCust = await tx.queryOne<{ id: string; total_orders: number }>(
        'SELECT id, total_orders FROM customers WHERE restaurant_id = $1 AND phone = $2',
        [input.restaurantId, cleanPhone]
      );
      if (existingCust) {
        customerId = existingCust.id;
        await tx.query(
          `UPDATE customers
           SET full_name = COALESCE(NULLIF($1, ''), full_name),
               total_orders = total_orders + 1,
               total_spent = total_spent + $2,
               last_visit_at = NOW(),
               is_repeat = TRUE,
               updated_at = NOW()
           WHERE id = $3`,
          [cleanName, totals.grandTotal, existingCust.id]
        );
      } else {
        const newCust = await tx.queryOne<{ id: string }>(
          `INSERT INTO customers (restaurant_id, full_name, phone, total_orders, total_spent, last_visit_at, is_repeat)
           VALUES ($1, $2, $3, 1, $4, NOW(), FALSE) RETURNING id`,
          [input.restaurantId, cleanName, cleanPhone, totals.grandTotal]
        );
        customerId = newCust?.id ?? null;
      }
    }

    // 7. If staff/POS auto-accepts a dine-in order, start/attach occupancy session
    let occupancyChanged = false;
    const initialStatus: OrderStatus = input.autoAccept ? 'ACCEPTED' : 'NEW';
    if (input.autoAccept && input.orderType === 'DINE_IN' && input.tableId) {
      const occ = await ensureTableOccupancyActive(tx, {
        restaurantId: input.restaurantId,
        tableId: input.tableId,
        startedByProfileId: input.actorProfileId,
        actorEmail: input.actorEmail,
        notes: 'POS / Waiter dine-in order',
      });
      activeSessionId = occ.sessionId;
      occupancyChanged = occ.createdNew;
    }

    const orderNumber = generateOrderNumber();
    const orderRow = await tx.queryOne<{ id: string }>(
      `INSERT INTO orders (
        restaurant_id, table_id, occupancy_session_id, customer_id, order_number, idempotency_key,
        order_type, status, customer_name, customer_phone, special_instructions,
        subtotal, discount_amount, discount_reason, tax_amount, service_charge_amount, grand_total,
        accepted_at, created_by_profile_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16, $17,
        $18, $19
      ) RETURNING id`,
      [
        input.restaurantId,
        input.tableId ?? null,
        activeSessionId,
        customerId,
        orderNumber,
        input.idempotencyKey,
        input.orderType,
        initialStatus,
        input.customerName?.trim() || (input.orderType === 'DINE_IN' ? 'Table Guest' : 'Walk-in'),
        input.customerPhone?.trim() || null,
        input.specialInstructions?.trim() || null,
        totals.subtotal,
        totals.discountAmount,
        discountReason,
        totals.taxAmount,
        totals.serviceChargeAmount,
        totals.grandTotal,
        input.autoAccept ? new Date().toISOString() : null,
        input.actorProfileId ?? null,
      ]
    );

    const orderId = orderRow!.id;
    for (const line of resolvedLines) {
      await tx.query(
        `INSERT INTO order_items (
          restaurant_id, order_id, menu_item_id, item_name_snapshot, variant_id, variant_name_snapshot,
          unit_price_snapshot, quantity, addons_snapshot, addons_total, special_instructions, line_total
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12)`,
        [
          input.restaurantId,
          orderId,
          line.menuItemId,
          line.itemNameSnapshot,
          line.variantId,
          line.variantNameSnapshot,
          line.unitPriceSnapshot,
          line.quantity,
          JSON.stringify(line.addonsSnapshot),
          line.addonsTotal,
          line.specialInstructions,
          line.lineTotal,
        ]
      );
    }

    await tx.query(
      `INSERT INTO order_status_history (restaurant_id, order_id, from_status, to_status, changed_by_profile_id, reason)
       VALUES ($1, $2, NULL, $3, $4, $5)`,
      [
        input.restaurantId,
        orderId,
        initialStatus,
        input.actorProfileId ?? null,
        input.autoAccept ? 'Created by staff (auto-accepted)' : 'Submitted via menu',
      ]
    );

    if (input.autoAccept && settings?.auto_deduct_inventory_on_accept) {
      await applyRecipeConsumptionForOrder(tx, input.restaurantId, orderId, 'DEDUCT', input.actorProfileId);
    }

    const fullOrder = await getOrderWithItems(tx, input.restaurantId, orderId);
    return { order: fullOrder, deduplicated: false, occupancyChanged };
  });

  if (!result.deduplicated && result.order) {
    realtimeHub.publish({
      type: 'ORDER_CREATED',
      restaurantId: input.restaurantId,
      orderId: (result.order as { id: string }).id,
      tableId: input.tableId ?? null,
      payload: { order: result.order },
    });
    if (result.occupancyChanged) {
      realtimeHub.publish({
        type: 'OCCUPANCY_UPDATED',
        restaurantId: input.restaurantId,
        tableId: input.tableId ?? null,
        payload: { tableId: input.tableId },
      });
    }
  }

  return result;
}

export async function transitionOrderStatusTransaction(
  db: DbClient,
  params: {
    restaurantId: string;
    orderId: string;
    nextStatus: OrderStatus;
    reason?: string | null;
    priority?: boolean;
    actorProfileId?: string | null;
    actorEmail?: string | null;
  }
) {
  const outcome = await db.transaction(async (tx) => {
    const order = await tx.queryOne<{
      id: string;
      status: OrderStatus;
      order_type: OrderType;
      table_id: string | null;
      occupancy_session_id: string | null;
    }>(
      'SELECT id, status, order_type, table_id, occupancy_session_id FROM orders WHERE id = $1 AND restaurant_id = $2',
      [params.orderId, params.restaurantId]
    );

    if (!order) {
      throw new AppError(404, 'NOT_FOUND', 'Order not found');
    }

    const allowed = VALID_ORDER_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(params.nextStatus)) {
      throw new AppError(
        400,
        'INVALID_TRANSITION',
        `Cannot transition order from ${order.status} to ${params.nextStatus}`
      );
    }

    let occupancySessionId = order.occupancy_session_id;
    let occupancyStarted = false;

    // Core Business Rule (Section 6):
    // When first valid dine-in order is ACCEPTED, start occupancy session & mark table OCCUPIED.
    // Additional orders do NOT reset an existing timer.
    if (params.nextStatus === 'ACCEPTED' && order.order_type === 'DINE_IN' && order.table_id) {
      const occ = await ensureTableOccupancyActive(tx, {
        restaurantId: params.restaurantId,
        tableId: order.table_id,
        startedByProfileId: params.actorProfileId,
        actorEmail: params.actorEmail,
        notes: 'Started automatically on first accepted dine-in order',
      });
      occupancySessionId = occ.sessionId;
      occupancyStarted = occ.createdNew;
    }

    const settings = await tx.queryOne<{ auto_deduct_inventory_on_accept: boolean }>(
      'SELECT auto_deduct_inventory_on_accept FROM restaurant_settings WHERE restaurant_id = $1',
      [params.restaurantId]
    );

    if (params.nextStatus === 'ACCEPTED' && settings?.auto_deduct_inventory_on_accept) {
      await applyRecipeConsumptionForOrder(
        tx,
        params.restaurantId,
        order.id,
        'DEDUCT',
        params.actorProfileId
      );
    }

    // Restore stock if order was already accepted/preparing and gets cancelled
    if (
      params.nextStatus === 'CANCELLED' &&
      ['ACCEPTED', 'PREPARING', 'READY'].includes(order.status) &&
      settings?.auto_deduct_inventory_on_accept
    ) {
      await applyRecipeConsumptionForOrder(
        tx,
        params.restaurantId,
        order.id,
        'RESTORE',
        params.actorProfileId
      );
    }

    const timestampColumn: Partial<Record<OrderStatus, string>> = {
      ACCEPTED: 'accepted_at',
      PREPARING: 'preparing_at',
      READY: 'ready_at',
      SERVED: 'served_at',
      COMPLETED: 'completed_at',
      CANCELLED: 'cancelled_at',
      REJECTED: 'rejected_at',
    };

    const tsCol = timestampColumn[params.nextStatus];
    const extraTs = tsCol ? `, ${tsCol} = NOW()` : '';
    const priorityUpdate = params.priority !== undefined ? ', priority = $5' : '';
    const sqlParams: unknown[] = [params.nextStatus, occupancySessionId, order.id, params.restaurantId];
    if (params.priority !== undefined) sqlParams.push(params.priority);

    await tx.query(
      `UPDATE orders
       SET status = $1, occupancy_session_id = $2${extraTs}${priorityUpdate}, updated_at = NOW()
       WHERE id = $3 AND restaurant_id = $4`,
      sqlParams
    );

    await tx.query(
      `INSERT INTO order_status_history (restaurant_id, order_id, from_status, to_status, changed_by_profile_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        params.restaurantId,
        order.id,
        order.status,
        params.nextStatus,
        params.actorProfileId ?? null,
        params.reason ?? null,
      ]
    );

    const updatedOrder = await getOrderWithItems(tx, params.restaurantId, order.id);
    return { updatedOrder, occupancyStarted, tableId: order.table_id };
  });

  realtimeHub.publish({
    type: 'ORDER_UPDATED',
    restaurantId: params.restaurantId,
    orderId: params.orderId,
    tableId: outcome.tableId,
    payload: { order: outcome.updatedOrder },
  });

  if (outcome.occupancyStarted && outcome.tableId) {
    realtimeHub.publish({
      type: 'OCCUPANCY_UPDATED',
      restaurantId: params.restaurantId,
      payload: { tableId: outcome.tableId },
    });
    realtimeHub.publish({
      type: 'TABLE_UPDATED',
      restaurantId: params.restaurantId,
      payload: { tableId: outcome.tableId },
    });
  }

  return outcome.updatedOrder;
}

export async function getOrderWithItems(db: DbExecutor, restaurantId: string, orderId: string) {
  const order = await db.queryOne<Record<string, unknown> & { id: string }>(
    `SELECT o.*, t.table_number, t.floor_section, os.started_at AS occupancy_started_at
     FROM orders o
     LEFT JOIN restaurant_tables t ON t.id = o.table_id
     LEFT JOIN occupancy_sessions os ON os.id = o.occupancy_session_id
     WHERE o.id = $1 AND o.restaurant_id = $2`,
    [orderId, restaurantId]
  );
  if (!order) return null;

  const items = await db.query(
    'SELECT * FROM order_items WHERE order_id = $1 AND restaurant_id = $2 ORDER BY created_at ASC',
    [orderId, restaurantId]
  );
  const history = await db.query(
    'SELECT * FROM order_status_history WHERE order_id = $1 AND restaurant_id = $2 ORDER BY created_at ASC',
    [orderId, restaurantId]
  );
  const payments = await db.query(
    'SELECT * FROM payments WHERE order_id = $1 AND restaurant_id = $2 ORDER BY created_at DESC',
    [orderId, restaurantId]
  );

  return {
    ...order,
    items: items.rows,
    statusHistory: history.rows,
    payments: payments.rows,
  };
}
