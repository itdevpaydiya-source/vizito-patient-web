import { fileURLToPath } from 'url';
import { test, expect, APIRequestContext } from '@playwright/test';
import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import { createTestPatient } from '../helpers/testAccount';
import { createTestDoctorWithAvailability } from '../helpers/testDoctor';
// Local test DB helper (reads booking .env, never prints it).
const DB = fileURLToPath(new URL('../helpers/db.cjs', import.meta.url));
const sql = (q: string, p: unknown[] = []) => JSON.parse(execFileSync('node', [DB, q, JSON.stringify(p)]).toString());
test.describe.configure({ timeout: 300000 });
const api = 'http://localhost:3000';
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Books a wallet-paid visit tomorrow (no pay later), then turns it into a paid-online one (price 500 + Rs10 fee): local Razorpay is real. */
async function paidBooking(request: APIRequestContext) {
  const doctor = await createTestDoctorWithAvailability(request);
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const tomorrow = iso(new Date(Date.now() + 86400000));
  const slots = (await (await request.get(`${api}/patients/providers/${doctor.partnerId}/slots`, { headers: P, params: { date: tomorrow } })).json()).data;
  const slot = slots.find((s: any) => !s.is_booked);
  const uidW = String(sql('SELECT user_id FROM vizito_auth.patient_profiles WHERE id = ?', [patient.patientId])[0].user_id);
  sql('INSERT INTO wallet_accounts (patient_user_id, balance, updated_at) VALUES (?, 5000, NOW()) ON DUPLICATE KEY UPDATE balance = 5000', [uidW]); // no pay later: book from the wallet
  const book = await request.post(`${api}/patients/bookings`, { headers: P, data: {
    partner_id: doctor.partnerId, service_type: 'In Person', booking_date: tomorrow, time_slot_id: slot.time_slot_id,
    time_slot: String(slot.start_time).slice(0, 5), payment_mode: 'WALLET', use_wallet: true } });
  expect(book.status()).toBe(201);
  const booking = (await book.json()).data;
  // Fixture: undo the wallet booking payment (the test inserts its own paid-online row below).
  sql('DELETE FROM wallet_ledger WHERE patient_user_id = ?', [uidW]); sql('UPDATE wallet_accounts SET balance = 0 WHERE patient_user_id = ?', [uidW]); sql('DELETE FROM transactions WHERE booking_id = ?', [booking.id]);
  sql("DELETE FROM transactions WHERE booking_id = ?", [booking.id]); // drop the desk line of the cash booking
  sql(`INSERT INTO transactions (id, transaction_number, booking_id, appointment_id, patient_name, patient_mobile, consultation_type, payment_method, payment_reference, receipt_number,
        gross_amount, platform_fee, net_amount, patient_fee, status, settlement_status, clinic, doctor_name, partner_id, doctor_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'W2 Patient', '', 'In-Clinic', 'UPI', ?, 'REC-W2', 500, 75, 425, 10, 'Success', 'Available', 'Test clinic', 'Dr. PW Booking Test Doctor', ?, ?, NOW(), NOW())`,
    [randomUUID(), 'TXNW2' + Date.now().toString().slice(-6), booking.id, booking.booking_number, 'sim_w2_' + Date.now(), doctor.partnerId, doctor.partnerId]);
  sql("UPDATE bookings SET payment_status = 'PAID', total_amount = 510 WHERE id = ?", [booking.id]);
  return { doctor, patient, P, booking };
}
async function walletAfter(request: APIRequestContext, P: any, expectNonZero: boolean) {
  let bal = 0;
  for (let i = 0; i < (expectNonZero ? 12 : 6) && !bal; i++) { await wait(4000); bal = (await (await request.get(`${api}/wallet/me`, { headers: P })).json()).balance; }
  return bal;
}
async function visit(request: APIRequestContext, P: any, id: string) {
  // The patient app reads bookings (with .visit) from the dashboard feed.
  const r = await (await request.get(`${api}/patients/dashboard`, { headers: P })).json();
  const d = r?.data ?? r;
  const list: any[] = [...(d?.upcoming || []), ...(d?.history || []), ...(d?.bookings || [])];
  const b = list.find((x: any) => String(x.id || x.booking_id) === String(id)); return b?.visit;
}

test('W2 policy endpoint', async ({ request }) => {
  const patient = await createTestPatient(request);
  const p = await (await request.get(`${api}/wallet/policy`, { headers: { Authorization: `Bearer ${patient.token}` } })).json();
  expect(p).toMatchObject({ platform_fee: 10, late_cancel_hours: 2 });
});

test('W2a: patient cancels >= 2h before -> price to wallet, Rs10 fee kept', async ({ request }) => {
  const { P, booking } = await paidBooking(request);
  const before = await visit(request, P, booking.id);
  console.log('money before', JSON.stringify(before?.money));
  expect(before?.money?.cancel_preview).toMatchObject({ late: false, refund: 500, kept: 10 });
  const c = await request.post(`${api}/bookings/patient/${booking.id}/cancel`, { headers: P, data: { reason: 'Plans changed' } });
  console.log('cancel', c.status(), (await c.text()).slice(0, 200));
  expect(c.status()).toBeLessThan(300);
  expect(await walletAfter(request, P, true)).toBe(500);
  const after = await visit(request, P, booking.id);
  console.log('money after', JSON.stringify(after?.money));
  expect(after?.money?.refund).toMatchObject({ amount: 500, kept: 10, by: 'PATIENT', to: 'WALLET', wallet_balance_after: 500 });
});

test('W2b: patient cancels within 2h -> allowed, no refund, business keeps payment', async ({ request }) => {
  const { P, booking } = await paidBooking(request);
  const soon = new Date(Date.now() + 60 * 60000);
  sql("UPDATE appointments SET start_time = ? WHERE booking_id = ?", [soon.toISOString().slice(0, 19).replace('T', ' '), booking.id]);
  const before = await visit(request, P, booking.id);
  console.log('late before', before?.can_cancel, JSON.stringify(before?.money));
  expect(before?.can_cancel).toBe(true);
  expect(before?.cancel_late).toBe(true);
  expect(before?.money?.cancel_preview).toMatchObject({ late: true, refund: 0, kept: 510 });
  const c = await request.post(`${api}/bookings/patient/${booking.id}/cancel`, { headers: P, data: { reason: 'Running late' } });
  const body = await c.json(); console.log('late cancel', c.status(), JSON.stringify(body).slice(0, 200));
  expect(c.status()).toBeLessThan(300);
  expect(JSON.stringify(body)).toContain('NO_REFUND_LATE');
  expect(await walletAfter(request, P, false)).toBe(0);
  const t = sql("SELECT status, settlement_status FROM transactions WHERE booking_id = ?", [booking.id])[0];
  expect(t).toMatchObject({ status: 'Success', settlement_status: 'Available' });
});

test('W2c: doctor declines -> full Rs510 incl. fee to wallet', async ({ request }) => {
  const { doctor, P, booking } = await paidBooking(request);
  const appt = sql("SELECT id FROM appointments WHERE booking_id = ?", [booking.id])[0];
  const d = await request.post(`${api}/appointments/${appt.id}/decline`, { headers: { Authorization: `Bearer ${doctor.token}` }, data: { reason: 'Doctor on emergency leave' } });
  console.log('decline', d.status(), (await d.text()).slice(0, 200));
  expect(d.status()).toBe(200);
  expect(await walletAfter(request, P, true)).toBe(510);
  const after = await visit(request, P, booking.id);
  expect(after?.money?.refund).toMatchObject({ amount: 510, kept: 0, by: 'BUSINESS', to: 'WALLET' });
});
