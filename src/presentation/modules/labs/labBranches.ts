import type { BranchCard } from '../../components/branches/ChooseBranch';
import type { LabPublic, LabHours } from '../../../services/labHelper';
import { metresBetween, directionsUrl, type SearchArea } from '../../../services/location';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const time12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "Open today 7:00 AM – 8:00 PM", or "Closed today · Opens tomorrow 7:00 AM" (from the lab's own hours). */
export function hoursLine(week: (LabHours | null)[] | undefined, now = new Date()): BranchCard['hours'] {
  if (!Array.isArray(week) || week.length !== 7) return null;
  const today = now.getDay();
  const h = week[today];
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (h && nowMin < mins(h.close)) return { state: 'open', text: `Open today ${time12(h.open)} – ${time12(h.close)}` };
  for (let i = 1; i <= 7; i++) {
    const n = week[(today + i) % 7];
    if (n) {
      const when = i === 1 ? 'tomorrow' : DAY[(today + i) % 7];
      return { state: 'closed', text: `${h ? 'Closed now' : 'Closed today'} · Opens ${when} ${time12(n.open)}` };
    }
  }
  return { state: 'closed', text: 'Closed' };
}

/** One card per collection centre: real address, hours, distance, home collection and price at that centre. */
export function labBranchCards(lab: LabPublic, area: SearchArea | null, rupees: (n: number) => string): BranchCard[] {
  const pin = area?.pincode || '';
  const home = lab.settings?.home;
  return lab.locations.map((l: any) => {
    const homeChip = !home?.enabled
      ? { label: 'No home collection', tone: 'no' as const }
      : pin && !home.pincodes.includes(pin)
        ? { label: `No home collection at ${pin}`, tone: 'no' as const }
        : { label: pin ? `Home collection available at ${pin}` : 'Home collection available', tone: 'ok' as const };
    const tests = typeof l.tests_offered === 'number' ? l.tests_offered : null;
    return {
      id: l.id,
      name: l.name,
      address: [l.address, l.city, l.pincode].filter(Boolean).join(', ') || null,
      metres: area && l.pin ? metresBetween(area, l.pin) : null,
      hours: hoursLine(lab.settings?.centre_hours?.[String(l.id)]),
      chips: [{ label: 'Centre visit', tone: 'neutral' as const }, homeChip],
      priceLine: l.from_price != null ? `Tests from ${rupees(l.from_price)} at this centre` : null,
      phone: l.phone || null,
      directionsUrl: l.pin ? directionsUrl(l.pin) : null,
      unavailableReason: tests === 0 ? 'No tests listed yet' : null,
      photoUrl: l.photo_url || null,
    };
  });
}

/** The one city all centres are in (from the centres themselves), else null. */
export const labCityLabel = (lab: LabPublic | null): string | null => { const c = [...new Set((lab?.locations || []).map((l) => (l.city || '').trim()).filter(Boolean))]; return c.length === 1 ? c[0] : null; };
