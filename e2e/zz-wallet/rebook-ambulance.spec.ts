import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
// Policy 8 Dec, ambulance: ₹10 Vizito fee on top of the fare; patient in-time cancel = fare back, ₹10 kept;
// that cancel gives ONE free rebook (fee ₹0) on the next ambulance booking within 7 days; the free booking makes no new one.
test.describe.configure({ timeout: 480000, mode: 'serial' });
const API = 'http://localhost:3000';
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/rebook-amb/${n}.jpg`, type: 'jpeg', quality: 40 });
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
async function opt(page: Page, name: string) { const b = page.getByRole('button', { name, exact: true }).first(); if (await b.isVisible().catch(() => false) && (await b.getAttribute('aria-pressed')) !== 'true') await b.click(); }
async function waitFor(fn: () => boolean, ms = 150_000) { await expect.poll(fn, { timeout: ms, intervals: [3000] }).toBe(true); }

/** Scheduled booking paid fully from the wallet. Checks the price card shows `total` and the fee row text. */
async function bookScheduled(page: Page, total: string, feeText: RegExp, n: string) {
  await page.goto('/book-ambulance?transfer=DISCHARGE');
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad');
  await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  const at = new Date(Date.now() + 75 * 60_000);
  const late = at.getDate() !== new Date().getDate(); // after ~22:45 the 75-min pickup is tomorrow
  await page.getByRole('radio', { name: late ? 'Tomorrow' : 'Today' }).click();
  await page.getByLabel('Pickup time').fill(late ? '10:00' : `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await opt(page, 'Continue'); await opt(page, 'Myself'); await opt(page, 'Can walk');
  await expect(page.locator('.sb-price-total b')).toHaveText(total, { timeout: 60_000 });
  await expect(page.locator('.sb-price-rows')).toContainText(feeText);
  await page.getByLabel(/I have read and accept/).check();
  await page.locator('.sb-price').scrollIntoViewIfNeeded();
  await shot(page, `${n}-price`);
  const created = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/trips' && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByRole('button', { name: /Pay from wallet and book/ }).first().click();
  const res = await created;
  const trip = await res.json();
  expect(res.ok(), JSON.stringify(trip)).toBeTruthy();
  return trip;
}

test('scheduled: ₹810 with fee → cancel keeps ₹10 → free rebook ₹800 once → fee back', async ({ page, request }) => {
  const { uid, H } = await newPatient(page, request, 2000);
  const t1 = await bookScheduled(page, '₹810', /Vizito platform fee₹10 · not refunded if you cancel/, '1');
  console.log('T1', JSON.stringify({ n: t1.trip_number, paid: t1.paid_amount, fee: t1.patient_fee }));
  expect(Number(t1.paid_amount)).toBe(810);
  expect(Number(t1.patient_fee)).toBe(10);
  expect(bal(uid)).toBe(1190);

  // Cancel dialog in the UI: shows the ₹800 refund to the wallet and the kept fee.
  await page.goto(`/ambulance-trips?open=${t1.id}`);
  await page.getByRole('button', { name: /^Cancel (trip|booking)/ }).first().click();
  await expect(page.locator('.amb2-cx-refund')).toContainText('₹800', { timeout: 30_000 });
  await expect(page.locator('.amb2-cx-refund')).toContainText('₹10 Vizito platform fee is not refunded');
  await shot(page, '2-cancel-dialog');
  await page.keyboard.press('Escape');
  const c = await request.post(`${API}/ambulance/trips/mine/${t1.id}/cancel`, { headers: H, data: { reason: 'Rebook test: plans changed, cancelling' } });
  expect(c.ok(), await c.text()).toBeTruthy();
  await waitFor(() => bal(uid) === 1990);
  const r1 = await (await request.get(`${API}/ambulance/trips/mine/${t1.id}`, { headers: H })).json();
  expect(r1.refund_status).toBe('REFUNDED');
  expect(Number(r1.refund_amount)).toBe(800);

  // Free rebook: fee waived, ₹800.
  const t2 = await bookScheduled(page, '₹800', /Free rebook \(waived\)/, '3-rebook');
  expect(Number(t2.paid_amount)).toBe(800);
  expect(Number(t2.patient_fee)).toBe(0);
  expect(bal(uid)).toBe(1190);
  expect(sql("SELECT COUNT(*) n FROM wallet_fee_waivers WHERE source_txn_id = ?", [`amb:${t1.id}`])[0].n).toBe(1);

  // Cancel the free booking: all ₹800 back, and NO new free rebook (it had no fee).
  const c2 = await request.post(`${API}/ambulance/trips/mine/${t2.id}/cancel`, { headers: H, data: { reason: 'Rebook test: second cancel here' } });
  expect(c2.ok(), await c2.text()).toBeTruthy();
  await waitFor(() => bal(uid) === 1990);
  const q = await (await request.get(`${API}/ambulance/quote`, { headers: H, params: { vehicle_type: t1.vehicle_type, pickup_lat: t1.pickup_pin?.lat ?? 17.46, pickup_lng: t1.pickup_pin?.lng ?? 78.36, drop_lat: 17.44, drop_lng: 78.38 } })).json();
  console.log('Q3', JSON.stringify({ fee: q.patient_fee, waived: q.fee_waived, amount: q.amount, fare: q.fare_amount }));
  expect(q.patient_fee).toBe(10);
  expect(q.fee_waived).toBe(false);
  await page.goto('/wallet');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(t2.trip_number, { timeout: 20000 });
  await shot(page, '4-wallet');
});

