import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'child_process';
import { createTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Wallet W3c (pharmacy): online payment = order total + Rs10 fee; the wallet pays first (catalogue -> booking internal debit).
let ph: { H: any; partnerId: string; medId: string };
async function makePharmacy(request: APIRequestContext) {
  const n = Date.now();
  const reg = await registerProviderAccount(request, API, { full_name: 'PW Wallet Pharmacist', phone: `8${String(n).slice(-9)}`, email: `pw-wallet-ph-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 6, password: 'PlaywrightTest123!', pharmacyName: `PW Wallet Pharmacy ${n}` });
  const doc = await registerProviderAccount(request, API, { full_name: `PW Wallet Doctor ${lettersFor(n)}`, phone: `7${String(n).slice(-9)}`, email: `pw-wallet-doc-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 5, password: 'PlaywrightTest123!', medicalRegNo: `PW-WAL-${n}`, qualification: 'MBBS', specialization: 'General Medicine', experience: 4 });
  const H = { Authorization: `Bearer ${reg.access_token}` };
  const category = await (await standardCategoryResponse(request)).json();
  const med = await (await request.post(`${API}/medicines`, { headers: { Authorization: `Bearer ${doc.access_token}` }, data: { medicine_name: `PW Wallet Med ${n}`, generic_name: `Walletamol ${n}`, strength: '500', dosage_form: 'Tablet', category_id: category.id, mrp: 100, requires_prescription: false } })).json();
  const st = await request.post(`${API}/medicine-stock`, { headers: H, data: { medicine_id: med.id, batch_number: `PWW${n}`, expiry_date: '2028-01-01', quantity_received: 50, mrp: 100 } });
  expect(st.ok(), `stock ${st.status()} ${await st.text()} med ${JSON.stringify(med).slice(0,200)}`).toBeTruthy();
  const partnerId = reg.current_account.partner_id;
  await request.post(`${API}/partners/${partnerId}/submit`, { headers: H });
  const ops = await (await request.post(`${API}/auth/ops/login`, { data: { email: 'ops.support@vizito.test', password: 'OpsSupport123!' } })).json();
  const ap = await request.post(`${API}/partners/ops/${partnerId}/review`, { headers: { Authorization: `Bearer ${ops.access_token}` }, data: { action: 'Approve' } });
  expect(ap.ok(), await ap.text()).toBeTruthy();
  return { H, partnerId, medId: med.id };
}
async function patientWith(request: APIRequestContext, balance: number) {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  expect(uid).not.toBe('');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  const r = await request.post(`${API}/orders`, { headers: P, data: { pharmacy_partner_id: ph.partnerId, fulfillment_type: 'PICKUP', payment_method: 'UPI', items: [{ medicine_id: ph.medId, quantity: 1 }] } });
  expect(r.ok(), await r.text()).toBeTruthy();
  const order = await r.json();
  return { P, uid, order, total: Number(order.total_amount), patient };
}
const bal = async (request: APIRequestContext, P: any) => (await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance;
const waitBal = async (request: APIRequestContext, P: any, want: number) => { let b = await bal(request, P); for (let i = 0; i < 12 && b !== want; i++) { await wait(3000); b = await bal(request, P); } return b; };
// Catalogue DB read (booking's DB user cannot see catalogue tables); reads catalogue .env, never prints it.
const CAT = 'D:/Vizito-latest6/vizito-replica-backend/vizito-catalogue';
const row = (id: string) => JSON.parse(execFileSync('node', ['-e', `require('dotenv').config({quiet:true});const m=require('mysql2/promise');(async()=>{const e=process.env;const c=await m.createConnection({host:e.DATABASE_HOST,port:+(e.DATABASE_PORT||3306),user:e.DATABASE_USER,password:e.DATABASE_PASSWORD,database:e.DATABASE_NAME});const [r]=await c.query('SELECT status, payment_status, payment_method, payment_reference, patient_fee, wallet_amount, refund_reference_id FROM orders WHERE id = ?',[process.argv[1]]);console.log(JSON.stringify(r[0]||null));c.end()})()`, id], { cwd: CAT }).toString());

test.beforeAll(async ({ request }) => { ph = await makePharmacy(request); });

test('pharmacy: wallet pays all -> PAID via WALLET; patient cancel returns total, Rs10 kept', async ({ request }) => {
  const { P, uid, order, total } = await patientWith(request, 1000);
  const r = await request.post(`${API}/orders/${order.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } });
  const txt = await r.text(); console.log('pay', r.status(), txt.slice(0, 200));
  expect(r.ok()).toBeTruthy();
  expect(JSON.parse(txt).payment_status).toBe('PAID');
  const o = row(order.id);
  expect([o.payment_status, o.payment_method, Number(o.patient_fee), Number(o.wallet_amount)]).toEqual(['PAID', 'WALLET', 10, total + 10]);
  expect(String(o.payment_reference)).toMatch(/^wallet:/);
  expect(await bal(request, P)).toBe(1000 - total - 10);
  const [led] = sql("SELECT amount, source, business_type FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT'", [uid]);
  expect([Number(led.amount), led.source, led.business_type]).toEqual([total + 10, 'PAYMENT', 'pharmacy']);
  // repeat pay is refused and moves no money
  const again = await request.post(`${API}/orders/${order.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } });
  expect(again.ok()).toBeFalsy();
  const c = await request.post(`${API}/orders/${order.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  console.log('cancel', c.status(), (await c.text()).slice(0, 160));
  expect(c.ok()).toBeTruthy();
  expect(await waitBal(request, P, 990)).toBe(990);
  expect(row(order.id).payment_status).toBe('REFUNDED');
});

test('pharmacy: wallet short, no online payment -> 400 asks for the rest, wallet untouched', async ({ request }) => {
  const { P, order, total } = await patientWith(request, 30);
  const r = await request.post(`${API}/orders/${order.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } });
  const txt = await r.text(); console.log('short', r.status(), txt.slice(0, 200));
  expect(r.status()).toBe(400);
  expect(txt).toContain(`Pay the remaining ₹${(total + 10 - 30).toLocaleString('en-IN')}`);
  expect(await bal(request, P)).toBe(30);
  expect(row(order.id).payment_status).not.toBe('PAID');
});

