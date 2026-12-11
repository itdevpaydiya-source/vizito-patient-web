import type { BookingTimelineEntry } from '../bookings/BookingTimeline';
import type { RentalCategory, RentalOrder } from './rentalOrdersApi';

export const rentalMoney = (v: number | string) =>
  `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const istToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const day = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`) / 86400000;

export const daysBetween = (from: string, to: string) => Math.round(day(to) - day(from));

export const rentalDate = (s: string) =>
  new Date(`${s.slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

export const rentalStamp = (s: string) =>
  new Date(s).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

export const rentalAddress = (o: RentalOrder) =>
  [o.delivery_address.addressLine, o.delivery_address.city, o.delivery_address.pincode]
    .filter(Boolean)
    .filter((v, i, a) => !i || v?.trim().toLowerCase() !== a[i - 1]?.trim().toLowerCase())
    .join(', ');

export const rentalGroup = (o: RentalOrder) =>
  ['CANCELLED', 'REJECTED'].includes(o.status)
    ? 'cancelled'
    : o.status === 'COMPLETED'
    ? 'completed'
    : o.delivered_at || o.delivery_address.delivery_status === 'delivered'
    ? 'active'
    : 'upcoming';

export const isDeliveredRental = (o: RentalOrder) =>
  o.status === 'COMPLETED' ||
  Boolean(o.delivered_at || o.delivery_address.delivery_status === 'delivered');

export const rentalStatus = (o: RentalOrder) =>
  o.status === 'CANCELLED'
    ? 'Cancelled'
    : o.status === 'REJECTED'
    ? 'Declined'
    : o.status === 'COMPLETED'
    ? 'Returned'
    : o.delivery_address.return_schedule?.status === 'collected_awaiting_inspection'
    ? 'Return inspection pending'
    : o.delivery_address.return_schedule
    ? 'Return scheduled'
    : rentalGroup(o) === 'active'
    ? 'Delivered – in use'
    : o.delivery_address.delivery_status === 'out_for_delivery'
    ? 'Out for delivery'
    : o.status === 'ACCEPTED'
    ? 'Confirmed'
    : 'Requested';

export function rentalProgress(o: RentalOrder, today = istToday()) {
  const total = Math.max(1, o.duration_days);
  const elapsed = Math.max(0, Math.min(total, daysBetween(o.start_date, today) + 1));
  return {
    day: elapsed,
    total,
    percent: Math.min(100, Math.max(0, Math.round((elapsed / total) * 100))),
  };
}

export const dueSoon = (o: RentalOrder, today = istToday()) =>
  rentalGroup(o) === 'active' &&
  daysBetween(today, o.end_date) >= 0 &&
  daysBetween(today, o.end_date) <= 3;

export const paidAmount = (o: RentalOrder) =>
  o.payments.filter((p) => p.status === 'PAID').reduce((sum, p) => sum + Number(p.amount), 0);

export const rentalPaymentLabel = (o: RentalOrder) =>
  paidAmount(o) > 0
    ? o.bill.amount_due > 0
      ? 'Part paid'
      : 'Paid'
    : o.payments.some((p) => p.status === 'REFUNDED')
    ? 'Refunded'
    : o.payments.some((p) => p.status === 'REFUND_PENDING')
    ? 'Refund in progress'
    : o.status === 'CANCELLED' || o.status === 'REJECTED'
    ? 'Not charged'
    : 'Pay on delivery';

export const categoryLabels: Record<RentalCategory, string> = {
  OXYGEN: 'Oxygen',
  BED: 'Beds',
  MOBILITY: 'Mobility',
  MONITOR: 'Monitors',
  OTHER: 'Other',
};

export const safetyText: Record<RentalCategory, string[]> = {
  OXYGEN: [
    'Keep away from smoking and open flames.',
    'Use in a well-ventilated room.',
    'Keep the equipment at least 30 cm from walls.',
    'Clean the filter as directed in the device manual.',
  ],
  BED: ['Lock the wheels before use.', 'Keep side rails up.'],
  MOBILITY: ['Apply the wheelchair brakes when transferring.'],
  MONITOR: ['Follow the device manual.'],
  OTHER: [],
};

/** Only actual recorded event dates populate the timeline with stable unique codes. */
export function rentalTimeline(o: RentalOrder): BookingTimelineEntry[] {
  const history = o.delivery_address.status_history || [];
  const at = (...codes: string[]) =>
    history.find((h) => codes.includes(h.status.toUpperCase()))?.timestamp || null;

  if (['CANCELLED', 'REJECTED'].includes(o.status)) {
    return [
      { code: `REQUESTED-${o.id}`, label: 'Requested', occurred_at: o.created_at, state: 'completed' },
      {
        code: `${o.status}-${o.id}`,
        label: rentalStatus(o),
        occurred_at: at(o.status),
        state: at(o.status) ? 'completed' : 'current',
      },
    ];
  }

  const rows: [string, string, string | null][] = [
    ['REQUESTED', 'Requested', o.created_at],
    ['CONFIRMED', 'Confirmed', at('ACCEPTED', 'CONFIRMED')],
    ['PACKED', 'Packed', at('PACKED')],
    ['OUT_FOR_DELIVERY', 'Out for delivery', o.delivery_address.dispatched_at || at('OUT_FOR_DELIVERY')],
    ['ARRIVED', 'Agent arrived', at('ARRIVED')],
    ['DELIVERED', 'Delivered – in use', o.delivered_at || at('DELIVERED')],
    ['RETURN_SCHEDULED', o.delivery_address.return_schedule?.requested_date ? `Return scheduled · preferred ${new Date(o.delivery_address.return_schedule.requested_date.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'Return scheduled', o.delivery_address.return_schedule?.scheduled_at || at('RETURN_SCHEDULED')],
    // R6: an agent is assigned as soon as the return is requested; 'on the way' only when the agent starts the trip.
    ['PICKUP_ASSIGNED', 'Pickup agent assigned', at('PICKUP_ON_THE_WAY', 'PICKUP_ARRIVED', 'RETURN_COLLECTED', 'RETURNED') || (o.delivery_address.return_schedule?.scheduled_at ?? null)],
    ['PICKUP_ON_THE_WAY', 'Pickup agent on the way', at('PICKUP_ON_THE_WAY')],
    ['PICKUP_ARRIVED', 'Pickup agent arrived', at('PICKUP_ARRIVED')],
    ['RETURNED', 'Returned', o.delivery_address.return_schedule?.collected_at || at('RETURN_COLLECTED', 'RETURNED', 'COMPLETED')],
  ];

  if (o.deposit.amount > 0 && o.deposit.status !== 'NOT_COLLECTED') {
    rows.push([
      'DEPOSIT_REFUNDED',
      o.deposit.status === 'RETAINED'
        ? 'Deposit kept for damage'
        : o.deposit.status === 'PARTIALLY_REFUNDED'
        ? 'Deposit partly refunded'
        : 'Deposit refunded',
      o.deposit.refunded_at,
    ]);
  }

  const isClosed = o.status === 'COMPLETED';
  let lastCompleted = -1;
  rows.forEach(([, , occurred_at], idx) => {
    if (occurred_at) lastCompleted = idx;
  });

  return rows.map(([code, label, occurred_at], idx) => {
    const state =
      !isClosed && idx === lastCompleted
        ? 'current'
        : occurred_at
        ? 'completed'
        : !isClosed && lastCompleted === -1 && idx === 0
        ? 'current'
        : 'pending';
    return { code: `${code}-${o.id}`, label, occurred_at, state };
  });
}
