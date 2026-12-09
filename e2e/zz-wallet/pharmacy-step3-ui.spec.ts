import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'child_process';
import { createTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PARTNER = 'http://localhost:5173';
const CAT = 'D:/Vizito-latest6/vizito-replica-backend/vizito-catalogue';
const catQ = (q: string, args: any[]) => JSON.parse(execFileSync('node', ['-e', `require('dotenv').config({quiet:true});const m=require('mysql2/promise');(async()=>{const e=process.env;const c=await m.createConnection({host:e.DATABASE_HOST,port:+(e.DATABASE_PORT||3306),user:e.DATABASE_USER,password:e.DATABASE_PASSWORD,database:e.DATABASE_NAME});const [r]=await c.query(process.argv[1],JSON.parse(process.argv[2]));console.log(JSON.stringify(r));c.end()})()`, q, JSON.stringify(args)], { cwd: CAT }).toString());
const PIN = '560001', DFEE = 40, shots = 'D:/Vizito-latest6/shots/pharmacy-step3';
let ph: { H: any; partnerId: string; medId: string; phone: string };

test.beforeAll(async ({ request }) => {
  const n = Date.now(), phone = `8${String(n).slice(-9)}`;
  const reg = await registerProviderAccount(request, API, { full_name: 'Anil Pharmacist', phone, email: `pw-s3-ph-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 6, password: 'PlaywrightTest123!', pharmacyName: `Sri Sai Medicals ${n}` });
  const doc = await registerProviderAccount(request, API, { full_name: `PW Step Doctor ${lettersFor(n)}`, phone: `7${String(n).slice(-9)}`, email: `pw-s3-doc-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 5, password: 'PlaywrightTest123!', medicalRegNo: `PW-S3-${n}`, qualification: 'MBBS', specialization: 'General Medicine', experience: 4 });
  const H = { Authorization: `Bearer ${reg.access_token}` };
  const category = await (await standardCategoryResponse(request)).json();
  const med = await (await request.post(`${API}/medicines`, { headers: { Authorization: `Bearer ${doc.access_token}` }, data: { medicine_name: `Pantocid 40 ${n}`, generic_name: `Pantoprazole ${n}`, strength: '40', dosage_form: 'Tablet', category_id: category.id, mrp: 120, requires_prescription: false } })).json();
  expect((await request.post(`${API}/medicine-stock`, { headers: H, data: { medicine_id: med.id, batch_number: `S3${n}`, expiry_date: '2028-01-01', quantity_received: 50, mrp: 120 } })).ok()).toBeTruthy();
  const partnerId = reg.current_account.partner_id;
  await request.post(`${API}/partners/${partnerId}/submit`, { headers: H });
  const ops = await (await request.post(`${API}/auth/ops/login`, { data: { email: 'ops.support@vizito.test', password: 'OpsSupport123!' } })).json();
  expect((await request.post(`${API}/partners/ops/${partnerId}/review`, { headers: { Authorization: `Bearer ${ops.access_token}` }, data: { action: 'Approve' } })).ok()).toBeTruthy();
  const has = catQ('SELECT COUNT(*) n FROM pharmacy_profiles WHERE pharmacy_partner_id = ?', [partnerId])[0].n;
  catQ(has ? 'UPDATE pharmacy_profiles SET drug_licence_20 = ? WHERE pharmacy_partner_id = ?' : 'INSERT INTO pharmacy_profiles (drug_licence_20, pharmacy_partner_id) VALUES (?, ?)', ['PW-DL20-TEST', partnerId]);
  expect((await request.put(`${API}/orders/delivery-settings/me`, { headers: H, data: { enabled: true, fee: DFEE, pincodes: [PIN], pickup_enabled: true } })).ok()).toBeTruthy();
  ph = { H, partnerId, medId: med.id, phone };
});

async function partnerLogin(page: import('@playwright/test').Page) {
  await page.goto(`${PARTNER}/auth/login`);
  const otpTab = page.getByRole('button', { name: 'Mobile OTP' });
  await otpTab.waitFor({ timeout: 15000 }).catch(() => undefined);
  if (await otpTab.isVisible()) await otpTab.click();
  await page.getByRole('textbox', { name: 'Mobile number or email' }).fill(ph.phone);
  const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes('/auth/send-otp')), page.getByRole('button', { name: 'Send OTP' }).click()]);
  const j = await res.json();
  await page.getByPlaceholder('Enter code').fill(j.dev_otp || j.otp);
  await page.getByRole('button', { name: 'Verify & Enter Dashboard' }).click();
  const cont = page.getByRole('button', { name: 'Continue to Dashboard' });
  await Promise.race([cont.waitFor({ timeout: 15000 }).catch(() => undefined), page.waitForURL(/dashboard/, { timeout: 15000 }).catch(() => undefined)]);
  if (await cont.isVisible()) await cont.click();
  await page.waitForURL(/dashboard/, { timeout: 15000 });
}

