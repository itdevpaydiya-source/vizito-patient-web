import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Ambulance, CalendarDays, ChevronRight, ShieldCheck, Zap } from 'lucide-react';
import LocationBar from '../../components/location/LocationBar';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import { ambulanceError, myTripsApi, scheduledAvailableApi, TRANSFER_CHOICES, rupees, type MyTrip, type ScheduledAvailability } from '../../../services/ambulanceHelper';
import { useSearchArea } from '../../../services/location';
import ScheduledBookingForm from './ScheduledBookingForm';
import { dateText } from './JourneyParts';
import { destinationAddress } from './TrackingDetails';
import { ActionCard, AmbCrumb, CtaButton, CtaLink, ErrorNote, Kicker, LoadingBlock, StateCard, StatusPill, AMB_HERO_IMAGE } from './AmbulanceV2Parts';

const SHOW_EVENT_STANDBY = false;

export default function BookAmbulanceScreen() {
  const [params, setParams] = useSearchParams();
  const transfer = params.get('transfer');
  const [trips, setTrips] = useState<MyTrip[] | null>(null);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [info, setInfo] = useState<ScheduledAvailability | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [eventOpen, setEventOpen] = useState(false);
  const area = useSearchArea();

  const loadTrips = useCallback(() => {
    setTripsError(null);
    myTripsApi().then(setTrips).catch(error => setTripsError(ambulanceError(error, 'Could not load your ambulance trips.')));
  }, []);
  const loadInfo = useCallback(() => {
    setInfoError(null);
    scheduledAvailableApi().then(setInfo).catch(error => setInfoError(ambulanceError(error, 'Could not check whether scheduled booking is open.')));
  }, []);
  useEffect(() => { loadInfo(); if (!transfer) loadTrips(); }, [loadTrips, loadInfo, transfer]);

  if (transfer) {
    return (
      <div className="amb2 aj">
        <AmbCrumb label="Book ambulance" />
        {info
          ? <ScheduledBookingForm info={info} transferType={TRANSFER_CHOICES.some(([code]) => code === transfer) ? transfer : 'DISCHARGE'} />
          : infoError            ? <section className="amb2-card"><StateCard title="Booking could not be opened" text={infoError} onRetry={loadInfo} action={<button type="button" className="amb2-link" onClick={() => setParams(p => { const next = new URLSearchParams(p); next.delete('transfer'); return next; })}>Back to ambulance home</button>} /></section>
            : <section className="amb2-card"><LoadingBlock rows={3} label="Checking scheduled booking…" /></section>}
      </div>
    );
  }

  const family = params.get('family_member_id');
  const urgentTo = family ? `/urgent-ambulance?family_member_id=${encodeURIComponent(family)}` : '/urgent-ambulance';

  const from = params.get('from');
  return (
    <div className="amb2 aj">
      <AmbCrumb />
      {from && <p className="amb2-from" role="note">Vizito sends your booking to the nearest free ambulances, so <b>{from.slice(0, 80)}</b> or another agency nearby may take it.</p>}

      <section className="amb2-hero" aria-labelledby="amb2-home-title">
        <div className="amb2-hero-copy">
          <Kicker icon={Ambulance}>Ambulance services{area ? ` in ${area.label}` : ''}</Kicker>
          <h1 id="amb2-home-title">Fast, safe and reliable ambulance support</h1>
          <p>Emergency response, hospital transfers, home care and event medical support with verified operators.</p>
          <div className="amb2-hero-loc"><LocationBar compact purpose="find ambulance services near you" /></div>
        </div>
        <div className="amb2-hero-media">
          <img src={AMB_HERO_IMAGE} alt="Ambulance ready outside a hospital" />
        </div>
      </section>

      <div className="amb2-actions">
        <ActionCard tone="urgent" icon={Zap} title="Urgent (now)" text="For emergencies or immediate medical needs.">
          <CtaLink to={urgentTo}>Book urgent ambulance</CtaLink>
        </ActionCard>

        <ActionCard tone="scheduled" icon={CalendarDays} title="Scheduled transfer" text="Hospital discharge, dialysis, check-up or planned transfer.">
          {infoError
            ? <><ErrorNote error={infoError} onRetry={loadInfo} /><span className="amb2-action-cta amb2-action-cta--disabled">Schedule ambulance</span></>
            : info === null
              ? <span className="amb2-action-cta amb2-action-cta--disabled" role="status">Checking availability…</span>
              // Both models book here: driver dispatch (enabled) or the operator the patient chooses (Owner-managed).
              : <CtaLink to="/book-ambulance?transfer=DISCHARGE">Schedule ambulance</CtaLink>}
        </ActionCard>

        {/* Event standby is hidden for now (Ravi 2026-11-24); flip SHOW_EVENT_STANDBY to bring it back. */}
        {SHOW_EVENT_STANDBY && <ActionCard tone="event" icon={ShieldCheck} title="Event standby" text="For events, workplaces and on-site medical support.">
          <CtaButton onClick={() => setEventOpen(true)}>Request for event</CtaButton>
        </ActionCard>}
      </div>

      <section className="amb2-card amb2-trips" aria-labelledby="amb2-recent-title">
        <div className="amb2-card-head">
          <div>
            <h2 id="amb2-recent-title">My trips</h2>
            <p>Your latest ambulance requests and trips.</p>
          </div>
          <Link className="amb2-link" to="/ambulance-trips">View all<ChevronRight size={14} aria-hidden="true" /></Link>
        </div>

        {trips === null && !tripsError
          ? <LoadingBlock rows={2} label="Loading your recent trips…" />
          : tripsError
            ? <StateCard title="Your trips could not be loaded" text={tripsError} onRetry={loadTrips} />
            : trips && trips.length === 0
              ? <StateCard title="No ambulance trips yet" text="When you request or complete an ambulance trip, it will appear here." action={<Link className="amb2-btn amb2-btn--outline amb2-btn--sm" to="/book-ambulance?transfer=DISCHARGE">Schedule an ambulance</Link>} />
              : <ul className="amb2-tlist">
                {trips!.slice(0, 3).map(trip => {
                  const d = trip.scheduled_at ? new Date(trip.scheduled_at) : null;
                  const valid = d && !Number.isNaN(d.getTime());
                  const noFare = ['CANCELLED', 'DECLINED', 'EXPIRED'].includes(trip.status);
                  const fare = noFare ? null : trip.final_fare != null ? rupees(trip.final_fare) : trip.estimated_fare != null ? `${rupees(trip.estimated_fare)} est.` : 'After trip';
                  return (
                    <li key={trip.id}>
                      <Link className="amb2-tcard" to={`/ambulance-trips?open=${encodeURIComponent(trip.id)}`} aria-label={`Trip ${trip.trip_number}, ${dateText(trip.scheduled_at)}, ${trip.status_label}. View details`}>
                        <span className="amb2-tcard-date" aria-hidden="true">
                          {valid
                            ? <><small>{d!.toLocaleString('en-IN', { month: 'short' })}</small><b>{d!.getDate()}</b><em>{d!.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</em></>
                            : <b>—</b>}
                        </span>
                        <span className="amb2-tcard-route">
                          <span className="amb2-tcard-stop amb2-tcard-stop--from"><i /><span>{trip.pickup_address}</span></span>
                          <span className="amb2-tcard-stop amb2-tcard-stop--to"><i /><span>{destinationAddress(trip.drop_address)}</span></span>
                        </span>
                        <span className="amb2-tcard-meta">
                          <span className="amb2-tcard-vehicle"><Ambulance size={13} aria-hidden="true" />{trip.vehicle_type_label}{trip.is_urgent && <small>Emergency</small>}</span>
                          <span className="amb2-tcard-id">{trip.trip_number}</span>
                        </span>
                        <span className="amb2-tcard-end">
                          <StatusPill status={trip.status} label={trip.status_label} />
                          <span className={`amb2-tcard-fare${fare ? '' : ' is-empty'}`}>{fare ?? 'No charge'}</span>
                        </span>
                        <span className="amb2-tcard-go" aria-hidden="true"><ChevronRight size={16} /></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>}
      </section>

      {eventOpen && (
        <VizitoDialog
          title="Event medical standby"
          onClose={() => setEventOpen(false)}
          footer={<><button type="button" className="amb2-btn amb2-btn--ghost" onClick={() => setEventOpen(false)}>Close</button><Link className="amb2-btn" to="/help">Contact support</Link></>}
        >
          <p>Event standby is arranged by the Vizito support team so a verified operator and ambulance can be reserved for your event.</p>
          <p className="amb2-muted">It cannot be booked instantly in the app yet. Share the event date, venue, timings and expected number of people with support.</p>
        </VizitoDialog>
      )}
    </div>
  );
}
