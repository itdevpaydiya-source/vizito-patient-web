import { test, expect, type APIRequestContext, type Page, type Browser } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
import { standardCategoryResponse } from '../helpers/catalog';
import { body, localDate } from '../helpers/bookingScreenFixtures';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000', PARTNER = 'http://localhost:5173';
const SH = '../shots/walks-dec6/';
const shot = (p: Page, n: string) => p.screenshot({ path: SH + n + '.jpg', type: 'jpeg', quality: 40 });
const ops = async (r: APIRequestContext) => ({ Authorization: `Bearer ${(await body(await r.post(`${API}/auth/ops/login`, { data: { email: 'ops.support@vizito.test', password: 'OpsSupport123!' } }))).access_token}` });

async function partnerPage(browser: Browser, reg: any, type: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } }); const p = await ctx.newPage();
  const errors: string[] = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${PARTNER}/auth/login`);
  await p.evaluate(({ tok, pid, name, type }) => {
    localStorage.setItem('vizito_user', JSON.stringify({ partner_id: pid, role: type, partner_type: type, fullName: name, workspace_name: name, current_account: { partner_id: pid, provider_type: type, role: type, business_name: name }, is_staff: false, token: tok }));
    localStorage.setItem('vizito_token', tok);
  }, { tok: reg.access_token, pid: reg.current_account.partner_id, name: reg.current_account.business_name || 'QA', type });
  return { p, errors };
}

test('LAB: patient pays wallet Rs50 + Razorpay Rs80; lab sees the booking', async ({ page, request, browser }) => {
  const n = Date.now();
  const reg = await registerProviderAccount(request, API, { full_name: `QA Lab Owner ${lettersFor(n).slice(-5)}`, phone: `6${String(n).slice(-9)}`, email: `pw-walk-lab-${n}@vizito.test`, date_of_birth: '1980-01-01', gender: 'female', provider_type_id: 7, password: 'PlaywrightTest123!', laboratoryName: `QA Walk Lab ${lettersFor(n).slice(-5)}`, laboratoryRegNo: `TS-LAB-${n}`, authorizedPersonName: 'QA Lab Owner' });
  const L = { Authorization: `Bearer ${reg.access_token}` }, labId = reg.current_account.partner_id;
  const centre = (await body(await request.post(`${API}/facility/address-pricing`, { headers: L, data: { name: `QA Centre ${n}`, facility_type: 'Laboratory', address_line_1: '1 QA Verification Road', city: 'Hyderabad', state: 'Telangana', pincode: '500081', phone: `6${String(n).slice(-9)}`, provider_type: 'Laboratory' } }))).facility;
  const fbs = (await body(await request.get(`${API}/lab-tests`, { headers: L }))).find((t: any) => t.code === 'FBS');
  await body(await request.put(`${API}/lab-tests/offerings/me/${fbs.id}`, { headers: L, data: { price: 120 } }));
  await request.post(`${API}/partners/${labId}/submit`, { headers: L });
  await request.post(`${API}/partners/ops/${labId}/review`, { headers: await ops(request), data: { action: 'Approve' } });

  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 50, NOW()) ON DUPLICATE KEY UPDATE balance = 50', [uid]);
  const av = await body(await request.get(`${API}/lab-orders/availability`, { headers: P, params: { lab_partner_id: labId, location_id: centre.id, visit_type: 'LAB_VISIT' } }));
  const day = av.days.find((d: any) => d.date >= localDate(1) && d.slots.some((s: any) => s.available));
  const slot = day.slots.find((s: any) => s.available);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/lab-tests?step=3&tests=FBS&lab=${labId}&centre=${centre.id}&date=${day.date}&time=${slot.time}&visit=LAB_VISIT`);
  for (let i = 0; i < 3 && !(await page.getByRole('heading', { name: 'Review & pay' }).isVisible()); i++) {
    await page.waitForTimeout(1500); const next = page.getByRole('button', { name: /^Continue/ }).last(); if (await next.isVisible()) await next.click();
  }
  await page.getByRole('radio', { name: /Pay online securely/ }).check();
  await expect(page.locator('.wpp-deduct')).toContainText('−₹50');
  await shot(page, 'lab-1-review');
  await page.getByRole('button', { name: /Pay ₹80/ }).first().click();
  const rz = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(6000);
  await rz.getByText('Netbanking', { exact: true }).first().click(); await page.waitForTimeout(2000);
  const popupP = page.waitForEvent('popup', { timeout: 30000 });
  await rz.getByText('Canara Bank', { exact: true }).first().click({ force: true }); await page.waitForTimeout(1500);
  const payBtn = rz.getByRole('button', { name: /Pay/ }).last(); if (await payBtn.isVisible().catch(() => false)) await payBtn.click();
  const popup = await popupP; await popup.waitForLoadState(); await popup.getByRole('button', { name: /Success/i }).click();
  await expect(page).toHaveURL(/lab-tests\/booked\//, { timeout: 60000 }); await page.waitForTimeout(2000);
  await shot(page, 'lab-2-booked');
  const booked = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('BOOKED', booked.slice(0, 600));
  const [b] = sql("SELECT id, payment_status, total_amount FROM bookings WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 1", [uid]);
  const [t] = sql('SELECT wallet_amount, patient_fee, payment_reference FROM transactions WHERE booking_id = ?', [b.id]);
  console.log('DB', JSON.stringify(b), JSON.stringify(t));
  expect(b.payment_status).toBe('PAID'); expect(Number(b.total_amount)).toBe(130);
  expect(Number(t.wallet_amount)).toBe(50); expect(String(t.payment_reference)).toMatch(/^pay_/);
  expect(Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0].balance)).toBe(0);
  expect(errors).toEqual([]);

  // Lab side: the new booking shows on Appointments for that day.
  const { p, errors: le } = await partnerPage(browser, reg, 'laboratory');
  await p.goto(`${PARTNER}/lab-appointments`); await p.waitForLoadState('networkidle'); await p.waitForTimeout(2500);
  let txt = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  if (!txt.includes(patient.fullName ?? 'Priyanka')) { const up = p.getByRole('tab', { name: /Upcoming|All/ }).first(); if (await up.isVisible().catch(() => false)) { await up.click(); await p.waitForTimeout(2000); txt = (await p.locator('main').innerText()).replace(/\s+/g, ' '); } }
  console.log('LAB APPTS', txt.slice(0, 700));
  await shot(p, 'lab-3-partner');
  expect(txt).toMatch(/FBS|Fasting/i);
  expect(le).toEqual([]);
});

