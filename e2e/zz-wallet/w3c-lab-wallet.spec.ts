import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
import { createTestPatient } from '../helpers/testAccount';
import { body, localDate } from '../helpers/bookingScreenFixtures';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Wallet W3c (lab): online lab booking = tests + Rs10 fee; the wallet pays first. FBS priced Rs120 -> total Rs130.
let lab: { L: any; labId: string; centreId: number; code: string };
async function makeLab(request: APIRequestContext) {
  const n = Date.now();
  const reg = await registerProviderAccount(request, API, { full_name: `QA Lab Owner ${lettersFor(n).slice(-5)}`, phone: `6${String(n).slice(-9)}`, email: `pw-wallet-lab-${n}@vizito.test`, date_of_birth: '1980-01-01', gender: 'female', provider_type_id: 7, password: 'PlaywrightTest123!', laboratoryName: `QA Wallet Lab ${lettersFor(n).slice(-5)}`, laboratoryRegNo: `TS-LAB-${n}`, authorizedPersonName: 'QA Lab Owner' });
  const L = { Authorization: `Bearer ${reg.access_token}` }, labId = reg.current_account.partner_id;
  const post = (path: string, data: any = {}, headers = L) => request.post(`${API}${path}`, { headers, data }).then(body);
  const centre = (await post('/facility/address-pricing', { name: `QA Centre ${n}`, facility_type: 'Laboratory', address_line_1: '1 QA Verification Road', city: 'Hyderabad', state: 'Telangana', pincode: '500081', phone: reg.user.phone || `6${String(n).slice(-9)}`, provider_type: 'Laboratory' })).facility;
  const master = await body(await request.get(`${API}/lab-tests`, { headers: L }));
  const fbs = master.find((t: any) => t.code === 'FBS');
  await body(await request.put(`${API}/lab-tests/offerings/me/${fbs.id}`, { headers: L, data: { price: 120 } }));
  await post(`/partners/${labId}/submit`);
  const ops = await body(await request.post(`${API}/auth/ops/login`, { data: { email: 'ops.support@vizito.test', password: 'OpsSupport123!' } }));
  await post(`/partners/ops/${labId}/review`, { action: 'Approve' }, { Authorization: `Bearer ${ops.access_token}` });
  return { L, labId, centreId: centre.id, code: fbs.code };
}
async function patientWith(request: APIRequestContext, balance: number) {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  expect(uid).not.toBe('');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  const av = await body(await request.get(`${API}/lab-orders/availability`, { headers: P, params: { lab_partner_id: lab.labId, location_id: lab.centreId, visit_type: 'LAB_VISIT' } }));
  const day = av.days.find((d: any) => d.date >= localDate(1) && d.slots.some((s: any) => s.available));
  const slot = day.slots.find((s: any) => s.available);
  const order = { lab_partner_id: lab.labId, location_id: lab.centreId, test_codes: [lab.code], visit_date: day.date, visit_time: slot.time };
  return { P, uid, order };
}
const bal = async (request: APIRequestContext, P: any) => (await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance;
const waitBal = async (request: APIRequestContext, P: any, want: number) => { let b = await bal(request, P); for (let i = 0; i < 12 && b !== want; i++) { await wait(4000); b = await bal(request, P); } return b; };

test.beforeAll(async ({ request }) => { lab = await makeLab(request); });

test('lab: wallet covers all -> booked PAID, no Razorpay; patient cancel returns Rs120, Rs10 kept', async ({ request }) => {
  const { P, uid, order } = await patientWith(request, 1000);
  const r = await request.post(`${API}/lab-orders`, { headers: P, data: { ...order, payment_mode: 'WALLET', use_wallet: true } });
  const txt = await r.text(); console.log('book', r.status(), txt.slice(0, 160));
  expect(r.status()).toBe(201);
  const o = JSON.parse(txt);
  expect(o.payment_status).toBe('PAID');
  expect(await bal(request, P)).toBe(870);
  const [led] = sql("SELECT amount, source, reference, business_type FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT'", [uid]);
  expect([Number(led.amount), led.source, led.reference, led.business_type]).toEqual([130, 'PAYMENT', o.order_number, 'lab']);
  const [t] = sql('SELECT t.gross_amount, t.patient_fee, t.wallet_amount, t.payment_reference, b.total_amount, b.payment_mode FROM transactions t JOIN bookings b ON b.id = t.booking_id WHERE t.booking_id = ?', [o.booking_id]);
  expect([Number(t.gross_amount), Number(t.patient_fee), Number(t.wallet_amount), Number(t.total_amount), t.payment_mode]).toEqual([120, 10, 130, 130, 'WALLET']);
  expect(String(t.payment_reference)).toMatch(/^wallet:/);
  const c = await request.post(`${API}/lab-orders/${o.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  const ct = await c.json(); console.log('cancel', c.status(), JSON.stringify(ct).slice(0, 160));
  expect(ct.refund).toMatchObject({ status: 'REFUNDED', amount: 120 });
  expect(await waitBal(request, P, 990)).toBe(990);
});

test('lab: wallet short, no online payment -> 400 asks for the rest, wallet untouched', async ({ request }) => {
  const { P, order } = await patientWith(request, 50);
  const r = await request.post(`${API}/lab-orders`, { headers: P, data: { ...order, payment_mode: 'WALLET', use_wallet: true } });
  const txt = await r.text(); console.log('short', r.status(), txt.slice(0, 200));
  expect(r.status()).toBe(400);
  expect(txt).toContain('Pay the remaining ₹80');
  expect(await bal(request, P)).toBe(50);
  // Since the 6 Dec Ravi merge, patient lab bookings are online only: pay-at-lab is refused.
  const cash = await request.post(`${API}/lab-orders`, { headers: P, data: { ...order, payment_mode: 'CASH' } });
  expect(cash.status()).toBe(400);
  expect(await cash.text()).toContain('paid online only');
  expect(await bal(request, P)).toBe(50);
});

test('lab: lab cancels a wallet-paid order -> everything back incl. Rs10', async ({ request }) => {
  const { P, order } = await patientWith(request, 500);
  const o = await body(await request.post(`${API}/lab-orders`, { headers: P, data: { ...order, payment_mode: 'WALLET', use_wallet: true } }));
  expect(await bal(request, P)).toBe(370);
  const c = await request.post(`${API}/lab-orders/${o.id}/cancel`, { headers: lab.L, data: { reason: 'Analyser under maintenance' } });
  expect((await c.json()).refund).toMatchObject({ status: 'REFUNDED', amount: 130 });
  expect(await waitBal(request, P, 500)).toBe(500);
});

test('lab UI: review shows fee + wallet switch; full wallet books without Razorpay', async ({ page, request }) => {
  const { loginAsTestPatient, createTestPatient: mk } = await import('../helpers/testAccount');
  const patient = await mk(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 1000, NOW()) ON DUPLICATE KEY UPDATE balance = 1000', [uid]);
  const av = await body(await request.get(`${API}/lab-orders/availability`, { headers: P, params: { lab_partner_id: lab.labId, location_id: lab.centreId, visit_type: 'LAB_VISIT' } }));
  const day = av.days.find((d: any) => d.date >= localDate(1) && d.slots.some((s: any) => s.available));
  const slot = day.slots.find((s: any) => s.available);
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/lab-tests?step=3&tests=${lab.code}&lab=${lab.labId}&centre=${lab.centreId}&date=${day.date}&time=${slot.time}&visit=LAB_VISIT`);
  for (let i = 0; i < 3 && !(await page.getByRole('heading', { name: 'Review & pay' }).isVisible()); i++) {
    await page.waitForTimeout(1500);
    const next = page.getByRole('button', { name: /^Continue/ }).last();
    if (await next.isVisible()) await next.click();
  }
  await page.screenshot({ path: '../shots/wallet-w3c/lab-0-reached.jpg', type: 'jpeg', quality: 40 });
  await expect(page.getByRole('heading', { name: 'Review & pay' })).toBeVisible();
  await page.getByRole('radio', { name: /Pay online securely/ }).check();
  await expect(page.getByText('Platform fee', { exact: true })).toBeVisible();
  await expect(page.getByText('Use Vizito wallet (₹1,000 available)')).toBeVisible();
  await expect(page.locator('.wpp-deduct')).toContainText('−₹130');
  await expect(page.getByText('Paid fully from wallet')).toBeVisible();
  await page.screenshot({ path: '../shots/wallet-w3c/lab-1-review-full.jpg', type: 'jpeg', quality: 40, fullPage: true });
  await page.getByRole('switch', { name: 'Use Vizito wallet' }).uncheck({ force: true });
  await expect(page.getByRole('button', { name: /Pay ₹130 and confirm booking/ }).first()).toBeVisible();
  await page.getByRole('switch', { name: 'Use Vizito wallet' }).check({ force: true });
  await page.getByRole('button', { name: 'Confirm and book' }).first().click();
  await expect(page).toHaveURL(/lab-tests\/booked\//, { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: '../shots/wallet-w3c/lab-2-booked.jpg', type: 'jpeg', quality: 40, fullPage: true });
  expect(await bal(request, P)).toBe(870);
  console.log('booked page text:', (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(-700));
});
