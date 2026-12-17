import { test, expect } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
// Home care schedule: More dates calendar, days off and time off greyed out, breaks hidden, half-hour starts.
test.setTimeout(240000);
const API = 'http://localhost:3000', SVC = '75d82c58-43be-4ad4-b233-11504cf9c894', PHONE = '9835057487';
const SH = process.env.SHOTS || 'test-results/';
const iso = (n: number) => new Date(Date.now() + 5.5 * 3600000 + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

test('patient picks a later date; time off, break and weekly off are not bookable', async ({ page, request }) => {
  const s = await (await request.post(`${API}/auth/send-otp`, { data: { phone: PHONE } })).json();
  let v = await (await request.post(`${API}/auth/verify-otp`, { data: { phone: PHONE, otp: s.dev_otp || s.otp } })).json();
  if (v.requires_account_selection) v = await (await request.post(`${API}/auth/select-account`, { data: { login_token: v.login_token, partner_id: v.accounts[0].partner_id } })).json();
  const N = { Authorization: `Bearer ${v.access_token}` };
  const old = await (await request.get(`${API}/home-care/availability`, { headers: N })).json();
  const agency = old.partner_id;
  const later = [20, 21, 22].map(iso).find((d) => dow(d) !== 0)!;
  const off = [2, 3, 4].map(iso).find((d) => dow(d) !== 0)!;
  const save = (weekly: any, exceptions: any[]) => request.put(`${API}/home-care/availability`, { headers: N, data: { weekly, exceptions, pincodes: old.pincodes } });
  const put = await save({ ...old.weekly, breaks: [{ from: '13:00', to: '14:00' }] }, [...old.exceptions, { date: off, reason: 'Test', full_day: true }]);
  expect(put.status(), await put.text()).toBe(200);
  try {
    const p = await createTestPatient(request), P = { Authorization: `Bearer ${p.token}` };
    const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [p.patientId])[0].user_id);
    sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 5000, NOW()) ON DUPLICATE KEY UPDATE balance = 5000', [uid]);
    await loginAsTestPatient(page, p);
    await page.goto(`/home-care?tab=nursing&step=schedule&agency=${agency}&service=${SVC}`);
    await page.getByLabel(/Home PIN/i).fill('500081');
    await page.getByRole('button', { name: 'Check' }).click();
    const days = page.getByRole('group', { name: 'Start date' });
    await expect(days.getByText('Closed').first()).toBeVisible();
    await expect(days.locator('button').nth([2, 3, 4].find((i) => iso(i) === off)!)).toBeDisabled();
    const sun = [0, 1, 2, 3, 4, 5, 6].find((i) => dow(iso(i)) === 0)!;
    await expect(days.locator('button').nth(sun)).toBeDisabled();
    await page.screenshot({ path: `${SH}hc-row.jpg`, type: 'jpeg', quality: 45 });
    await page.getByRole('button', { name: 'More dates' }).click();
    const dlg = page.getByRole('dialog', { name: 'Choose a date' });
    if (later.slice(0, 7) !== iso(0).slice(0, 7)) await dlg.getByRole('button', { name: 'Next month' }).click();
    await page.screenshot({ path: `${SH}hc-cal.jpg`, type: 'jpeg', quality: 45 });
    await dlg.getByRole('button', { name: long(later), exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect(days.locator('button').last()).toHaveClass(/is-active/);
    await page.getByRole('tab', { name: /Afternoon/ }).click();
    const slots = page.locator('.hc2-slot-grid:visible');
    await expect(slots.getByRole('button', { name: '12:30 PM' })).toBeVisible();
    await expect(slots.getByRole('button', { name: '1:00 PM', exact: true })).toHaveCount(0);
    await expect(slots.getByRole('button', { name: '1:30 PM' })).toHaveCount(0);
    await slots.getByRole('button', { name: '2:30 PM', exact: true }).click();
    await expect(page.locator('body')).toContainText('2:30 PM');
    await page.locator('.hc2-days').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SH}hc-picked.jpg`, type: 'jpeg', quality: 45 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.hc2-days').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SH}hc-mobile.jpg`, type: 'jpeg', quality: 45 });
    const book = (start_date: string, start_time: string) => request.post(`${API}/home-care/orders`, { headers: P, data: { service_id: SVC, sessions: 1, start_date, start_time, weekdays: [], address: { line: 'Flat 4, Hitech City Road', area: 'Madhapur', city: 'Hyderabad', pincode: '500081' }, care_needs: 'Vitamin B12 injection, elderly patient', preferred_gender: 'ANY', payment_mode: 'WALLET', use_wallet: true } });
    const a = await book(off, '10:00'), b = await book(later, '13:30'), ok = await book(later, '14:30');
    console.log('TIME OFF', a.status(), (await a.json()).message, '\nBREAK', b.status(), (await b.json()).message, '\nLATER', ok.status());
    expect(a.status()).toBe(400); expect(b.status()).toBe(400); expect(ok.status()).toBe(201);
    const o = await ok.json();
    const cancel = await request.post(`${API}/home-care/orders/${o.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
    console.log('CANCEL', cancel.status());
  } finally {
    const back = await save(old.weekly, old.exceptions); expect(back.status(), await back.text()).toBe(200);
  }
});
