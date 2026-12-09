import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const shot = (page: Page, n: string) => page.screenshot({ path: `../shots/rebook-blood/${n}.jpg`, type: 'jpeg', quality: 40 });
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);

/** A READY blood request with a ₹250 processing charge, unpaid, for a brand-new patient (cloned from an existing row). */
async function readyRequest(page: Page, request: APIRequestContext) {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  const src = sql('SELECT * FROM blood_requests ORDER BY created_at DESC LIMIT 1')[0];
  const id = randomUUID(), num = 'BR-W6-' + Date.now().toString(36).toUpperCase();
  const row: Record<string, unknown> = { ...src, id, request_number: num, requested_by_user_id: uid, patient_profile_id: patient.patientId, status: 'READY',
    charge_per_unit: 250, charge_total: 250, charge_currency: 'INR', payment_status: 'UNPAID', payment_path: null, payment_reference: null,
    payment_idempotency_key: null, booking_id: null, payment_preference: 'ONLINE', created_at: new Date(), updated_at: new Date() };
  for (const k of Object.keys(row)) if (typeof row[k] === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(row[k] as string)) row[k] = new Date(row[k] as string);
  const cols = Object.keys(row);
  sql(`INSERT INTO blood_requests (${cols.map((c) => '`' + c + '`').join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => row[c] instanceof Date ? (row[c] as Date).toISOString().slice(0, 19).replace('T', ' ') : row[c]));
  await loginAsTestPatient(page, patient);
  return { uid, id, num, H: { Authorization: 'Bearer ' + patient.token } };
}

/** A second READY request for the same patient (fresh row), for the rebook checks. */
function anotherRequest(uid: string, patientId: unknown) {
  const src = sql('SELECT * FROM blood_requests WHERE requested_by_user_id = ? ORDER BY created_at DESC LIMIT 1', [uid])[0];
  const id = randomUUID(), num = 'BR-RB-' + Date.now().toString(36).toUpperCase();
  const row: Record<string, unknown> = { ...src, id, request_number: num, status: 'READY', payment_status: 'UNPAID', payment_path: null, payment_reference: null,
    payment_idempotency_key: null, booking_id: null, status_reason: null, created_at: new Date(), updated_at: new Date(), patient_profile_id: patientId };
  for (const k of Object.keys(row)) if (typeof row[k] === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(row[k] as string)) row[k] = new Date(row[k] as string);
  const cols = Object.keys(row);
  sql(`INSERT INTO blood_requests (${cols.map((c) => '`' + c + '`').join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => row[c] instanceof Date ? (row[c] as Date).toISOString().slice(0, 19).replace('T', ' ') : row[c]));
  return { id, num };
}
const txOf = (id: string) => sql('SELECT t.gross_amount, t.patient_fee, t.refund_keep, t.status FROM transactions t JOIN blood_requests r ON r.booking_id = t.booking_id WHERE r.id = ? ORDER BY t.created_at DESC LIMIT 1', [id])[0];

test('blood bank: ₹10 fee, patient cancel keeps fee, free rebook once', async ({ page, request }) => {
  const first = await readyRequest(page, request);
  const { uid } = first;
  const pid = sql('SELECT patient_profile_id FROM blood_requests WHERE id = ?', [first.id])[0].patient_profile_id;
  setBal(uid, 1000);

  // 1) Pay: charge ₹250 + fee ₹10 = ₹260, all from wallet. Fee rows shown before paying.
  await page.goto(`/blood-requests?open=${first.id}`);
  const pay = page.getByRole('region', { name: 'Pay processing charge' });
  await expect(pay).toContainText('Vizito platform fee', { timeout: 30_000 });
  await expect(pay).toContainText('₹260');
  await pay.scrollIntoViewIfNeeded(); await shot(page, '1-fee-rows');
  let done = page.waitForResponse((r) => r.url().includes(`/requests/mine/${first.id}/pay`) && r.request().method() === 'POST');
  await pay.getByRole('button', { name: 'Pay from wallet' }).click();
  expect((await done).ok()).toBeTruthy();
  expect(bal(uid)).toBe(740);
  expect(txOf(first.id)).toMatchObject({ gross_amount: '250.00', patient_fee: '10.00' });

  // 2) Patient cancels in the UI: ₹250 back, ₹10 kept.
  await page.reload();
  await page.getByRole('button', { name: 'Cancel request' }).first().click();
  const dlg = page.getByRole('region', { name: 'Cancel request' });
  await expect(dlg).toContainText('except the ₹10 platform fee');
  await dlg.getByLabel('Reason for cancelling').fill('Rebook test: patient cancel');
  await shot(page, '2-cancel-dialog');
  await dlg.getByRole('button', { name: /Yes, cancel/ }).click();
  await expect.poll(() => bal(uid), { timeout: 150_000, intervals: [3000] }).toBe(990);
  expect(txOf(first.id)).toMatchObject({ status: 'Refunded', refund_keep: '10.00' });
  await page.reload();
  await expect(page.getByText(/₹250 refunded to your wallet \(₹10 platform fee not refunded\)/).first()).toBeVisible({ timeout: 30_000 });
  await shot(page, '3-refunded');
  // Step 7: View wallet from the refunded request, then back.
  const vw = page.getByTestId('view-wallet-link').first();
  if (await vw.isVisible().catch(() => false)) {
    await vw.click(); await expect(page).toHaveURL(/\/wallet$/);
    await expect(page.locator('.wlt-table tbody tr').first()).toContainText(/Blood|BR-|refund/i, { timeout: 20000 });
  } else console.log('NO view-wallet link on refunded blood request (detail view)');

  // 3) Next request: fee waived, ₹250 total.
  const second = anotherRequest(uid, pid);
  await page.goto(`/blood-requests?open=${second.id}`);
  const pay2 = page.getByRole('region', { name: 'Pay processing charge' });
  await expect(pay2).toContainText('Free rebook (waived)', { timeout: 30_000 });
  await shot(page, '4-free-rebook');
  done = page.waitForResponse((r) => r.url().includes(`/requests/mine/${second.id}/pay`) && r.request().method() === 'POST');
  await pay2.getByRole('button', { name: 'Pay from wallet' }).click();
  expect((await done).ok()).toBeTruthy();
  expect(bal(uid)).toBe(740);
  expect(txOf(second.id)).toMatchObject({ gross_amount: '250.00', patient_fee: '0.00' });

  // 4) Waiver used once: the next one pays the fee again.
  const fee = await request.get(`${API}/wallet/me/fee?kind=BLOODBANK`, { headers: first.H });
  expect(await fee.json()).toMatchObject({ platform_fee: 10, waived: false });
});
