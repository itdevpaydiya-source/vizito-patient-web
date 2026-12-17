import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import BookingDialog from '../../bookings/BookingDialog';

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => utc(iso).toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' });
export const weekdayOf = (iso: string) => fmt(iso, { weekday: 'short' });
export const monthOf = (iso: string) => fmt(iso, { month: 'short' });
const addMonth = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };

/** Month calendar for a later home care date. Days outside the range or nobody works are greyed out. */
export function HcCalendar({ value, min, max, closed, onPick, onClose }: { value: string; min: string; max: string; closed: string[]; onPick: (iso: string) => void; onClose: () => void }) {
  const [ym, setYm] = useState((value >= min && value <= max ? value : min).slice(0, 7));
  const first = `${ym}-01`;
  const count = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0)).getUTCDate();
  const blanks = (utc(first).getUTCDay() + 6) % 7; // weeks start on Monday
  return (
    <BookingDialog label="Choose a date" onClose={onClose}>
      <div className="hc2-dialog hc2-cal">
        <div className="hc2-cal-head">
          <button type="button" aria-label="Previous month" disabled={ym <= min.slice(0, 7)} onClick={() => setYm(addMonth(ym, -1))}><ChevronLeft /></button>
          <b aria-live="polite">{fmt(first, { month: 'long', year: 'numeric' })}</b>
          <button type="button" aria-label="Next month" disabled={ym >= max.slice(0, 7)} onClick={() => setYm(addMonth(ym, 1))}><ChevronRight /></button>
        </div>
        <div className="hc2-cal-grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d} aria-hidden="true">{d}</span>)}
          {Array.from({ length: blanks }, (_, i) => <i key={`b${i}`} />)}
          {Array.from({ length: count }, (_, i) => {
            const iso = `${ym}-${String(i + 1).padStart(2, '0')}`;
            const off = closed.includes(iso);
            return (
              <button key={iso} type="button" disabled={iso < min || iso > max || off} aria-pressed={iso === value} className={iso === value ? 'is-active' : ''}
                aria-label={`${fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' })}${off ? ', not working' : ''}`} onClick={() => onPick(iso)}>{i + 1}</button>
            );
          })}
        </div>
        <p className="hc2-muted">You can book up to {fmt(max, { day: 'numeric', month: 'long', year: 'numeric' })}. Grey days are not available.</p>
      </div>
    </BookingDialog>
  );
}