test('urgent: ₹810 from wallet, cancel before accept → ₹800 back, ₹10 kept, next quote free', async ({ page, request }) => {
  const { uid, H } = await newPatient(page, request, 1000);
  await page.goto('/urgent-ambulance');
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad');
  await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await opt(page, 'Continue'); await opt(page, 'Myself'); await opt(page, 'Conscious'); await opt(page, 'Can walk');
  const lm = page.getByLabel('Landmark or pickup instructions');
  if (await lm.isVisible().catch(() => false)) await lm.fill('Rebook test; no real transport.');
  await expect(page.locator('.sb-price-total b')).toHaveText('₹810', { timeout: 60_000 });
  await page.getByLabel(/I have read and accept/).check();
  await shot(page, '5-urgent-price');
  const created = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/urgent' && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByRole('button', { name: /Pay from wallet and book/ }).first().click();
  const res = await created;
  const body = await res.json();
  console.log('URGENT', res.status(), JSON.stringify({ n: body.request_number, st: body.status, paid: body.paid_amount, fee: body.patient_fee }));
  expect(res.ok(), JSON.stringify(body)).toBeTruthy();
  expect(Number(body.paid_amount)).toBe(810);
  expect(bal(uid)).toBe(190);
  if (body.status !== 'OPEN') test.skip(true, `request went ${body.status}; patient cancel path not reachable`);
  const c = await request.post(`${API}/ambulance/urgent/mine/${body.id}/cancel`, { headers: H });
  expect(c.ok(), await c.text()).toBeTruthy();
  await waitFor(() => bal(uid) === 990);
  const q = await (await request.get(`${API}/ambulance/quote`, { headers: H, params: { vehicle_type: 'BLS', pickup_lat: 17.46, pickup_lng: 78.36, drop_lat: 17.44, drop_lng: 78.38 } })).json();
  console.log('Q', JSON.stringify(q));
  expect(q.fee_waived).toBe(true);
  expect(q.patient_fee).toBe(0);
  // 7-day window: 8 days old -> fee back; 6 days old -> still free.
  const quote = async () => (await (await request.get(`${API}/ambulance/quote`, { headers: H, params: { vehicle_type: 'BLS', pickup_lat: 17.46, pickup_lng: 78.36, drop_lat: 17.44, drop_lng: 78.38 } })).json());
  sql('UPDATE ambulance_urgent_requests SET updated_at = NOW() - INTERVAL 8 DAY WHERE id = ?', [body.id]);
  expect(await quote()).toMatchObject({ fee_waived: false, patient_fee: 10 });
  sql('UPDATE ambulance_urgent_requests SET updated_at = NOW() - INTERVAL 6 DAY WHERE id = ?', [body.id]);
  expect((await quote()).fee_waived).toBe(true);
});
