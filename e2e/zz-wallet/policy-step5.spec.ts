import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 180000, mode: 'serial' });
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/policy-step5/${n}.jpg`, type: 'jpeg', quality: 40 });

test('policy page, help link, blood bank pay shows policy', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  await loginAsTestPatient(page, patient);

  // Help -> policy page
  await page.goto('/help');
  await page.getByRole('link', { name: /Cancellation & refund policy for every service/ }).click();
  await expect(page).toHaveURL(/\/cancellation-policy/);
  await expect(page.getByRole('heading', { name: 'Cancellation & refund policy', exact: true })).toBeVisible();
  for (const [id, title] of [['doctor', 'Appointment'], ['lab', 'Lab test'], ['pharmacy', 'Pharmacy order'], ['homecare', 'Home care'], ['ambulance', 'Ambulance'], ['rental', 'Equipment rental'], ['bloodbank', 'Blood request']]) {
    const sec = page.locator(`section#${id}`);
    await expect(sec).toContainText(`${title} cancellation & refund policy`);
    await expect(sec).toContainText('₹10 platform fee');
    await expect(sec).toContainText('Refunds go to your Vizito wallet');
    await expect(sec).not.toContainText('original payment method');
  }
  await shot(page, '1-policy-top');
  // chip jumps to section
  await page.getByRole('navigation', { name: 'Services' }).getByRole('link', { name: 'Blood bank' }).click();
  await expect(page).toHaveURL(/#bloodbank/);
  await expect(page.locator('section#bloodbank')).toBeInViewport();
  await shot(page, '2-policy-bloodbank');
  // deep link
  await page.goto('/cancellation-policy#rental');
  await expect(page.locator('section#rental')).toBeInViewport({ timeout: 10_000 });

  // Blood bank pay box: policy + Full policy link
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  const src = sql('SELECT * FROM blood_requests ORDER BY created_at DESC LIMIT 1')[0];
  const id = randomUUID();
  const row: Record<string, unknown> = { ...src, id, request_number: 'BR-P5-' + Date.now().toString(36).toUpperCase(), requested_by_user_id: uid, patient_profile_id: patient.patientId, status: 'READY',
    charge_per_unit: 250, charge_total: 250, payment_status: 'UNPAID', payment_path: null, payment_reference: null, payment_idempotency_key: null, booking_id: null, payment_preference: 'ONLINE', created_at: new Date(), updated_at: new Date() };
  for (const k of Object.keys(row)) if (typeof row[k] === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(row[k] as string)) row[k] = new Date(row[k] as string);
  const cols = Object.keys(row);
  sql(`INSERT INTO blood_requests (${cols.map((c) => '`' + c + '`').join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => row[c] instanceof Date ? (row[c] as Date).toISOString().slice(0, 19).replace('T', ' ') : row[c]));
  await page.goto(`/blood-requests?open=${id}`);
  const pay = page.getByRole('region', { name: 'Pay processing charge' });
  await expect(pay.getByTestId('cancellation-policy')).toContainText('Cancel until the blood is issued', { timeout: 30_000 });
  await pay.getByTestId('cancellation-policy').scrollIntoViewIfNeeded();
  await shot(page, '3-blood-pay-policy');
  await pay.getByRole('link', { name: 'Full policy' }).click();
  await expect(page).toHaveURL(/cancellation-policy#bloodbank/);
});