test('PHARMACY smoke: patient order reaches pharmacy Orders screen', async ({ request, browser }) => {
  const n = Date.now();
  const reg = await registerProviderAccount(request, API, { full_name: 'PW Walk Pharmacist', phone: `8${String(n).slice(-9)}`, email: `pw-walk-ph-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 6, password: 'PlaywrightTest123!', pharmacyName: `PW Walk Pharmacy ${n}` });
  const doc = await registerProviderAccount(request, API, { full_name: `PW Walk Doctor ${lettersFor(n)}`, phone: `7${String(n).slice(-9)}`, email: `pw-walk-doc-${n}@vizito.test`, date_of_birth: '1990-01-01', gender: 'male', provider_type_id: 5, password: 'PlaywrightTest123!', medicalRegNo: `PW-WLK-${n}`, qualification: 'MBBS', specialization: 'General Medicine', experience: 4 });
  const H = { Authorization: `Bearer ${reg.access_token}` }, pid = reg.current_account.partner_id;
  const category = await (await standardCategoryResponse(request)).json();
  const med = await (await request.post(`${API}/medicines`, { headers: { Authorization: `Bearer ${doc.access_token}` }, data: { medicine_name: `PW Walk Med ${n}`, generic_name: `Walkamol ${n}`, strength: '500', dosage_form: 'Tablet', category_id: category.id, mrp: 100, requires_prescription: false } })).json();
  expect((await request.post(`${API}/medicine-stock`, { headers: H, data: { medicine_id: med.id, batch_number: `PWK${n}`, expiry_date: '2028-01-01', quantity_received: 50, mrp: 100 } })).ok()).toBeTruthy();
  await request.post(`${API}/partners/${pid}/submit`, { headers: H });
  await request.post(`${API}/partners/ops/${pid}/review`, { headers: await ops(request), data: { action: 'Approve' } });
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const r = await request.post(`${API}/orders`, { headers: P, data: { pharmacy_partner_id: pid, fulfillment_type: 'PICKUP', payment_method: 'UPI', items: [{ medicine_id: med.id, quantity: 2 }] } });
  expect(r.ok(), await r.text()).toBeTruthy(); const order = await r.json();
  console.log('ORDER', order.order_number || order.id, order.status, order.total_amount);
  const { p, errors } = await partnerPage(browser, reg, 'pharmacy');
  await p.goto(`${PARTNER}/pharmacy-orders`); await p.waitForLoadState('networkidle'); await p.waitForTimeout(2500);
  const txt = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('PH ORDERS', txt.slice(0, 600));
  await shot(p, 'ph-1-orders');
  expect(txt).toContain('#' + String(order.id).slice(0, 8)); expect(txt).toContain('₹200.00');
  for (const path of ['/pharmacy-inventory', '/pharmacy-billing', '/pharmacy-reports', '/lab-appointments'.replace('lab-appointments', 'dashboard')]) {
    await p.goto(PARTNER + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(1500);
    const t = (await p.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ');
    console.log(path, t.length, /undefined|NaN|null/.test(t) ? 'BAD-TEXT' : 'ok');
  }
  expect(errors).toEqual([]);
});