test('UI: part-fill at checkout + refused delivery, pharmacist and patient views', async ({ browser, request }) => {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 2000, NOW()) ON DUPLICATE KEY UPDATE balance = 2000', [uid]);
  const mk = async (qty: number) => {
    const r = await request.post(`${API}/orders`, { headers: P, data: { pharmacy_partner_id: ph.partnerId, payment_method: 'UPI', items: [{ medicine_id: ph.medId, quantity: qty }], fulfillment_type: 'DELIVERY', delivery_address_text: '12 MG Road, Ashok Nagar, Bengaluru', delivery_pincode: PIN } });
    expect(r.ok(), await r.text()).toBeTruthy();
    const o = await r.json();
    expect((await request.post(`${API}/orders/${o.id}/payment`, { headers: P, data: { payment_method: 'UPI', use_wallet: true } })).ok()).toBeTruthy();
    return o;
  };
  const a = await mk(3), b = await mk(1);
  const bal = async () => (await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance;
  const afterPay = await bal();

  // ---- pharmacist ----
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const pg = await ctx.newPage();
  await partnerLogin(pg);
  await pg.goto(`${PARTNER}/pharmacy-orders?orderId=${a.id}`);
  const dlg = pg.getByRole('dialog');
  await dlg.getByRole('button', { name: /Claim Order/ }).click();
  const sel = dlg.getByRole('combobox', { name: /Not available/ });
  await expect(sel).toBeVisible({ timeout: 15000 });
  await sel.selectOption('1');
  await expect(dlg.getByText(/₹120 goes back to the patient's Vizito wallet automatically\./)).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Checkout available items/ })).toBeVisible();
  await dlg.screenshot({ path: `${shots}/1-ph-partfill-before.jpeg`, type: 'jpeg', quality: 40 });
  await sel.selectOption('3');
  await expect(dlg.getByText(/Nothing in this order is available/)).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Checkout/ })).toBeDisabled();
  await sel.selectOption('1');
  await dlg.getByRole('button', { name: /Checkout available items/ }).click();
  await expect(dlg.getByText('1 not supplied · ₹240')).toBeVisible({ timeout: 15000 });
  await expect(dlg.getByText(/Not supplied \(refunded to patient wallet\)|Not supplied \(refund pending\)/)).toBeVisible();
  await dlg.screenshot({ path: `${shots}/2-ph-partfill-after.jpeg`, type: 'jpeg', quality: 40 });
  await dlg.getByRole('button', { name: 'Close' }).click();

  await pg.goto(`${PARTNER}/pharmacy-orders?orderId=${b.id}`);
  await dlg.getByRole('button', { name: /Claim Order/ }).click();
  await dlg.getByRole('button', { name: /Verify Stock & Checkout/ }).click();
  // before a delivery person is named there is no refused action
  await expect(dlg.getByRole('button', { name: 'Send with this delivery person' })).toBeVisible({ timeout: 15000 });
  await expect(dlg.getByRole('button', { name: /Patient refused delivery/ })).toHaveCount(0);
  await dlg.getByRole('textbox', { name: 'Delivery person name' }).fill('Ravi Kumar');
  await dlg.getByRole('textbox', { name: 'Delivery person mobile' }).fill('9876543210');
  await dlg.getByRole('button', { name: 'Send with this delivery person' }).click();
  await dlg.getByRole('button', { name: /Patient refused delivery/ }).click({ timeout: 15000 });
  await expect(dlg.getByText(`The patient gets ₹120 back in their Vizito wallet (order total minus the delivery fee).`)).toBeVisible();
  await expect(dlg.getByText(`You are paid the delivery fee of ₹${DFEE}.`)).toBeVisible();
  await dlg.getByRole('textbox', { name: 'What happened' }).fill('Said they bought it elsewhere');
  await dlg.screenshot({ path: `${shots}/3-ph-refused-confirm.jpeg`, type: 'jpeg', quality: 40 });
  await dlg.getByRole('button', { name: 'Confirm refused' }).click();
  await expect(dlg.getByText(/Refused at delivery: Patient refused the delivery: Said they bought it elsewhere/)).toBeVisible({ timeout: 15000 });
  await dlg.screenshot({ path: `${shots}/4-ph-refused-done.jpeg`, type: 'jpeg', quality: 40 });
  await ctx.close();

  // money: +120 (part) +120 (refused: 160 - 40)
  let now = await bal();
  for (let i = 0; i < 10 && now !== afterPay + 240; i++) { await wait(3000); now = await bal(); }
  expect(now).toBe(afterPay + 240);

  // ---- patient ----
  const { loginAsTestPatient } = await import('../helpers/testAccount');
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await loginAsTestPatient(page, patient);
  await page.goto(`/pharmacy-orders/${a.id}`);
  await expect(page.getByText('1 not available')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Not available (refunded to wallet)')).toBeVisible();
  await expect(page.getByText(/Some items were not available\. ₹120(\.00)? was added to your Vizito wallet\./)).toBeVisible();
  await page.screenshot({ path: `${shots}/5-pt-partfill.jpeg`, type: 'jpeg', quality: 40, fullPage: true });
  await page.goto(`/pharmacy-orders/${b.id}`);
  await expect(page.getByText(/You refused this delivery/).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Refund of ₹120(\.00)? sent to your Vizito wallet/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Refused at delivery').first()).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(/â|Ã|undefined|NaN/);
  await page.screenshot({ path: `${shots}/6-pt-refused.jpeg`, type: 'jpeg', quality: 40, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${shots}/7-pt-refused-390.jpeg`, type: 'jpeg', quality: 40 });
});
