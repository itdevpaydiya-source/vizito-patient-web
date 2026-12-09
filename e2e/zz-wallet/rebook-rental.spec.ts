import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
// Policy 8 Dec, rental: ₹10 Vizito fee on top of rent + delivery + deposit; patient cancel before dispatch = all back
// except the ₹10; that gives ONE free rebook (fee ₹0) on the next rental within 7 days; the free order makes no new one.
test.describe.configure({ timeout: 300000 });
const API = 'http://localhost:3000';
const bal = (uid: string) => Number(sql('SELECT balance FROM wallet_accounts WHERE patient_user_id = ?', [uid])[0]?.balance ?? 0);
const setBal = (uid: string, v: number) => sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = ?', [uid, v, v]);
const day = (n: number) => { const d = new Date(Date.now() + 5.5 * 3600_000); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function place(request: APIRequestContext, P: any, patient: any) {
  const products = [4]; // the one local product with a live delivery agent (min 3 days)
  let last = '';
  for (const id of products) {
    const r = await request.post(`${API}/rental/patient/orders`, { headers: P, data: { product_id: id, quantity: 1, start_date: day(1), end_date: day(4), use_wallet: true,
      delivery_address: { recipientName: patient.fullName, phone: patient.mobile, addressLine: 'Flat 4, Road 2, Madhapur', city: 'Hyderabad', pincode: '500084' } } });
    last += ` | ${id}: ${r.status()} ${(await r.text()).slice(0, 160)}`;
    if (r.ok()) {
      const b = await (await request.get(`${API}/rental/patient/orders/mine`, { headers: P })).json();
      const o = (b.data ?? b.items ?? b)[0];
      return (await request.get(`${API}/rental/patient/orders/${o.id}`, { headers: P })).json();
    }
  }
  throw new Error(last);
}
const fee = async (request: APIRequestContext, P: any) => (await request.get(`${API}/rental/patient/orders/payment/fee`, { headers: P })).json();

test('rental: ₹10 fee → patient cancel keeps ₹10 → free rebook once → fee back', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  setBal(uid, 50000);

  expect(await fee(request, P)).toMatchObject({ platform_fee: 10, waived: false });
  const o1 = await place(request, P, patient);
  const p1 = o1.delivery_address.payment;
  const base1 = Number(o1.total_amount) + Number(o1.deposit_amount);
  console.log('O1', o1.order_number, JSON.stringify({ amount: p1.amount, fee: p1.patient_fee, base: base1 }));
  expect(Number(p1.patient_fee)).toBe(10);
  expect(Number(p1.amount)).toBe(base1 + 10);
  expect(bal(uid)).toBe(50000 - base1 - 10);

  await loginAsTestPatient(page, patient);
  await page.goto(`/equipment-rental/orders/${o1.id}`);
  await expect(page.locator('.er-bill')).toContainText('Vizito platform fee', { timeout: 30_000 });
  await page.locator('summary[aria-label^="More actions"]').first().click();
  await page.getByRole('button', { name: /Cancel rental/ }).first().click();
  await expect(page.getByText(/Cancelling refunds ₹6,?600 to your Vizito wallet; the ₹10 Vizito fee is not refunded/).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: '../shots/rebook-rental/1-cancel-dialog.jpg', type: 'jpeg', quality: 40 });
  await page.keyboard.press('Escape');

  const c1 = await request.post(`${API}/rental/patient/orders/${o1.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  expect(c1.ok(), await c1.text()).toBeTruthy();
  expect(bal(uid)).toBe(49990);
  const after1 = await (await request.get(`${API}/rental/patient/orders/${o1.id}`, { headers: P })).json();
  expect(after1.delivery_address.payment.refund).toMatchObject({ status: 'REFUNDED_TO_WALLET', fee_kept: 10, amount: base1 });
  await page.reload();
  await expect(page.getByText(/refunded to your Vizito wallet/).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: '../shots/rebook-rental/2-cancelled.jpg', type: 'jpeg', quality: 40 });
  // Step 7: View wallet from the refunded rental -> wallet page shows this order's refund.
  await page.getByTestId('view-wallet-link').first().click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(o1.order_number, { timeout: 20000 });
  await page.goBack();

  // Free rebook: fee 0 once.
  expect(await fee(request, P)).toMatchObject({ platform_fee: 0, waived: true });
  const o2 = await place(request, P, patient);
  const p2 = o2.delivery_address.payment;
  const base2 = Number(o2.total_amount) + Number(o2.deposit_amount);
  console.log('O2', o2.order_number, JSON.stringify({ amount: p2.amount, fee: p2.patient_fee, waived: p2.fee_waived }));
  expect(Number(p2.patient_fee)).toBe(0);
  expect(p2.fee_waived).toBe(true);
  expect(Number(p2.amount)).toBe(base2);
  expect(sql('SELECT COUNT(*) n FROM wallet_fee_waivers WHERE source_txn_id = ?', [`rental:${o1.id}`])[0].n).toBe(1);
  expect(await fee(request, P)).toMatchObject({ platform_fee: 10, waived: false });

  // Cancel the free order: everything back, no new free rebook.
  const c2 = await request.post(`${API}/rental/patient/orders/${o2.id}/cancel`, { headers: P, data: { reason: 'Plans changed again' } });
  expect(c2.ok(), await c2.text()).toBeTruthy();
  expect(bal(uid)).toBe(49990);
  expect(await fee(request, P)).toMatchObject({ platform_fee: 10, waived: false });
  await page.goto('/wallet');
  await expect(page.locator('.wlt-table tbody tr').first()).toContainText(o2.order_number, { timeout: 20000 });
  await page.screenshot({ path: '../shots/rebook-rental/3-wallet.jpg', type: 'jpeg', quality: 40 });
});
