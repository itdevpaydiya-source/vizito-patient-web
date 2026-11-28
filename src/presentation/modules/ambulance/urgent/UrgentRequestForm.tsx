import { useEffect, useMemo, useState } from 'react';
import { Siren } from 'lucide-react';
import {
  ambulanceError, newIdempotencyKey, ratesText, scheduledQuoteApi, urgentRequestApi,
  CONDITION_CHOICES, VEHICLE_CHOICES, type ScheduledQuote,
} from '../../../../services/ambulanceHelper';
import PickupPicker, { type Pickup } from '../PickupPicker';
import { Destination, PatientChoice, SavedAddresses } from '../JourneyParts';

// Urgent request on one screen (redesign 2026-11-23). Same request body, idempotency key, quotes and checks as the
// previous three-step form; only the layout changed. Pickup first, then who and how the patient is, then the ambulance.

/** Conditions that call for advanced life support; everything else starts on basic life support (always changeable). */
const ALS_CONDITIONS = ['UNCONSCIOUS', 'BREATHING_DIFFICULTY', 'CHEST_PAIN'];
const SERIOUS = ['UNCONSCIOUS', 'BREATHING_DIFFICULTY', 'CHEST_PAIN', 'BLEEDING', 'ACCIDENT'];
const PURPOSE: Record<string, string> = {
  PTA: 'For a stable patient who needs to lie down or sit in a wheelchair.',
  BLS: 'Oxygen, stretcher and a trained emergency technician.',
  ALS: 'Cardiac monitor, ventilator and a paramedic or nurse.',
};

function suggestedType(conditions: string[], quotes: ScheduledQuote[]) {
  const want = conditions.some((c) => ALS_CONDITIONS.includes(c)) ? 'ALS' : 'BLS';
  const ok = (code: string) => quotes.find((q) => q.vehicle_type === code)?.available;
  return ok(want) ? want : ['BLS', 'ALS', 'PTA'].find(ok) || '';
}

