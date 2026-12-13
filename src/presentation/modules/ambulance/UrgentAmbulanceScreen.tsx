import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ambulanceError, urgentAvailableApi } from '../../../services/ambulanceHelper';
import { Crumb } from './JourneyParts';
import { Call108 } from './AmbulanceV2Parts';
import ScheduledBookingForm from './ScheduledBookingForm';
import UrgentRequestStatus from './urgent/UrgentRequestStatus';
import './urgent/urgent.css';

// Urgent ambulance: one screen to request (pickup, patient state, ambulance, contact), then the live status.
// Dispatch, polling and cancel logic live in the two child components, unchanged.
export default function UrgentAmbulanceScreen() {
  const [params, setParams] = useSearchParams();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => { setError(null); urgentAvailableApi().then((r) => setEnabled(r.enabled)).catch((e) => setError(ambulanceError(e, 'Could not load urgent ambulance availability.'))); };
  useEffect(() => { void Promise.resolve().then(load); }, []);
  const open = params.get('open');
  return (
    <div className="aj ur">
      <Crumb label="Request ambulance" />
      <header className="ur-head">
        <div>
          <h1>Request an ambulance</h1>
        </div>
      </header>
      <Call108 />
      {open ? <UrgentRequestStatus id={open} />
        : enabled ? <ScheduledBookingForm mode="urgent" onSent={(id) => setParams({ open: id })} />
        : (
          <section className="ur-card" aria-label="Availability">
            {error ? <p className="ur-err" role="alert">{error} <button type="button" onClick={load}>Retry</button></p>
              : <p className="ur-hint" role="status">{enabled === null ? 'Checking ambulance availability…' : 'Urgent booking is not available right now. Please call 108.'}</p>}
          </section>
        )}
    </div>
  );
}
