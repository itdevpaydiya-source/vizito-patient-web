import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const SH = '../shots/wallet-w5/hc-';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const j = async (r: any) => { const t = await r.text(); if (!r.ok()) throw new Error(`${r.status()} ${t}`); return t ? JSON.parse(t) : {}; };

// Wallet W5 (home care agency, Ravi's domain): wallet pays first, Razorpay the rest, + ₹10 Vizito fee (policy 8 Dec):
// patient in-time cancel refunds the price only; the next home care booking within 7 days is fee-free once.
// A live local agency from the patient's own catalogue (same list the Home Care screen shows).
async function agency(request: APIRequestContext, P: any) {
  const cat = await j(await request.get(`${API}/home-care/catalogue?pincode=500081`, { headers: P }));
  const svc = (cat.services || []).find((s: any) => s.kind === 'VISIT' && Number(s.price) > 300);
  expect(svc, 'a live home care visit service in 500081').toBeTruthy();
  return svc;
}
async function patientWith(request: APIRequestContext, balance: number) {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  return { patient, P, uid };
}
const day = (n: number) => new Date(Date.now() + n * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const order = (s: any, extra: any) => ({ service_id: s.id, sessions: 1, start_date: day(3), start_time: '10:00', address: { line: 'Flat 12, Lake View Apts', area: 'Madhapur', city: 'Hyderabad', pincode: '500081', pin: { lat: 17.44, lng: 78.38 } }, care_needs: 'Daily wound dressing after knee surgery, diabetic.', ...extra });
const bal = async (request: APIRequestContext, P: any) => Number((await j(await request.get(`${API}/wallet/me`, { headers: P }))).balance);

test('home care: fully paid from wallet, shown as wallet, cancel refunds to wallet with notification', async ({ page, request }) => {
  const { patient, P, uid } = await patientWith(request, 0);
  const s = await agency(request, P), price = Number(s.price);
  sql('UPDATE wallet_accounts SET balance = ? WHERE patient_user_id = ?', [price + 500, uid]);
  const o = await j(await request.post(`${API}/home-care/orders`, { headers: P, data: order(s, { payment_mode: 'WALLET', use_wallet: true }) }));
  expect(o.payment_status).toBe('PAID'); expect(o.payment_mode).toBe('WALLET');
  expect(await bal(request, P)).toBe(490); // price + ₹10 fee
  const led = (await j(await request.get(`${API}/wallet/me/ledger?page_size=5`, { headers: P }))).items?.[0] ?? (await j(await request.get(`${API}/wallet/me/ledger?page_size=5`, { headers: P }))).rows?.[0];
  expect(led).toMatchObject({ type: 'DEBIT', business_type: 'home_care', reference: o.order_number });

  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/home-care?tab=mine&open=${o.id}`);
  const pay = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Payment details' }) }).last();
  await expect(pay.getByRole('definition').filter({ hasText: /^Wallet$/ })).toBeVisible({ timeout: 20000 });
  await expect(pay.getByText('Download receipt')).toBeVisible();
  await expect(page.getByText(/Cash at visit/)).toHaveCount(0);
  await page.screenshot({ path: SH + '1-paid-by-wallet.jpg', type: 'jpeg', quality: 40 });

  await j(await request.post(`${API}/home-care/orders/${o.id}/cancel`, { headers: P, data: { reason: 'Family will manage' } }));
  let b = 0; for (let i = 0; i < 12 && b !== price + 490; i++) { await wait(4000); b = await bal(request, P); }
  expect(b).toBe(price + 490); // price back, Vizito keeps ₹10
  await page.goto('/wallet');
  const top = page.locator('.wlt-table tbody tr').first();
  await expect(top).toContainText('Cancelled by you'); await expect(top).toContainText(o.order_number); await expect(top).toContainText('Refund – Home care');
  await page.goto('/notifications');
  await expect(page.getByText(new RegExp(`₹${price.toLocaleString('en-IN')} refunded to your Vizito wallet`)).first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'View wallet' }).first()).toBeVisible();
  await expect(page.getByText(`₹${price.toLocaleString('en-IN')}.00`, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: SH + '2-refund-notification.jpg', type: 'jpeg', quality: 40 });

  // Free rebook: the next home care booking is fee-free once; the one after pays the fee again.
  const fee = await j(await request.get(`${API}/wallet/me/fee?kind=HOME_CARE`, { headers: P }));
  expect(fee).toMatchObject({ platform_fee: 0, waived: true });
  await page.goto('/home-care'); // (UI fee line is walked in w5-homecare-checkout)
  const o2 = await j(await request.post(`${API}/home-care/orders`, { headers: P, data: order(s, { start_date: day(5), payment_mode: 'WALLET', use_wallet: true }) }));
  expect(o2.payment_status).toBe('PAID');
  expect(await bal(request, P)).toBe(490); // price only, no fee
  expect((await j(await request.get(`${API}/wallet/me/fee?kind=HOME_CARE`, { headers: P }))).platform_fee).toBe(10);
  // Cancelling the fee-free booking refunds its price and does NOT create another free rebook.
  await j(await request.post(`${API}/home-care/orders/${o2.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } }));
  b = 0; for (let i = 0; i < 12 && b !== price + 490; i++) { await wait(4000); b = await bal(request, P); }
  expect(b).toBe(price + 490);
  expect((await j(await request.get(`${API}/wallet/me/fee?kind=HOME_CARE`, { headers: P }))).platform_fee).toBe(10);
  // A home care cancel never waives the fee for another service type.
  expect((await j(await request.get(`${API}/wallet/me/fee?kind=LAB`, { headers: P }))).platform_fee).toBe(10);
});

test('home care: wallet short -> asks to pay the rest; unpaid Razorpay part is refused and wallet untouched', async ({ request }) => {
  const { P } = await patientWith(request, 100);
  const s = await agency(request, P), price = Number(s.price);
  const r = await request.post(`${API}/home-care/orders`, { headers: P, data: order(s, { payment_mode: 'WALLET', use_wallet: true }) });
  expect(r.status()).toBe(400); expect(await r.text()).toContain(`Pay the remaining ₹${(price + 10 - 100).toLocaleString('en-IN')} online`);
  expect(await bal(request, P)).toBe(100); // nothing taken
  // A fake (unsigned) Razorpay payment is refused before any wallet money moves.
  const f = await request.post(`${API}/home-care/orders`, { headers: P, data: order(s, { start_date: day(4), payment_mode: 'UPI', use_wallet: true, payment: { payment_method: 'UPI', upi_id: 'qa-care@upi' } }) });
  expect(f.status()).toBe(400); expect(await f.text()).toContain('Payment was not completed');
  expect(await bal(request, P)).toBe(100);
  // Real wallet + Razorpay split is walked in the home care checkout UI (next: w5-homecare-checkout walk).
});
