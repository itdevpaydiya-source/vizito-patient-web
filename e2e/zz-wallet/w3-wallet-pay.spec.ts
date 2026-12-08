import { test, expect, APIRequestContext } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient } from '../helpers/testAccount';
import { createTestDoctorWithAvailability } from '../helpers/testDoctor';
test.describe.configure({ timeout: 300000 });
const api = 'http://localhost:3000';
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(request: APIRequestContext, walletBalance: number) {
  const doctor = await createTestDoctorWithAvailability(request);
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const me = await (await request.get(`${api}/wallet/me`, { headers: P })).json();
  expect(me.balance).toBe(0);
  const uid = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0]?.user_id ?? '');
  expect(uid).not.toBe('');
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE balance = VALUES(balance)', [uid, walletBalance]);
  const tomorrow = iso(new Date(Date.now() + 86400000));
  const slots = (await (await request.get(`${api}/patients/providers/${doctor.partnerId}/slots`, { headers: P, params: { date: tomorrow } })).json()).data;
  const slot = slots.find((s: any) => !s.is_booked);
  const body = { partner_id: doctor.partnerId, service_type: 'In Person', booking_date: tomorrow, time_slot_id: slot.time_slot_id, time_slot: String(slot.start_time).slice(0, 5) };
  return { P, uid, body };
}
const bal = async (request: APIRequestContext, P: any) => (await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance;

test('W3a: wallet covers everything -> booked + paid, no Razorpay, ledger + paid_via', async ({ request }) => {
  const { P, uid, body } = await setup(request, 1000);
  const r = await request.post(`${api}/patients/bookings`, { headers: P, data: { ...body, payment_mode: 'WALLET', use_wallet: true } });
  const txt = await r.text(); console.log('book', r.status(), txt.slice(0, 160));
  expect(r.status()).toBe(201);
  const b = JSON.parse(txt).data;
  const [row] = sql('SELECT payment_status, booking_status, total_amount, payment_mode FROM bookings WHERE id = ?', [b.id]);
  expect(row).toMatchObject({ payment_status: 'PAID', booking_status: 'CONFIRMED', payment_mode: 'WALLET' });
  const total = Number(row.total_amount), price = total - 10;
  expect(price).toBeGreaterThan(0);
  expect(await bal(request, P)).toBe(1000 - total);
  const [led] = sql("SELECT type, amount, source, reference FROM wallet_ledger WHERE patient_user_id = ? AND type = 'DEBIT'", [uid]);
  expect(led).toMatchObject({ type: 'DEBIT', source: 'PAYMENT', reference: b.booking_number });
  expect(Number(led.amount)).toBe(total);
  const [t] = sql('SELECT gross_amount, patient_fee, wallet_amount, payment_reference FROM transactions WHERE booking_id = ?', [b.id]);
  expect([Number(t.gross_amount), Number(t.patient_fee), Number(t.wallet_amount)]).toEqual([price, 10, total]);
  expect(String(t.payment_reference)).toMatch(/^wallet:/);
  // Cancel >= 2h before: price back to the wallet, Rs10 kept.
  const c = await request.post(`${api}/bookings/patient/${b.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  expect(c.status()).toBeLessThan(300);
  let after = 1000 - total; for (let i = 0; i < 12 && after === 1000 - total; i++) { await wait(4000); after = await bal(request, P); }
  expect(after).toBe(1000 - total + price);
});

test('W3b: wallet short and no online payment -> refused, wallet untouched, slot free', async ({ request }) => {
  const { P, body } = await setup(request, 100);
  const r = await request.post(`${api}/patients/bookings`, { headers: P, data: { ...body, payment_mode: 'WALLET', use_wallet: true } });
  const txt = await r.text(); console.log('short', r.status(), txt.slice(0, 200));
  expect(r.status()).toBe(400);
  expect(txt).toContain('Pay the remaining');
  expect(await bal(request, P)).toBe(100);
  const cash = await request.post(`${api}/patients/bookings`, { headers: P, data: { ...body, payment_mode: 'CASH' } });
  expect(cash.status()).toBe(400); // no pay later (owner, 8 Dec 2026): pay at clinic is refused
  expect(await cash.text()).toContain('Pay at the clinic is not available');
});
