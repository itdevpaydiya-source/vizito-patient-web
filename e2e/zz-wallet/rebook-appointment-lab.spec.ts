import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
import { createTestDoctorWithAvailability } from '../helpers/testDoctor';
import { body, localDate } from '../helpers/bookingScreenFixtures';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SHOTS = '../shots/rebook-step6';

// Step 6 (8 Dec policy): free rebook for APPOINTMENT (doctor/hospital/home visit) and LAB:
// once, same type only, only within 7 days of the in-time patient cancel.
let lab: { L: any; labId: string; centreId: number; code: string };
async function makeLab(request: APIRequestContext) {
  const n = Date.now();
  const reg = await registerProviderAccount(request, API, { full_name: `QA Lab Owner ${lettersFor(n).slice(-5)}`, phone: `6${String(n).slice(-9)}`, email: `pw-rebook-lab-${n}@vizito.test`, date_of_birth: '1980-01-01', gender: 'female', provider_type_id: 7, password: 'PlaywrightTest123!', laboratoryName: `QA Rebook Lab ${lettersFor(n).slice(-5)}`, laboratoryRegNo: `TS-LAB-${n}`, authorizedPersonName: 'QA Lab Owner' });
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
async function walletPatient(request: APIRequestContext, balance = 2000) {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  return { patient, P, uid };
}
const bal = async (request: APIRequestContext, P: any) => (await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance;
const waitBal = async (request: APIRequestContext, P: any, want: number) => { let b = await bal(request, P); for (let i = 0; i < 15 && b !== want; i++) { await wait(4000); b = await bal(request, P); } return b; };
const fee = async (request: APIRequestContext, P: any, kind: string) => (await (await request.get(`${API}/wallet/me/fee`, { headers: P, params: { kind } })).json());

async function bookLab(request: APIRequestContext, P: any, dayOffset = 1) {
  const av = await body(await request.get(`${API}/lab-orders/availability`, { headers: P, params: { lab_partner_id: lab.labId, location_id: lab.centreId, visit_type: 'LAB_VISIT' } }));
  const day = av.days.find((d: any) => d.date >= localDate(dayOffset) && d.slots.some((s: any) => s.available));
  const slot = day.slots.find((s: any) => s.available);
  const r = await request.post(`${API}/lab-orders`, { headers: P, data: { lab_partner_id: lab.labId, location_id: lab.centreId, test_codes: [lab.code], visit_date: day.date, visit_time: slot.time, payment_mode: 'WALLET', use_wallet: true } });
  const t = await r.text(); expect(r.status(), t.slice(0, 200)).toBe(201);
  return { o: JSON.parse(t), day, slot };
}
async function bookDoctor(request: APIRequestContext, doctor: any, P: any, dayOffset = 1) {
  const date = localDate(dayOffset);
  const slots = (await (await request.get(`${API}/patients/providers/${doctor.partnerId}/slots`, { headers: P, params: { date } })).json()).data;
  const slot = slots.find((s: any) => !s.is_booked);
  const r = await request.post(`${API}/patients/bookings`, { headers: P, data: { partner_id: doctor.partnerId, service_type: 'In Person', booking_date: date, time_slot_id: slot.time_slot_id, time_slot: String(slot.start_time).slice(0, 5), payment_mode: 'WALLET', use_wallet: true } });
  const t = await r.text(); expect(r.status(), t.slice(0, 200)).toBe(201);
  return JSON.parse(t).data;
}
const cancelDoctor = (request: APIRequestContext, P: any, id: string) => request.post(`${API}/bookings/patient/${id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });

test.beforeAll(async ({ request }) => { lab = await makeLab(request); });

test('LAB: cancel -> free rebook once (UI shows waived), not for APPOINTMENT, then fee back', async ({ page, request }) => {
  const { patient, P } = await walletPatient(request, 1000);
  const first = await bookLab(request, P);
  expect(await bal(request, P)).toBe(870);
  const c = await (await request.post(`${API}/lab-orders/${first.o.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } })).json();
  expect(c.refund).toMatchObject({ status: 'REFUNDED', amount: 120 });
  expect(await waitBal(request, P, 990)).toBe(990);
  const q = await fee(request, P, 'LAB'); console.log('lab fee after cancel', JSON.stringify(q));
  expect(q).toMatchObject({ platform_fee: 0, waived: true });
  expect((await fee(request, P, 'APPOINTMENT')).waived).toBe(false); // same type only

  // UI: Review & pay shows the waiver and charges ₹120 only.
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  const av = await body(await request.get(`${API}/lab-orders/availability`, { headers: P, params: { lab_partner_id: lab.labId, location_id: lab.centreId, visit_type: 'LAB_VISIT' } }));
  const day = av.days.find((d: any) => d.date >= localDate(2) && d.slots.some((s: any) => s.available));
  const slot = day.slots.find((s: any) => s.available);
  await page.goto(`/lab-tests?step=3&tests=${lab.code}&lab=${lab.labId}&centre=${lab.centreId}&date=${day.date}&time=${slot.time}&visit=LAB_VISIT`);
  for (let i = 0; i < 3 && !(await page.getByRole('heading', { name: 'Review & pay' }).isVisible()); i++) {
    await page.waitForTimeout(1500);
    const next = page.getByRole('button', { name: /^Continue/ }).last();
    if (await next.isVisible()) await next.click();
  }
  await expect(page.getByRole('heading', { name: 'Review & pay' })).toBeVisible();
  await page.getByRole('radio', { name: /Pay online securely/ }).check();
  await expect(page.getByText('Free rebook (waived)')).toBeVisible();
  await expect(page.locator('.wpp-deduct')).toContainText('−₹120');
  await page.screenshot({ path: `${SHOTS}/lab-1-review-waived.jpg`, type: 'jpeg', quality: 40, fullPage: true });
  await page.getByRole('button', { name: 'Confirm and book' }).first().click();
  await expect(page).toHaveURL(/lab-tests\/booked\//, { timeout: 30000 });
  expect(await bal(request, P)).toBe(870); // 990 - 120, no fee
  expect((await fee(request, P, 'LAB'))).toMatchObject({ platform_fee: 10, waived: false }); // used once
});

