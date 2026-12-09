import { fileURLToPath } from 'url';
import { expect, APIRequestContext } from '@playwright/test';
import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import { createTestPatient } from './testAccount';
import { createTestDoctorWithAvailability } from './testDoctor';

// Local test DB helper (reads booking .env, never prints it).
const DB = fileURLToPath(new URL('./db.cjs', import.meta.url));
export const sql = (q: string, p: unknown[] = []) => JSON.parse(execFileSync('node', [DB, q, JSON.stringify(p)]).toString());
const api = 'http://localhost:3000';
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
// DB DATETIMEs are UTC (services use timezone 'Z'; MySQL runs +00:00 since 6 Dec).
const localSql = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/**
 * A doctor visit tomorrow paid online: Rs500 price + Rs10 Vizito fee (local Razorpay is real, so the paid
 * ledger row is written directly). startsInMinutes moves the visit closer (e.g. 60 = late-cancel window).
 */
export async function paidDoctorVisit(request: APIRequestContext, startsInMinutes?: number) {
  const doctor = await createTestDoctorWithAvailability(request);
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const tomorrow = iso(new Date(Date.now() + 86400000));
  const slots = (await (await request.get(`${api}/patients/providers/${doctor.partnerId}/slots`, { headers: P, params: { date: tomorrow } })).json()).data;
  const slot = slots.find((s: any) => !s.is_booked);
  const book = await request.post(`${api}/patients/bookings`, { headers: P, data: {
    partner_id: doctor.partnerId, service_type: 'In Person', booking_date: tomorrow, time_slot_id: slot.time_slot_id,
    time_slot: String(slot.start_time).slice(0, 5), payment_mode: 'CASH' } });
  expect(book.status()).toBe(201);
  const booking = (await book.json()).data;
  sql('DELETE FROM transactions WHERE booking_id = ?', [booking.id]);
  sql(`INSERT INTO transactions (id, transaction_number, booking_id, appointment_id, patient_name, patient_mobile, consultation_type, payment_method, payment_reference, receipt_number,
        gross_amount, platform_fee, net_amount, patient_fee, status, settlement_status, clinic, doctor_name, partner_id, doctor_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Wallet Patient', '', 'In-Clinic', 'UPI', ?, 'REC-WAL', 500, 75, 425, 10, 'Success', 'Available', 'Test clinic', ?, ?, ?, NOW(), NOW())`,
    [randomUUID(), 'TXNWL' + Date.now().toString().slice(-6), booking.id, booking.booking_number, 'sim_wal_' + Date.now(), doctor.fullName, doctor.partnerId, doctor.partnerId]);
  sql("UPDATE bookings SET payment_status = 'PAID', payment_mode = 'UPI', total_amount = 510 WHERE id = ?", [booking.id]);
  if (startsInMinutes != null) {
    const at = new Date(Date.now() + startsInMinutes * 60000);
    sql('UPDATE appointments SET start_time = ? WHERE booking_id = ?', [localSql(at), booking.id]);
  }
  return { doctor, patient, P, booking };
}
