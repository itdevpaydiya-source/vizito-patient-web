import { useEffect, useState } from 'react';
import { Ambulance, Building2, MapPin, Radio, WifiOff } from 'lucide-react';
import type { DriverLocation, MyTrip } from '../../../services/ambulanceHelper';
import { agoText, distanceText, tripArrival } from './tripArrival';

/** Furthest distance seen for this leg on this device: the progress bar fills from there to zero. */
function legStart(key: string, metres: number): number {
  try {
    const start = Math.max(Number(sessionStorage.getItem(key)) || 0, metres);
    sessionStorage.setItem(key, String(start));
    return start;
  } catch { return metres; }
}

/** The answer at the top of the tracking page: how long, how far, when, and whether the position is current. */
export default function TripArrivalPanel({ trip, location }: { trip: MyTrip; location: DriverLocation | null }) {
  const [now, setNow] = useState(() => Date.now());
  const [received, setReceived] = useState(() => Date.now());
  useEffect(() => { setReceived(Date.now()); setNow(Date.now()); }, [location]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 5000); return () => window.clearInterval(t); }, []);

  if (!['ASSIGNED', 'EN_ROUTE', 'AT_PICKUP', 'ON_BOARD'].includes(trip.status)) return null;
  const { headline, detail, metres, eta, connection } = tripArrival(trip, location);
  const moving = trip.status === 'EN_ROUTE' || trip.status === 'ON_BOARD';
  const start = moving && metres !== null ? legStart(`amb-leg-${trip.id}-${trip.status}`, metres) : 0;
  const done = start > 0 && metres !== null ? Math.min(0.97, Math.max(0.03, 1 - metres / start)) : null;
  const arriveAt = eta !== null ? new Date(received + eta * 60000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : null;
  const age = (location?.age_seconds ?? 0) + Math.max(0, now - received) / 1000;
  const destination = trip.status === 'ON_BOARD';

  return (
    <div className={`amb2-arrive amb2-arrive--${trip.status === 'AT_PICKUP' ? 'here' : 'move'}`} role="group" aria-label="Arrival">
      <div className="amb2-arrive-top">
        <p className="amb2-arrive-head" aria-live="polite" aria-label={eta !== null ? 'Arrival ETA' : undefined}>{headline}</p>
        {connection === 'LIVE' && <span className="amb2-live"><i aria-hidden="true" />Live · {agoText(age)}</span>}
      </div>
      {(detail || arriveAt) && (
        <p className="amb2-arrive-detail">
          {detail && <b>{detail}</b>}
          {arriveAt && <span>{destination ? 'Reaching' : 'Arriving'} around {arriveAt}</span>}
        </p>
      )}
      {done !== null && (
        <div className="amb2-arrive-bar" role="img" aria-label={`${distanceText(metres!)} left`}>
          <span className="amb2-arrive-fill" style={{ width: `${done * 100}%` }} />
          <span className="amb2-arrive-van" style={{ left: `${done * 100}%` }}><Ambulance size={16} aria-hidden="true" /></span>
          <span className="amb2-arrive-end">{destination ? <Building2 size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />}</span>
        </div>
      )}
      {connection === 'LOST' && (
        <p className="amb2-arrive-warn" role="status"><WifiOff size={16} aria-hidden="true" />
          <span>We lost the ambulance’s location{location?.age_seconds != null ? ` (last seen ${agoText(age)})` : ''}. Call for an update{trip.operator.phone ? <>: <a href={`tel:${trip.operator.phone}`}>{trip.operator.phone}</a></> : ''}.</span>
        </p>
      )}
      {connection === 'WAITING' && <p className="amb2-arrive-wait" role="status"><Radio size={15} aria-hidden="true" />Waiting for the ambulance’s location…</p>}
    </div>
  );
}

const READY: Record<string, { title: string; items: string[] }> = {
  ASSIGNED: { title: 'Get ready', items: ['Keep the patient comfortable and don’t leave them alone', 'Keep ID, prescriptions and reports in one bag', 'Keep this phone on and near you'] },
  EN_ROUTE: { title: 'While you wait', items: ['Ask someone to stand at the gate and wave the ambulance in', 'Clear the way for a stretcher and hold the lift', 'Keep ID, prescriptions and reports in one bag'] },
  AT_PICKUP: { title: 'Now', items: ['Read the pickup code to the driver', 'Check the number plate matches before boarding', 'Take ID, prescriptions and reports with you'] },
};

/** Short, practical steps for the family at each stage. */
export function TripReadyTips({ trip }: { trip: MyTrip }) {
  const tips = READY[trip.status];
  if (!tips) return null;
  const items = trip.pickup_code ? tips.items : tips.items.filter(item => !item.includes('pickup code'));
  return (
    <section className="amb2-ready" aria-label={tips.title}>
      <h2>{tips.title}</h2>
      <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
      <p className="amb2-ready-108"><span>Patient getting worse?</span><a href="tel:108">Call 108</a></p>
    </section>
  );
}
