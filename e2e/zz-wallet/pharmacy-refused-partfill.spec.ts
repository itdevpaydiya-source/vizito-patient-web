import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'child_process';
import { createTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 8 Dec policy step 3: pharmacy refused at the door (refund = total - delivery fee) + part-fill (missing items refunded automatically).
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
const CAT = 'D:/Vizito-latest6/vizito-replica-backend/vizito-catalogue';
const catQ = (q: string, args: any[]) => JSON.parse(execFileSync('node', ['-e', `require('dotenv').config({quiet:true});const m=require('mysql2/promise');(async()=>{const e=process.env;const c=await m.createConnection({host:e.DATABASE_HOST,port:+(e.DATABASE_PORT||3306),user:e.DATABASE_USER,password:e.DATABASE_PASSWORD,database:e.DATABASE_NAME});const [r]=await c.query(process.argv[1],JSON.parse(process.argv[2]));console.log(JSON.stringify(r));c.end()})()`, q, JSON.stringify(args)], { cwd: CAT }).toString());
const PIN = '560001', DFEE = 40;
async function order(request: APIRequestContext, P: any, o: { delivery?: boolean; cash?: boolean; qty?: number }) {
  const r = await request.post(`${API}/orders`, { headers: P, data: {
    pharmacy_partner_id: ph.partnerId, payment_method: o.cash ? 'CASH' : 'UPI', items: [{ medicine_id: ph.medId, quantity: o.qty || 1 }],
    ...(o.delivery ? { fulfillment_type: 'DELIVERY', delivery_address_text: '12 MG Road, Ashok Nagar, Bengaluru', delivery_pincode: PIN } : { fulfillment_type: 'PICKUP' }) } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}
const payWallet = async (request: APIRequestContext, P: any, id: string) => { const r = await request.post(`${API}/orders/${id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } }); expect(r.ok(), await r.text()).toBeTruthy(); };
const act = async (request: APIRequestContext, path: string, data: any = {}) => { const r = await request.post(`${API}/orders/${path}`, { headers: ph.H, data }); return { ok: r.ok(), status: r.status(), body: await r.text() }; };
const pack = async (request: APIRequestContext, id: string, data: any = {}) => { expect((await act(request, `${id}/claim`)).ok).toBeTruthy(); const c = await act(request, `${id}/checkout`, data); expect(c.ok, c.body).toBeTruthy(); return JSON.parse(c.body); };
const mine = async (request: APIRequestContext, P: any, id: string) => (await request.get(`${API}/orders/${id}/mine`, { headers: P })).json();

test.beforeAll(async ({ request }) => {
  ph = await makePharmacy(request);
  const has = catQ('SELECT COUNT(*) n FROM pharmacy_profiles WHERE pharmacy_partner_id = ?', [ph.partnerId])[0].n;
  catQ(has ? 'UPDATE pharmacy_profiles SET drug_licence_20 = ? WHERE pharmacy_partner_id = ?' : 'INSERT INTO pharmacy_profiles (drug_licence_20, pharmacy_partner_id) VALUES (?, ?)', ['PW-DL20-TEST', ph.partnerId]);
  const r = await request.put(`${API}/orders/delivery-settings/me`, { headers: ph.H, data: { enabled: true, fee: DFEE, pincodes: [PIN], pickup_enabled: true } });
  expect(r.ok(), await r.text()).toBeTruthy();
});

test('refused at the door (paid online): stock back, total - delivery fee to wallet, pharmacy paid the delivery fee, no free rebook', async ({ request }) => {
  const { P } = await patientWith(request, 1000);
  const o = await order(request, P, { delivery: true });
  const total = Number(o.total_amount);
  expect(Number(o.delivery_fee)).toBe(DFEE);
  await payWallet(request, P, o.id);
  expect(await bal(request, P)).toBe(1000 - total - 10);
  await pack(request, o.id);
  // not yet with a delivery person -> refused is refused
  expect((await act(request, `${o.id}/refused`, {})).status).toBe(400);
  expect((await act(request, `${o.id}/dispatch`, { delivery_person_name: 'Ravi Kumar', delivery_person_phone: '9876543210' })).ok).toBeTruthy();
  const saleId = catQ('SELECT sale_id FROM orders WHERE id = ?', [o.id])[0].sale_id;
  const rf = await act(request, `${o.id}/refused`, { reason: 'Not at home, refused on call' });
  expect(rf.ok, rf.body).toBeTruthy();
  expect(await waitBal(request, P, 1000 - DFEE - 10)).toBe(1000 - DFEE - 10); // got total - delivery fee
  const row0 = catQ('SELECT status, payment_status, refused_at FROM orders WHERE id = ?', [o.id])[0];
  expect([row0.status, row0.payment_status, !!row0.refused_at]).toEqual(['CANCELLED', 'REFUNDED', true]);
  expect(catQ('SELECT status FROM sales WHERE id = ?', [saleId])[0].status).not.toBe('COMPLETED');
  const fee = sql("SELECT gross_amount, net_amount, settlement_status FROM transactions WHERE partner_id = ? AND consultation_type = 'Delivery fee (order refused)'", [ph.partnerId]);
  expect(fee.map((f: any) => [Number(f.net_amount), f.settlement_status])).toEqual([[DFEE, 'Available']]);
  const m = await mine(request, P, o.id);
  expect([m.refused, m.refund_amount]).toEqual([true, total - DFEE]);
  expect(m.timeline.at(-1).label).toBe('Refused at delivery');
  // refusal is not an in-time cancel: next order pays the Rs10
  const o2 = await order(request, P, {});
  expect((await (await request.get(`${API}/orders/${o2.id}/payment/fee`, { headers: P })).json()).waived).toBe(false);
});

test('refused at the door (cash): nothing collected, nothing refunded', async ({ request }) => {
  const { P } = await patientWith(request, 200);
  const o = await order(request, P, { delivery: true, cash: true });
  await pack(request, o.id);
  expect((await act(request, `${o.id}/dispatch`, { delivery_person_name: 'Ravi Kumar', delivery_person_phone: '9876543210' })).ok).toBeTruthy();
  expect((await act(request, `${o.id}/refused`, {})).ok).toBeTruthy();
  const r = catQ('SELECT status, payment_status FROM orders WHERE id = ?', [o.id])[0];
  expect([r.status, r.payment_status]).toEqual(['CANCELLED', 'PENDING']);
  await wait(2000);
  expect(await bal(request, P)).toBe(200);
});

test('part-fill (paid online): missing packs billed out + refunded to wallet once; later pharmacy cancel returns only the rest', async ({ request }) => {
  const { P } = await patientWith(request, 1000);
  const o = await order(request, P, { qty: 3 });
  const total = Number(o.total_amount), unit = total / 3;
  await payWallet(request, P, o.id);
  const start = 1000 - total - 10;
  expect(await bal(request, P)).toBe(start);
  const itemId = catQ('SELECT id FROM order_items WHERE order_id = ?', [o.id])[0].id;
  // validation: all missing / too many / unknown item
  expect((await act(request, `${o.id}/claim`)).ok).toBeTruthy();
  expect((await act(request, `${o.id}/checkout`, { unavailable: [{ order_item_id: itemId, quantity: 3 }] })).body).toContain('Decline the order instead');
  expect((await act(request, `${o.id}/checkout`, { unavailable: [{ order_item_id: itemId, quantity: 4 }] })).status).toBe(400);
  expect((await act(request, `${o.id}/checkout`, { unavailable: [{ order_item_id: 'nope', quantity: 1 }] })).status).toBe(400);
  const c = await act(request, `${o.id}/checkout`, { unavailable: [{ order_item_id: itemId, quantity: 1 }] });
  expect(c.ok, c.body).toBeTruthy();
  expect(await waitBal(request, P, start + unit)).toBe(start + unit);
  const r = catQ('SELECT o.unavailable_amount, o.unavailable_refund_ref, s.total_amount AS sale_total, i.unavailable_quantity FROM orders o JOIN sales s ON s.id = o.sale_id JOIN order_items i ON i.order_id = o.id WHERE o.id = ?', [o.id])[0];
  expect([Number(r.unavailable_amount), Number(r.sale_total), r.unavailable_quantity]).toEqual([unit, total - unit, 1]);
  expect(String(r.unavailable_refund_ref)).toMatch(/^wallet:/);
  const m = await mine(request, P, o.id);
  expect([m.unavailable_amount, m.unavailable_refunded, m.items[0].unavailable_quantity]).toEqual([unit, true, 1]);
  // pharmacy cancels before handover: everything else back (incl Rs10), the part never twice
  expect((await act(request, `${o.id}/cancel`, { reason: 'Could not deliver' })).ok).toBeTruthy();
  expect(await waitBal(request, P, 1000)).toBe(1000);
  expect(sql("SELECT COUNT(*) n FROM wallet_ledger WHERE idempotency_key = ?", [`pharmacy-partrefund:${o.id}`])[0].n).toBe(1);
});

test('part-fill (cash): sale is smaller, patient pays less at handover, no wallet credit', async ({ request }) => {
  const { P } = await patientWith(request, 0);
  const o = await order(request, P, { qty: 2, cash: true });
  const total = Number(o.total_amount), unit = total / 2;
  const itemId = catQ('SELECT id FROM order_items WHERE order_id = ?', [o.id])[0].id;
  await pack(request, o.id, { unavailable: [{ order_item_id: itemId, quantity: 1 }] });
  const r = catQ('SELECT o.unavailable_amount, o.unavailable_refund_ref, s.total_amount AS sale_total FROM orders o JOIN sales s ON s.id = o.sale_id WHERE o.id = ?', [o.id])[0];
  expect([Number(r.unavailable_amount), r.unavailable_refund_ref, Number(r.sale_total)]).toEqual([unit, null, unit]);
  await wait(2000);
  expect(await bal(request, P)).toBe(0);
});
