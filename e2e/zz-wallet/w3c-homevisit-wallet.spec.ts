import { test, expect, type APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 300000, mode: 'serial' });
const API = 'http://localhost:3000';
const PP = 'http://localhost:5174';
const SH = '../shots/ravi-merge-dec6/hvw-';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Wallet W3c (doctor home visit): online = visit fee + Rs10 platform fee; wallet pays first.
// Dr. Ananya Rao (local test doctor, fee Rs1000, base near Banjara Hills) -> total Rs1010.
const DOC = { id: 'f91916a3-a294-4771-a8b6-6f14fcc475d0', phone: '9848012347' };
const ADDR = { line: 'Flat 304, Green Meadows, Road No 10', area: 'Banjara Hills', city: 'Hyderabad', pincode: '500034', pin: { lat: 17.4435, lng: 78.3882 } };

async function doctorToken(request: APIRequestContext) {
  const sent = await (await request.post(`${API}/auth/send-otp`, { data: { phone: DOC.phone } })).json();
  const v = await (await request.post(`${API}/auth/verify-otp`, { data: { phone: DOC.phone, otp: sent.dev_otp } })).json();
  if (!v.requires_account_selection) return { Authorization: `Bearer ${v.access_token}` };
  const sel = await (await request.post(`${API}/auth/select-account`, { data: { login_token: v.login_token, partner_id: DOC.id } })).json();
  return { Authorization: `Bearer ${sel.access_token}` };
}
async function patientWith(request: APIRequestContext, balance: number) {
  const patient = await createTestPatient(request), P = { Authorization: `Bearer ${patient.token}` };
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  expect(uid).not.toBe('');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, balance]);
  return { patient, P, uid };
}
const used = new Set<string>();
async function freeSlot(request: APIRequestContext, P: any) {
  for (let i = 1; i < 14; i++) {
    const d = new Date(Date.now() + i * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
    const offer = await (await request.get(`${API}/home-visits/doctors/${DOC.id}`, { headers: P, params: { date: d } })).json();
    const t = (offer.slots || []).find((s: string) => !used.has(d + s));
    if (t) { used.add(d + t); return { visit_date: d, visit_time: t }; }
  }
  throw new Error('No free home-visit slot for Dr. Ananya in 2 weeks');
}
const bal = async (request: APIRequestContext, P: any) => Number((await (await request.get(`${API}/wallet/me`, { headers: P })).json()).balance);
const waitBal = async (request: APIRequestContext, P: any, want: number) => { let b = await bal(request, P); for (let i = 0; i < 12 && b !== want; i++) { await wait(4000); b = await bal(request, P); } return b; };

test('full wallet pays fee + Rs10; txn split recorded', async ({ request }) => {
  const { P } = await patientWith(request, 1500);
  const slot = await freeSlot(request, P);
  const res = await request.post(`${API}/home-visits`, { headers: P, data: { doctor_partner_id: DOC.id, ...slot, reason: 'Fever and weakness for 3 days', address: ADDR, payment_mode: 'WALLET', use_wallet: true } });
  const b = await res.json(); console.log('BOOK', res.status(), b.payment_status, b.message || '');
  expect(res.status()).toBe(201);
  expect(await bal(request, P)).toBe(490);
  const tx = sql('SELECT gross_amount, patient_fee, wallet_amount, payment_method FROM transactions WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1', [b.booking_id])[0];
  const bk = sql('SELECT total_amount, payment_mode, payment_status FROM bookings WHERE id = ?', [b.booking_id])[0];
  console.log('TXN', JSON.stringify(tx), 'BOOKING', JSON.stringify(bk));
  expect(Number(tx.patient_fee)).toBe(10); expect(Number(tx.wallet_amount)).toBe(1010); expect(Number(bk.total_amount)).toBe(1010);
});

test('short wallet without online part -> clear 400, nothing taken', async ({ request }) => {
  const { P } = await patientWith(request, 300);
  const slot = await freeSlot(request, P);
  const res = await request.post(`${API}/home-visits`, { headers: P, data: { doctor_partner_id: DOC.id, ...slot, reason: 'Fever and weakness for 3 days', address: ADDR, payment_mode: 'WALLET', use_wallet: true } });
  const b = await res.json(); console.log('SHORT', res.status(), b.message);
  expect(res.status()).toBe(400); expect(String(b.message)).toContain('Pay the remaining ₹710 online');
  expect(await bal(request, P)).toBe(300);
});

test('doctor declines -> fee + platform fee back to wallet', async ({ request }) => {
  const { P } = await patientWith(request, 1010);
  const slot = await freeSlot(request, P);
  const b = await (await request.post(`${API}/home-visits`, { headers: P, data: { doctor_partner_id: DOC.id, ...slot, reason: 'Fever and weakness for 3 days', address: ADDR, payment_mode: 'WALLET', use_wallet: true } })).json();
  expect(await bal(request, P)).toBe(0);
  const D = await doctorToken(request);
  const dec = await request.post(`${API}/home-visits/${b.home_visit_id}/decline`, { headers: D, data: { reason: 'Not available that day' } });
  console.log('DECLINE', dec.status());
  expect(dec.ok()).toBeTruthy();
  const after = await waitBal(request, P, 1010); console.log('BAL AFTER DECLINE', after);
  expect(after).toBe(1010);
});

test('UI: review shows platform fee + wallet; pay from wallet; doctor confirms, on the way, code, arrived', async ({ browser, request }) => {
  const { patient, P } = await patientWith(request, 2000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } }); const p = await ctx.newPage();
  const errors: string[] = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${PP}/auth/login`);
  await p.evaluate(([t, id]) => { localStorage.setItem('vizito_user', JSON.stringify({ patient_id: id, role: 'patient', fullName: 'Priyanka Sharma', token: t })); localStorage.setItem('vizito_token', t); }, [patient.token, patient.patientId]);
  await p.goto(`${PP}/home-care?tab=doctor`); await p.waitForLoadState('networkidle');
  await p.getByRole('button', { name: 'Choose location' }).click();
  const dlg = p.locator('.sl-dialog, [role=dialog]').first();
  await dlg.getByLabel('Area or PIN code').fill('Banjara Hills, Hyderabad'); await dlg.getByRole('button', { name: 'Search' }).click();
  await dlg.getByRole('option').first().click(); await dlg.getByRole('button', { name: 'Apply location' }).click();
  const card = p.locator('article, li').filter({ hasText: 'Dr. Ananya Rao' }).filter({ has: p.getByRole('button', { name: 'Select' }) }).last();
  await card.getByRole('button', { name: 'Select' }).click(); await p.waitForTimeout(1500);
  await p.getByPlaceholder(/Father, 78/).fill('Mother, 72, fever and weakness for 3 days, cannot travel');
  await p.getByPlaceholder('Flat 101, Sai Residency').fill('Flat 304, Green Meadows, Road No 10');
  await p.locator('[aria-label="Visit time"] button, .hc2-slot').first().click().catch(async () => { await p.getByRole('button', { name: /\d{1,2}:\d{2} (AM|PM)/ }).first().click(); });
  await p.getByRole('button', { name: 'Continue to review' }).click(); await p.waitForTimeout(1500);
  const side = await p.locator('aside').last().innerText(); console.log('SUMMARY', side.replace(/\s+/g, ' '));
  expect(side).toContain('Platform fee'); expect(side).toContain('₹1,010');
  await expect(p.getByRole('switch', { name: 'Use Vizito wallet' })).toBeChecked();
  await p.screenshot({ path: SH + 'review.jpg', type: 'jpeg', quality: 40 });
  await p.getByRole('button', { name: 'Pay from wallet & book' }).click();
  await p.waitForURL(/tab=mine/, { timeout: 20000 }); await p.waitForTimeout(1500);
  console.log('AFTER BOOK', (await p.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 400));
  expect(await bal(request, P)).toBe(990);
  await p.screenshot({ path: SH + 'booked.jpg', type: 'jpeg', quality: 40 });

  // Doctor side (API for speed; the doctor portal screens were walked in step 3 + hv-walk).
  const D = await doctorToken(request);
  const mine = await (await request.get(`${API}/home-visits/mine`, { headers: P })).json();
  const visit = (Array.isArray(mine) ? mine : mine.items || mine.data || [])[0];
  expect((await request.post(`${API}/home-visits/${visit.home_visit_id || visit.id}/confirm`, { headers: D })).ok()).toBeTruthy();
  const mine2 = await (await request.get(`${API}/home-visits/mine`, { headers: P })).json();
  const v2 = (Array.isArray(mine2) ? mine2 : mine2.items || mine2.data || [])[0];
  console.log('CODE', v2.visit_code, 'STATUS', v2.status);
  const id = v2.home_visit_id || v2.id;
  // Doctors can set out only on the visit day; the free slot may be tomorrow, so move it to today (IST).
  sql('UPDATE home_visits SET visit_date = ? WHERE id = ?', [new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), id]);
  expect((await request.post(`${API}/home-visits/${id}/on-the-way`, { headers: D })).ok()).toBeTruthy();
  expect((await request.post(`${API}/home-visits/${id}/arrive`, { headers: D, data: { visit_code: '0000' } })).ok()).toBeFalsy();
  expect((await request.post(`${API}/home-visits/${id}/arrive`, { headers: D, data: { visit_code: v2.visit_code } })).ok()).toBeTruthy();
  await p.reload(); await p.waitForLoadState('networkidle'); await p.waitForTimeout(1500);
  const txt = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  console.log('PATIENT AFTER ARRIVE', txt.slice(0, 500));
  expect(txt).toContain('Paid from Vizito wallet · ₹1,010');
  await p.screenshot({ path: SH + 'arrived.jpg', type: 'jpeg', quality: 40 });
  console.log('PAGE ERRORS', errors.length);
  expect(errors).toEqual([]);
});
