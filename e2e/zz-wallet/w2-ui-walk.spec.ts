import { test, expect, Page } from '@playwright/test';
import { loginAsTestPatient } from '../helpers/testAccount';
import { paidDoctorVisit, sql } from '../helpers/walletFixture';
test.describe.configure({ timeout: 300000 });
const api = 'http://localhost:3000';
const shot = (page: Page, name: string) => page.screenshot({ path: `../shots/wallet-w2/${name}.jpg`, type: 'jpeg', quality: 40 });

async function openDetails(page: Page, bookingId: string) {
  await page.goto(`/my-consultations?type=Doctor&open=${bookingId}`);
  await expect(page.getByRole('button', { name: /Cancel appointment/i }).first()).toBeVisible({ timeout: 30000 });
}

test('W2 UI: on-time cancel shows refund split, Keep Booking keeps it, Confirm credits the wallet', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { patient, P, booking } = await paidDoctorVisit(request);
  await loginAsTestPatient(page, patient);
  await openDetails(page, booking.id);
  await page.getByRole('button', { name: /Cancel appointment/i }).first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('₹500 will be refunded to your wallet instantly.')).toBeVisible();
  await expect(dlg.getByText('Amount paid:')).toBeVisible();
  await expect(dlg.getByText(/₹510/)).toBeVisible();
  await expect(dlg.getByText(/−₹10/)).toBeVisible();
  await expect(dlg.getByText(booking.booking_number)).toBeVisible();
  await shot(page, '1-ontime-dialog');
  await dlg.getByRole('button', { name: 'Keep Booking' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(sql('SELECT status FROM appointments WHERE booking_id = ?', [booking.id])[0].status).not.toBe('CANCELLED');
  await page.getByRole('button', { name: /Cancel appointment/i }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(page.getByText(/₹500 added to your Vizito wallet/)).toBeVisible({ timeout: 20000 });
  // Wallet worker runs every 15 s; then the refund card shows the credit.
  let bal = 0;
  for (let i = 0; i < 10 && !bal; i++) { await page.waitForTimeout(4000); bal = (await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance; }
  expect(bal).toBe(500);
  await page.reload();
  const card = page.locator('.wallet-refund-card');
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(card.getByText('Refunded to wallet')).toBeVisible();
  await expect(card.getByText('Wallet balance after refund')).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await shot(page, '2-refund-card');
  await card.getByRole('link', { name: 'View Wallet' }).click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.locator('.wlt-balance-amount')).toContainText('₹500');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText('Cancelled by you');
  await shot(page, '2b-view-wallet-from-card');
});

test('W2 UI: late cancel needs a reason, danger confirm, no refund', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { patient, P, booking } = await paidDoctorVisit(request, 60);
  await loginAsTestPatient(page, patient);
  await openDetails(page, booking.id);
  await page.getByRole('button', { name: /Cancel appointment/i }).first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('No refund for cancellations within 2 hours of the slot.')).toBeVisible();
  await dlg.getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(dlg.getByText('Select a reason to cancel.')).toBeVisible();
  expect(sql('SELECT status FROM appointments WHERE booking_id = ?', [booking.id])[0].status).not.toBe('CANCELLED');
  await shot(page, '3-late-dialog-reason-required');
  await dlg.getByLabel('Reason for cancellation').selectOption('Feeling better');
  await dlg.getByRole('button', { name: 'Confirm Cancellation' }).click();
  await expect(page.getByText(/No refund applies within 2 hours/)).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(20000);
  expect((await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance).toBe(0);
});

test('W2 UI: doctor cancels -> one-time popup with full refund incl. fee', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { doctor, patient, P, booking } = await paidDoctorVisit(request);
  const appt = sql('SELECT id FROM appointments WHERE booking_id = ?', [booking.id])[0];
  expect((await request.post(`${api}/appointments/${appt.id}/decline`, { headers: { Authorization: `Bearer ${doctor.token}` }, data: { reason: 'Doctor on emergency leave' } })).status()).toBe(200);
  let bal = 0;
  for (let i = 0; i < 10 && !bal; i++) { await page.waitForTimeout(4000); bal = (await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance; }
  expect(bal).toBe(510);
  await loginAsTestPatient(page, patient);
  await page.goto(`/my-consultations?type=Doctor&open=${booking.id}`);
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Full ₹510 refunded to your wallet.')).toBeVisible({ timeout: 30000 });
  await expect(dlg.getByText(/including the ₹10 platform fee/)).toBeVisible();
  await shot(page, '4-clinic-cancel-popup');
  await dlg.getByRole('button', { name: 'View Wallet' }).click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.locator('.wlt-balance-amount')).toContainText('₹510');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText('Cancelled by the doctor');
  await shot(page, '4b-view-wallet-from-popup');
  await page.goto('/notifications');
  const note = page.getByText('₹510 refunded to your Vizito wallet').first();
  await expect(note).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/Cancelled by the doctor.*New balance ₹510/).first()).toBeVisible();
  await shot(page, '4c-wallet-notification');
  await note.click();
  await expect(page).toHaveURL(/\/wallet$/);
  await page.goto(`/my-consultations?type=Doctor&open=${booking.id}`);
  await expect(page.locator('.wallet-refund-card')).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('dialog')).toHaveCount(0); // shown once only
});