test('pharmacy: pharmacy cancels a wallet-paid order -> everything back incl. Rs10', async ({ request }) => {
  const { P, order, total } = await patientWith(request, 500);
  expect((await request.post(`${API}/orders/${order.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } })).ok()).toBeTruthy();
  expect(await bal(request, P)).toBe(500 - total - 10);
  const c = await request.post(`${API}/orders/${order.id}/cancel`, { headers: ph.H, data: { reason: 'Out of stock' } });
  console.log('ph cancel', c.status(), (await c.text()).slice(0, 160));
  expect(c.ok()).toBeTruthy();
  expect(await waitBal(request, P, 500)).toBe(500);
});

test('pharmacy UI: pay dialog shows fee + wallet; wallet pays all; detail shows Paid via + cancel text', async ({ page, request }) => {
  const { loginAsTestPatient } = await import('../helpers/testAccount');
  const { P, order, total, patient } = await patientWith(request, 1000);
  const shots = 'D:/Vizito-latest6/shots/wallet-w3c';
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/pharmacy-orders/${order.id}`);
  await page.getByRole('button', { name: /Pay now/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Platform fee', { exact: true })).toBeVisible();
  await expect(dlg.getByText(/Use Vizito wallet \(₹1,000 available\)/)).toBeVisible();
  await expect(dlg.getByText('Paid fully from wallet')).toBeVisible();
  await dlg.screenshot({ path: `${shots}/ph-1-pay-dialog.jpeg`, type: 'jpeg', quality: 40 });
  // switch off -> Razorpay amount = total + fee
  await dlg.getByRole('switch', { name: 'Use Vizito wallet' }).uncheck({ force: true });
  await expect(dlg.getByRole('button', { name: `Pay ₹${total + 10}.00` })).toBeVisible();
  await dlg.getByRole('switch', { name: 'Use Vizito wallet' }).check({ force: true });
  await dlg.getByRole('button', { name: 'Pay from wallet' }).click();
  await expect(dlg).toBeHidden({ timeout: 15000 });
  await expect(page.getByText(`Vizito wallet ₹${total + 10}.00`).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Platform fee', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `${shots}/ph-2-order-paid.jpeg`, type: 'jpeg', quality: 40 });
  expect(await bal(request, P)).toBe(1000 - total - 10);
  await page.getByRole('button', { name: 'Cancel order' }).first().click();
  await expect(page.getByText(`₹${total}.00 will go back to your Vizito wallet. The ₹10.00 platform fee is not refunded.`)).toBeVisible();
  await page.screenshot({ path: `${shots}/ph-3-cancel-dialog.jpeg`, type: 'jpeg', quality: 40 });
  await page.keyboard.press('Escape');
  await page.goto('/pharmacy-orders');
  await expect(page.getByText(`₹${total + 10}.00`).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('incl. platform fee').first()).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(/â|Ã/); // no broken ₹ / dashes
  await page.screenshot({ path: `${shots}/ph-4-orders-list.jpeg`, type: 'jpeg', quality: 40 });
});
