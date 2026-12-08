import { test, expect } from '@playwright/test';
import { randomUUID } from 'crypto';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 240000, mode: 'serial' });
const SH = '../shots/wallet-w4/';
const shot = (p: any, n: string) => p.screenshot({ path: SH + n + '.jpg', type: 'jpeg', quality: 40 });

// 12 real-shaped ledger rows: refunds in, payments out, one reversal. Running balance kept right.
const rows: [string, string, number, string, string, string, string | null][] = [
  ['CREDIT', 'REFUND', 500, 'appointment', 'Dr. Anil Mehta, Sunrise Clinic', 'VZ10234', 'Cancelled by you more than 2 hours before the slot'],
  ['DEBIT', 'PAYMENT', 120, 'lab', 'Aarthi Diagnostics, Madhapur', 'LAB-20261201-11223', null],
  ['CREDIT', 'REFUND', 210, 'pharmacy', 'Apollo Pharmacy, Kondapur', 'PH-1F2E3D4C', 'Order declined by the pharmacy'],
  ['DEBIT', 'PAYMENT', 210, 'pharmacy', 'MedPlus, Gachibowli', 'PH-9A8B7C6D', null],
  ['CREDIT', 'REVERSAL', 210, 'pharmacy', 'MedPlus, Gachibowli', 'PH-9A8B7C6D', 'Online payment not completed, wallet part returned'],
  ['CREDIT', 'REFUND', 130, 'lab', 'QA Walk Lab, Hyderabad', 'LAB-20261203-44556', 'Cancelled by the lab'],
  ['DEBIT', 'PAYMENT', 510, 'appointment', 'Dr. Ananya Rao', 'VZ10301', null],
  ['CREDIT', 'REFUND', 800, 'hospital', 'CityCare Hospital, Banjara Hills', 'HSP-20261204-7788', 'Cancelled by the hospital'],
  ['CREDIT', 'REFUND', 300, 'bloodbank', 'Red Cross Blood Bank', 'BR-20261205-0091', null],
  ['DEBIT', 'PAYMENT', 410, 'home_visit', 'Dr. Sai Kumar (home visit)', 'HV-20261206-3341', null],
  ['CREDIT', 'REFUND', 410, 'home_visit', 'Dr. Sai Kumar (home visit)', 'HV-20261206-3341', 'Cancelled by the doctor'],
  ['DEBIT', 'PAYMENT', 60, 'lab', 'MedPlus Lab, Hyderabad', 'LAB-20261207-90011', null],
];

test('wallet page: balance, history, filters, sort, paging, statement, sidebar', async ({ page, request, context }) => {
  const patient = await createTestPatient(request);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  let bal = 0; const start = Date.now() - 12 * 86400000;
  rows.forEach(([type, source, amt, bt, bn, ref, note], i) => {
    bal += type === 'CREDIT' ? amt : -amt;
    sql(`INSERT INTO wallet_ledger (id, patient_user_id, type, amount, balance_after, source, business_type, business_name, reference, idempotency_key, note, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [randomUUID(), uid, type, amt, bal, source, bt, bn, ref, `w4-walk:${uid}:${i}`, note, new Date(start + i * 86400000).toISOString().slice(0, 19).replace('T', ' ')]);
  });
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, bal]);
  expect(bal).toBe(1250);

  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Wallet', exact: true }).click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.locator('.wlt-balance-amount')).toContainText('₹1,250');
  await expect(page.locator('.wlt-table tbody tr')).toHaveCount(10);
  await expect(page.locator('.wlt-paging')).toContainText('Showing 1 – 10 of 12 transactions');
  const first = page.locator('.wlt-table tbody tr').first();
  await expect(first).toContainText('Payment – Lab test'); await expect(first).toContainText('−₹60.00'); await expect(first).toContainText('₹1,250.00');
  await shot(page, '1-page');
  const body = await page.locator('main').innerText();
  expect(body).not.toMatch(/undefined|NaN|\bnull\b/);

  // page 2, then back
  await page.getByRole('button', { name: '2', exact: true }).click();
  await expect(page.locator('.wlt-table tbody tr')).toHaveCount(2);
  await expect(page.locator('.wlt-table')).toContainText('Refund – Doctor appointment');
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.locator('.wlt-table tbody tr')).toHaveCount(10);

  // sort oldest first
  await page.locator('.wlt-sort').click();
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText('+₹500.00');
  await page.locator('.wlt-sort').click();
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText('−₹60.00');

  // credits only
  await page.getByLabel('Credits or debits').selectOption('CREDIT').catch(async () => {
    await page.getByLabel('Credits or debits').click(); await page.getByRole('option', { name: 'Credits (money in)' }).click();
  });
  await expect(page.locator('.wlt-paging')).toContainText('of 7 transactions');
  await expect(page.locator('.wlt-pill.out')).toHaveCount(0);
  await expect(page.locator('.wlt-table')).toContainText('Returned – Pharmacy order payment not completed');
  // business type: lab
  await page.getByLabel('Business type').selectOption('lab').catch(async () => {
    await page.getByLabel('Business type').click(); await page.getByRole('option', { name: 'Lab test' }).click();
  });
  await expect(page.locator('.wlt-paging')).toContainText('of 1 transaction');
  await shot(page, '2-filtered');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.wlt-paging')).toContainText('of 12 transactions');

  // search by booking id, and no-match state
  await page.getByLabel('Search wallet transactions').fill('HV-20261206');
  await expect(page.locator('.wlt-paging')).toContainText('of 2 transactions');
  await page.getByLabel('Search wallet transactions').fill('nothing-like-this');
  await expect(page.getByText('No transactions match your filters')).toBeVisible();
  await page.getByLabel('Search wallet transactions').fill('');
  await expect(page.locator('.wlt-paging')).toContainText('of 12 transactions');

  // date range: last 3 days only
  const d = (n: number) => new Date(Date.now() - n * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  await page.getByLabel('From date').fill(d(3));
  await expect(page.locator('.wlt-paging')).toContainText(/of [1-4] transactions?/);
  await page.getByLabel('From date').fill('');

  // statement: all 12 rows, not just the visible page
  const popP = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Download Statement (PDF)' }).click();
  const pop = await popP; await pop.waitForLoadState();
  await expect(pop.locator('body')).toContainText('Wallet Statement');
  await expect(pop.locator('tbody tr')).toHaveCount(12);
  await expect(pop.locator('body')).toContainText('₹1,250.00');
  await pop.setViewportSize({ width: 900, height: 1100 }); await shot(pop, '3-statement'); await pop.close();

  expect(errors).toEqual([]);
});

test('empty wallet: empty state, actions and filters disabled', async ({ page, request }) => {
  const patient = await createTestPatient(request);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await loginAsTestPatient(page, patient);
  await page.goto('/wallet');
  await expect(page.getByText('No wallet activity yet.')).toBeVisible();
  await expect(page.locator('.wlt-balance-amount')).toContainText('₹0');
  for (const n of ['Download Statement (PDF)', 'Share', 'Print']) await expect(page.getByRole('button', { name: n })).toBeDisabled();
  await expect(page.getByLabel('Search wallet transactions')).toBeDisabled();
  await shot(page, '4-empty');
  await page.getByRole('link', { name: /Explore services/ }).last().click();
  await expect(page).toHaveURL(/healthcare-services/);
  expect(errors).toEqual([]);
});
