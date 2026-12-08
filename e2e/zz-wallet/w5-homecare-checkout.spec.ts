import { test, expect, type Page } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000 });
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/wallet-w5/co-${n}.jpg`, type: 'jpeg', quality: 40 });

// W5 walk: home care agency checkout in the real UI. Wallet switch on/off, then wallet ₹100 + real Razorpay test payment for the rest.
test('home care checkout: wallet switch + wallet part + Razorpay rest', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 100, NOW()) ON DUPLICATE KEY UPDATE balance = 100', [uid]);
  await loginAsTestPatient(page, patient);
  await page.goto('/home-care?tab=nursing');
  await page.waitForTimeout(3000);
  const pin = page.locator('#hc2-pin');
  if (await pin.isVisible().catch(() => false)) { await pin.fill('500081'); await page.getByRole('button', { name: 'Check' }).click(); await page.waitForTimeout(2500); }
  await shot(page, '1-service');
  await page.getByRole('button', { name: /Choose agency/ }).click();
  await page.getByRole('button', { name: /^Select .* and continue$/ }).first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('radio').filter({ hasText: /./ }).first().click();
  const slot = page.locator('.hc2-slot-grid button').first();
  if (await slot.isVisible().catch(() => false)) await slot.click();
  await shot(page, '2-details');
  await page.getByRole('button', { name: /Continue to review/ }).click();
  const save = page.getByRole('button', { name: 'Save address' });
  if (await save.isVisible({ timeout: 3000 }).catch(() => false)) {
    await page.getByLabel('House / flat and street').fill('Flat 12, Lake View Apts');
    await page.getByLabel('Area', { exact: true }).fill('Madhapur');
    await page.getByLabel('City', { exact: true }).fill('Hyderabad');
    await save.click();
    await page.waitForTimeout(1000);
    await shot(page, '2b-after-address');
    if (await save.isVisible().catch(() => false)) throw new Error('address sheet still open');
    await page.getByRole('button', { name: /Continue to review/ }).click();
  }
  await page.waitForTimeout(2500);
  await shot(page, '3-review');
  const sw = page.getByRole('switch', { name: 'Use Vizito wallet' });
  await expect(sw).toBeChecked();
  await expect(page.locator('.hc2-price-card')).toContainText('Platform fee');
  await expect(page.locator('.hc2-price-card')).toContainText('₹510');
  await expect(page.getByRole('button', { name: /^Confirm and pay ₹410 / })).toBeVisible();
  await sw.click({ force: true });
  await expect(page.getByRole('button', { name: /^Confirm and pay ₹510 / })).toBeVisible();
  await shot(page, '4-wallet-off');
  await sw.click({ force: true });
  await expect(page.getByRole('button', { name: /^Confirm and pay ₹410 / })).toBeVisible();

  await page.getByRole('button', { name: /^Confirm and pay ₹410 / }).click();
  const rz = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(6000);
  await shot(page, '5-rzp-open');
  await rz.getByText('Netbanking', { exact: true }).first().click();
  await page.waitForTimeout(2000);
  const popupP = page.waitForEvent('popup', { timeout: 30000 });
  await rz.getByText('Canara Bank', { exact: true }).first().click({ force: true });
  await page.waitForTimeout(1500);
  const payBtn = rz.getByRole('button', { name: /Pay/ }).last();
  if (await payBtn.isVisible().catch(() => false)) await payBtn.click();
  const popup = await popupP;
  await popup.waitForLoadState();
  await popup.getByRole('button', { name: /Success/i }).click();
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeHidden({ timeout: 60000 });
  await page.waitForTimeout(4000);
  await expect(page.getByText(/Vizito wallet ₹100 \+ online ₹410/).first()).toBeVisible({ timeout: 20000 });
  await shot(page, '6-confirmed');

  const P = { Authorization: 'Bearer ' + patient.token };
  const mine = await (await request.get('http://localhost:3000/home-care/orders/mine', { headers: P })).json();
  const o = (Array.isArray(mine) ? mine : (mine.items ?? mine.rows ?? []))[0];
  if (!o) console.log('MINE', JSON.stringify(mine).slice(0, 300));
  console.log('ORDER', JSON.stringify({ n: o.order_number, st: o.status, ps: o.payment_status, pm: o.payment_mode, t: o.total_amount, w: o.wallet_amount }));
  expect(o.payment_status).toBe('PAID');
  expect(Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0].balance)).toBe(0);
  await page.goto(`/home-care?tab=mine&open=${o.id}`);
  const via = page.getByText(/Vizito wallet ₹100 \+ Net ?banking ₹410/i).first();
  await expect(via).toBeVisible({ timeout: 20000 });
  await via.scrollIntoViewIfNeeded();
  await shot(page, '7-order-paid-via');
  await expect(page.getByText('Vizito platform fee').first()).toBeVisible();
  await page.goto('/wallet');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(o.order_number, { timeout: 20000 });
  await shot(page, '8-wallet-ledger');
});
