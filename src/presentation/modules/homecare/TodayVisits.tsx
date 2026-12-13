import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Copy, Phone, ShieldCheck } from 'lucide-react';
import { hcMineApi, type HcOrder, type HcVisit } from '../../../services/homecareHelper';
import { myHomeVisitsApi, type MyHomeVisit } from '../../../services/labHelper';
import { timeLabel } from '../bookings/bookingsPresentation';
import './HomeCareV2.css';
import './TodayVisits.css';

// Compact "happening today" strip: only ACTIVE home visits today (agency nursing / physio / caregiver
// visits and doctor home visits) — status line, visit code, thin progress, View. Finished, cancelled
// and declined visits stay in Bookings / My visits.

type Step = { label: string; at: string | null; done: boolean };
type Tone = 'wait' | 'live' | 'off';
interface TodayItem {
  key: string; orderId?: string; bookingId?: string; service: string; start: string; end: string | null; headline: string; tone: Tone;
  codeFor: string; code: string | null; codeUsedAt: string | null; steps: Step[]; phone: string | null; phoneLabel: string | null; detailsTo: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (at?: string | null) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
/** A later step implies the earlier ones (staff may tap Arrived without On the way). */
const fill = (raw: { label: string; at: string | null; done?: boolean }[]): Step[] =>
  raw.map((s, i) => ({ label: s.label, at: s.at, done: raw.slice(i).some(x => !!x.at || !!x.done) }));
const first = (name?: string | null) => (name || '').trim().split(/\s+/)[0] || '';

function fromAgency(o: HcOrder, v: HcVisit): TodayItem {
  const pro = v.professional, name = pro?.name || 'Your professional';
  const used = (v as HcVisit & { code_verified_at?: string | null }).code_verified_at || (['IN_PROGRESS', 'COMPLETED'].includes(v.status) ? v.started_at || v.arrived_at : null);
  const headline = v.status === 'ON_THE_WAY' ? `${name} is on the way` : v.status === 'ARRIVED' ? `${name} has arrived` : v.status === 'IN_PROGRESS' ? `${name} is with you now`
    : pro ? `${name} visits today` : 'Professional being assigned';
  return {
    key: `hc-${v.id}`, orderId: o.id, service: [o.service_name, pro ? null : o.agency_name].filter(Boolean).join(' · '), start: v.start_time, end: v.end_time, headline,
    tone: ['COMPLETED', 'CANCELLED', 'MISSED', 'NO_SHOW'].includes(v.status) ? 'off' : ['ON_THE_WAY', 'ARRIVED', 'IN_PROGRESS'].includes(v.status) ? 'live' : 'wait',
    codeFor: pro ? first(pro.name) : 'the professional', code: v.visit_code || null, codeUsedAt: used,
    steps: fill([{ label: 'Scheduled', at: null, done: true }, { label: 'On the way', at: v.on_the_way_at }, { label: 'Arrived', at: v.arrived_at }, { label: 'In progress', at: v.started_at }, { label: 'Done', at: v.completed_at }]),
    phone: pro?.phone || o.agency_phone || null, phoneLabel: pro?.phone ? `Call ${first(pro.name)}` : o.agency_phone ? 'Call agency' : null,
    detailsTo: `/home-care?tab=mine&open=${encodeURIComponent(o.id)}`,
  };
}

function fromDoctor(h: MyHomeVisit): TodayItem {
  const dr = h.doctor_name ? `Dr. ${h.doctor_name.replace(/^dr\.?\s*/i, '')}` : 'Your doctor';
  const s = String(h.status || '').toUpperCase();
  const headline = s === 'REQUESTED' ? `Waiting for ${dr} to confirm` : s === 'SCHEDULED' ? `${dr} confirmed your visit` : s === 'ON_THE_WAY' ? `${dr} is on the way`
    : s === 'ARRIVED' ? `${dr} has arrived` : `${dr} is with you now`;
  const end = (() => { const [hh, mm] = String(h.visit_time).split(':').map(Number); const t = hh * 60 + mm + Number(h.visit_minutes || 0); return Number.isFinite(t) && h.visit_minutes ? `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}` : null; })();
  return {
    key: `hv-${h.id}`, bookingId: h.booking_id, service: 'Doctor home visit', start: h.visit_time, end, headline,
    tone: ['REQUESTED', 'SCHEDULED'].includes(s) ? 'wait' : ['ON_THE_WAY', 'ARRIVED', 'IN_CONSULTATION'].includes(s) ? 'live' : 'off',
    codeFor: dr, code: h.visit_code || null, codeUsedAt: ['ARRIVED', 'IN_CONSULTATION'].includes(s) ? h.arrived_at || null : null,
    steps: fill([{ label: 'Requested', at: null, done: true }, { label: 'Confirmed', at: h.confirmed_at || null }, { label: 'On the way', at: h.on_the_way_at || null },
      { label: 'Arrived', at: h.arrived_at || null }, { label: 'Consultation', at: null, done: s === 'IN_CONSULTATION' }]),
    phone: null, phoneLabel: null, detailsTo: `/my-consultations?type=Doctor&open=${encodeURIComponent(h.booking_id)}`,
  };
}

function todayItems(orders: HcOrder[], doctor: MyHomeVisit[], today = todayIso()): TodayItem[] {
  const out: TodayItem[] = [];
  for (const o of orders) if (!['CANCELLED', 'COMPLETED'].includes(o.status)) for (const v of o.visits || []) if (v.date === today && !['FAILED', 'NO_SHOW', 'CANCELLED', 'PROVIDER_MISSED', 'DISPUTED', 'COMPLETED'].includes(v.status)) out.push(fromAgency(o, v));
  for (const h of doctor) if (String(h.visit_date).slice(0, 10) === today) out.push(fromDoctor(h));
  return out.filter(it => it.tone !== 'off').sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'live' ? -1 : 1) || a.start.localeCompare(b.start));
}

