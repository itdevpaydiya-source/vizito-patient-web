import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 420000, mode: 'serial' });
const API = 'http://localhost:3000';
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/wallet-w5/amb-${n}.jpg`, type: 'jpeg', quality: 40 });
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);

async function newPatient(page: Page, request: APIRequestContext, wallet: number) {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, wallet, wallet]);
  await loginAsTestPatient(page, patient);
  return { uid, H: { Authorization: 'Bearer ' + patient.token } };
}
async function choosePoint(page: Page, kind: 'Pickup' | 'Destination', query: string) {
  await page.getByRole('button', { name: new RegExp(`^${kind}: not set`) }).click();
  const dialog = page.getByRole('dialog', { name: kind === 'Pickup' ? 'Set the pickup point' : 'Set the destination' });
  await dialog.getByLabel(kind === 'Pickup' ? 'Search the pickup place' : 'Search a hospital, clinic or address').fill(query);
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  const results = dialog.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('button').first()).toBeVisible({ timeout: 60_000 });
  await results.getByRole('button').first().click();
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole('button', { name: new RegExp(`Confirm ${kind.toLowerCase()}`) }).click();
}
/** Older step-by-step form buttons: click only if present. */
async function opt(page: Page, name: string) { const b = page.getByRole('button', { name, exact: true }).first(); if (await b.isVisible().catch(() => false) && (await b.getAttribute('aria-pressed')) !== 'true') await b.click(); }
/** Waits for the prepaid worker (runs each minute) to settle the refund. */
async function waitFor(fn: () => boolean, ms = 150_000) { await expect.poll(fn, { timeout: ms, intervals: [3000] }).toBe(true); }

test('scheduled ambulance: wallet ₹100 + Razorpay ₹700, cancel → ₹800 back to wallet', async ({ page, request }) => {
  const { uid, H } = await newPatient(page, request, 100);
  await page.goto('/book-ambulance?transfer=DISCHARGE');
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad');
  await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  const at = new Date(Date.now() + 75 * 60_000);
  await page.getByRole('radio', { name: 'Today' }).click();
  await page.getByLabel('Pickup time').fill(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await opt(page, 'Continue');
  await opt(page, 'Myself');
  await opt(page, 'Can walk');
  await expect(page.getByText('₹800', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByLabel(/I have read and accept/).check();
  const sw = page.getByRole('switch', { name: 'Use Vizito wallet' });
  await expect(sw).toBeChecked();
  await expect(page.getByRole('button', { name: /Pay ₹700 and book/ }).first()).toBeVisible();
  await sw.scrollIntoViewIfNeeded();
  await shot(page, '1-sched-wallet-on');
  await sw.click({ force: true });
  await expect(page.getByRole('button', { name: /Pay ₹800 and book/ }).first()).toBeVisible();
  await shot(page, '2-sched-wallet-off');
  await sw.click({ force: true });
  const pay = page.getByRole('button', { name: /Pay ₹700 and book/ }).first();
  await expect(pay).toBeEnabled();

  const created = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/trips' && r.request().method() === 'POST', { timeout: 180_000 });
  await pay.click();
  const rz = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(6000);
  await shot(page, '3-sched-rzp');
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
  const res = await created;
  const trip = await res.json();
  expect(res.ok(), JSON.stringify(trip)).toBeTruthy();
  console.log('TRIP', JSON.stringify({ n: trip.trip_number, ps: trip.payment_status, paid: trip.paid_amount, w: trip.wallet_paid }));
  expect(trip.payment_status).toBe('PAID_ONLINE');
  expect(Number(trip.paid_amount)).toBe(800);
  expect(Number(trip.wallet_paid)).toBe(100);
  expect(bal(uid)).toBe(0);
  await expect(page.getByText(/Vizito wallet ₹100 \+ online ₹700/).first()).toBeVisible({ timeout: 60_000 });
  await shot(page, '4-sched-trip-paid-via');

  // Cancel before any operator takes it: the worker refunds all ₹800 to the wallet.
  const c = await request.post(`${API}/ambulance/trips/mine/${trip.id}/cancel`, { headers: H, data: { reason: 'W5 wallet test: plans changed, cancelling' } });
  expect(c.ok(), await c.text()).toBeTruthy();
  await waitFor(() => bal(uid) === 800);
  const t2 = await (await request.get(`${API}/ambulance/trips/mine/${trip.id}`, { headers: H })).json();
  console.log('REFUND', JSON.stringify({ rs: t2.refund_status, ra: t2.refund_amount, to: t2.refund_to }));
  expect(t2.refund_status).toBe('REFUNDED');
  expect(t2.refund_to).toBe('WALLET');
  await page.goto(`/ambulance-trips?open=${trip.id}`);
  await expect(page.getByText(/₹800 refunded to your Vizito wallet/).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('heading', { name: 'Refund' }).scrollIntoViewIfNeeded();
  await shot(page, '5-sched-refund-wallet');
  await page.goto('/wallet');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(trip.trip_number, { timeout: 20000 });
  await shot(page, '6-sched-wallet-ledger');
});

test('urgent ambulance: paid fully from wallet (no Razorpay), cancel → back to wallet', async ({ page, request }) => {
  const { uid, H } = await newPatient(page, request, 1000);
  await page.goto('/urgent-ambulance');
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad');
  await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await opt(page, 'Continue');
  await opt(page, 'Myself');
  await opt(page, 'Conscious');
  await opt(page, 'Can walk');
  const lm = page.getByLabel('Landmark or pickup instructions');
  if (await lm.isVisible().catch(() => false)) await lm.fill('W5 wallet test; no real transport.');
  await page.getByLabel(/I have read and accept/).check();
  await expect(page.getByText(/Paid fully from wallet/).first()).toBeVisible({ timeout: 60_000 });
  const pay = page.getByRole('button', { name: /Pay from wallet and book/ }).first();
  await expect(pay).toBeEnabled();
  await shot(page, '7-urgent-full-wallet');
  const created = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/urgent' && r.request().method() === 'POST', { timeout: 90_000 });
  await pay.click();
  const res = await created;
  const body = await res.json();
  console.log('URGENT', res.status(), JSON.stringify({ n: body.request_number, st: body.status, paid: body.paid_amount, w: body.wallet_paid, msg: body.message }));
  await expect(page.locator('iframe.razorpay-checkout-frame')).toHaveCount(0);
  if (!res.ok()) {
    // Refused after the wallet was charged: it must come straight back.
    await waitFor(() => bal(uid) === 1000, 20_000);
    await shot(page, '8-urgent-refused');
    return;
  }
  expect(Number(body.paid_amount)).toBe(800);
  expect(Number(body.wallet_paid)).toBe(800);
  expect(bal(uid)).toBe(200);
  await page.waitForTimeout(3000);
  await shot(page, '8-urgent-sent');
  if (body.can_cancel) {
    const c = await request.post(`${API}/ambulance/urgent/mine/${body.id}/cancel`, { headers: H });
    expect(c.ok(), await c.text()).toBeTruthy();
  }
  await waitFor(() => bal(uid) === 1000);
  const r2 = await (await request.get(`${API}/ambulance/urgent/mine/${body.id}`, { headers: H })).json();
  console.log('URGENT REFUND', JSON.stringify({ rs: r2.refund_status, to: r2.refund_to }));
  expect(r2.refund_to).toBe('WALLET');
  await page.goto('/wallet');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(body.request_number, { timeout: 20000 });
  await shot(page, '9-urgent-wallet-ledger');
});
