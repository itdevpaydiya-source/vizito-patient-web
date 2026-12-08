import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { execFileSync } from 'node:child_process';
const catSql = (q: string, p: unknown[] = []) => execFileSync('node', ['e2e/helpers/db.cjs', q, JSON.stringify(p)], { env: { ...process.env, DB_SERVICE: 'catalogue' } }).toString();
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
// No pay later (owner, 8 Dec 2026): extending a prepaid rental is paid when confirmed (wallet first, Razorpay the rest).
test.describe.configure({ timeout: 300000 });
const API = 'http://localhost:3000';
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const day = (n: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function place(request: APIRequestContext, P: any, patient: any) {
  const r = await request.post(`${API}/rental/patient/orders`, { headers: P, data: { product_id: 4, quantity: 1, start_date: day(1), end_date: day(4), use_wallet: true,
    delivery_address: { recipientName: patient.fullName, phone: patient.mobile, addressLine: 'Flat 4, Road 2, Madhapur', city: 'Hyderabad', pincode: '500084' } } });
  expect(r.ok(), await r.text()).toBeTruthy();
  const b = await (await request.get(`${API}/rental/patient/orders/mine`, { headers: P })).json();
  return (b.data ?? b.items ?? b)[0];
}

test('rental extension is paid now from the wallet (no pay at pickup)', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 50000, NOW()) ON DUPLICATE KEY UPDATE balance = 50000', [uid]);
  const o = await place(request, P, patient);
  // Fixture: the equipment has been delivered (the rental is active).
  catSql("UPDATE rental_orders SET delivery_address = JSON_SET(delivery_address, '$.delivery_status', 'delivered') WHERE id = ?", [o.id]);
  const before = bal(uid);

  await loginAsTestPatient(page, patient);
  await page.goto(`/equipment-rental/orders/${o.id}`);
  await page.getByRole('button', { name: 'Extend rental' }).first().click();
  await page.getByLabel('New end date').fill(day(6));
  await page.getByRole('button', { name: 'Preview cost' }).click();
  await expect(page.getByText('Paid now, online or from your Vizito wallet.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/pickup|on delivery/i).filter({ hasText: /pay/i })).toHaveCount(0);
  const btn = page.getByRole('button', { name: 'Pay from wallet & extend' });
  await expect(btn).toBeVisible();
  await page.screenshot({ path: '../shots/no-pay-later/rental-extend-pay.jpg', type: 'jpeg', quality: 40 });
  const done = page.waitForResponse((r) => r.url().includes('/extend') && r.request().method() === 'POST');
  await btn.click();
  const res = await done;
  expect(res.ok(), await res.text()).toBeTruthy();
  const after = await (await request.get(`${API}/rental/patient/orders/${o.id}`, { headers: P })).json();
  const ext = after.delivery_address.extensions.at(-1);
  console.log('EXT', JSON.stringify(ext));
  expect(ext).toMatchObject({ payment_status: 'PAID', paid_method: 'WALLET' });
  expect(bal(uid)).toBe(before - Number(ext.amount));
  // Nothing left to collect at pickup.
  expect(after.delivery_address.extensions.filter((x: any) => x.payment_status === 'DUE')).toHaveLength(0);
});
