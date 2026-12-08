import { test, expect } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000 });
const API = 'http://localhost:3000';
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);
const day = (n: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test('rental paid fully from the wallet, cancelled → whole amount back to the wallet', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  setBal(uid, 50000);
  // Existing local products of providers that deliver to 500084 (recent successful orders).
  const products: any[] = [{ id: 58, min_rental_days: 1 }, { id: 57, min_rental_days: 1 }, { id: 56, min_rental_days: 1 }, { id: 4, min_rental_days: 3 }];
  let order: any = null, last = '';
  for (const p of products.slice(0, 15)) {
    const min = Number(p.min_rental_days || 1);
    const r = await request.post(`${API}/rental/patient/orders`, { headers: P, data: { product_id: Number(p.id), quantity: 1, start_date: day(1), end_date: day(1 + Math.max(min, 1)), use_wallet: true,
      delivery_address: { recipientName: patient.fullName, phone: patient.mobile, addressLine: 'Flat 4, Road 2, Madhapur', city: 'Hyderabad', pincode: '500084' } } });
    last += ` | ${p.id}: ${r.status()} ${(await r.text()).slice(0, 160)}`;
    if (r.ok()) { const b = await (await request.get(`${API}/rental/patient/orders/mine`, { headers: P })).json(); order = (b.data ?? b.items ?? b)[0]; break; }
  }
  expect(order, last).toBeTruthy();
  const pay = order.delivery_address?.payment ?? (await (await request.get(`${API}/rental/patient/orders/${order.id}`, { headers: P })).json()).delivery_address?.payment;
  const paid = Number(order.total_amount) + Number(order.deposit_amount);
  console.log('ORDER', order.order_number, 'paid', paid, 'bal', bal(uid));
  expect(bal(uid)).toBe(50000 - paid);
  const deb = sql("SELECT reference, business_type FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT' ORDER BY created_at DESC LIMIT 1", [uid])[0];
  expect(deb).toMatchObject({ reference: order.order_number, business_type: 'rental' });

  await loginAsTestPatient(page, patient);
  await page.goto(`/equipment-rental/orders/${order.id}`);
  await expect(page.getByRole('heading', { name: /Oxygen Concentrator/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: '../shots/wallet-w7/rental-1-paid.jpg', type: 'jpeg', quality: 40 });

  const c = await request.post(`${API}/rental/patient/orders/${order.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  const ct = await c.text();
  console.log('CANCEL', c.status(), ct.slice(0, 220));
  expect(c.ok()).toBeTruthy();
  expect(ct).toMatch(/Vizito wallet/);
  expect(bal(uid)).toBe(50000);
  await page.reload();
  await expect(page.getByText(/refunded to your Vizito wallet/).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: '../shots/wallet-w7/rental-2-cancel-refund.jpg', type: 'jpeg', quality: 40, fullPage: false });
  void pay;
});
