import { describe, expect, it } from 'vitest';
import { bookingPath, bookLabel, clinicWeek, dateWord, dayParts, findSlot, istToday, nearestSlots, reviewVisit, weekRows, type Clinic, type PublicDoctor, type Slot, type Visit } from './publicDoctor';

const slot = (date: string, time: string, id?: number): Slot => ({ slot_date: date, start_time: time, time_slot_id: id, facility_id: 7, fee: 700 });
const clinic = (over: Partial<Clinic> = {}): Clinic => ({ facility_id: 7, name: 'Street Care', street: '', address: '', city: null, state: null, pincode: null, lat: null, lng: null, phone: null, hours: [], ...over });
const visit = (slots: Slot[], next: Slot | null = slots[0] ?? null): Visit => ({ type: 'IN_PERSON', fee: 700, next_available: next, days: [{ date: '2026-12-25', slots }] });

describe('public doctor page rules', () => {
  it('uses the Indian date near midnight UTC', () => {
    expect(istToday(Date.parse('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
    expect(istToday(Date.parse('2026-12-24T18:30:00Z'))).toBe('2026-12-25');
  });
  it('names today, tomorrow and later dates, also across a year end', () => {
    expect(dateWord('2026-12-31', '2026-12-31')).toBe('today');
    expect(dateWord('2027-01-01', '2026-12-31')).toBe('tomorrow');
    expect(dateWord('2027-01-04', '2026-12-31')).toMatch(/Mon.*4 Jan/);
  });
  it('says exactly what the button books', () => {
    expect(bookLabel('IN_PERSON', slot('2026-12-25', '17:00:00'), '2026-12-25')).toMatch(/^Book today at 0?5:00 PM$/i);
    expect(bookLabel('HOME_VISIT', slot('2026-12-26', '09:30'), '2026-12-25')).toMatch(/^Request tomorrow at 0?9:30 AM$/i);
  });
  it('splits times at noon and 5 PM and drops empty parts', () => {
    const parts = dayParts([slot('d', '11:45'), slot('d', '12:00'), slot('d', '16:45'), slot('d', '17:00')]);
    expect(parts.map((p) => [p.id, p.slots.length])).toEqual([['morning', 1], ['afternoon', 2], ['evening', 1]]);
    expect(dayParts([slot('d', '18:00')]).map((p) => p.id)).toEqual(['evening']);
  });
  it('puts hours on the real date only', () => {
    const week = clinicWeek(clinic({ hours: [{ day: 'Friday', open: '17:00:00', close: '21:00:00' }, { day: 'Friday', open: '09:00:00', close: '12:00:00' }] }), '2026-12-25');
    expect(week).toHaveLength(7);
    expect(week[0].label).toBe('Today');
    expect(week[0].hours).toHaveLength(2);
    expect(week[0].hours[0]).toMatch(/9:00 AM to 12:00 PM/i);
    expect(week.slice(1).every((d) => d.hours.length === 0)).toBe(true);
  });
  it('joins neighbouring days with the same hours into one line', () => {
    const day = (name: string, open = '09:00', close = '21:00') => ({ day: name, open, close });
    const rows = (hours: Clinic['hours'], today = '2026-12-25') => weekRows(clinic({ hours }), today).map((r) => [r.label, r.dates, r.hours.length]);
    const all = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    expect(rows(all.map((d) => day(d)))).toEqual([['Every day', '25 to 31 Dec', 1]]);
    expect(rows([])).toEqual([['Every day', '25 to 31 Dec', 0]]);
    expect(rows([day('Friday', '17:00')])).toEqual([['Today', '25 Dec', 1], ['Sat to Thu', '26 to 31 Dec', 0]]);
    // Same hours on both sides of a day off stay apart, and a range over the month end names both months.
    expect(rows([day('Monday'), day('Wednesday'), day('Wednesday', '08:00', '08:30')], '2026-12-28')).toEqual([['Today', '28 Dec', 1], ['Tue', '29 Dec', 0], ['Wed', '30 Dec', 2], ['Thu to Sun', '31 Dec to 3 Jan', 0]]);
  });
  it('finds a slot that is still open and offers the nearest when it is gone', () => {
    const v = visit([slot('2026-12-25', '17:00', 1), slot('2026-12-25', '18:00', 2), slot('2026-12-25', '20:00', 3)]);
    expect(findSlot(v, slot('2026-12-25', '18:00', 2))?.time_slot_id).toBe(2);
    expect(findSlot(v, slot('2026-12-25', '18:30', 9))).toBeNull();
    expect(nearestSlots(v, slot('2026-12-25', '19:30', 9), 2).map((s) => s.time_slot_id)).toEqual([2, 3]);
  });
  it('keeps the choice in the checkout address, for own and hospital clinics', () => {
    const doc = { id: 'doc-1', clinics: [clinic()] } as unknown as PublicDoctor;
    const own = new URL(bookingPath(doc, 'IN_PERSON', slot('2026-12-25', '17:00', 5)), 'http://x');
    expect(own.pathname).toBe('/find-doctors');
    expect(Object.fromEntries(own.searchParams)).toMatchObject({ doctor: 'doc-1', mode: 'clinic', date: '2026-12-25', slot: '5', clinic: '7' });
    const hospital = { id: 'doc-1', clinics: [clinic({ hospital_partner_id: 'h-1' })] } as unknown as PublicDoctor;
    expect(bookingPath(hospital, 'IN_PERSON', slot('2026-12-25', '17:00', 5))).toMatch(/^\/find-hospitals\?.*provider=h-1&branch=7/);
    expect(bookingPath(doc, 'HOME_VISIT', { slot_date: '2026-12-26', start_time: '09:30', fee: 1 })).toContain('hv_time=09%3A30');
  });
  it('uses one set of visit names in reviews', () => {
    expect(['In-Clinic Consultation', 'IN_PERSON', 'Video Consultation', 'HOME_VISIT', null].map(reviewVisit)).toEqual(['Clinic visit', 'Clinic visit', 'Video consult', 'Home visit', null]);
  });
});
