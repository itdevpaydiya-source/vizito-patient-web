import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'child_process';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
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

test('pharmacy checkout offers only online payment (no pay at pickup / on delivery)', async ({ page, request }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1366, height: 900 });
  const ph = await makePharmacy(request);
  const patient = await createTestPatient(request);
  await loginAsTestPatient(page, patient);
  // Fixture: a basket with one medicine at the test pharmacy (stored like the app stores it).
  const draft = { pharmacyId: ph.partnerId, subject: 'self', lines: [{ medicine: { id: String(ph.medId), medicine_name: 'PW Wallet Med', mrp: 100, requires_prescription: false, dosage_form: 'Tablet' }, quantity: 1 }] };
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [`vizito_pharmacy_draft:${patient.patientId}`, JSON.stringify(draft)]);
  await page.goto('/pharmacy-orders/new?view=cart');
  const payCard = page.locator('section.ph2-card').filter({ has: page.getByRole('heading', { name: 'Choose payment option' }) });
  await expect(payCard).toBeVisible({ timeout: 30_000 });
  await expect(payCard.getByRole('button', { name: /Pay online now/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(payCard).not.toContainText('Pay at pharmacy');
  await expect(payCard).not.toContainText('Pay on delivery');
  await payCard.scrollIntoViewIfNeeded();
  await page.screenshot({ path: '../shots/no-pay-later/pharmacy-checkout.jpg', type: 'jpeg', quality: 40 });
});