export default function UrgentRequestForm({ onSent }: { onSent: (id: string) => void }) {
  const [pick, setPick] = useState<Pickup | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [f, setF] = useState({ forWho: '', patientName: 'Myself', phone: '', address: '', landmark: '', mobility: 'STRETCHER', type: '', hospital: '', hospitalId: '' });
  const [typeTouched, setTypeTouched] = useState(false);
  const [conditions, setConditions] = useState<string[]>([]);
  const [quotes, setQuotes] = useState<ScheduledQuote[]>([]);
  const [quotesLoading, setQuotesLoading] = useState(true);
  const [quotesReload, setQuotesReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useMemo(() => newIdempotencyKey(), []);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  // Maximum rates per vehicle type (same calls as before).
  useEffect(() => {
    let active = true;
    Promise.all(VEHICLE_CHOICES.map(async ([code]) => {
      try { return await scheduledQuoteApi({ vehicle_type: code }); } catch (e) { return { vehicle_type: code, available: false, reason: ambulanceError(e, 'Could not load rates.') } as ScheduledQuote; }
    })).then((q) => { if (active) { setQuotes(q); setQuotesLoading(false); } });
    return () => { active = false; };
  }, [quotesReload]);

  // Until the patient picks a type themselves, follow the suggestion for the condition they tapped.
  const suggestion = suggestedType(conditions, quotes);
  const type = typeTouched ? f.type : suggestion;
  const q = quotes.find((x) => x.vehicle_type === type);

  const toggleCondition = (code: string) => setConditions((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c.filter((x) => !(code === 'CONSCIOUS' && x === 'UNCONSCIOUS') && !(code === 'UNCONSCIOUS' && x === 'CONSCIOUS')), code]));

  // What still stops the request (the same checks the steps used to make), in plain words.
  const missing = f.forWho === '__choose__' ? 'Choose the linked patient who needs the ambulance.'
    : (!pick || !confirmed) && f.address.trim().length < 10 ? 'Confirm the pickup pin or enter a full pickup address.'
    : !q?.available ? (quotesLoading ? 'Loading ambulance types…' : 'Choose an available ambulance type.')
    : f.phone.replace(/\D/g, '').length < 10 ? 'Enter a 10-digit phone number the crew can call.'
    : null;

  const send = async () => {
    if (missing) { setError(missing); return; }
    setBusy(true); setError(null);
    try {
      const r = await urgentRequestApi({
        contact_phone: f.phone, family_member_id: f.forWho || undefined, pickup_address: f.address, landmark: f.landmark || undefined, mobility: f.mobility, vehicle_type: type,
        patient_conditions: conditions, destination_hospital_partner_id: f.hospitalId || undefined,
        ...(pick && confirmed ? { latitude: pick.lat, longitude: pick.lng, pickup_source: pick.source, pickup_confirmed: true, accuracy_m: pick.accuracy } : {}),
      }, key);
      onSent(r.id);
    } catch (e) { setError(ambulanceError(e, 'Could not send request.')); }
    finally { setBusy(false); }
  };

  const action = (
    <div className="ur-act">
      <button type="button" className="ur-go" onClick={send} disabled={busy || !!missing}>
        <Siren size={20} aria-hidden="true" />{busy ? 'Sending…' : 'Request ambulance now'}
      </button>
      {missing && !busy && <p className="ur-need" role="status">{missing}</p>}
    </div>
  );

  return (
    <>
      <div className="ur-grid">
        {/* 1. Pickup: the map leads */}
        <section className="ur-card" aria-label="Pickup">
          <h2 className="ur-label"><i>1</i>Where is the patient?</h2>
          <PickupPicker autoLocate value={pick} confirmed={confirmed} onChange={(p) => { setPick(p); setConfirmed(false); }} onConfirm={setConfirmed} onUseAddress={(address) => set({ address: address.slice(0, 300) })} />
          <label className="ur-field">Pickup address<textarea aria-label="Pickup address" value={f.address} maxLength={300} onChange={(e) => set({ address: e.target.value })} placeholder="House, street, area, city" /></label>
          <label className="ur-field">Landmark or instructions (optional)<input aria-label="Landmark / pickup instructions" value={f.landmark} maxLength={200} onChange={(e) => set({ landmark: e.target.value })} placeholder="e.g. Main gate, call when you reach" /></label>
          <details className="ur-saved"><summary>Use a saved address</summary>
            <SavedAddresses onSelect={(address, p) => { set({ address: address.slice(0, 300) }); setPick(p); setConfirmed(false); }} />
          </details>
        </section>

        <div className="ur-side">
          <section className="ur-card" aria-label="Patient and ambulance">
            {/* 2. How is the patient */}
            <div className="ur-sec">
              <h2 className="ur-label"><i>2</i>How is the patient?</h2>
              <div className="ur-chips" role="group" aria-label="Patient condition">
                {CONDITION_CHOICES.map(([code, label]) => (
                  <button key={code} type="button" className={`ur-chip ${SERIOUS.includes(code) ? 'danger' : ''}`} aria-pressed={conditions.includes(code)} onClick={() => toggleCondition(code)}>{label}</button>
                ))}
              </div>
              <label className="ur-toggle"><span>Patient needs oxygen</span><input type="checkbox" aria-label="Patient needs oxygen" checked={f.mobility === 'OXYGEN'} onChange={(e) => set({ mobility: e.target.checked ? 'OXYGEN' : 'STRETCHER' })} /></label>
            </div>

            {/* 3. Ambulance, suggested from the condition */}
            <div className="ur-sec">
              <h2 className="ur-label"><i>3</i>Ambulance</h2>
              {quotesLoading ? <p className="ur-hint" role="status">Loading ambulance types…</p> : !quotes.some((x) => x.available) ? (
                <p className="ur-err" role="alert">No ambulance type can be requested right now. <button type="button" onClick={() => { setQuotesLoading(true); setQuotesReload((n) => n + 1); }}>Try again</button></p>
              ) : (
                <div className="ur-types">
                  {VEHICLE_CHOICES.map(([code, label]) => {
                    const x = quotes.find((v) => v.vehicle_type === code);
                    return (
                      <button key={code} type="button" className="ur-type" disabled={!x?.available} aria-pressed={type === code} onClick={() => { setTypeTouched(true); set({ type: code }); }}>
                        <span className="dot" aria-hidden="true" />
                        <span><b>{label}{code === suggestion && !typeTouched && <span className="tag">Suggested</span>}</b><small>{x?.available ? PURPOSE[code] : x?.reason || 'Not available right now.'}</small></span>
                      </button>
                    );
                  })}
                </div>
              )}
              {q?.quote && <p className="ur-pay">Up to {ratesText(q.quote)}. You pay online in the app after the trip.</p>}
            </div>

            {/* 4. Who and how to reach them */}
            <div className="ur-sec">
              <h2 className="ur-label"><i>4</i>Who needs it</h2>
              <PatientChoice value={f.forWho} onChange={(forWho) => set({ forWho })} phone={f.phone} onPhone={(phone) => set({ phone })} onName={(patientName) => set({ patientName })} />
              <details className="ur-more"><summary>Add a destination hospital (optional)</summary>
                <Destination value={f.hospital} onChange={(hospital, hospitalId) => set({ hospital, hospitalId: hospitalId || '' })} />
                <p className="ur-hint">The crew can also confirm the destination with you.</p>
              </details>
            </div>
            {error && <p className="ur-err" role="alert">{error}</p>}
            <div className="ur-side-act">{action}</div>
          </section>
        </div>
      </div>
      <div className="ur-bar">{action}</div>
    </>
  );
}
