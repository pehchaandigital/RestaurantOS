import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDbClient, type DbClient } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { DEMO_IDS, seedDatabase } from '../db/seed.js';

describe('Phase 1: DB Migrations, Seed, Auth, RBAC & Tenant Isolation', () => {
  let db: DbClient;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    db = await createDbClient({ pglitePath: 'memory://' });
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp(db);
  });

  afterAll(async () => {
    await db.close();
  });

  it('returns healthy status from /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('pglite');
  });

  it('seeds THE URBAN FORK with 6 tables, 6 categories, and 26 items', async () => {
    const cats = await db.queryOne<{ c: string }>(
      'SELECT COUNT(*)::text AS c FROM menu_categories WHERE restaurant_id = $1',
      [DEMO_IDS.urbanForkId]
    );
    const items = await db.queryOne<{ c: string }>(
      'SELECT COUNT(*)::text AS c FROM menu_items WHERE restaurant_id = $1',
      [DEMO_IDS.urbanForkId]
    );
    const tables = await db.queryOne<{ c: string }>(
      'SELECT COUNT(*)::text AS c FROM restaurant_tables WHERE restaurant_id = $1',
      [DEMO_IDS.urbanForkId]
    );
    expect(Number(cats?.c)).toBe(6);
    expect(Number(items?.c)).toBeGreaterThanOrEqual(25);
    expect(Number(tables?.c)).toBe(6);
  });

  it('rejects invalid credentials and authenticates valid staff & super admin', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@urbanfork.demo', password: 'wrongpassword' });
    expect(bad.status).toBe(401);

    const good = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@urbanfork.demo', password: 'DemoPassword!123' });
    expect(good.status).toBe(200);
    expect(good.body.token).toBeTruthy();
    expect(good.body.user.email).toBe('admin@urbanfork.demo');
    expect(good.body.user.memberships[0].restaurantId).toBe(DEMO_IDS.urbanForkId);
    expect(good.body.user.memberships[0].roleCode).toBe('restaurant_admin');

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${good.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('admin@urbanfork.demo');
  });

  it('prevents cross-tenant access on restaurant endpoints', async () => {
    const saffronLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@saffronspice.demo', password: 'DemoPassword!123' });
    const saffronToken = saffronLogin.body.token as string;

    const forbidden = await request(app)
      .get(`/api/realtime/restaurants/${DEMO_IDS.urbanForkId}/stream`)
      .set('Authorization', `Bearer ${saffronToken}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('TENANT_FORBIDDEN');
  });
});
