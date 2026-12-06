import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Phone, ShieldCheck } from 'lucide-react';
import type { HcOrder, HcVisit } from '../../../services/homecareHelper';
import { dateLabel, timeLabel } from '../bookings/bookingsPresentation';
import { CareActionsChip } from './HomeCareCare';

const LIVE = ['ON_THE_WAY', 'ARRIVED', 'IN_PROGRESS'];
const STEPS: [string, keyof HcVisit | null][] = [['Scheduled', null], ['On the way', 'on_the_way_at'], ['Arrived', 'arrived_at'], ['In progress', 'started_at'], ['Done', 'completed_at']];
const clock = (at?: string | null) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

/** The visit worth showing right now: live, or scheduled to start within 2 hours. */
function liveVisit(orders: HcOrder[]): { order: HcOrder; visit: HcVisit } | null {
  const soon = Date.now() + 2 * 3600_000;
  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    const visit = order.visits?.find((v) => LIVE.includes(v.status))
      || order.visits?.find((v) => v.status === 'SCHEDULED' && new Date(`${v.date}T${v.start_time}`).getTime() <= soon && new Date(`${v.date}T${v.end_time}`).getTime() >= Date.now());
    if (visit) return { order, visit };
  }
  return null;
}

/** Visit code while it is still needed, "identity checked" once the professional used it. */
export function VisitCodeState({ visit, big = false }: { visit: HcVisit; big?: boolean }) {
  const [copied, setCopied] = useState(false);
  const checkedAt = (visit as HcVisit & { code_verified_at?: string | null }).code_verified_at
    || (['IN_PROGRESS', 'COMPLETED'].includes(visit.status) ? visit.started_at : null);
  if (visit.visit_code) {
    return (
      <div className={`lv-code ${big ? 'is-big' : ''}`}>
        <small>Visit code</small>
        <div><b>{visit.visit_code}</b>
          <button type="button" aria-label="Copy visit code" onClick={() => { void navigator.clipboard?.writeText(visit.visit_code!).catch(() => undefined); setCopied(true); }}>{copied ? <Check /> : <Copy />}</button>
        </div>
        <p>Share only when the professional is at your door.</p>
      </div>
    );
  }
  if (checkedAt) return <div className="lv-code is-done"><ShieldCheck /><div><b>Identity checked at the door</b><p>{clock(checkedAt)}{visit.professional ? ` · ${visit.professional.name}` : ''}</p></div></div>;
  return <div className="lv-code is-muted"><p>The visit code appears here on the day of the visit.</p></div>;
}

export default function LiveVisitBanner({ orders }: { orders: HcOrder[] }) {
  const live = liveVisit(orders);
  if (!live) return null;
  const { order, visit } = live;
  const pro = visit.professional;
  // A later step implies the earlier ones (staff may tap Arrived without On the way).
  const own = STEPS.map(([, key]) => !key || !!visit[key]);
  const reached = own.map((_, i) => own.slice(i).some(Boolean));
  return (
    <section className="hc-ui lv" aria-label="Your visit right now">
      <div className="lv-head">
        <span className="lv-avatar" aria-hidden="true">{(pro?.name || order.agency_name || 'V').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className="lv-who">
          <b>{pro ? `${pro.name} ${visit.status === 'ON_THE_WAY' ? 'is on the way' : visit.status === 'ARRIVED' ? 'has arrived' : visit.status === 'IN_PROGRESS' ? 'is with you now' : 'is coming soon'}` : 'Your visit starts soon'}</b>
          <small>{[pro?.role_label, order.service_name, `${dateLabel(visit.date)}, ${timeLabel(visit.start_time)} – ${timeLabel(visit.end_time)}`].filter(Boolean).join(' · ')}</small>
        </div>
        <VisitCodeState visit={visit} big />
      </div>
      <ol className="lv-steps">
        {STEPS.map(([label, key], i) => (
          <li key={label} className={reached[i] ? 'is-done' : ''} aria-current={reached[i] && !reached[i + 1] ? 'step' : undefined}>
            <span>{reached[i] ? <Check /> : i + 1}</span><b>{label}</b>{key && visit[key] ? <small>{clock(visit[key] as string)}</small> : null}
          </li>
        ))}
      </ol>
      <div className="lv-actions">
        <CareActionsChip o={order} />
        {pro?.phone && <a className="hc2-btn hc2-btn--primary hc2-btn--sm" href={`tel:${pro.phone}`}><Phone />Call {pro.name.split(' ')[0]}</a>}
        {order.agency_phone && <a className="hc2-btn hc2-btn--ghost hc2-btn--sm" href={`tel:${order.agency_phone}`}><Phone />Call agency</a>}
        <Link className="hc2-btn hc2-btn--ghost hc2-btn--sm" to={`/home-care?tab=mine&open=${encodeURIComponent(order.id)}`}>View visit</Link>
      </div>
    </section>
  );
}
