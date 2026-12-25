import { formatSlotTime } from '../../../../services/bookingHelper';

/** Types and plain rules for the public doctor page. No React here, so every rule can be unit tested. */
export type VisitType = 'IN_PERSON' | 'VIDEO' | 'HOME_VISIT';

export interface Slot {
  slot_date: string;
  start_time: string;
  time_slot_id?: number;
  facility_id?: number;
  facility_name?: string;
  fee: number;
}

export interface Visit {
  type: VisitType;
  fee: number | null;
  next_available: Slot | null;
  days: { date: string; slots: Slot[] }[];
}

export interface Clinic {
  facility_id: number;
  hospital_partner_id?: string | null;
  name: string;
  street: string;
  address: string;
  city: string | null;
  state: string | null;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  /** The picture the clinic uploaded. Missing until the server sends it. */
  photo_url?: string | null;
  /** Hours of the coming seven days, by weekday name. */
  hours: { day: string; open: string; close: string }[];
}

export interface Review {
  name: string;
  rating: number;
  date: string;
  visit_type: string | null;
  text: string;
  partner_response?: string | null;
  responded_at?: string | null;
}

export interface Reviews {
  count: number;
  average: number | null;
  next_offset: number | null;
  reviews: Review[];
}

export interface PublicDoctor {
  id: string;
  image_url: string | null;
  doctor: {
    full_name: string;
    specialization: string | null;
    qualification: string | null;
    experience_years: number | null;
    languages: string | null;
    expertise: string[];
    registration_verified: boolean;
    medical_registration_number: string | null;
    medical_council_name: string | null;
    short_bio: string | null;
    about_biography: string | null;
    education: { degree: string; college: string; year: number }[];
    experience: { role: string; hospital: string; from: number; to?: number }[];
  };
  visits: Visit[];
  clinics: Clinic[];
  reviews: Reviews;
  cancellation_hours: number;
  /** Added to the consultation fee at checkout. */
  platform_fee?: number;
  faq?: { question: string; answer: string }[];
}

export const visitLabels: Record<VisitType, string> = { IN_PERSON: 'Clinic visit', VIDEO: 'Video consult', HOME_VISIT: 'Home visit' };
export const visitShortLabels: Record<VisitType, string> = { IN_PERSON: 'Clinic', VIDEO: 'Video', HOME_VISIT: 'Home' };

const DAY_MS = 86400000;
/** Today in India, whatever timezone the visitor's device is in. */
export const istToday = (now = Date.now()) => new Date(now + 330 * 60000).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });

/** "today", "tomorrow" or "Mon, 5 Jan" */
export const dateWord = (date: string, today: string) =>
  date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : dayText(date, { weekday: 'short', day: 'numeric', month: 'short' });
export const timeText = (slot: Slot) => formatSlotTime(slot.start_time);
export const slotKey = (slot: Slot) => (slot.time_slot_id != null ? `id:${slot.time_slot_id}` : `dt:${slot.slot_date}|${slot.start_time.slice(0, 5)}`);
const slotEpoch = (slot: Slot) => Date.parse(`${slot.slot_date}T${slot.start_time.slice(0, 5)}:00+05:30`);

/** The main button names exactly what it books. A home visit is a request the doctor confirms. */
export const bookLabel = (type: VisitType, slot: Slot, today: string) =>
  `${type === 'HOME_VISIT' ? 'Request' : 'Book'} ${dateWord(slot.slot_date, today)} at ${timeText(slot)}`;

export const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface DayPart { id: 'morning' | 'afternoon' | 'evening'; label: string; slots: Slot[] }
export function dayParts(slots: Slot[]): DayPart[] {
  const parts: DayPart[] = [
    { id: 'morning', label: 'Morning', slots: [] },
    { id: 'afternoon', label: 'Afternoon', slots: [] },
    { id: 'evening', label: 'Evening', slots: [] },
  ];
  for (const slot of slots) {
    const hour = Number(slot.start_time.slice(0, 2));
    parts[hour < 12 ? 0 : hour < 17 ? 1 : 2].slots.push(slot);
  }
  return parts.filter((part) => part.slots.length);
}

/** The clinic's hours on each of the next seven real dates (the server sends exactly that week). */
export function clinicWeek(clinic: Clinic, today: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
    return {
      date,
      label: i === 0 ? 'Today' : dayText(date, { weekday: 'long' }),
      dateText: dayText(date, { day: 'numeric', month: 'short' }),
      hours: clinic.hours
        .filter((h) => h.day.toLowerCase() === weekday)
        .sort((a, b) => a.open.localeCompare(b.open))
        .map((h) => `${formatSlotTime(h.open)} to ${formatSlotTime(h.close)}`),
    };
  });
}

