import { ROLE_PERMISSIONS, type PlatformRoleCode } from '@pehchaan/shared';
import type { DbClient } from './client.js';
import { generateQrToken, hashPassword } from '../utils/crypto.js';

export const DEMO_IDS = {
  superAdminId: '00000000-0000-4000-8000-000000000001',
  urbanForkId: '11111111-1111-4111-8111-111111111111',
  saffronSpiceId: '22222222-2222-4222-8222-222222222222',
  urbanAdminId: '00000000-0000-4000-8000-000000000011',
  urbanManagerId: '00000000-0000-4000-8000-000000000012',
  urbanKitchenId: '00000000-0000-4000-8000-000000000013',
  urbanWaiterId: '00000000-0000-4000-8000-000000000014',
  urbanCashierId: '00000000-0000-4000-8000-000000000015',
  saffronAdminId: '00000000-0000-4000-8000-000000000021',
};

export async function seedDatabase(db: DbClient, options?: { force?: boolean }): Promise<boolean> {
  const existing = await db.queryOne<{ count: string }>('SELECT COUNT(*)::text AS count FROM restaurants');
  if (!options?.force && Number(existing?.count ?? '0') > 0) {
    return false;
  }

  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'DemoPassword!123';
  const pwHash = hashPassword(demoPassword);

  await db.transaction(async (tx) => {
    // 1. Platform Settings
    await tx.query(
      `INSERT INTO platform_settings (id, platform_name, powered_by_text, support_email, support_phone, default_trial_days)
       VALUES ('00000000-0000-4000-9000-000000000001', 'Pehchaan Restaurant OS', 'Powered by Pehchaan Digital', 'support@pehchaandigital.in', '+91-98200-11223', 14)
       ON CONFLICT (id) DO NOTHING`
    );

    // 2. Roles & Permissions
    const roleMeta: Array<[PlatformRoleCode, string, string]> = [
      ['super_admin', 'Platform Super Admin', 'Pehchaan Digital global administrator'],
      ['restaurant_admin', 'Restaurant Admin', 'Full owner and admin access for a restaurant'],
      ['manager', 'Restaurant Manager', 'Operational manager for floor, menu, and staff'],
      ['kitchen', 'Kitchen Staff', 'Kitchen Display System operator'],
      ['waiter', 'Floor Waiter', 'Table service, waiter requests, and dine-in orders'],
      ['cashier', 'Cashier & POS', 'POS billing, receipts, and payment recording'],
    ];

    for (const [code, name, desc] of roleMeta) {
      await tx.query(
        `INSERT INTO roles (code, name, description) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`,
        [code, name, desc]
      );
    }

    const allPerms = Array.from(new Set(Object.values(ROLE_PERMISSIONS).flat()));
    for (const perm of allPerms) {
      await tx.query(
        `INSERT INTO permissions (code, description) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`,
        [perm, perm]
      );
    }

    for (const [roleCode, perms] of Object.entries(ROLE_PERMISSIONS)) {
      for (const perm of perms) {
        await tx.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT r.id, p.id FROM roles r, permissions p
           WHERE r.code = $1 AND p.code = $2
           ON CONFLICT DO NOTHING`,
          [roleCode, perm]
        );
      }
    }

    // 3. Profiles
    const profiles = [
      { id: DEMO_IDS.superAdminId, email: 'superadmin@pehchaan.demo', name: 'Aarav Mehta (Pehchaan Digital)', phone: '+91-98200-00001', superAdmin: true },
      { id: DEMO_IDS.urbanAdminId, email: 'admin@urbanfork.demo', name: 'Rohan Kapoor', phone: '+91-98201-10001', superAdmin: false },
      { id: DEMO_IDS.urbanManagerId, email: 'manager@urbanfork.demo', name: 'Priya Nair', phone: '+91-98201-10002', superAdmin: false },
      { id: DEMO_IDS.urbanKitchenId, email: 'kitchen@urbanfork.demo', name: 'Chef Vikram Singh', phone: '+91-98201-10003', superAdmin: false },
      { id: DEMO_IDS.urbanWaiterId, email: 'waiter@urbanfork.demo', name: 'Karan Verma', phone: '+91-98201-10004', superAdmin: false },
      { id: DEMO_IDS.urbanCashierId, email: 'cashier@urbanfork.demo', name: 'Neha Joshi', phone: '+91-98201-10005', superAdmin: false },
      { id: DEMO_IDS.saffronAdminId, email: 'owner@saffronspice.demo', name: 'Ananya Deshmukh', phone: '+91-98202-20001', superAdmin: false },
    ];

    for (const p of profiles) {
      await tx.query(
        `INSERT INTO profiles (id, email, full_name, phone, password_hash, is_super_admin, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (email) DO NOTHING`,
        [p.id, p.email, p.name, p.phone, pwHash, p.superAdmin]
      );
    }

    // 4. Restaurants
    await tx.query(
      `INSERT INTO restaurants (
        id, name, slug, subdomain, status, is_demo, branding_mode,
        logo_url, cover_image_url, brand_primary_color, brand_secondary_color,
        brand_font, customer_menu_theme, phone, email, address, city, state, pincode, gstin
      ) VALUES (
        $1, 'THE URBAN FORK', 'the-urban-fork', 'the-urban-fork', 'ACTIVE', TRUE, 'PEHCHAAN_BRANDED',
        '/demo-assets/urban-fork-logo.svg', '/demo-assets/urban-fork-cover.svg', '#1c1917', '#d97706',
        'Plus Jakarta Sans', 'warm-bistro', '+91-22-4890-2211', 'hello@theurbanfork.in',
        '14, Linking Road, Bandra West', 'Mumbai', 'Maharashtra', '400050', '27AABCU9603R1ZM'
      ) ON CONFLICT (id) DO NOTHING`,
      [DEMO_IDS.urbanForkId]
    );

    await tx.query(
      `INSERT INTO restaurants (
        id, name, slug, subdomain, status, is_demo, branding_mode,
        logo_url, cover_image_url, brand_primary_color, brand_secondary_color,
        brand_font, customer_menu_theme, phone, email, address, city, state, pincode, gstin
      ) VALUES (
        $1, 'SAFFRON SPICE', 'saffron-spice', 'saffron-spice', 'ACTIVE', FALSE, 'WHITE_LABEL',
        '/demo-assets/saffron-logo.svg', '/demo-assets/urban-fork-cover.svg', '#7c2d12', '#eab308',
        'Playfair Display', 'royal-spice', '+91-80-4112-8899', 'namaste@saffronspice.in',
        '88, 100 Feet Road, Indiranagar', 'Bengaluru', 'Karnataka', '560038', '29AADCS4512K1Z5'
      ) ON CONFLICT (id) DO NOTHING`,
      [DEMO_IDS.saffronSpiceId]
    );

    // Settings & Subscriptions
    await tx.query(
      `INSERT INTO restaurant_settings (
        restaurant_id, tax_enabled, tax_label, tax_rate_percent,
        service_charge_enabled, service_charge_percent,
        occupancy_warning_minutes, occupancy_overdue_minutes, alert_thresholds_minutes
      ) VALUES ($1, TRUE, 'GST', 5.00, TRUE, 5.00, 45, 60, '[30,45,60,90]'::jsonb)
      ON CONFLICT (restaurant_id) DO NOTHING`,
      [DEMO_IDS.urbanForkId]
    );
    await tx.query(
      `INSERT INTO restaurant_settings (
        restaurant_id, tax_enabled, tax_label, tax_rate_percent,
        service_charge_enabled, service_charge_percent,
        occupancy_warning_minutes, occupancy_overdue_minutes
      ) VALUES ($1, TRUE, 'GST', 5.00, FALSE, 0.00, 30, 60)
      ON CONFLICT (restaurant_id) DO NOTHING`,
      [DEMO_IDS.saffronSpiceId]
    );

    await tx.query(
      `INSERT INTO subscriptions (restaurant_id, plan_code, status, monthly_price_inr, max_tables, max_staff)
       VALUES ($1, 'ENTERPRISE', 'ACTIVE', 4999, 50, 40)
       ON CONFLICT (restaurant_id) DO NOTHING`,
      [DEMO_IDS.urbanForkId]
    );
    await tx.query(
      `INSERT INTO subscriptions (restaurant_id, plan_code, status, monthly_price_inr, max_tables, max_staff)
       VALUES ($1, 'GROWTH', 'ACTIVE', 2999, 30, 25)
       ON CONFLICT (restaurant_id) DO NOTHING`,
      [DEMO_IDS.saffronSpiceId]
    );

    // 5. Memberships & Staff
    const urbanStaff: Array<[string, string, string, string, PlatformRoleCode, string]> = [
      [DEMO_IDS.urbanAdminId, 'Rohan Kapoor', 'admin@urbanfork.demo', '+91-98201-10001', 'restaurant_admin', 'All'],
      [DEMO_IDS.urbanManagerId, 'Priya Nair', 'manager@urbanfork.demo', '+91-98201-10002', 'manager', 'Main Dining'],
      [DEMO_IDS.urbanKitchenId, 'Chef Vikram Singh', 'kitchen@urbanfork.demo', '+91-98201-10003', 'kitchen', 'Hot Kitchen'],
      [DEMO_IDS.urbanWaiterId, 'Karan Verma', 'waiter@urbanfork.demo', '+91-98201-10004', 'waiter', 'Main Dining'],
      [DEMO_IDS.urbanCashierId, 'Neha Joshi', 'cashier@urbanfork.demo', '+91-98201-10005', 'cashier', 'Front Desk'],
    ];

    let waiterStaffId: string | null = null;
    for (const [idx, [pid, name, email, phone, role, section]] of urbanStaff.entries()) {
      const mRes = await tx.queryOne<{ id: string }>(
        `INSERT INTO memberships (profile_id, restaurant_id, role_code, is_active)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (profile_id, restaurant_id) DO UPDATE SET role_code = EXCLUDED.role_code
         RETURNING id`,
        [pid, DEMO_IDS.urbanForkId, role]
      );
      const sRes = await tx.queryOne<{ id: string }>(
        `INSERT INTO staff (restaurant_id, profile_id, membership_id, employee_code, full_name, phone, email, role_code, assigned_section, is_on_duty)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
         RETURNING id`,
        [DEMO_IDS.urbanForkId, pid, mRes?.id ?? null, `UF-0${idx + 1}`, name, phone, email, role, section]
      );
      if (role === 'waiter') waiterStaffId = sRes?.id ?? null;
    }

    const saffronMem = await tx.queryOne<{ id: string }>(
      `INSERT INTO memberships (profile_id, restaurant_id, role_code, is_active)
       VALUES ($1, $2, 'restaurant_admin', TRUE)
       ON CONFLICT (profile_id, restaurant_id) DO UPDATE SET role_code = EXCLUDED.role_code
       RETURNING id`,
      [DEMO_IDS.saffronAdminId, DEMO_IDS.saffronSpiceId]
    );
    await tx.query(
      `INSERT INTO staff (restaurant_id, profile_id, membership_id, employee_code, full_name, phone, email, role_code, assigned_section, is_on_duty)
       VALUES ($1, $2, $3, 'SS-01', 'Ananya Deshmukh', '+91-98202-20001', 'owner@saffronspice.demo', 'restaurant_admin', 'All', TRUE)`,
      [DEMO_IDS.saffronSpiceId, DEMO_IDS.saffronAdminId, saffronMem?.id ?? null]
    );

    // 6. THE URBAN FORK — 6 Categories & 26 Food Items
    const categoriesSpec = [
      { name: 'Small Plates & Chaats', desc: 'Crisp street-inspired plates and contemporary starters', order: 1 },
      { name: 'Tandoor & Kebabs', desc: 'Charcoal-grilled skewers and smoky clay-oven classics', order: 2 },
      { name: 'Signature Mains', desc: 'Slow-simmered curries and chef-crafted Indian bowls', order: 3 },
      { name: 'Breads & Rice', desc: 'Artisanal naans, parathas, and fragrant biryanis', order: 4 },
      { name: 'Craft Beverages', desc: 'House coolers, cold brews, and spiced mocktails', order: 5 },
      { name: 'Artisanal Desserts', desc: 'Warm Indian sweets reimagined', order: 6 },
    ];

    const categoryIds = new Map<string, string>();
    for (const c of categoriesSpec) {
      const row = await tx.queryOne<{ id: string }>(
        `INSERT INTO menu_categories (restaurant_id, name, description, sort_order, is_active)
         VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
        [DEMO_IDS.urbanForkId, c.name, c.desc, c.order]
      );
      if (row) categoryIds.set(c.name, row.id);
    }

    const itemsSpec: Array<{
      cat: string;
      name: string;
      desc: string;
      price: number;
      type: 'VEG' | 'VEGAN' | 'NON_VEG' | 'EGG';
      prep: number;
      featured?: boolean;
      img: string;
      variants?: Array<{ name: string; delta: number; isDefault?: boolean }>;
      addons?: Array<{ name: string; price: number }>;
    }> = [
      { cat: 'Small Plates & Chaats', name: 'Avocado Dahi Puri', desc: 'Crisp semolina shells filled with spiced avocado mousse, sweet yogurt & tamarind glaze.', price: 295, type: 'VEG', prep: 10, featured: true, img: '/demo-assets/dish-chaat.svg', addons: [{ name: 'Extra Tamarind Chutney', price: 30 }, { name: 'Pomegranate Jewels', price: 45 }] },
      { cat: 'Small Plates & Chaats', name: 'Crispy Lotus Stem Chilli', desc: 'Wok-tossed lotus stem in smoky Kashmiri chilli & toasted sesame.', price: 340, type: 'VEGAN', prep: 14, img: '/demo-assets/dish-chaat.svg' },
      { cat: 'Small Plates & Chaats', name: 'Truffle Mushroom Kulcha Bites', desc: 'Mini sourdough flatbreads stuffed with wild mushrooms & white truffle oil.', price: 365, type: 'VEG', prep: 15, img: '/demo-assets/dish-bread.svg' },
      { cat: 'Small Plates & Chaats', name: 'Gunpowder Calamari', desc: 'Crisp squid rings dusted with Mylapore podi spice & curry leaf mayo.', price: 445, type: 'NON_VEG', prep: 16, img: '/demo-assets/dish-kebab.svg' },
      { cat: 'Small Plates & Chaats', name: 'Masala Chai Pull-Apart Bun', desc: 'Warm brioche glazed with masala butter & caramelized onion.', price: 225, type: 'EGG', prep: 12, img: '/demo-assets/dish-bread.svg' },

      { cat: 'Tandoor & Kebabs', name: 'Burnt Garlic Paneer Tikka', desc: 'Malai cottage cheese marinated in hung curd, saffron & roasted garlic.', price: 395, type: 'VEG', prep: 18, featured: true, img: '/demo-assets/dish-kebab.svg', variants: [{ name: '6 Pieces', delta: 0, isDefault: true }, { name: '10 Pieces', delta: 160 }], addons: [{ name: 'Mint Chutney Jar', price: 40 }] },
      { cat: 'Tandoor & Kebabs', name: 'Old Delhi Tandoori Chicken', desc: 'Charcoal-roasted bone-in chicken brushed with smoked fenugreek butter.', price: 465, type: 'NON_VEG', prep: 22, featured: true, img: '/demo-assets/dish-kebab.svg', variants: [{ name: 'Half (4 Pcs)', delta: 0, isDefault: true }, { name: 'Full (8 Pcs)', delta: 360 }], addons: [{ name: 'Extra Laccha Onion', price: 35 }] },
      { cat: 'Tandoor & Kebabs', name: 'Galouti Lamb Skewers', desc: 'Melt-in-mouth minced lamb kebabs with 24-spice potli masala & saffron.', price: 545, type: 'NON_VEG', prep: 20, img: '/demo-assets/dish-kebab.svg' },
      { cat: 'Tandoor & Kebabs', name: 'Hara Bhara Quinoa Kebab', desc: 'Spinach, green pea & quinoa patties with charred pineapple salsa.', price: 345, type: 'VEGAN', prep: 15, img: '/demo-assets/dish-chaat.svg' },

      { cat: 'Signature Mains', name: 'Smoked Dal Makhani 24H', desc: 'Black urad lentils simmered overnight over charcoal, finished with white butter.', price: 425, type: 'VEG', prep: 16, featured: true, img: '/demo-assets/dish-curry.svg', variants: [{ name: 'Regular Bowl', delta: 0, isDefault: true }, { name: 'Family Portion', delta: 240 }], addons: [{ name: 'Extra White Butter', price: 50 }] },
      { cat: 'Signature Mains', name: 'Bandra Butter Chicken', desc: 'Tandoor-pulled chicken tikka folded into velvety heirloom tomato makhani gravy.', price: 525, type: 'NON_VEG', prep: 18, featured: true, img: '/demo-assets/dish-curry.svg', variants: [{ name: 'Boneless Regular', delta: 0, isDefault: true }, { name: 'Large Shareable', delta: 260 }], addons: [{ name: 'Extra Cream Drizzle', price: 40 }] },
      { cat: 'Signature Mains', name: 'Paneer Lababdar', desc: 'Cottage cheese simmered in roasted cashew-tomato gravy & kasuri methi.', price: 455, type: 'VEG', prep: 16, img: '/demo-assets/dish-curry.svg' },
      { cat: 'Signature Mains', name: 'Malabar Prawn Moilee', desc: 'Wild-caught prawns gently poached in coconut milk, ginger & curry leaves.', price: 625, type: 'NON_VEG', prep: 20, img: '/demo-assets/dish-curry.svg' },
      { cat: 'Signature Mains', name: 'Kashmiri Rogan Josh', desc: 'Slow-braised lamb shanks in Kashmiri chilli, fennel & saffron jus.', price: 645, type: 'NON_VEG', prep: 24, img: '/demo-assets/dish-curry.svg' },
      { cat: 'Signature Mains', name: 'Aloo Gobi Adraki', desc: 'Roasted cauliflower & baby potatoes tossed with julienned ginger & cumin.', price: 355, type: 'VEGAN', prep: 15, img: '/demo-assets/dish-curry.svg' },

      { cat: 'Breads & Rice', name: 'Roasted Garlic & Sea Salt Naan', desc: 'Hand-stretched sourdough naan blistered in the clay oven.', price: 115, type: 'VEG', prep: 8, img: '/demo-assets/dish-bread.svg', addons: [{ name: 'Cultured Butter Brush', price: 25 }] },
      { cat: 'Breads & Rice', name: 'Flaky Malabar Parotta', desc: 'Multi-layered crisp griddle bread served piping hot.', price: 95, type: 'VEGAN', prep: 8, img: '/demo-assets/dish-bread.svg' },
      { cat: 'Breads & Rice', name: 'Chilli Cheese Kulcha', desc: 'Stuffed with aged cheddar, green chillies & fresh coriander.', price: 165, type: 'VEG', prep: 10, img: '/demo-assets/dish-bread.svg' },
      { cat: 'Breads & Rice', name: 'Awadhi Jackfruit Dum Biryani', desc: 'Long-grain basmati sealed with spiced tender jackfruit, saffron & mint.', price: 465, type: 'VEGAN', prep: 22, img: '/demo-assets/dish-biryani.svg', addons: [{ name: 'Burani Raita', price: 55 }] },
      { cat: 'Breads & Rice', name: 'Hyderabadi Chicken Dum Biryani', desc: 'Kacchi-style saffron basmati layered with spiced chicken & caramelized onions.', price: 545, type: 'NON_VEG', prep: 24, featured: true, img: '/demo-assets/dish-biryani.svg', addons: [{ name: 'Extra Mirchi Ka Salan', price: 60 }] },

      { cat: 'Craft Beverages', name: 'Kokum & Gondhoraj Fizz', desc: 'Coastal kokum reduction shaken with aromatic Gondhoraj lime & soda.', price: 185, type: 'VEGAN', prep: 5, img: '/demo-assets/dish-drink.svg' },
      { cat: 'Craft Beverages', name: 'Kala Khatta Mint Cooler', desc: 'Jamun berry crush, black salt, fresh mint & crushed ice.', price: 175, type: 'VEGAN', prep: 5, img: '/demo-assets/dish-drink.svg' },
      { cat: 'Craft Beverages', name: 'Madras Filter Cold Brew', desc: '18-hour chicory cold brew over jaggery tonic.', price: 215, type: 'VEGAN', prep: 5, img: '/demo-assets/dish-drink.svg' },
      { cat: 'Craft Beverages', name: 'Alphonso Mango Lassi', desc: 'Churned probiotic curd blended with Ratnagiri Alphonso puree.', price: 195, type: 'VEG', prep: 6, img: '/demo-assets/dish-drink.svg' },

      { cat: 'Artisanal Desserts', name: 'Saffron Rasmalai Tres Leches', desc: 'Cardamom sponge soaked in kesar rabri milk & toasted pistachios.', price: 275, type: 'VEG', prep: 8, featured: true, img: '/demo-assets/dish-dessert.svg' },
      { cat: 'Artisanal Desserts', name: 'Warm Gulab Jamun Tart', desc: 'Almond frangipane tart topped with warm gulab jamun & rose petals.', price: 295, type: 'EGG', prep: 10, img: '/demo-assets/dish-dessert.svg' },
    ];

    const seededItemIds: Array<{ id: string; name: string; price: number }> = [];
    for (const [idx, item] of itemsSpec.entries()) {
      const catId = categoryIds.get(item.cat);
      if (!catId) continue;
      const inserted = await tx.queryOne<{ id: string }>(
        `INSERT INTO menu_items (
          restaurant_id, category_id, name, description, image_url, base_price,
          food_type, prep_time_minutes, is_available, is_featured, sort_order
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10) RETURNING id`,
        [
          DEMO_IDS.urbanForkId,
          catId,
          item.name,
          item.desc,
          item.img,
          item.price,
          item.type,
          item.prep,
          Boolean(item.featured),
          idx + 1,
        ]
      );
      if (!inserted) continue;
      seededItemIds.push({ id: inserted.id, name: item.name, price: item.price });

      if (item.variants) {
        for (const [vIdx, v] of item.variants.entries()) {
          await tx.query(
            `INSERT INTO menu_variants (restaurant_id, menu_item_id, name, price_delta, is_default, is_available, sort_order)
             VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
            [DEMO_IDS.urbanForkId, inserted.id, v.name, v.delta, Boolean(v.isDefault), vIdx]
          );
        }
      }
      if (item.addons) {
        for (const a of item.addons) {
          await tx.query(
            `INSERT INTO addons (restaurant_id, menu_item_id, name, price, is_available)
             VALUES ($1, $2, $3, $4, TRUE)`,
            [DEMO_IDS.urbanForkId, inserted.id, a.name, a.price]
          );
        }
      }
    }

    // 7. SAFFRON SPICE — Independent Menu (for multi-tenant isolation)
    const saffronCat = await tx.queryOne<{ id: string }>(
      `INSERT INTO menu_categories (restaurant_id, name, description, sort_order, is_active)
       VALUES ($1, 'Royal Thalis & Curries', 'Traditional Karnataka & North Indian specialties', 1, TRUE) RETURNING id`,
      [DEMO_IDS.saffronSpiceId]
    );
    if (saffronCat) {
      await tx.query(
        `INSERT INTO menu_items (restaurant_id, category_id, name, description, image_url, base_price, food_type, prep_time_minutes, is_available, is_featured)
         VALUES
           ($1, $2, 'Saffron Royal Maharaja Thali', 'Assorted curries, dal, breads, pulao & dessert.', '/demo-assets/dish-curry.svg', 599, 'VEG', 20, TRUE, TRUE),
           ($1, $2, 'Coorg Pandi Curry', 'Traditional spiced pork curry with steamed rice.', '/demo-assets/dish-curry.svg', 575, 'NON_VEG', 25, TRUE, TRUE)`,
        [DEMO_IDS.saffronSpiceId, saffronCat.id]
      );
    }

    // 8. 6 Tables (T1..T6) for THE URBAN FORK + 2 Tables for SAFFRON SPICE
    const tableDefs = [
      { num: 'T1', sec: 'Main Dining', cap: 2, status: 'AVAILABLE' },
      { num: 'T2', sec: 'Main Dining', cap: 4, status: 'AVAILABLE' },
      { num: 'T3', sec: 'Main Dining', cap: 4, status: 'AVAILABLE' },
      { num: 'T4', sec: 'Main Dining', cap: 6, status: 'AVAILABLE' },
      { num: 'T5', sec: 'Main Dining', cap: 4, status: 'AVAILABLE' },
      { num: 'T6', sec: 'Main Dining', cap: 2, status: 'AVAILABLE' },
    ];

    const urbanTables = new Map<string, string>();
    for (const [idx, t] of tableDefs.entries()) {
      const row = await tx.queryOne<{ id: string }>(
        `INSERT INTO restaurant_tables (
          restaurant_id, table_number, floor_section, capacity, status, qr_token, assigned_waiter_id, current_customer_count, pos_x, pos_y
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [
          DEMO_IDS.urbanForkId,
          t.num,
          t.sec,
          t.cap,
          t.status,
          `uf-${t.num.toLowerCase()}-${generateQrToken().slice(0, 12)}`,
          waiterStaffId,
          null,
          (idx % 3) * 220,
          Math.floor(idx / 3) * 180,
        ]
      );
      if (row) urbanTables.set(t.num, row.id);
    }

    await tx.queryOne<{ id: string }>(
      `INSERT INTO restaurant_tables (restaurant_id, table_number, floor_section, capacity, status, qr_token)
       VALUES ($1, 'S1', 'Main Hall', 4, 'AVAILABLE', $2) RETURNING id`,
      [DEMO_IDS.saffronSpiceId, `ss-s1-${generateQrToken().slice(0, 12)}`]
    );
    await tx.query(
      `INSERT INTO restaurant_tables (restaurant_id, table_number, floor_section, capacity, status, qr_token)
       VALUES ($1, 'S2', 'Main Hall', 6, 'AVAILABLE', $2)`,
      [DEMO_IDS.saffronSpiceId, `ss-s2-${generateQrToken().slice(0, 12)}`]
    );

    // 9. Customers
    const custRows: Array<{ id: string; name: string; phone: string }> = [];
    const custData = [
      ['Siddharth Malhotra', '+91-98111-22334', 'siddharth@example.com', 5, 6420, true],
      ['Meera Iyer', '+91-98111-33445', 'meera.iyer@example.com', 3, 3890, true],
      ['Kabir Sharma', '+91-98111-44556', null, 1, 1240, false],
      ['Zoya Khan', '+91-98111-55667', 'zoya@example.com', 2, 2950, true],
    ] as const;

    for (const [name, phone, email, cnt, spent, repeat] of custData) {
      const c = await tx.queryOne<{ id: string }>(
        `INSERT INTO customers (restaurant_id, full_name, phone, email, total_orders, total_spent, last_visit_at, is_repeat)
         VALUES ($1, $2, $3, $4, $5, $6, NOW() - INTERVAL '1 day', $7) RETURNING id`,
        [DEMO_IDS.urbanForkId, name, phone, email, cnt, spent, repeat]
      );
      if (c) custRows.push({ id: c.id, name, phone });
    }

    // 10. Reservations (Tables remain AVAILABLE until seated)
    const todayIso = new Date().toISOString().slice(0, 10);
    await tx.query(
      `INSERT INTO reservations (
        restaurant_id, table_id, customer_id, customer_name, customer_phone, party_size,
        reservation_date, reservation_time, duration_minutes, status, special_requests
      ) VALUES
        ($1, $2, $3, 'Meera Iyer', '+91-98111-33445', 6, $4::date, '20:00'::time, 90, 'CONFIRMED', 'Anniversary dessert candle'),
        ($1, $5, $6, 'Zoya Khan', '+91-98111-55667', 2, $4::date, '21:30'::time, 90, 'PENDING', 'Quiet corner table if possible')`,
      [
        DEMO_IDS.urbanForkId,
        urbanTables.get('T4')!,
        custRows[1]?.id ?? null,
        todayIso,
        urbanTables.get('T6')!,
        custRows[3]?.id ?? null,
      ]
    );

    // 14. Suppliers, Inventory, Stock Movements, Offers
    const sup1 = await tx.queryOne<{ id: string }>(
      `INSERT INTO suppliers (restaurant_id, name, contact_person, phone, email, address)
       VALUES ($1, 'FreshFarms Produce', 'Rajesh Patel', '+91-98209-11122', 'orders@freshfarms.in', 'APMC Market, Vashi')
       RETURNING id`,
      [DEMO_IDS.urbanForkId]
    );
    const sup2 = await tx.queryOne<{ id: string }>(
      `INSERT INTO suppliers (restaurant_id, name, contact_person, phone, email, address)
       VALUES ($1, 'SpiceRoute Distributors', 'Farhan Qureshi', '+91-98209-33344', 'supply@spiceroute.in', 'Crawford Market, Mumbai')
       RETURNING id`,
      [DEMO_IDS.urbanForkId]
    );

    const invItems = [
      ['Malai Paneer', 'ING-PAN-01', 'kg', 14.5, 5, 340, sup1?.id],
      ['Chicken Breast & Thigh', 'ING-CHK-01', 'kg', 18.0, 6, 290, sup1?.id],
      ['Black Urad Dal', 'ING-DAL-01', 'kg', 25.0, 8, 160, sup2?.id],
      ['Aged Basmati Rice', 'ING-RIC-01', 'kg', 40.0, 10, 145, sup2?.id],
      ['Kashmiri Saffron', 'ING-SAF-01', 'g', 18.0, 25, 220, sup2?.id], // Low stock alert!
      ['White Cultured Butter', 'ING-BUT-01', 'kg', 4.0, 5, 520, sup1?.id], // Low stock alert!
      ['Hass Avocado', 'ING-AVO-01', 'pcs', 22.0, 10, 110, sup1?.id],
      ['Heirloom Tomatoes', 'ING-TOM-01', 'kg', 16.0, 5, 65, sup1?.id],
    ] as const;

    for (const [name, sku, unit, stock, reorder, cost, supId] of invItems) {
      const inv = await tx.queryOne<{ id: string }>(
        `INSERT INTO inventory_items (restaurant_id, supplier_id, name, sku, unit, current_stock, reorder_level, cost_per_unit, last_restocked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW() - INTERVAL '2 days') RETURNING id`,
        [DEMO_IDS.urbanForkId, supId ?? null, name, sku, unit, stock, reorder, cost]
      );
      if (inv) {
        await tx.query(
          `INSERT INTO stock_movements (restaurant_id, inventory_item_id, movement_type, quantity_delta, balance_after, unit_cost, notes, created_by_profile_id)
           VALUES ($1, $2, 'PURCHASE', $3, $3, $4, 'Initial opening stock', $5)`,
          [DEMO_IDS.urbanForkId, inv.id, stock, cost, DEMO_IDS.urbanManagerId]
        );
      }
    }

    await tx.query(
      `INSERT INTO offers (restaurant_id, code, title, discount_type, discount_value, min_order_amount, is_active)
       VALUES
         ($1, 'WELCOME10', '10% Off First Dine-In Order', 'PERCENT', 10, 500, TRUE),
         ($1, 'URBAN150', 'Flat Rs. 150 Off Above Rs. 1200', 'FLAT', 150, 1200, TRUE)
       ON CONFLICT (restaurant_id, code) DO NOTHING`,
      [DEMO_IDS.urbanForkId]
    );

    await tx.query(
      `INSERT INTO audit_logs (restaurant_id, actor_profile_id, actor_email, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'superadmin@pehchaan.demo', 'DEMO_SEEDED', 'restaurant', $3, '{"restaurant":"THE URBAN FORK"}'::jsonb)`,
      [DEMO_IDS.urbanForkId, DEMO_IDS.superAdminId, DEMO_IDS.urbanForkId]
    );
  });

  return true;
}
