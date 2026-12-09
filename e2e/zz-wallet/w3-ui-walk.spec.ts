import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
import { sql } from '../helpers/walletFixture';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const shot = (page: Page, name: string) => page.screenshot({ path: `../shots/wallet-w3/${name}.jpg`, type: 'jpeg', quality: 40 });

async function toReview(page: Page, request: APIRequestContext, balance: number) {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  if (balance) sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  await loginAsTestPatient(page, patient);
  await page.evaluate(() => { const u = JSON.parse(localStorage.getItem('vizito_user') || '{}'); localStorage.setItem('vizito_search_area:' + (u.patient_id || u.mobile || u.email), JSON.stringify({ lat: 17.4622, lng: 78.3568, label: 'Kondapur 500084', source: 'manual', at: Date.now() })); });
  await page.goto('/find-doctors');
  // List starts on 'Today'; Meera's next slot may be tomorrow (evening runs), so look at any day.
  const anyDay = page.getByRole('radiogroup', { name: 'Doctor availability' }).getByRole('radio', { name: 'Any day' });
  if (await anyDay.isVisible().catch(() => false)) await anyDay.click(); else { await page.getByRole('combobox', { name: 'Doctor availability' }).click(); await page.getByRole('option', { name: 'Any day' }).click(); }
  await page.locator('.dj-card').filter({ hasText: 'Meera Rao' }).first().getByRole('button', { name: 'View profile' }).click();
  const slot = page.locator('.dj-inline-slots button').first();
  await expect(slot).toBeVisible({ timeout: 30000 });
  await slot.click();
  await page.locator('.dj-inline-book').getByRole('button', { name: /Continue/ }).click();
  await page.getByRole('textbox', { name: 'Reason for consultation' }).fill('Fever and cough for three days');
  await page.getByRole('button', { name: /Continue/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Review your appointment' })).toBeVisible();
  await page.getByRole('radio', { name: /Pay online/ }).click();
  return { uid, P: { Authorization: `Bearer ${patient.token}` } };
}

test('W3 UI: full wallet pays without Razorpay, booking shows Paid via', async ({ page, request }) => {
  const { uid, P } = await toReview(page, request, 1000);
  const sw = page.getByRole('switch', { name: 'Use Vizito wallet' });
  await expect(sw).toBeChecked();
  await expect(page.getByText('Use Vizito wallet (₹1,000 available)')).toBeVisible();
  await expect(page.locator('.wpp-deduct')).toContainText('−₹610');
  await expect(page.getByText('Paid fully from wallet')).toBeVisible();
  await expect(page.getByText('₹390 remains in your wallet.')).toBeVisible();
  const btn = page.getByRole('button', { name: 'Confirm and Book Appointment' });
  await expect(btn).toBeVisible();
  await page.locator('.wpp').scrollIntoViewIfNeeded();
  await page.locator('.wpp').screenshot({ path: '../shots/wallet-w3/1b-panel-full.jpg', type: 'jpeg', quality: 50 });
  await shot(page, '1-full-wallet');
  // Switch off -> back to full online price, then on again.
  await sw.click({ force: true });
  await expect(page.getByRole('button', { name: /^Pay ₹610 & book$/ })).toBeVisible();
  await sw.click({ force: true });
  await btn.click();
  await expect(page.locator('iframe.razorpay-checkout-frame')).toHaveCount(0);
  await expect(page.getByText(/confirmed|booked/i).first()).toBeVisible({ timeout: 30000 });
  await shot(page, '2-booked');
  const [b] = sql("SELECT id, payment_status, payment_mode, total_amount FROM bookings WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 1", [uid]);
  expect(b).toMatchObject({ payment_status: 'PAID', payment_mode: 'WALLET' });
  const bal = Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0].balance);
  expect(bal).toBe(390);
  { const r = await (await request.get('http://localhost:3000/patients/dashboard', { headers: P })).json(); const d = r?.data ?? r; const all = [...(d?.upcoming||[]), ...(d?.history||[]), ...(d?.bookings||[])]; console.log('MONEY', JSON.stringify(all.find((x: any) => String(x.id||x.booking_id) === String(b.id))?.visit?.money)); }
  await page.goto(`/my-consultations?type=Doctor&open=${b.id}`);
  const card = page.locator('.bd-pay');
  await expect(card.getByText('Paid via')).toBeVisible({ timeout: 30000 });
  await expect(card.getByText('Vizito wallet ₹610')).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await shot(page, '3-paid-via');
  // Free Meera Rao's slot again (cancel >= 2h -> ₹600 back to the wallet).
  const c = await request.post('http://localhost:3000/bookings/patient/' + b.id + '/cancel', { headers: P, data: { reason: 'Test walk' } });
  expect(c.status()).toBeLessThan(300);
});

