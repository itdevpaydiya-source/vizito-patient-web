import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const SH = 'D:/Vizito-latest6/shots/view-wallet-walk/';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
// 8 Dec step 1: walk the View wallet link on pharmacy order detail + doctor home visit as the patient.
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
const DOC = { id: 'f91916a3-a294-4771-a8b6-6f14fcc475d0', phone: '9848012347' };
const ADDR = { line: 'Flat 304, Green Meadows, Road No 10', area: 'Banjara Hills', city: 'Hyderabad', pincode: '500034', pin: { lat: 17.4435, lng: 78.3882 } };

async function doctorToken(request: APIRequestContext) {
  const sent = await (await request.post(`${API}/auth/send-otp`, { data: { phone: DOC.phone } })).json();
  const v = await (await request.post(`${API}/auth/verify-otp`, { data: { phone: DOC.phone, otp: sent.dev_otp } })).json();
  if (!v.requires_account_selection) return { Authorization: `Bearer ${v.access_token}` };
  const sel = await (await request.post(`${API}/auth/select-account`, { data: { login_token: v.login_token, partner_id: DOC.id } })).json();
  return { Authorization: `Bearer ${sel.access_token}` };
}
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
const bal = async (request: APIRequestContext, P: any) => Number((await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance);
const waitBal = async (request: APIRequestContext, P: any, want: number) => { let b = await bal(request, P); for (let i = 0; i < 15 && b !== want; i++) { await wait(3000); b = await bal(request, P); } return b; };
async function followLink(page: Page, shot: string, balance: number) {
  const link = page.getByTestId('view-wallet-link').first();
  await expect(link).toBeVisible({ timeout: 20000 });
  await link.scrollIntoViewIfNeeded();
  await page.screenshot({ path: SH + shot + '-1-detail.jpeg', type: 'jpeg', quality: 40 });
  await link.click();
  await expect(page).toHaveURL(/\/wallet/);
  await expect(page.getByText(new RegExp('₹\\s?' + balance.toLocaleString('en-IN'))).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/refund/i).first()).toBeVisible();
  await page.screenshot({ path: SH + shot + '-2-wallet.jpeg', type: 'jpeg', quality: 40 });
}
test('pharmacy: cancelled by pharmacy -> order detail View wallet -> wallet shows refund', async ({ page, request }) => {
  ph = await makePharmacy(request);
  const { P, order, patient } = await patientWith(request, 500);
  expect((await request.post(`${API}/orders/${order.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } })).ok()).toBeTruthy();
  expect((await request.post(`${API}/orders/${order.id}/cancel`, { headers: ph.H, data: { reason: 'Out of stock' } })).ok()).toBeTruthy();
  expect(await waitBal(request, P, 500)).toBe(500);
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/pharmacy-orders/${order.id}`);
  await followLink(page, 'pharmacy', 500);
});
test('home visit: doctor declines -> visit card View wallet -> wallet shows refund', async ({ page, request }) => {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, 1010]);
  const slot = await freeSlot(request, P);
  const b = await (await request.post(`${API}/home-visits`, { headers: P, data: { doctor_partner_id: DOC.id, ...slot, reason: 'Fever and weakness for 3 days', address: ADDR, payment_mode: 'WALLET', use_wallet: true } })).json();
  expect(await bal(request, P)).toBe(0);
  const D = await doctorToken(request);
  expect((await request.post(`${API}/home-visits/${b.home_visit_id}/decline`, { headers: D, data: { reason: 'Not available that day' } })).ok()).toBeTruthy();
  expect(await waitBal(request, P, 1010)).toBe(1010);
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto('/home-care?tab=mine');
  await page.getByRole('tab', { name: 'Doctor visits' }).click();
  await expect(page.getByText('₹1,010 · Refunded')).toBeVisible({ timeout: 15000 });
  await followLink(page, 'homevisit', 1010);
});
