import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'child_process';
import { createTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 8 Dec policy: pharmacy free rebook. Patient in-time cancel of a paid order -> next pharmacy order pays no Rs10 fee, once, within 7 days.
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
const catExec = (q: string, args: any[]) => execFileSync('node', ['-e', `require('dotenv').config({quiet:true});const m=require('mysql2/promise');(async()=>{const e=process.env;const c=await m.createConnection({host:e.DATABASE_HOST,port:+(e.DATABASE_PORT||3306),user:e.DATABASE_USER,password:e.DATABASE_PASSWORD,database:e.DATABASE_NAME});const [r]=await c.query(process.argv[1],JSON.parse(process.argv[2]));console.log(JSON.stringify(r));c.end()})()`, q, JSON.stringify(args)], { cwd: CAT }).toString();
const newOrder = async (request: APIRequestContext, P: any) => {
  const r = await request.post(`${API}/orders`, { headers: P, data: { pharmacy_partner_id: ph.partnerId, fulfillment_type: 'PICKUP', payment_method: 'UPI', items: [{ medicine_id: ph.medId, quantity: 1 }] } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
};
const quote = async (request: APIRequestContext, P: any, id: string) => (await request.get(`${API}/orders/${id}/payment/fee`, { headers: P })).json();
const payWallet = (request: APIRequestContext, P: any, id: string) => request.post(`${API}/orders/${id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } });

test.beforeAll(async ({ request }) => { ph = await makePharmacy(request); });

test('patient in-time cancel -> next pharmacy order fee 0, once; the one after pays Rs10', async ({ request }) => {
  const { P, order, total } = await patientWith(request, 1000);
  expect((await payWallet(request, P, order.id)).ok()).toBeTruthy();
  expect((await request.post(`${API}/orders/${order.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } })).ok()).toBeTruthy();
  expect(await waitBal(request, P, 990)).toBe(990); // total back, Rs10 kept
  const o2 = await newOrder(request, P);
  const q2 = await quote(request, P, o2.id);
  console.log('quote2', JSON.stringify(q2));
  expect([q2.platform_fee, q2.waived]).toEqual([0, true]);
  expect(q2.waiver?.valid_until).toBeTruthy();
  // a second open order sees the same quote until the first one claims it
  const o3 = await newOrder(request, P);
  expect((await quote(request, P, o3.id)).waived).toBe(true);
  const p2 = await payWallet(request, P, o2.id);
  expect(p2.ok(), await p2.text()).toBeTruthy();
  expect(Number(row(o2.id).patient_fee)).toBe(0);
  expect(await bal(request, P)).toBe(990 - total);
  // used once: o3 now pays the fee
  const q3 = await quote(request, P, o3.id);
  expect([q3.platform_fee, q3.waived]).toEqual([10, false]);
  expect((await payWallet(request, P, o3.id)).ok()).toBeTruthy();
  expect(Number(row(o3.id).patient_fee)).toBe(10);
  expect(await bal(request, P)).toBe(990 - total - total - 10);
  // cancelling the waived order (fee 0) does not create a new free rebook
  expect((await request.post(`${API}/orders/${o2.id}/cancel`, { headers: P, data: { reason: 'Again' } })).ok()).toBeTruthy();
  const o4 = await newOrder(request, P);
  expect((await quote(request, P, o4.id)).waived).toBe(false);
});

test('pharmacy cancel gives everything back but NO free rebook', async ({ request }) => {
  const { P, order } = await patientWith(request, 500);
  expect((await payWallet(request, P, order.id)).ok()).toBeTruthy();
  expect((await request.post(`${API}/orders/${order.id}/cancel`, { headers: ph.H, data: { reason: 'Out of stock' } })).ok()).toBeTruthy();
  expect(await waitBal(request, P, 500)).toBe(500);
  const o2 = await newOrder(request, P);
  expect((await quote(request, P, o2.id)).waived).toBe(false);
});

test('free rebook expires after 7 days', async ({ request }) => {
  const { P, order } = await patientWith(request, 500);
  expect((await payWallet(request, P, order.id)).ok()).toBeTruthy();
  expect((await request.post(`${API}/orders/${order.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } })).ok()).toBeTruthy();
  await waitBal(request, P, 490);
  const o2 = await newOrder(request, P);
  expect((await quote(request, P, o2.id)).waived).toBe(true);
  catExec('UPDATE orders SET cancelled_at = cancelled_at - INTERVAL 8 DAY WHERE id = ?', [order.id]);
  expect((await quote(request, P, o2.id)).waived).toBe(false);
  expect((await payWallet(request, P, o2.id)).ok()).toBeTruthy();
  expect(Number(row(o2.id).patient_fee)).toBe(10);
});

test('UI: pay dialog shows Free rebook (waived) and charges only the total', async ({ page, request }) => {
  const { loginAsTestPatient } = await import('../helpers/testAccount');
  const { P, order, total, patient } = await patientWith(request, 1000);
  expect((await payWallet(request, P, order.id)).ok()).toBeTruthy();
  expect((await request.post(`${API}/orders/${order.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } })).ok()).toBeTruthy();
  await waitBal(request, P, 990);
  const o2 = await newOrder(request, P);
  const shots = 'D:/Vizito-latest6/shots/rebook-pharmacy';
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/pharmacy-orders/${o2.id}`);
  await page.getByRole('button', { name: /Pay now/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Free rebook (waived)')).toBeVisible({ timeout: 15000 });
  await expect(dlg.getByText('₹0.00')).toBeVisible();
  await expect(dlg.getByText(`The total amount (₹${total}) will be deducted from your wallet.`)).toBeVisible();
  await dlg.screenshot({ path: `${shots}/1-pay-dialog-waived.jpeg`, type: 'jpeg', quality: 40 });
  await dlg.getByRole('button', { name: 'Pay from wallet' }).click();
  await expect(dlg).toBeHidden({ timeout: 15000 });
  await expect(page.getByText(`Vizito wallet ₹${total}.00`).first()).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: `${shots}/2-order-paid.jpeg`, type: 'jpeg', quality: 40 });
  // cancel dialog of a fee-free order must not mention a kept fee
  await page.getByRole('button', { name: 'Cancel order' }).first().click();
  const body = await page.locator('body').innerText();
  console.log('cancel text:', body.match(/[^\n]*wallet[^\n]*/gi)?.slice(0, 4));
  await page.screenshot({ path: `${shots}/3-cancel-dialog.jpeg`, type: 'jpeg', quality: 40 });
  expect(body).not.toMatch(/₹0\.00 platform fee|₹10\.00 platform fee is not refunded/);
  expect(await bal(request, P)).toBe(990 - total);
});
