import { describe, expect, it } from 'vitest';
import { homeVisitCancellable, homeVisitView } from './homeVisitStatus';
import { canCancel, inService, type Booking } from '../bookings/bookingsPresentation';
import { nextDayToTry } from '../homecare/homeCareV2Data';

const visit = (o: Record<string, unknown> = {}) => ({
  status: 'SCHEDULED', visit_code: null, payment_status: 'PAID', fee: 500, cancellation_reason: null, failed_reason: null, cancelled_by: null, ...o,
});

describe('doctor home visit status', () => {
  it('a declined request reads "Declined by doctor"', () => {
    expect(homeVisitView(visit({ status: 'DECLINED', confirmed_at: null })).label).toBe('Declined by doctor');
  });
  it('a visit cancelled by the doctor after confirming reads "Cancelled by doctor"', () => {
    expect(homeVisitView(visit({ status: 'DECLINED', confirmed_at: '2026-11-30T10:00:00Z' })).label).toBe('Cancelled by doctor');
  });
  it('a failed paid visit can be cancelled for its refund; an unpaid one cannot', () => {
    expect(homeVisitView(visit({ status: 'FAILED' })).canCancel).toBe(true);
    expect(homeVisitView(visit({ status: 'FAILED', payment_status: 'PENDING' })).canCancel).toBe(false);
    expect(homeVisitCancellable(visit({ status: 'FAILED' }), false)).toBe(true);
  });
  it('other states still need the booking to allow cancelling', () => {
    expect(homeVisitCancellable(visit(), false)).toBe(false);
    expect(homeVisitCancellable(visit(), true)).toBe(true);
    expect(homeVisitCancellable(visit({ status: 'ON_THE_WAY' }), true)).toBe(false);
  });
  it('My Bookings offers Cancel for a failed paid home visit', () => {
    const b = { id: 'b1', status: 'CONFIRMED', section: 'completed', kind: 'HOME_VISIT', visit: { can_cancel: false }, homeVisit: visit({ status: 'FAILED' }) } as unknown as Booking;
    expect(canCancel(b)).toBe(true);
  });
});

describe('My Bookings service filter', () => {
  const hv = { id: 'b1', status: 'COMPLETED', section: 'completed', kind: 'HOME_VISIT' } as Booking;
  const clinic = { id: 'b2', status: 'COMPLETED', section: 'completed', kind: 'DOCTOR_VISIT' } as Booking;
  it('lists a doctor home visit under All, Doctors and Home care', () => {
    expect(inService(hv, 'Doctor', 'All')).toBe(true);
    expect(inService(hv, 'Doctor', 'Doctor')).toBe(true);
    expect(inService(hv, 'Doctor', 'Home Care')).toBe(true);
    expect(inService(clinic, 'Doctor', 'Home Care')).toBe(false);
  });
});

describe('doctor at home opening date', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
  it('moves off an empty auto-picked day', () => {
    expect(nextDayToTry(days, '2026-12-01', 0, true)).toBe('2026-12-02');
  });
  it('stays on a day with times, a tapped day, or the last day', () => {
    expect(nextDayToTry(days, '2026-12-01', 3, true)).toBeNull();
    expect(nextDayToTry(days, '2026-12-01', 0, false)).toBeNull();
    expect(nextDayToTry(days, '2026-12-03', 0, true)).toBeNull();
  });
});
