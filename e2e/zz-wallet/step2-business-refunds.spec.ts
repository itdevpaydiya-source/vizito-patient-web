import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'child_process';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
// 8 Dec step 2: business-side cancels refund everything incl the Rs10 fee and give no free rebook; home visit review shows Free rebook.
test.describe.configure({ timeout: 480000, });
const API = 'http://localhost:3000';
const SH = 'D:/Vizito-latest6/shots/step2-refunds/';
const shot = (page: Page, n: string) => page.screenshot({ path: SH + n + '.jpeg', type: 'jpeg', quality: 40 });
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);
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
  const today = page.getByRole('radio', { name: 'Today' });
  const late = at.getDate() !== new Date().getDate() || !(await today.isVisible().catch(() => false));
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

const txOf = (id: string) => sql('SELECT t.gross_amount, t.patient_fee, t.refund_keep, t.status FROM transactions t JOIN blood_requests r ON r.booking_id = t.booking_id WHERE r.id = ? ORDER BY t.created_at DESC LIMIT 1', [id])[0];

const day = (n: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function place(request: APIRequestContext, P: any, patient: any) {
  const products = [4]; // the one local product with a live delivery agent (min 3 days)
  let last = '';
  for (const id of products) {
    const r = await request.post(`${API}/rental/patient/orders`, { headers: P, data: { product_id: id, quantity: 1, start_date: day(1), end_date: day(4), use_wallet: true,
      delivery_address: { recipientName: patient.fullName, phone: patient.mobile, addressLine: 'Flat 4, Road 2, Madhapur', city: 'Hyderabad', pincode: '500084' } } });
    last += ` | ${id}: ${r.status()} ${(await r.text()).slice(0, 160)}`;
    if (r.ok()) {
      const b = await (await request.get(`${API}/rental/patient/orders/mine`, { headers: P })).json();
      const o = (b.data ?? b.items ?? b)[0];
      return (await request.get(`${API}/rental/patient/orders/${o.id}`, { headers: P })).json();
    }
  }
  throw new Error(last);
}
const CAT = 'D:/Vizito-latest6/vizito-replica-backend/vizito-catalogue';
const catExecRaw = (q: string, args: any[]) => execFileSync('node', ['-e', `require('dotenv').config({quiet:true});const m=require('mysql2/promise');(async()=>{const e=process.env;const c=await m.createConnection({host:e.DATABASE_HOST,port:+(e.DATABASE_PORT||3306),user:e.DATABASE_USER,password:e.DATABASE_PASSWORD,database:e.DATABASE_NAME});const [r]=await c.query(process.argv[1],JSON.parse(process.argv[2]));console.log(JSON.stringify(r));c.end()})()`, q, JSON.stringify(args)], { cwd: CAT }).toString();
const catExec = (q: string, args: any[]) => JSON.parse(catExecRaw(q, args));
const DOC = { id: 'f91916a3-a294-4771-a8b6-6f14fcc475d0', phone: '9848012347' };
const ADDR = { line: 'Flat 304, Green Meadows, Road No 10', area: 'Banjara Hills', city: 'Hyderabad', pincode: '500034', pin: { lat: 17.4435, lng: 78.3882 } };

const used = new Set<string>();
async function freeSlot(request: APIRequestContext, P: any) {
  for (let i = 1; i < 14; i++) {
    const d = new Date(Date.now() + i * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
    const offer = await (await request.get(`${API}/home-visits/doctors/${DOC.id}`, { headers: P, params: { date: d } })).json();
    const t = (offer.slots || []).find((s: string) => !used.has(d + s));
    if (t) { used.add(d + t); return { visit_date: d, visit_time: t }; }
  }
  throw new Error('No free home-visit slot for Dr. Ananya in 2 weeks');
}

async function partnerToken(request: APIRequestContext, partnerId: string) {
  const phone = String(sql('SELECT u.phone FROM vizito_auth.partners p JOIN vizito_auth.users u ON u.id = p.user_id WHERE p.id = ?', [partnerId])[0]?.phone ?? '');
  expect(phone, `owner phone for ${partnerId}`).not.toBe('');
  const sent = await (await request.post(`${API}/auth/send-otp`, { data: { phone } })).json();
  const v = await (await request.post(`${API}/auth/verify-otp`, { data: { phone, otp: sent.dev_otp } })).json();
  if (!v.requires_account_selection) return { Authorization: `Bearer ${v.access_token}` };
  const sel = await (await request.post(`${API}/auth/select-account`, { data: { login_token: v.login_token, partner_id: partnerId } })).json();
  return { Authorization: `Bearer ${sel.access_token}` };
}

test('ambulance: operator cancels a paid scheduled trip -> full ₹810 back incl fee, no free rebook', async ({ page, request }) => {
  const { uid, H } = await newPatient(page, request, 2000);
  const t1 = await bookScheduled(page, '₹810', /Vizito platform fee₹10/, 'amb-1');
  expect(bal(uid)).toBe(1190);
  let opId = String(sql('SELECT partner_id FROM ambulance_trips WHERE id = ?', [t1.id])[0].partner_id || '');
  if (!opId) { // open booking (no operator picked): fixture hands it to a local BLS operator, then the operator accepts for real
    opId = String(sql("SELECT f.partner_id FROM ambulance_fares f JOIN vizito_auth.partners p ON p.id = f.partner_id JOIN vizito_auth.users u ON u.id = p.user_id WHERE f.active = 1 AND f.vehicle_type = 'BLS' AND u.phone IS NOT NULL LIMIT 1")[0].partner_id);
    sql('UPDATE ambulance_trips SET partner_id = ? WHERE id = ?', [opId, t1.id]);
  }
  const O = await partnerToken(request, opId);
  const acc = await request.post(`${API}/ambulance/operator/trips/${t1.id}/accept`, { headers: O });
  console.log('ACCEPT', acc.status(), (await acc.text()).slice(0, 160));
  const c = await request.post(`${API}/ambulance/operator/trips/${t1.id}/cancel`, { headers: O, data: { reason: 'Vehicle broke down, cannot serve this trip' } });
  expect(c.ok(), await c.text()).toBeTruthy();
  await waitFor(() => bal(uid) === 2000);
  const r = await (await request.get(`${API}/ambulance/trips/mine/${t1.id}`, { headers: H })).json();
  console.log('AMB', JSON.stringify({ st: r.status, rs: r.refund_status, ra: r.refund_amount }));
  expect(Number(r.refund_amount)).toBe(810);
  const q = await (await request.get(`${API}/ambulance/quote`, { headers: H, params: { vehicle_type: t1.vehicle_type || 'BLS', pickup_lat: 17.46, pickup_lng: 78.36, drop_lat: 17.44, drop_lng: 78.38 } })).json();
  expect(q).toMatchObject({ fee_waived: false, patient_fee: 10 });
  await page.goto(`/ambulance-trips?open=${t1.id}`);
  await expect(page.getByText(/₹810/).first()).toBeVisible({ timeout: 30_000 });
  const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('AMB UI', body.match(/[^.]*refund[^.]*/gi)?.slice(0, 3));
  expect(body).not.toMatch(/fee is not refunded|not refunded/i);
  await expect(page.getByTestId('view-wallet-link').first()).toBeVisible();
  await shot(page, 'amb-2-operator-cancelled');
});

test('rental: provider declines a paid order -> everything back incl ₹10, no free rebook', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  setBal(uid, 50000);
  const o1 = await place(request, P, patient);
  const base = Number(o1.total_amount) + Number(o1.deposit_amount);
  expect(Number(o1.delivery_address.payment.patient_fee)).toBe(10);
  expect(bal(uid)).toBe(50000 - base - 10);
  const provider = String(catExec('SELECT provider_id FROM rental_products WHERE id = ?', [Number(o1.product_id ?? 4)])[0].provider_id);
  const R = await partnerToken(request, provider);
  const d = await request.post(`${API}/rental/partner/orders/${o1.id}/decline`, { headers: R, data: { reason: 'Item under maintenance this week' } });
  expect(d.ok(), await d.text()).toBeTruthy();
  await expect.poll(() => bal(uid), { timeout: 90_000, intervals: [3000] }).toBe(50000);
  const after = await (await request.get(`${API}/rental/patient/orders/${o1.id}`, { headers: P })).json();
  console.log('RENTAL', JSON.stringify(after.delivery_address?.payment?.refund));
  expect(await (await request.get(`${API}/rental/patient/orders/payment/fee`, { headers: P })).json()).toMatchObject({ platform_fee: 10, waived: false });
  await loginAsTestPatient(page, patient);
  await page.goto(`/equipment-rental/orders/${o1.id}`);
  await expect(page.getByText(/refunded to your Vizito wallet/).first()).toBeVisible({ timeout: 30_000 });
  const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('RENTAL UI', body.match(/[^.]*refund[^.]*/gi)?.slice(0, 3));
  expect(body).not.toMatch(/fee is not refunded|not refunded/i);
  await shot(page, 'rental-declined');
});

test('blood bank: centre cancels a paid request -> ₹260 back incl fee, no free rebook', async ({ page, request }) => {
  const first = await readyRequest(page, request);
  const { uid } = first;
  setBal(uid, 1000);
  await page.goto(`/blood-requests?open=${first.id}`);
  const pay = page.getByRole('region', { name: 'Pay processing charge' });
  await expect(pay).toContainText('₹260', { timeout: 30_000 });
  const done = page.waitForResponse((r) => r.url().includes(`/requests/mine/${first.id}/pay`) && r.request().method() === 'POST');
  await pay.getByRole('button', { name: 'Pay from wallet' }).click();
  expect((await done).ok()).toBeTruthy();
  expect(bal(uid)).toBe(740);
  const bankId = String(sql('SELECT bloodbank_partner_id FROM blood_requests WHERE id = ?', [first.id])[0].bloodbank_partner_id);
  const B = await partnerToken(request, bankId);
  const c = await request.post(`${API}/bloodbank/centre/requests/${first.id}/cancel`, { headers: B, data: { reason: 'Matching units expired, cannot issue' } });
  expect(c.ok(), await c.text()).toBeTruthy();
  await expect.poll(() => bal(uid), { timeout: 150_000, intervals: [3000] }).toBe(1000);
  expect(txOf(first.id)).toMatchObject({ status: 'Refunded' });
  expect(Number(txOf(first.id).refund_keep ?? 0)).toBe(0);
  expect(await (await request.get(`${API}/wallet/me/fee?kind=BLOODBANK`, { headers: first.H })).json()).toMatchObject({ platform_fee: 10, waived: false });
  await page.reload();
  await expect(page.getByText(/refunded to your wallet/i).first()).toBeVisible({ timeout: 30_000 });
  const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('BLOOD UI', body.match(/[^.]*refund[^.]*/gi)?.slice(0, 3));
  expect(body).not.toMatch(/platform fee not refunded/i);
  await shot(page, 'blood-centre-cancelled');
});

test('home visit: patient in-time cancel -> review of next visit shows Free rebook (waived), ₹1,000', async ({ browser, request }) => {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  setBal(uid, 2000);
  const slot = await freeSlot(request, P);
  const b = await (await request.post(`${API}/home-visits`, { headers: P, data: { doctor_partner_id: DOC.id, ...slot, reason: 'Fever and weakness for 3 days', address: ADDR, payment_mode: 'WALLET', use_wallet: true } })).json();
  expect(bal(uid)).toBe(990);
  const c = await request.post(`${API}/bookings/patient/${b.booking_id}/cancel`, { headers: P, data: { reason: 'Feeling better now' } });
  expect(c.ok(), await c.text()).toBeTruthy();
  await expect.poll(() => bal(uid), { timeout: 90_000, intervals: [3000] }).toBe(1990);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 }, baseURL: 'http://localhost:5174' }); const p = await ctx.newPage();
  await loginAsTestPatient(p, patient);
  await p.goto('/home-care?tab=doctor'); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Choose location' }).click();
  const dlg = p.locator('.sl-dialog, [role=dialog]').first();
  await dlg.getByLabel('Area or PIN code').fill('Banjara Hills, Hyderabad'); await dlg.getByRole('button', { name: 'Search' }).click();
  await dlg.getByRole('option').first().click(); await dlg.getByRole('button', { name: 'Apply location' }).click();
  const card = p.locator('article, li').filter({ hasText: 'Dr. Ananya Rao' }).filter({ has: p.getByRole('button', { name: 'Select' }) }).last();
  await card.getByRole('button', { name: 'Select' }).click(); await p.waitForTimeout(1500);
  await p.getByPlaceholder(/Father, 78/).fill('Mother, 72, fever and weakness for 3 days, cannot travel');
  await p.getByPlaceholder('Flat 101, Sai Residency').fill('Flat 304, Green Meadows, Road No 10');
  await p.locator('[aria-label="Visit time"] button, .hc2-slot').first().click().catch(async () => { await p.getByRole('button', { name: /\d{1,2}:\d{2} (AM|PM)/ }).first().click(); });
  await p.getByRole('button', { name: 'Continue to review' }).click(); await p.waitForTimeout(1500);
  const side = (await p.locator('aside').last().innerText()).replace(/\s+/g, ' ');
  console.log('HV REVIEW', side);
  await p.screenshot({ path: SH + 'hv-review-free-rebook.jpeg', type: 'jpeg', quality: 40 });
  expect(side).toContain('Free rebook (waived)');
  expect(side).toContain('₹1,000');
  expect(side).not.toContain('₹1,010');
  await ctx.close();
});