test('W3 UI: part wallet shows split and Razorpay amount; empty wallet disables switch', async ({ page, request }) => {
  await toReview(page, request, 100);
  await expect(page.locator('.wpp-deduct')).toContainText('−₹100');
  await expect(page.locator('.wpp-online')).toContainText('₹510');
  await expect(page.getByRole('button', { name: /^Pay ₹510 & book$/ })).toBeVisible();
  await page.locator('.wpp').scrollIntoViewIfNeeded();
  await page.locator('.wpp').screenshot({ path: '../shots/wallet-w3/4b-panel-part.jpg', type: 'jpeg', quality: 50 });
  await shot(page, '4-part-wallet');
  // No pay later (owner, 8 Dec 2026): there is no Pay at clinic option.
  await expect(page.getByRole('radio', { name: /Pay at clinic/ })).toHaveCount(0);
});

test('W3 UI: empty wallet -> switch disabled, full price online', async ({ page, request }) => {
  await toReview(page, request, 0);
  const sw = page.getByRole('switch', { name: 'Use Vizito wallet' });
  await expect(sw).toBeDisabled();
  await expect(page.getByText('Use Vizito wallet (₹0 available)')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pay ₹610 & book$/ })).toBeVisible();
  await shot(page, '5-empty-wallet');
});


test('W3 UI: hospital checkout - full wallet books without Razorpay', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 5000, NOW()) ON DUPLICATE KEY UPDATE balance = 5000', [uid]);
  await loginAsTestPatient(page, patient);
  await page.evaluate(() => { const u = JSON.parse(localStorage.getItem('vizito_user') || '{}'); localStorage.setItem('vizito_search_area:' + (u.patient_id || u.mobile || u.email), JSON.stringify({ lat: 17.4622, lng: 78.3568, label: 'Kondapur 500084', source: 'manual', at: Date.now() })); });
  await page.goto('/find-hospitals?provider=41cca3c8-05c8-47e9-8166-26200dd02f62&book=1');
  // Sunrise Madhapur: Meera Rao (Orthopaedics) has recurring OPD hours there.
  await page.getByRole('radiogroup', { name: 'Booking branch' }).getByRole('radio', { name: /^Sunrise Madhapur/ }).click({ timeout: 60000 });
  await page.getByRole('radiogroup', { name: 'Department' }).getByRole('radio', { name: /Orthopaedics/ }).click({ timeout: 60000 });
  const doc = page.getByRole('radiogroup', { name: 'Doctor' }).getByRole('radio', { name: /Meera Rao/ });
  await expect(doc).toBeEnabled({ timeout: 120000 });
  await expect(doc).toContainText(/Next available[A-Z][a-z]{2}, /, { timeout: 120000 });
  await doc.click();
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  // A later day, so the slot is never inside the 20-minute online booking cutoff.
  await page.locator('.hj-calendar-grid button:not([disabled])').nth(1).click();
  await page.locator('.hj-slots button:not([disabled])').first().click();
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  await page.getByRole('textbox', { name: 'Reason for visit' }).fill('Knee pain after a fall');
  await page.getByRole('button', { name: /^Continue/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Review your appointment' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Use Vizito wallet' })).toBeChecked();
  await expect(page.getByText('Paid fully from wallet')).toBeVisible();
  await page.locator('.wpp').scrollIntoViewIfNeeded();
  await shot(page, '6-hospital-full-wallet');
  await page.getByRole('button', { name: 'Confirm and Book Appointment' }).click();
  await expect(page.locator('iframe.razorpay-checkout-frame')).toHaveCount(0);
  await expect(page.getByText(/appointment (is )?confirmed|booking confirmed/i).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Paid from Vizito wallet · ₹/)).toBeVisible();
  await page.getByText(/Paid from Vizito wallet/).scrollIntoViewIfNeeded();
  await shot(page, '7-hospital-confirmed');
  const [b] = sql('SELECT id, payment_status, payment_mode, total_amount, branch_id FROM bookings WHERE patient_user_id = ? ORDER BY created_at DESC LIMIT 1', [uid]);
  expect(b).toMatchObject({ payment_status: 'PAID', payment_mode: 'WALLET' });
  expect(b.branch_id).toBeTruthy();
  const bal = Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0].balance);
  expect(bal).toBe(5000 - Number(b.total_amount));
  const c = await request.post('http://localhost:3000/bookings/patient/' + b.id + '/cancel', { headers: { Authorization: `Bearer ${patient.token}` }, data: { reason: 'Test walk' } });
  expect(c.status()).toBeLessThan(300);
});
