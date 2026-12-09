import { fileURLToPath } from 'url';
import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
const DB = fileURLToPath(new URL('../helpers/db.cjs', import.meta.url));
const sql = (q: string, p: unknown[] = []) => JSON.parse(execFileSync('node', [DB, q, JSON.stringify(p)]).toString());
import { createTestPatient } from '../helpers/testAccount';
import { createTestDoctorWithAvailability } from '../helpers/testDoctor';
test.describe.configure({ timeout: 240000 });
const api = 'http://localhost:3000';
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

test('W1: cancelled paid booking is refunded into the wallet exactly once', async ({ request }) => {
  const doctor = await createTestDoctorWithAvailability(request);
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  expect((await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance).toBe(0);
  const me = await request.get(`${api}/patients/me`, { headers: P }); console.log('me', me.status(), (await me.text()).slice(0, 200));
  const tomorrow = iso(new Date(Date.now() + 86400000));
  const slots = (await (await request.get(`${api}/patients/providers/${doctor.partnerId}/slots`, { headers: P, params: { date: tomorrow } })).json()).data;
  const slot = slots.find((s: any) => !s.is_booked);
  const uidW = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 5000, NOW()) ON DUPLICATE KEY UPDATE balance = 5000', [uidW]); // no pay later: book from the wallet
  const book = await request.post(`${api}/patients/bookings`, { headers: P, data: {
    partner_id: doctor.partnerId, service_type: 'In Person', booking_date: tomorrow, time_slot_id: slot.time_slot_id,
    time_slot: String(slot.start_time).slice(0, 5), payment_mode: 'WALLET', use_wallet: true } });
  if (book.status() !== 201) console.log('book', book.status(), await book.text());
  expect(book.status()).toBe(201);
  const booking = (await book.json()).data;
  // Fixture: undo the wallet booking payment (the test inserts its own paid-online row below).
  sql('DELETE FROM wallet_ledger WHERE patient_user_id = ?', [uidW]); sql('UPDATE wallet_accounts SET balance = 0 WHERE patient_user_id = ?', [uidW]); sql('DELETE FROM transactions WHERE booking_id = ?', [booking.id]);
  // Test fixture: this booking was paid online (Razorpay is real locally, so the payment row is inserted). Vizito still holds it.
  const paidAmt = 650;
  sql("INSERT INTO transactions (id, transaction_number, booking_id, appointment_id, patient_name, patient_mobile, consultation_type, payment_method, payment_reference, receipt_number, gross_amount, platform_fee, net_amount, status, settlement_status, clinic, doctor_name, partner_id, doctor_id, created_at, updated_at) VALUES (?, ?, ?, ?, 'W1 Patient', '', 'In-Clinic', 'UPI', ?, ?, ?, ?, ?, 'Success', 'Available', 'Test clinic', 'Dr. PW Booking Test Doctor', ?, ?, NOW(), NOW())", [randomUUID(), 'TXNW' + Date.now().toString().slice(-6), booking.id, booking.booking_number, 'sim_w1_' + Date.now(), 'REC-W1', paidAmt, 97.5, 552.5, doctor.partnerId, doctor.partnerId]);
  const cancel = await request.post(`${api}/bookings/patient/${booking.id}/cancel`, { headers: P, data: { reason: "Can't make it at this time" } });
  const c = await cancel.json(); console.log('cancel', cancel.status(), JSON.stringify(c).slice(0, 160));
  let bal = 0;
  for (let i = 0; i < 12 && !bal; i++) { await new Promise((r) => setTimeout(r, 4000)); bal = (await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance; }
  console.log('wallet after refund', bal);
  const paid = paidAmt;
  expect(bal).toBeGreaterThan(0);
  if (paid) expect(bal).toBe(paid);
  const led = await (await request.get(`${api}/wallet/me/ledger`, { headers: P })).json();
  console.log('ledger', JSON.stringify(led.items[0]));
  expect(led.total).toBe(1);
  expect(led.items[0]).toMatchObject({ type: 'CREDIT', source: 'REFUND', reference: booking.booking_number, balance_after: bal });
  // Worker runs again (every 15 s): still exactly one credit.
  await new Promise((r) => setTimeout(r, 20000));
  expect((await (await request.get(`${api}/wallet/me/ledger`, { headers: P })).json()).total).toBe(1);
  // Search + filters
  expect((await (await request.get(`${api}/wallet/me/ledger`, { headers: P, params: { q: booking.booking_number } })).json()).total).toBe(1);
  expect((await (await request.get(`${api}/wallet/me/ledger`, { headers: P, params: { type: 'DEBIT' } })).json()).total).toBe(0);
  // Another patient sees nothing; a business login is refused.
  const other = await createTestPatient(request);
  expect((await (await request.get(`${api}/wallet/me/ledger`, { headers: { Authorization: `Bearer ${other.token}` } })).json()).total).toBe(0);
  expect((await request.get(`${api}/wallet/me`, { headers: { Authorization: `Bearer ${doctor.token}` } })).status()).toBe(403);
});