test('LAB: free rebook expires after 7 days; refunded booking has View wallet', async ({ page, request }) => {
  const { patient, P } = await walletPatient(request, 1000);
  const { o } = await bookLab(request, P);
  await request.post(`${API}/lab-orders/${o.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  expect(await waitBal(request, P, 990)).toBe(990);
  // Step 7: refunded lab booking -> View wallet -> wallet page with the refund row.
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto(`/lab-bookings?open=${o.id}`);
  const link = page.getByTestId('view-wallet-link').first();
  await expect(link).toBeVisible({ timeout: 30000 });
  await page.screenshot({ path: `${SHOTS}/w7-lab-refunded.jpg`, type: 'jpeg', quality: 40 });
  await link.click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(o.order_number, { timeout: 20000 });
  expect((await fee(request, P, 'LAB')).waived).toBe(true);
  sql("UPDATE transactions SET updated_at = updated_at - INTERVAL 8 DAY WHERE booking_id = ?", [o.booking_id]);
  expect(await fee(request, P, 'LAB')).toMatchObject({ platform_fee: 10, waived: false });
  // 6 days old is still inside the window
  sql("UPDATE transactions SET updated_at = NOW() - INTERVAL 6 DAY WHERE booking_id = ?", [o.booking_id]);
  expect((await fee(request, P, 'LAB')).waived).toBe(true);
});

test('APPOINTMENT: doctor cancel -> rebook waived once (API charge = price), not LAB; 7-day expiry; doctor decline gives none', async ({ page, request }) => {
  const doctor = await createTestDoctorWithAvailability(request);
  const { patient, P } = await walletPatient(request, 2000);
  const b1 = await bookDoctor(request, doctor, P);
  const after1 = await bal(request, P); const paid1 = 2000 - after1; console.log('doctor paid', paid1);
  expect(paid1).toBeGreaterThan(10);
  expect((await cancelDoctor(request, P, b1.id)).status()).toBeLessThan(300);
  expect(await waitBal(request, P, 2000 - 10)).toBe(1990);
  expect(await fee(request, P, 'APPOINTMENT')).toMatchObject({ platform_fee: 0, waived: true });
  expect((await fee(request, P, 'LAB')).waived).toBe(false);

  // UI: doctor (Meera Rao) and hospital (Sunrise) review steps both show the APPOINTMENT waiver; stop before paying.
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.evaluate(() => { const u = JSON.parse(localStorage.getItem('vizito_user') || '{}'); localStorage.setItem('vizito_search_area:' + (u.patient_id || u.mobile || u.email), JSON.stringify({ lat: 17.4622, lng: 78.3568, label: 'Kondapur 500084', source: 'manual', at: Date.now() })); });
  await page.goto('/find-doctors');
  const anyDay = page.getByRole('radiogroup', { name: 'Doctor availability' }).getByRole('radio', { name: 'Any day' });
  if (await anyDay.isVisible().catch(() => false)) await anyDay.click(); else { await page.getByRole('combobox', { name: 'Doctor availability' }).click(); await page.getByRole('option', { name: 'Any day' }).click(); }
  await page.locator('.dj-card').filter({ hasText: 'Meera Rao' }).first().getByRole('button', { name: 'View profile' }).click();
  const slot = page.locator('.dj-inline-slots button').first();
  await expect(slot).toBeVisible({ timeout: 30000 });
  await slot.click();
  await page.locator('.dj-inline-book').getByRole('button', { name: /Continue/ }).click();
  await page.getByRole('textbox', { name: 'Reason for consultation' }).fill('Follow-up after cancelled visit');
  await page.getByRole('button', { name: /Continue/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Review your appointment' })).toBeVisible();
  await page.getByRole('radio', { name: /Pay online/ }).click();
  await expect(page.getByText('Free rebook (waived)')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/doc-1-review-waived.jpg`, type: 'jpeg', quality: 40, fullPage: true });
  console.log('doctor bill:', (await page.locator('.dj-review-side').first().innerText()).replace(/\s+/g, ' ').slice(0, 220));
  await page.goto('/find-hospitals?provider=41cca3c8-05c8-47e9-8166-26200dd02f62&book=1');
  await page.getByRole('radiogroup', { name: 'Booking branch' }).getByRole('radio', { name: /^Sunrise Madhapur/ }).click({ timeout: 60000 });
  await page.getByRole('radiogroup', { name: 'Department' }).getByRole('radio', { name: /Orthopaedics/ }).click({ timeout: 60000 });
  const hdoc = page.getByRole('radiogroup', { name: 'Doctor' }).getByRole('radio', { name: /Meera Rao/ });
  await expect(hdoc).toBeEnabled({ timeout: 120000 });
  await hdoc.click();
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  // Day with slots is pre-selected; take its last slot (never inside the online cutoff).
  await page.locator('.hj-slots button:not([disabled])').last().click({ timeout: 60000 });
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  await page.getByRole('textbox', { name: 'Reason for visit' }).fill('Knee pain review');
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Review your appointment' })).toBeVisible();
  await expect(page.getByText('Free rebook (waived)')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/hosp-1-review-waived.jpg`, type: 'jpeg', quality: 40, fullPage: true });

  const b2 = await bookDoctor(request, doctor, P);
  const paid2 = 1990 - await bal(request, P); console.log('rebook paid', paid2);
  expect(paid2).toBe(paid1 - 10);
  expect((await fee(request, P, 'APPOINTMENT')).waived).toBe(false); // once only

  // Doctor declines b2 -> full refund, but no new waiver (business cancel)
  const appt = sql('SELECT id FROM appointments WHERE booking_id = ?', [b2.id])[0];
  expect((await request.post(`${API}/appointments/${appt.id}/decline`, { headers: { Authorization: `Bearer ${doctor.token}` }, data: { reason: 'Emergency leave' } })).status()).toBe(200);
  expect(await waitBal(request, P, 1990)).toBe(1990);
  expect((await fee(request, P, 'APPOINTMENT')).waived).toBe(false);

  // expiry
  const b3 = await bookDoctor(request, doctor, P);
  await cancelDoctor(request, P, b3.id);
  expect(await waitBal(request, P, 1980)).toBe(1980);
  expect((await fee(request, P, 'APPOINTMENT')).waived).toBe(true);
  sql("UPDATE transactions SET updated_at = updated_at - INTERVAL 8 DAY WHERE booking_id = ?", [b3.id]);
  expect(await fee(request, P, 'APPOINTMENT')).toMatchObject({ platform_fee: 10, waived: false });
});
