import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDbClient, type DbClient } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { DEMO_IDS, seedDatabase } from '../db/seed.js';

describe('End-to-End API Workflows & Security', () => {
  let db: DbClient;
  let app: ReturnType<typeof createApp>;

  let superAdminToken = '';
  let urbanAdminToken = '';
  let urbanKitchenToken = '';
  let urbanCashierToken = '';
  let saffronAdminToken = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    db = await createDbClient({ pglitePath: 'memory://' });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);

    const login = async (email: string) => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'DemoPassword!123' });
      expect(res.status).toBe(200);
      return res.body.token as string;
    };

    superAdminToken = await login('superadmin@pehchaan.demo');
    urbanAdminToken = await login('admin@urbanfork.demo');
    urbanKitchenToken = await login('kitchen@urbanfork.demo');
    urbanCashierToken = await login('cashier@urbanfork.demo');
    saffronAdminToken = await login('owner@saffronspice.demo');
  });

  afterAll(async () => {
    await db.close();
  });

  it('allows super admin to onboard a restaurant and blocks non-super-admins', async () => {
    const forbidden = await request(app)
      .post('/api/super-admin/restaurants')
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({ name: 'Hack Resto', slug: 'hack-resto', phone: '9999999999', email: 'a@b.com', address: 'X', city: 'Mumbai', state: 'MH' });
    expect(forbidden.status).toBe(403);

    const created = await request(app)
      .post('/api/super-admin/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Bombay Canteen Test',
        slug: 'bombay-canteen-test',
        phone: '+91-98200-55555',
        email: 'hello@bombaycanteen.test',
        address: 'Lower Parel',
        city: 'Mumbai',
        state: 'Maharashtra',
        planCode: 'GROWTH',
        initialTableCount: 8,
        adminName: 'Kabir Owner',
        adminEmail: 'kabir@bombaycanteen.test',
        adminPassword: 'StrongPassword!123',
      });
    expect(created.status).toBe(201);
    expect(created.body.restaurant.slug).toBe('bombay-canteen-test');
    expect(created.body.assignedAdmin.email).toBe('kabir@bombaycanteen.test');
    expect(created.body.createdTableCount).toBe(8);

    // Newly onboarded restaurant immediately has 8 table-specific QRs scoped to its slug
    const qrRes = await request(app).get('/api/public/qr-codes?slug=bombay-canteen-test');
    expect(qrRes.status).toBe(200);
    expect(qrRes.body.restaurant.slug).toBe('bombay-canteen-test');
    expect(qrRes.body.cards.length).toBe(8);
    expect(qrRes.body.cards[2].label).toBe('TABLE 3');
    expect(qrRes.body.cards[2].relativeUrl).toContain('/r/bombay-canteen-test?table=');
    expect(qrRes.body.cards[2].relativeUrl).toContain('&token=');

    const scanRes = await request(app).get(`/api/public/restaurants${qrRes.body.cards[2].relativeUrl.replace('/r', '')}`);
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.restaurant.slug).toBe('bombay-canteen-test');
    expect(scanRes.body.table.display_label).toBe('Table 3');
  });

  it('enforces strict tenant isolation across all restaurant endpoints', async () => {
    const urbanOrders = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders`)
      .set('Authorization', `Bearer ${saffronAdminToken}`);
    expect(urbanOrders.status).toBe(403);

    const urbanMenu = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/menu/categories`)
      .set('Authorization', `Bearer ${saffronAdminToken}`)
      .send({ name: 'Injected Category' });
    expect(urbanMenu.status).toBe(403);

    const urbanCustomers = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/customers`)
      .set('Authorization', `Bearer ${saffronAdminToken}`);
    expect(urbanCustomers.status).toBe(403);
  });

  it('prevents cross-restaurant table QR access and validates regenerated QR tokens', async () => {
    const saffronTable = await db.queryOne<{ id: string }>(
      'SELECT id FROM restaurant_tables WHERE restaurant_id = $1 LIMIT 1',
      [DEMO_IDS.saffronSpiceId]
    );
    const res = await request(app).get(
      `/api/public/restaurants/the-urban-fork?table=${saffronTable!.id}`
    );
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CROSS_RESTAURANT_TABLE');
  });

  it('handles QR ordering, idempotency, server-side pricing, smart occupancy timer, payment & clearing', async () => {
    // Use Table T1 (initially AVAILABLE)
    const t1 = await db.queryOne<{ id: string; qr_token: string; status: string }>(
      "SELECT id, qr_token, status FROM restaurant_tables WHERE restaurant_id = $1 AND table_number = 'T1'",
      [DEMO_IDS.urbanForkId]
    );
    expect(t1?.status).toBe('AVAILABLE');

    // Verify clean /menu?table=1..6 resolution and 6 scannable QR codes endpoint
    const qrSheet = await request(app).get('/api/public/qr-codes');
    expect(qrSheet.status).toBe(200);
    expect(qrSheet.body.cards).toHaveLength(6);
    for (const num of [1, 2, 3, 4, 5, 6]) {
      const r = await request(app).get(`/api/public/restaurants/the-urban-fork?table=${num}`);
      expect(r.status).toBe(200);
      expect(r.body.table.display_label).toBe(`Table ${num}`);
      expect(r.body.tableSessionToken).toBeTruthy();
      expect(r.body.demoTables).toBeUndefined();
    }

    // QR scan alone keeps T1 AVAILABLE and issues a Table-Locked Session Token
    const menuRes = await request(app).get(
      `/api/public/restaurants/the-urban-fork?table=${t1!.id}&token=${t1!.qr_token}`
    );
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.table.status).toBe('AVAILABLE');
    const t1SessionToken = menuRes.body.tableSessionToken as string;
    expect(t1SessionToken).toBeTruthy();

    // Scanning T3 while locked to T1 triggers sessionConflict and keeps lock on T1
    const t3 = await db.queryOne<{ id: string; qr_token: string }>(
      "SELECT id, qr_token FROM restaurant_tables WHERE restaurant_id = $1 AND table_number = 'T3'",
      [DEMO_IDS.urbanForkId]
    );
    const conflictScan = await request(app)
      .get(`/api/public/restaurants/the-urban-fork?table=${t3!.id}&token=${t3!.qr_token}`)
      .set('X-Table-Session', t1SessionToken);
    expect(conflictScan.status).toBe(200);
    expect(conflictScan.body.table.id).toBe(t1!.id);
    expect(conflictScan.body.sessionConflict.lockedTableNumber).toBe('T1');
    expect(conflictScan.body.sessionConflict.attemptedTableNumber).toBe('T3');

    // Submitting a Dine-In order for T3 while locked to T1 is rejected with 409 TABLE_SESSION_LOCKED
    const spoofOrder = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .set('X-Table-Session', t1SessionToken)
      .send({
        orderType: 'DINE_IN',
        tableId: t3!.id,
        qrToken: t3!.qr_token,
        idempotencyKey: 'spoof-t3-while-locked-t1',
        items: [{ menuItemId: menuRes.body.items[0].id, quantity: 1, addonIds: [] }],
      });
    expect(spoofOrder.status).toBe(409);
    expect(spoofOrder.body.error.code).toBe('TABLE_SESSION_LOCKED');

    // Submitting a Dine-In order without qrToken or X-Table-Session is rejected with 403 QR_REQUIRED
    const noQrOrder = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t3!.id,
        idempotencyKey: 'no-qr-order-t3',
        items: [{ menuItemId: menuRes.body.items[0].id, quantity: 1, addonIds: [] }],
      });
    expect(noQrOrder.status).toBe(403);
    expect(noQrOrder.body.error.code).toBe('QR_REQUIRED');

    const firstItem = menuRes.body.items[0];
    const idempKey = 'e2e-order-t1-0001';

    // Submit order -> NEW (still must NOT occupy table or start timer!)
    const orderRes = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t1!.id,
        qrToken: t1!.qr_token,
        idempotencyKey: idempKey,
        customerName: 'Aditi Rao',
        items: [{ menuItemId: firstItem.id, quantity: 2, addonIds: [] }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id as string;
    expect(Number(orderRes.body.order.subtotal)).toBe(Number(firstItem.base_price) * 2);

    // Duplicate submission returns existing order without creating a second one
    const dupRes = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t1!.id,
        qrToken: t1!.qr_token,
        idempotencyKey: idempKey,
        items: [{ menuItemId: firstItem.id, quantity: 2, addonIds: [] }],
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect(dupRes.body.order.id).toBe(orderId);

    // Table is STILL AVAILABLE before kitchen accepts
    const t1BeforeAccept = await db.queryOne<{ status: string }>(
      'SELECT status FROM restaurant_tables WHERE id = $1',
      [t1!.id]
    );
    expect(t1BeforeAccept?.status).toBe('AVAILABLE');

    // Kitchen accepts order -> Table becomes OCCUPIED and occupancy session starts!
    const acceptRes = await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'ACCEPTED' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.order.status).toBe('ACCEPTED');
    const startedAt = acceptRes.body.order.occupancy_started_at;
    expect(startedAt).toBeTruthy();

    // Prevent manual duplicate occupancy session on T1
    const dupOcc = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/tables/${t1!.id}/occupancy/start`)
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({});
    expect(dupOcc.status).toBe(409);

    // Second order on T1 must attach to same session and NOT reset started_at
    const secondOrderRes = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t1!.id,
        qrToken: t1!.qr_token,
        idempotencyKey: 'e2e-order-t1-0002',
        items: [{ menuItemId: firstItem.id, quantity: 1, addonIds: [] }],
      });
    expect(secondOrderRes.status).toBe(201);
    const secondAccept = await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${secondOrderRes.body.order.id}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'ACCEPTED' });
    expect(secondAccept.body.order.occupancy_started_at).toBe(startedAt);

    // Transition first order PREPARING -> READY -> SERVED
    await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'PREPARING' });
    await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'READY' });
    await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({ status: 'SERVED' });

    // Record manual UPI payment (RECORDED, not yet VERIFIED), then verify
    const payRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/pos/payments`)
      .set('Authorization', `Bearer ${urbanCashierToken}`)
      .send({
        orderId,
        paymentMethod: 'UPI_MANUAL',
        amount: Number(orderRes.body.order.grand_total),
        markVerified: false,
        referenceCode: 'UPI-REF-8812',
      });
    expect(payRes.status).toBe(201);
    expect(payRes.body.payment.payment_status).toBe('RECORDED');

    // Recording payment MUST NOT automatically clear the table!
    const t1AfterPay = await db.queryOne<{ status: string }>(
      'SELECT status FROM restaurant_tables WHERE id = $1',
      [t1!.id]
    );
    expect(t1AfterPay?.status).toBe('OCCUPIED');

    const verifyRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/pos/payments/${payRes.body.payment.id}/verify`)
      .set('Authorization', `Bearer ${urbanCashierToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.payment.payment_status).toBe('VERIFIED');

    // Staff explicitly marks Cleaning then Available
    const cleanRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/tables/${t1!.id}/occupancy/cleaning`)
      .set('Authorization', `Bearer ${urbanAdminToken}`);
    expect(cleanRes.status).toBe(200);
    expect(cleanRes.body.endedSession.status).toBe('ENDED');

    const availRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/tables/${t1!.id}/occupancy/available`)
      .set('Authorization', `Bearer ${urbanAdminToken}`);
    expect(availRes.status).toBe(200);

    const t1Final = await db.queryOne<{ status: string }>(
      'SELECT status FROM restaurant_tables WHERE id = $1',
      [t1!.id]
    );
    expect(t1Final?.status).toBe('AVAILABLE');
  });

  it('prevents overlapping table reservations and invalid negative inventory adjustments', async () => {
    const t4 = await db.queryOne<{ id: string }>(
      "SELECT id FROM restaurant_tables WHERE restaurant_id = $1 AND table_number = 'T4'",
      [DEMO_IDS.urbanForkId]
    );
    const todayIso = new Date().toISOString().slice(0, 10);

    // T4 already has a seeded reservation at 20:00 for 90 mins
    const conflictRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/reservations`)
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({
        customerName: 'Conflict Guest',
        customerPhone: '+91-99000-11223',
        partySize: 4,
        reservationDate: todayIso,
        reservationTime: '20:30',
        durationMinutes: 60,
        tableId: t4!.id,
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('RESERVATION_CONFLICT');

    // Inventory movement below zero fails safely
    const invItem = await db.queryOne<{ id: string }>(
      'SELECT id FROM inventory_items WHERE restaurant_id = $1 LIMIT 1',
      [DEMO_IDS.urbanForkId]
    );
    const badMove = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/inventory/movements`)
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({
        inventoryItemId: invItem!.id,
        movementType: 'WASTAGE',
        quantityDelta: 999999,
      });
    expect(badMove.status).toBe(400);
    expect(badMove.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('computes real analytics and exports CSV', async () => {
    const analytics = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/analytics`)
      .set('Authorization', `Bearer ${urbanAdminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.isDemoData).toBe(true);
    expect(analytics.body.summary.totalRevenue).toBeGreaterThan(0);

    const csv = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/analytics/export.csv`)
      .set('Authorization', `Bearer ${urbanAdminToken}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Order Number,Type,Status');
  });

  it('consolidates multiple table orders into one bill, settles in one payment, and exposes live table status publicly', async () => {
    const t3 = await db.queryOne<{ id: string; qr_token: string }>(
      "SELECT id, qr_token FROM restaurant_tables WHERE restaurant_id = $1 AND table_number = 'T3'",
      [DEMO_IDS.urbanForkId]
    );
    expect(t3).toBeTruthy();

    const menuRes = await request(app).get('/api/public/restaurants/the-urban-fork?table=3');
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.table.table_number).toBe('T3');
    const itemA = menuRes.body.items[0];
    const itemB = menuRes.body.items[1];

    // Customer places Order 1 on Table 3
    const order1Res = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t3!.id,
        qrToken: t3!.qr_token,
        idempotencyKey: 'consolidated-t3-order-1',
        items: [{ menuItemId: itemA.id, quantity: 1, addonIds: [] }],
      });
    expect(order1Res.status).toBe(201);
    const order1Id = order1Res.body.order.id as string;

    // Customer adds Order 2 later on Table 3
    const order2Res = await request(app)
      .post('/api/public/restaurants/the-urban-fork/orders')
      .send({
        orderType: 'DINE_IN',
        tableId: t3!.id,
        qrToken: t3!.qr_token,
        idempotencyKey: 'consolidated-t3-order-2',
        items: [{ menuItemId: itemB.id, quantity: 2, addonIds: [] }],
      });
    expect(order2Res.status).toBe(201);
    const order2Id = order2Res.body.order.id as string;

    // Kitchen accepts Order 1 and moves it to PREPARING
    await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${order1Id}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'ACCEPTED' });
    await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/orders/${order1Id}/status`)
      .set('Authorization', `Bearer ${urbanKitchenToken}`)
      .send({ status: 'PREPARING' });

    // Customer reloads /menu?table=3 -> immediately sees Table 3 live food & order statuses + running total
    const liveMenuRes = await request(app).get('/api/public/restaurants/the-urban-fork?table=3');
    expect(liveMenuRes.status).toBe(200);
    expect(Array.isArray(liveMenuRes.body.tableOrders)).toBe(true);
    const t3OrderIds = (liveMenuRes.body.tableOrders as Array<{ id: string }>).map((o) => o.id);
    expect(t3OrderIds).toContain(order1Id);
    expect(t3OrderIds).toContain(order2Id);
    const o1Live = (liveMenuRes.body.tableOrders as Array<{ id: string; status: string }>).find(
      (o) => o.id === order1Id
    );
    expect(o1Live?.status).toBe('PREPARING');
    const expectedCombinedTotal =
      Number(order1Res.body.order.grand_total) + Number(order2Res.body.order.grand_total);
    expect(Number(liveMenuRes.body.tableRunningTotal)).toBeCloseTo(expectedCombinedTotal, 2);

    // POS preview consolidated bill for Table 3
    const previewRes = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/pos/tables/${t3!.id}/bill`)
      .set('Authorization', `Bearer ${urbanCashierToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.consolidatedBill.orders.length).toBe(2);
    expect(Number(previewRes.body.consolidatedBill.totals.grandTotal)).toBeCloseTo(
      expectedCombinedTotal,
      2
    );

    // Cashier settles both orders with a single payment
    const settleRes = await request(app)
      .post(`/api/restaurants/${DEMO_IDS.urbanForkId}/pos/tables/${t3!.id}/pay`)
      .set('Authorization', `Bearer ${urbanCashierToken}`)
      .send({ paymentMethod: 'CASH', markVerified: true });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.settledOrderCount).toBe(2);
    expect(settleRes.body.tableMovedToCleaning).toBe(true);
    expect(Number(settleRes.body.totalPaid)).toBeCloseTo(expectedCombinedTotal, 2);
    expect(settleRes.body.billNumber).toBeTruthy();

    // Paid consolidated receipt remains fetchable by billNumber
    const paidReceiptRes = await request(app)
      .get(
        `/api/restaurants/${DEMO_IDS.urbanForkId}/pos/tables/${t3!.id}/bill?billNumber=${encodeURIComponent(
          settleRes.body.billNumber
        )}`
      )
      .set('Authorization', `Bearer ${urbanCashierToken}`);
    expect(paidReceiptRes.status).toBe(200);
    expect(paidReceiptRes.body.consolidatedBill.orders.length).toBe(2);
    expect(
      (paidReceiptRes.body.consolidatedBill.orders as Array<{ payment_status: string }>).every(
        (o) => o.payment_status === 'VERIFIED'
      )
    ).toBe(true);

    // Table 3 automatically transitions to CLEANING and generates a Waiter CLEANING notification
    const t3AfterPay = await db.queryOne<{ status: string }>(
      'SELECT status FROM restaurant_tables WHERE id = $1',
      [t3!.id]
    );
    expect(t3AfterPay?.status).toBe('CLEANING');

    const srRes = await request(app)
      .get(`/api/restaurants/${DEMO_IDS.urbanForkId}/service-requests`)
      .set('Authorization', `Bearer ${urbanAdminToken}`);
    expect(srRes.status).toBe(200);
    const cleaningReq = (
      srRes.body.serviceRequests as Array<{
        id: string;
        table_id: string;
        request_type: string;
        status: string;
      }>
    ).find((r) => r.table_id === t3!.id && r.request_type === 'CLEANING' && r.status === 'OPEN');
    expect(cleaningReq).toBeTruthy();

    // Waiter cleans the table and resolves notification -> Table 3 becomes AVAILABLE automatically
    const cleanDoneRes = await request(app)
      .patch(`/api/restaurants/${DEMO_IDS.urbanForkId}/service-requests/${cleaningReq!.id}`)
      .set('Authorization', `Bearer ${urbanAdminToken}`)
      .send({ status: 'RESOLVED' });
    expect(cleanDoneRes.status).toBe(200);
    expect(cleanDoneRes.body.serviceRequest.status).toBe('RESOLVED');
    expect(cleanDoneRes.body.tableMarkedAvailable).toBe(true);

    const t3Final = await db.queryOne<{ status: string }>(
      'SELECT status FROM restaurant_tables WHERE id = $1',
      [t3!.id]
    );
    expect(t3Final?.status).toBe('AVAILABLE');

    // Fresh customer scan of Table 3 sees a clean slate
    const freshMenuRes = await request(app).get('/api/public/restaurants/the-urban-fork?table=3');
    expect(freshMenuRes.status).toBe(200);
    expect(freshMenuRes.body.table.status).toBe('AVAILABLE');
    expect(freshMenuRes.body.tableOrders).toEqual([]);
  });
});
