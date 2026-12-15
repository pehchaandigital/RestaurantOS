import { expect, test } from '@playwright/test';

test.describe('Pehchaan Restaurant OS — Real Browser E2E Suite', () => {
  test('Full Commercial Journey: QR Menu -> Order -> KDS -> Floor Timer -> POS Receipt -> Super Admin', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Landing Page
    await page.goto('/');
    await expect(page.getByText('Pehchaan Restaurant OS').first()).toBeVisible();
    await expect(page.getByText('THE URBAN FORK').first()).toBeVisible();

    // 2. Customer QR Menu (/menu?table=1) -> Locked to Table 1 -> Refresh persists -> URL tampering blocked -> Submit Order
    await page.goto('/menu?table=1');
    await expect(page.getByText(/DEMO MODE/i)).toBeVisible();
    await expect(page.getByText('Ordering from Table 1')).toBeVisible();
    // Must NEVER expose any table selection dropdown or switch button
    await expect(page.locator('select')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Leave Table|Switch/i })).toHaveCount(0);

    // Reloading keeps Table 1 locked
    await page.reload();
    await expect(page.getByText('Ordering from Table 1')).toBeVisible();

    // Manually changing URL to ?table=2 keeps Table 1 locked and displays lock alert
    await page.goto('/menu?table=2');
    await expect(page.getByText('Ordering from Table 1')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/locked to Table 1/i);

    // Adding & submitting order while locked to Table 1
    await page.getByRole('button', { name: '+ Add' }).first().click();
    await page.getByRole('button', { name: /Add to Order/i }).click();
    await page.getByRole('button', { name: /Items? in Cart/i }).click();
    await expect(page.getByText(/Ordering from Table 1/i).last()).toBeVisible();
    await page.getByRole('button', { name: /Submit Order to Kitchen/i }).click();

    await expect(page).toHaveURL(/\/menu\/order\//);
    const orderHeadingEl = page.getByRole('heading', { name: /Order ORD-/ });
    await expect(orderHeadingEl).toBeVisible();
    const orderHeading = await orderHeadingEl.textContent();
    expect(orderHeading).toMatch(/Order ORD-/);
    const orderNumber = orderHeading!.replace('Order ', '').trim();
    await expect(page.getByText('NEW', { exact: true }).first()).toBeVisible();

    // 3. Kitchen Display System (KDS) -> Accept the new order
    await page.goto('/login');
    await page.getByRole('button', { name: /Kitchen Display \(KDS\)/i }).click();
    await expect(page).toHaveURL(/\/kds\//);
    await expect(page.getByText(orderNumber)).toBeVisible();

    const ticketCard = page.locator('article', { hasText: orderNumber });
    await ticketCard.getByRole('button', { name: /Accept Order/i }).click();
    await expect(ticketCard.getByText('ACCEPTED')).toBeVisible();

    // 4. Restaurant Admin -> Floor Manager (Smart Occupancy Timer & QR Card) & Analytics
    await page.goto('/login');
    await page.getByRole('button', { name: /THE URBAN FORK — Owner \/ Admin/i }).click();
    await expect(page).toHaveURL(/\/admin\//);
    await expect(page.getByText(/Operations Overview/i)).toBeVisible();

    await page.getByRole('link', { name: 'Floor & Timers', exact: true }).click();
    await expect(page).toHaveURL(/\/floor/);
    // Verify live HH:MM:SS timer renders
    await expect(page.locator('span.font-mono', { hasText: /\d{2}:\d{2}:\d{2}/ }).first()).toBeVisible();
    // Open QR Card modal & verify unique table QR URL resolves with QR Verified badge
    await page.getByRole('button', { name: 'QR Card', exact: true }).first().click();
    await expect(page.getByText(/Printable Table QR/i)).toBeVisible();
    const qrHref1 = await page.getByRole('link', { name: /Open Customer URL/i }).getAttribute('href');
    expect(qrHref1).toContain('?table=');
    expect(qrHref1).toContain('&token=');
    await page.getByRole('button', { name: 'Close modal' }).click();

    await page.getByRole('button', { name: 'QR Card', exact: true }).nth(1).click();
    await expect(page.getByText(/Printable Table QR/i)).toBeVisible();
    const qrHref2 = await page.getByRole('link', { name: /Open Customer URL/i }).getAttribute('href');
    await page.getByRole('button', { name: 'Close modal' }).click();

    // Verify opening a unique table QR URL locks onto that table and blocks switching via URL tampering
    const qrPage = await page.context().newPage();
    await qrPage.goto(qrHref1!);
    await expect(qrPage.getByText(/Ordering from Table/i)).toBeVisible();
    await expect(qrPage.locator('select')).toHaveCount(0);

    // Visiting a second table's QR URL in the same session keeps lock & refuses silent switch
    await qrPage.goto(qrHref2!);
    await expect(qrPage.getByRole('alert')).toContainText(/locked to Table/i);
    await expect(qrPage.getByRole('button', { name: /Leave Table|Switch/i })).toHaveCount(0);
    await qrPage.close();

    // Check Analytics page
    await page.getByRole('link', { name: 'Analytics', exact: true }).click();
    await expect(page.getByText(/SEEDED DEMO ANALYTICS/i)).toBeVisible();
    await expect(page.getByText(/Daily Revenue Trend/i)).toBeVisible();

    // 5. Cashier POS -> Open Bills -> Record Cash Payment -> Receipt Modal
    await page.getByRole('link', { name: 'Cashier & POS', exact: true }).click();
    await expect(page).toHaveURL(/\/pos\//);
    await page.getByRole('button', { name: /Open Bills & Receipts/i }).click();
    const orderRow = page.locator('tr', { hasText: orderNumber });
    await expect(orderRow).toBeVisible();
    await orderRow.getByRole('button', { name: /Record Payment/i }).click();
    await page.getByRole('button', { name: /Confirm & Generate Receipt/i }).click();
    await expect(page.getByText(/Tax Invoice & Receipt/i)).toBeVisible();
    await expect(page.getByText(/GSTIN:/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();

    // 6. Pehchaan Digital Super Admin -> Multi-Tenant Isolation Showcase
    await page.goto('/login');
    await page.getByRole('button', { name: /Pehchaan Digital Super Admin/i }).click();
    await expect(page).toHaveURL(/\/super-admin/);
    await expect(page.getByText('THE URBAN FORK').first()).toBeVisible();
    await expect(page.getByText('SAFFRON SPICE').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Waiter Hub, Menu/Inventory/Reservations/Customers Admin & White-Label Tenant Storefront', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // White-label storefront for SAFFRON SPICE should NOT show DEMO MODE or Powered by Pehchaan Digital
    await page.goto('/r/saffron-spice');
    await expect(page.getByRole('heading', { name: 'SAFFRON SPICE' })).toBeVisible();
    await expect(page.getByText('Saffron Royal Maharaja Thali')).toBeVisible();
    await expect(page.getByText(/DEMO MODE/i)).toHaveCount(0);
    await expect(page.getByText(/Powered by Pehchaan Digital/i)).toHaveCount(0);

    // Waiter Dashboard
    await page.goto('/login');
    await page.getByRole('button', { name: /Floor Waiter/i }).click();
    await expect(page).toHaveURL(/\/waiter\//);
    await expect(page.getByText(/Waiter Floor Hub/i)).toBeVisible();

    // Admin Modules: Menu, Reservations, Inventory, Customers, Settings
    await page.goto('/login');
    await page.getByRole('button', { name: /THE URBAN FORK — Owner \/ Admin/i }).click();
    await expect(page).toHaveURL(/\/admin\//);

    await page.getByRole('link', { name: 'Menu & Items', exact: true }).click();
    await expect(page.getByText('Avocado Dahi Puri')).toBeVisible();

    await page.getByRole('link', { name: 'Reservations', exact: true }).click();
    await expect(page.getByText('Meera Iyer')).toBeVisible();

    await page.getByRole('link', { name: 'Inventory', exact: true }).click();
    await expect(page.getByText('Malai Paneer').first()).toBeVisible();

    await page.getByRole('link', { name: 'Customers', exact: true }).click();
    await expect(page.getByText('Siddharth Malhotra')).toBeVisible();

    await page.getByRole('link', { name: 'Settings & Brand', exact: true }).click();
    await expect(page.getByText(/White-Label Branding/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('All 6 Table QR URLs (/menu?table=1..6) independently lock to their respective table', async ({
    browser,
  }) => {
    for (const tableNum of [1, 2, 3, 4, 5, 6]) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto(`http://localhost:5173/menu?table=${tableNum}`);
      await expect(page.getByText(`Ordering from Table ${tableNum}`)).toBeVisible();
      await expect(page.locator('select')).toHaveCount(0);
      await ctx.close();
    }

    // Verify 6 scannable QR codes sheet renders all 6 tables and tenant-scoped QR sheets work
    const ctx = await browser.newContext();
    const sheetPage = await ctx.newPage();
    await sheetPage.goto('http://localhost:5173/qr-codes');
    for (const tableNum of [1, 2, 3, 4, 5, 6]) {
      await expect(sheetPage.getByText(`TABLE ${tableNum}`, { exact: true })).toBeVisible();
    }
    await sheetPage.goto('http://localhost:5173/r/saffron-spice/qr-codes');
    await expect(sheetPage.getByText(/SAFFRON SPICE — Table QR Codes \(2\)/i)).toBeVisible();
    await expect(sheetPage.getByText('TABLE S1', { exact: true })).toBeVisible();
    await expect(sheetPage.getByText('TABLE S2', { exact: true })).toBeVisible();
    await ctx.close();
  });

  test('Table 3 multiple orders show live status on /menu?table=3 and settle together in POS', async ({
    browser,
  }) => {
    const custCtx = await browser.newContext();
    const custPage = await custCtx.newPage();

    // Round 1 on Table 3: Add item -> verify - 1 + quantity stepper appears -> increment to 2 and decrement back to 1
    await custPage.goto('http://localhost:5173/menu?table=3');
    await expect(custPage.getByText('Ordering from Table 3')).toBeVisible();
    await custPage.getByRole('button', { name: '+ Add' }).first().click();
    await custPage.getByRole('button', { name: 'Add to Order' }).click();
    const firstQtyBadge = custPage.locator('span[aria-label$="quantity"]').first();
    await expect(firstQtyBadge).toHaveText('1');
    await custPage.getByRole('button', { name: /Increase .* quantity/i }).first().click();
    await expect(firstQtyBadge).toHaveText('2');
    await custPage.getByRole('button', { name: /Decrease .* quantity/i }).first().click();
    await expect(firstQtyBadge).toHaveText('1');
    await custPage.getByRole('button', { name: /Item.*in Cart/i }).click();
    await custPage.getByRole('button', { name: 'Submit Order to Kitchen' }).click();
    await expect(custPage).toHaveURL(/\/order\//);

    // Return to /menu?table=3 for Round 2 -> Round 1 live status is visible immediately
    await custPage.goto('http://localhost:5173/menu?table=3');
    await expect(custPage.getByText('Current Orders for Table 3')).toBeVisible();
    await custPage.getByRole('button', { name: '+ Add' }).nth(1).click();
    await custPage.getByRole('button', { name: 'Add to Order' }).click();
    await custPage.getByRole('button', { name: /Item.*in Cart/i }).click();
    await custPage.getByRole('button', { name: 'Submit Order to Kitchen' }).click();
    await expect(custPage).toHaveURL(/\/order\//);

    // Verify /menu?table=3 now shows both orders & live Running Total
    await custPage.goto('http://localhost:5173/menu?table=3');
    await expect(custPage.getByText('Current Orders for Table 3')).toBeVisible();
    await expect(custPage.getByText(/Running Total/i)).toBeVisible();
    await expect(custPage.getByRole('link', { name: 'Track' })).toHaveCount(2);

    // Staff opens Cashier & POS -> Open Bills -> settles Table 3 consolidated bill in 1 payment
    const staffCtx = await browser.newContext();
    const staffPage = await staffCtx.newPage();
    await staffPage.goto('http://localhost:5173/login');
    await staffPage.getByLabel(/Email/i).fill('admin@urbanfork.demo');
    await staffPage.getByLabel(/Password/i).fill('DemoPassword!123');
    await staffPage.getByRole('button', { name: /Sign In/i }).click();
    await expect(staffPage).toHaveURL(/\/admin\//);

    await staffPage.getByRole('link', { name: /Cashier & POS/i }).click();
    await expect(staffPage).toHaveURL(/\/pos\//);

    await staffPage.getByRole('button', { name: /Open Bills & Receipts/i }).click();
    await expect(staffPage.getByText('Active Table Bills (Consolidated)')).toBeVisible();
    await expect(staffPage.getByText(/2 orders:/i).first()).toBeVisible();

    const t3BillCard = staffPage
      .locator('section', { hasText: 'Active Table Bills' })
      .locator('div', { hasText: 'Table T3' })
      .first();
    await expect(t3BillCard).toBeVisible();
    await t3BillCard.getByRole('button', { name: 'Settle Table Bill' }).click();
    await expect(staffPage.getByText(/Settle Table T3 Bill/i)).toBeVisible();
    await staffPage.getByRole('button', { name: /Confirm & Issue Combined Receipt/i }).click();

    await expect(staffPage.getByText('Consolidated Table Tax Invoice & Receipt')).toBeVisible();
    await expect(staffPage.getByText('COMBINED GRAND TOTAL')).toBeVisible();
    await staffPage.getByRole('button', { name: 'Close modal' }).click();

    // Waiter App shows automatic Table T3 cleaning notification -> clicking Cleaned & Make Available sets T3 back to AVAILABLE
    await staffPage.getByRole('link', { name: 'Back to Admin' }).click();
    await expect(staffPage).toHaveURL(/\/admin\//);
    await staffPage.getByRole('link', { name: /Waiter App/i }).click();
    await expect(staffPage).toHaveURL(/\/waiter\//);

    const cleaningAlerts = staffPage.locator('section[aria-label="Table cleaning notifications"]');
    await expect(cleaningAlerts).toBeVisible();
    const t3CleaningCard = cleaningAlerts.locator('div.rounded-xl', { hasText: 'Table T3' }).first();
    await expect(t3CleaningCard).toBeVisible();
    await t3CleaningCard.getByRole('button', { name: /Cleaned & Make Available/i }).click();

    const t3FloorCard = staffPage
      .locator('section', { hasText: 'All Tables' })
      .locator('div.rounded-2xl', { hasText: 'Table T3' })
      .first();
    await expect(t3FloorCard.getByText('AVAILABLE')).toBeVisible();

    await staffCtx.close();
    await custCtx.close();
  });
});
