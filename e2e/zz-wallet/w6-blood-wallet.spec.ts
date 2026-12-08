import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/wallet-w6/blood-${n}.jpg`, type: 'jpeg', quality: 40 });
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);

/** A READY blood request with a ₹250 processing charge, unpaid, for a brand-new patient (cloned from an existing row). */
async function readyRequest(page: Page, request: APIRequestContext) {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  const src = sql('SELECT * FROM blood_requests ORDER BY created_at DESC LIMIT 1')[0];
  const id = randomUUID(), num = 'BR-W6-' + Date.now().toString(36).toUpperCase();
  const row: Record<string, unknown> = { ...src, id, request_number: num, requested_by_user_id: uid, patient_profile_id: patient.patientId, status: 'READY',
    charge_per_unit: 250, charge_total: 250, charge_currency: 'INR', payment_status: 'UNPAID', payment_path: null, payment_reference: null,
    payment_idempotency_key: null, booking_id: null, payment_preference: 'ONLINE', created_at: new Date(), updated_at: new Date() };
  for (const k of Object.keys(row)) if (typeof row[k] === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(row[k] as string)) row[k] = new Date(row[k] as string);
  const cols = Object.keys(row);
  sql(`INSERT INTO blood_requests (${cols.map((c) => '`' + c + '`').join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => row[c] instanceof Date ? (row[c] as Date).toISOString().slice(0, 19).replace('T', ' ') : row[c]));
  await loginAsTestPatient(page, patient);
  return { uid, id, num, H: { Authorization: 'Bearer ' + patient.token } };
}

test('blood processing charge ₹250 paid fully from the wallet; cancel → back to wallet', async ({ page, request }) => {
  const { uid, id, num, H } = await readyRequest(page, request);
  setBal(uid, 1000);
  await page.goto(`/blood-requests?open=${id}`);
  const btn = page.getByRole('button', { name: 'Pay from wallet' }).first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.scrollIntoViewIfNeeded();
  await shot(page, '1-wallet-only');
  const paid = page.waitForResponse((r) => r.url().includes(`/bloodbank/requests/mine/${id}/pay`) && r.request().method() === 'POST');
  await btn.click();
  const res = await paid;
  expect(res.ok(), await res.text()).toBeTruthy();
  expect(bal(uid)).toBe(740); // ₹250 + ₹10 Vizito fee
  const deb = sql("SELECT reference, business_type FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT' ORDER BY created_at DESC LIMIT 1", [uid])[0];
  expect(deb).toMatchObject({ reference: num, business_type: 'bloodbank' });
  expect(sql('SELECT payment_status FROM blood_requests WHERE id = ?', [id])[0].payment_status).toBe('PAID');
  await shot(page, '2-wallet-paid');
  // Cancel: the refund worker routes the whole ₹250 back to the wallet.
  const c = await request.post(`${API}/bloodbank/requests/mine/${id}/cancel`, { headers: H, data: { reason: 'W6 wallet test: no longer needed' } });
  console.log('CANCEL', c.status(), (await c.text()).slice(0, 200));
  expect(c.ok()).toBeTruthy();
  await expect.poll(() => bal(uid), { timeout: 150_000, intervals: [3000] }).toBe(990); // patient cancel keeps the ₹10 fee
});

test('blood processing charge ₹250: wallet ₹100 + Razorpay ₹150', async ({ page, request }) => {
  const { uid, id } = await readyRequest(page, request);
  setBal(uid, 100);
  await page.goto(`/blood-requests?open=${id}`);
  const btn = page.getByRole('button', { name: /Pay processing charge ₹160/ }).first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.scrollIntoViewIfNeeded();
  await shot(page, '3-split');
  const paid = page.waitForResponse((r) => r.url().includes(`/bloodbank/requests/mine/${id}/pay`) && r.request().method() === 'POST', { timeout: 180_000 });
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
  expect(res.ok(), await res.text()).toBeTruthy();
  expect(bal(uid)).toBe(0);
  const r = sql('SELECT payment_status, payment_reference FROM blood_requests WHERE id = ?', [id])[0];
  expect(r.payment_status).toBe('PAID');
  expect(String(r.payment_reference)).not.toMatch(/^wallet:/);
  await page.waitForTimeout(1500);
  await shot(page, '4-split-paid');
});