/** The visit code as boxed digits (read out at the door). size="lg" on the booking details hero. */
export function VisitCode({ code, name, usedAt, size = 'sm' }: { code: string | null; name: string; usedAt: string | null; size?: 'sm' | 'lg' }) {
  const [copied, setCopied] = useState(false);
  if (usedAt) return <span className={`tv-code is-used is-${size}`}><ShieldCheck />Identity checked {clock(usedAt)}</span>;
  if (!code) return null;
  return (
    <span className={`tv-code is-${size}`} role="group" aria-label={`Visit code ${code.split('').join(' ')}. Say this to ${name} at your door.`} title={`Say this to ${name} at your door`}>
      <small aria-hidden="true">{size === 'lg' ? 'Visit code' : 'Code'}</small>
      <span className="tv-digits" aria-hidden="true">{code.split('').map((d, i) => <b key={i}>{d}</b>)}</span>
      <button type="button" aria-label={copied ? 'Visit code copied' : 'Copy visit code'} onClick={() => { void navigator.clipboard?.writeText(code).catch(() => undefined); setCopied(true); }}>{copied ? <Check /> : <Copy />}</button>
    </span>
  );
}

function Strip({ it, link }: { it: TodayItem; link: boolean }) {
  const reached = it.steps.filter(s => s.done).length, cur = it.steps[Math.max(0, reached - 1)];
  const when = cur?.at ? ` · ${clock(cur.at)}` : ` · ${timeLabel(it.start)}${it.end ? ` – ${timeLabel(it.end)}` : ''}`;
  return (
    <article className={`tv-strip is-${it.tone}`}>
      <div className="tv-main">
        <span className="tv-dot" aria-hidden="true" />
        <div className="tv-text"><b>{it.headline}</b><small>{it.service}{when}</small></div>
        <VisitCode code={it.code} name={it.codeFor} usedAt={it.codeUsedAt} />
        <span className="tv-acts">
          {it.phone && <a className="tv-icon" href={`tel:${it.phone}`} aria-label={it.phoneLabel || 'Call'} title={it.phoneLabel || 'Call'}><Phone /></a>}
          {link && <Link className="tv-view" to={it.detailsTo}>View<ChevronRight /></Link>}
        </span>
      </div>
      <div className="tv-bar" role="progressbar" aria-label="Visit progress" aria-valuemin={0} aria-valuemax={it.steps.length} aria-valuenow={reached} aria-valuetext={cur?.label}>
        {it.steps.map(s => <i key={s.label} className={s.done ? 'is-done' : ''} title={`${s.label}${s.at ? ` · ${clock(s.at)}` : ''}`} />)}
      </div>
    </article>
  );
}

/** Active home visits today, refreshed every 20 s. Pass orderId to limit it to one agency order. */
export default function TodayVisits({ orderId }: { orderId?: string }) {
  const [items, setItems] = useState<TodayItem[]>([]);
  const [tick, setTick] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([hcMineApi().catch(() => [] as HcOrder[]), orderId ? Promise.resolve([] as MyHomeVisit[]) : myHomeVisitsApi().catch(() => [] as MyHomeVisit[])]).then(([orders, doctor]) => {
      if (alive) setItems(todayItems(orders, doctor).filter(it => !orderId || it.orderId === orderId));
    });
    return () => { alive = false; };
  }, [orderId, tick]);
  const active = items.length > 0;
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') setTick(n => n + 1); }, 20_000);
    return () => window.clearInterval(t);
  }, [active]);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 2);
  return (
    <section className="hc-ui tv" aria-label="Visits happening today" aria-live="polite">
      {shown.map(it => <Strip key={it.key} it={it} link={!orderId} />)}
      {items.length > shown.length && <button type="button" className="tv-more" onClick={() => setAll(true)}>+{items.length - shown.length} more today</button>}
    </section>
  );
}