/** The same week, with neighbouring days that have equal hours joined, so a steady week reads as one line. */
export function weekRows(clinic: Clinic, today: string) {
  const week = clinicWeek(clinic, today);
  const groups: (typeof week)[] = [];
  for (const day of week) {
    const last = groups[groups.length - 1];
    if (last && last[0].hours.join() === day.hours.join()) last.push(day);
    else groups.push([day]);
  }
  const short = (day: (typeof week)[number]) => (day.date === today ? 'Today' : dayText(day.date, { weekday: 'short' }));
  return groups.map((days) => {
    const first = days[0];
    const end = days[days.length - 1];
    const sameMonth = first.date.slice(0, 7) === end.date.slice(0, 7);
    return {
      key: first.date,
      label: days.length === 7 ? 'Every day' : days.length === 1 ? short(first) : `${short(first)} to ${short(end)}`,
      dates: days.length === 1 ? first.dateText : `${sameMonth ? dayText(first.date, { day: 'numeric' }) : first.dateText} to ${end.dateText}`,
      hours: first.hours,
    };
  });
}

export const sameSlot = (a: Slot, b: Slot) =>
  a.time_slot_id != null && b.time_slot_id != null
    ? a.time_slot_id === b.time_slot_id
    : a.slot_date === b.slot_date && a.start_time.slice(0, 5) === b.start_time.slice(0, 5);

export function findSlot(visit: Visit | undefined, target: Slot): Slot | null {
  if (!visit) return null;
  const open = visit.days.flatMap((d) => d.slots);
  return open.find((s) => sameSlot(s, target)) ?? (visit.next_available && sameSlot(visit.next_available, target) ? visit.next_available : null);
}

export function nearestSlots(visit: Visit | undefined, target: Slot, limit = 4): Slot[] {
  if (!visit) return [];
  const open = visit.days.flatMap((d) => d.slots);
  if (!open.length) return visit.next_available ? [visit.next_available] : [];
  const at = slotEpoch(target);
  return [...open].sort((a, b) => Math.abs(slotEpoch(a) - at) - Math.abs(slotEpoch(b) - at)).slice(0, limit)
    .sort((a, b) => slotEpoch(a) - slotEpoch(b));
}

/** Checkout address that keeps the doctor, visit type, date and time already chosen here. */
export function bookingPath(doc: PublicDoctor, type: VisitType, slot: Slot | null) {
  const clinic = doc.clinics.find((c) => c.facility_id === slot?.facility_id);
  const params = new URLSearchParams({ doctor: doc.id, book: '1', mode: type === 'VIDEO' ? 'video' : type === 'HOME_VISIT' ? 'home' : 'clinic' });
  if (slot) {
    params.set('date', slot.slot_date);
    if (type === 'HOME_VISIT') params.set('hv_time', slot.start_time);
    if (slot.time_slot_id != null) params.set('slot', String(slot.time_slot_id));
    if (slot.facility_id != null) params.set('clinic', String(slot.facility_id));
  }
  if (clinic?.hospital_partner_id) {
    params.set('provider', clinic.hospital_partner_id);
    params.set('branch', String(clinic.facility_id));
    return `/find-hospitals?${params}`;
  }
  return `/find-doctors?${params}`;
}

export const cleanText = (value?: string | null) => {
  const s = String(value || '').trim();
  return s && !/^(null|undefined)$/i.test(s) ? s : null;
};
export const realSpecialization = (value?: string | null) => {
  const s = cleanText(value);
  return s && !/^doctor$/i.test(s) ? s : null;
};
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;
/** Reviews carry older visit names ("In-Clinic Consultation"); show the same words as the rest of the page. */
export const reviewVisit = (value?: string | null) => {
  const s = cleanText(value);
  if (!s) return null;
  return /home/i.test(s) ? visitLabels.HOME_VISIT : /video|online/i.test(s) ? visitLabels.VIDEO : /clinic|in.?person/i.test(s) ? visitLabels.IN_PERSON : s;
};
export const initials = (name: string) =>
  name.replace(/^dr\.?\s+/i, '').trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase();
export const pageUrl = () => new URL(window.location.pathname, window.location.origin).href;
