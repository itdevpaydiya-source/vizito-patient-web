import { bookingReceiptPage, renderDocWindow } from './glassDocs';

// What a patient takes away from a confirmed booking: a glass A4 printable receipt and a calendar entry.
export interface BookingSummary {
  reference: string;
  doctor: string;
  place?: string | null;
  address?: string | null;
  date: string;        // YYYY-MM-DD
  time?: string | null; // HH:MM[:SS]
  durationMinutes?: number | null;
  patient: string;
  paymentMode: string;
  amount: number;
  paid: boolean;
}

/** Opens a glass A4 printable receipt / booking slip (the browser's Print dialog also saves it as PDF). */
export function printBookingReceipt(b: BookingSummary) {
  const w = window.open('', '_blank');
  if (!w) return false;
  renderDocWindow(w, `Vizito booking ${b.reference}`, [bookingReceiptPage({
    reference: b.reference,
    doctor: b.doctor,
    place: b.place,
    address: b.address,
    date: b.date,
    time: b.time,
    patient: b.patient,
    paymentMode: b.paymentMode,
    amount: b.amount,
    paid: b.paid,
    tip: 'Please arrive 10 minutes early.',
  })], false);
  return true;
}

/** Downloads an .ics file the phone or laptop calendar can add (with a 1-hour reminder). */
export function downloadCalendarEntry(b: BookingSummary) {
  const [y, mo, d] = b.date.split('-').map(Number);
  const [h, m] = (b.time || '09:00').split(':').map(Number);
  const start = new Date(y, mo - 1, d, h, m);
  const end = new Date(start.getTime() + (b.durationMinutes || 15) * 60000);
  const stamp = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const text = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vizito//Booking//EN', 'BEGIN:VEVENT',
    `UID:${b.reference}@vizito.in`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${text(`Doctor visit: ${b.doctor}`)}`,
    `LOCATION:${text([b.place, b.address].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${text(`Vizito booking ${b.reference}. Show this reference at the reception.`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Doctor visit in 1 hour', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `vizito-${b.reference}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
