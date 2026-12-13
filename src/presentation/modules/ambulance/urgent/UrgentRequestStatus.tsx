import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ambulanceError, cancelUrgentApi, myTripApi, myUrgentApi, refundOnWay, refundText, paidHowText, rupees, type MyTrip, type UrgentRequest } from '../../../../services/ambulanceHelper';
import { trackingSubtitle, trackingTitle } from '../TrackingDetails';
import UrgentTripLive from '../UrgentTripLive';
import { useAmbulanceSocket } from '../useAmbulanceSocket';

// The live view after an urgent request. Polling, realtime refresh, cancel and the status wording are exactly as before
// (same calls, same intervals); only the layout changed. Keep a single h2 here: it is the status the patient reads.
export default function UrgentRequestStatus({ id }: { id: string }) {
  const [r, setR] = useState<UrgentRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { myUrgentApi(id).then((x) => { setR(x); setError(null); }).catch((e) => setError(ambulanceError(e, 'Could not load request.'))); }, [id]);
  // Refresh every 5 s (same as the track page) until the request reaches a final state.
  const final = !!r && ['COMPLETED', 'CANCELLED', 'UNANSWERED'].includes(r.outcome);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  // Realtime push (trip.status / presence for this trip) refreshes at once; polling slows to 15 s while the socket is up.
  const live = useAmbulanceSocket({ 'trip.status': () => load() }, { tripId: r?.trip_id || null, enabled: !final });
  useEffect(() => { if (final) return; const t = setInterval(load, live && r?.trip_id ? 15000 : 5000); return () => clearInterval(t); }, [load, final, live, r?.trip_id]);
  // Once a driver/operator has the trip, the card follows the trip's own status with the track page's wording.
  const baseTrip = r?.trip && r.outcome !== 'SEARCHING' ? r.trip : null;
  // The request carries a short trip; the agency's logo, rating and address come from the full one (once per agency).
  const [agency, setAgency] = useState<MyTrip['operator'] | null>(null);
  const tripId = baseTrip?.id, agencyId = baseTrip?.operator?.partner_id, short = !!baseTrip?.operator?.name && baseTrip.operator.review_count === undefined;
  useEffect(() => {
    if (!tripId || !short) return;
    let on = true;
    myTripApi(tripId).then((t) => { if (on) setAgency(t.operator); }).catch(() => undefined);
    return () => { on = false; };
  }, [tripId, agencyId, short]);
  const trip = baseTrip && short && agency && agency.partner_id === agencyId ? { ...baseTrip, operator: agency } : baseTrip;
  const noShow = trip?.charge_kind === 'NO_SHOW_FEE';
  const badge = !r ? '' : !trip ? r.status_label : noShow ? 'No-show' : trip.status_label;
  const title = !r ? '' : r.outcome === 'SEARCHING' ? 'Finding your ambulance' : r.outcome === 'UNANSWERED' ? 'No ambulance available nearby' : !trip || r.outcome === 'CANCELLED' ? (noShow ? 'Patient not found at pickup' : r.status_label) : trackingTitle(trip.status, trip.status_label);
  const cancel = async () => { setBusy(true); try { setR(await cancelUrgentApi(id)); } catch (e) { setError(ambulanceError(e, 'Could not cancel request.')); } finally { setBusy(false); } };
  // Prepaid requests are paid at booking; only an old pay-after-trip request can still be unpaid.
  const unpaid = !r?.paid_amount && r?.outcome === 'COMPLETED' && trip && trip.can_pay_online && Number(trip.final_fare) > 0;
  // Cancelled or nobody found: always say where the money is, even before the refund has settled.
  const pendingRefund = (x: UrgentRequest) => {
    if (!['CANCELLED', 'UNANSWERED'].includes(x.outcome) || x.refund_status || !x.paid_amount) return null;
    const kept = x.cancel_charge != null ? Number(x.cancel_charge) + Number(x.patient_fee || 0) : 0;
    const back = x.refund_amount ?? (x.outcome === 'UNANSWERED' || x.cancel_charge != null ? Math.max(0, Number(x.paid_amount) - kept) : null);
    return back === 0 ? null : refundOnWay(back);
  };
  const refund = r ? refundText(r) || pendingRefund(r) : null;

  return (
    <div className="ur-status">
      <section className="ur-card" aria-label="Request status">
        {!r ? (error ? null : <p className="ur-hint" role="status">Loading your request…</p>) : (
          <>
            <span className={`ur-badge ${r.outcome === 'SEARCHING' ? 'waiting' : r.outcome === 'CANCELLED' || r.outcome === 'UNANSWERED' ? 'cancelled' : ''}`} role="status">{badge}</span>
            <h2>{title}</h2>
            {trip && r.outcome !== 'CANCELLED' && <p className="ur-hint">{trackingSubtitle(trip.status)}</p>}
            {r.outcome === 'CANCELLED' && r.status_reason && <p className="ur-hint">{r.status_reason}</p>}

            {r.outcome === 'SEARCHING' && (
              <div className="ur-search">
                <span className="ur-radar" aria-hidden="true"><i /></span>
                <p>Asking the nearest available ambulances now. Your trip is confirmed only when a driver accepts.</p>
              </div>
            )}

            {trip && <UrgentTripLive trip={trip} />}

            {refund && <p className="ur-paid" role="status">{refund}</p>}
            {unpaid && <p className="ur-paid">The trip is complete. Pay {rupees(Number(trip!.final_fare))} online from your trip page.</p>}

            <dl className="ur-facts">
              <dt>Request</dt><dd>{r.request_number}</dd>
              <dt>Pickup</dt><dd>{r.pickup_address}</dd>
              {(r.destination_hospital_name || r.drop_address) && <><dt>Destination</dt><dd>{r.destination_hospital_name || r.drop_address}</dd></>}
              {r.quoted_km != null && <><dt>Distance</dt><dd>{r.quoted_km} km</dd></>}
              {!!r.paid_amount && <><dt>Payment</dt><dd>{paidHowText(r)}</dd></>}
            </dl>

            <div className="ur-actions">
              {unpaid && <Link to={`/ambulance-trips?open=${r.trip_id}`} className="ur-btn primary">Pay {rupees(Number(trip!.final_fare))} online</Link>}
              {r.trip_id && <Link to={`/ambulance-trips?open=${r.trip_id}`} className={`ur-btn ${unpaid ? 'ghost' : 'primary'}`}>{r.outcome === 'COMPLETED' ? 'View trip and invoice' : 'Track your ambulance'}</Link>}
              {['UNANSWERED', 'CANCELLED'].includes(r.outcome) && <Link className="ur-btn ghost" to="/urgent-ambulance">Retry request</Link>}
              {r.can_cancel && <button type="button" className="ur-btn cancel" disabled={busy} onClick={cancel}>Cancel request</button>}
            </div>
            <p className="ur-small"><Link to="/help">Contact support</Link></p>
          </>
        )}
        {error && <p className="ur-err" role="alert">{error} <button type="button" onClick={load}>Retry</button></p>}
      </section>
    </div>
  );
}
