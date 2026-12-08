import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/wallet-w5/fee-${n}.jpg`, type: 'jpeg', quality: 40 });
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);

/** A wallet-paid scheduled trip (no Razorpay), then turned into a cancelled trip with an approved ₹300 fee, unpaid. */
async function feeTrip(page: Page, request: APIRequestContext) {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  setBal(uid, 5000);
  const H = { Authorization: 'Bearer ' + patient.token, 'Idempotency-Key': 'w5b-' + Date.now() };
  const at = new Date(Date.now() + 90 * 60_000).toISOString();
  const r = await request.post(`${API}/ambulance/trips`, { headers: H, data: {
    policy_accepted: true, use_wallet: true, pickup_address: 'Kondapur, Hyderabad', drop_address: 'Hitech City, Hyderabad',
    latitude: 17.4699, longitude: 78.3578, pickup_source: 'PIN', pickup_confirmed: true, drop_latitude: 17.4435, drop_longitude: 78.3772,
    mobility: 'WALKING', vehicle_type: 'BLS', contact_phone: '9876500011', transfer_type: 'DISCHARGE', scheduled_at: at, attendants: 1 } });
  const trip = await r.json();
  expect(r.ok(), JSON.stringify(trip)).toBeTruthy();
  // Reference gap fix: the booking's wallet debit carries the trip number.
  const deb = sql("SELECT reference FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT' ORDER BY created_at DESC LIMIT 1", [uid])[0];
  expect(deb.reference).toBe(trip.trip_number);
  sql(`UPDATE ambulance_trips SET status = 'CANCELLED', fee_status = 'APPROVED', charge_kind = 'CANCELLATION_FEE', final_fare = 300, payment_status = 'UNPAID',
       payment_reference = NULL, payment_idempotency_key = NULL, wallet_paid = 0, refund_status = NULL, refund_amount = NULL, cancel_charge = NULL, prepaid = 0, paid_amount = NULL, paid_at = NULL WHERE id = ?`, [trip.id]);
  await loginAsTestPatient(page, patient);
  return { uid, trip };
}

test('cancellation fee ₹300 paid fully from the wallet', async ({ page, request }) => {
  const { uid, trip } = await feeTrip(page, request);
  setBal(uid, 1000);
  await page.goto(`/ambulance-trips?open=${trip.id}`);
  await expect(page.getByRole('switch', { name: 'Use Vizito wallet' }).first()).toBeChecked({ timeout: 30_000 });
  const btn = page.getByRole('button', { name: 'Pay from wallet' }).first();
  await btn.scrollIntoViewIfNeeded();
  await shot(page, '1-wallet-only');
  const paid = page.waitForResponse((r) => r.url().includes(`/ambulance/trips/mine/${trip.id}/pay`) && r.request().method() === 'POST');
  await btn.click();
  const res = await paid;
  const t = await res.json();
  expect(res.ok(), JSON.stringify(t)).toBeTruthy();
  console.log('FEE WALLET', JSON.stringify({ ps: t.payment_status, w: t.wallet_paid }));
  expect(t.payment_status).toBe('PAID_ONLINE');
  expect(bal(uid)).toBe(700);
  const row = sql("SELECT reference, note FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT' ORDER BY created_at DESC LIMIT 1", [uid])[0];
  expect(row.reference).toBe(trip.trip_number);
  expect(row.note).toMatch(/cancellation fee/);
  await expect(page.getByRole('heading', { name: 'Cancellation fee paid' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('₹300 paid from your Vizito wallet.')).toBeVisible();
  await shot(page, '2-wallet-paid');
});

test('cancellation fee ₹300: wallet ₹100 + Razorpay ₹200', async ({ page, request }) => {
  const { uid, trip } = await feeTrip(page, request);
  setBal(uid, 100);
  await page.goto(`/ambulance-trips?open=${trip.id}`);
  const btn = page.getByRole('button', { name: 'Pay ₹200' }).first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.scrollIntoViewIfNeeded();
  await shot(page, '3-split');
  const paid = page.waitForResponse((r) => r.url().includes(`/ambulance/trips/mine/${trip.id}/pay`) && r.request().method() === 'POST', { timeout: 180_000 });
  await btn.click();
  const rz = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(6000);
  await rz.getByText(/Netbanking|Net Banking/i).first().click();
  await page.waitForTimeout(2000);
  const popupP = page.waitForEvent('popup', { timeout: 30000 });
  await rz.getByText(/Canara Bank|Punjab National Bank|IDBI/i).first().click({ force: true });
  await page.waitForTimeout(1500);
  const payBtn = rz.getByRole('button', { name: /Pay/ }).last();
  if (await payBtn.isVisible().catch(() => false)) await payBtn.click();
  const popup = await popupP;
  await popup.waitForLoadState();
  await popup.getByRole('button', { name: /Success/i }).click();
  const res = await paid;
  const t = await res.json();
  expect(res.ok(), JSON.stringify(t)).toBeTruthy();
  console.log('FEE SPLIT', JSON.stringify({ ps: t.payment_status, w: t.wallet_paid }));
  expect(t.payment_status).toBe('PAID_ONLINE');
  expect(bal(uid)).toBe(0);
  const db = sql('SELECT wallet_paid, payment_reference FROM ambulance_trips WHERE id = ?', [trip.id])[0];
  expect(Number(db.wallet_paid)).toBe(100);
  expect(String(db.payment_reference)).not.toMatch(/^wallet:/);
  await expect(page.getByText('(Vizito wallet ₹100 + online ₹200)', { exact: false })).toBeVisible({ timeout: 20_000 });
  await shot(page, '4-split-paid');
});
