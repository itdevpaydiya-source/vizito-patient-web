import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Activity, ArrowRight, ArrowUpDown, Building2, Check, ChevronRight, Flower2, HeartPulse, MapPin, Minus, Phone, Plus, RefreshCw, Route, ShieldCheck, Siren, Truck } from 'lucide-react';
import { PatientChoice } from './JourneyParts';
import ScheduledMap from './scheduled/ScheduledMap';
import MapPickerModal, { type PickedPoint } from './scheduled/MapPickerModal';
import SavedPlaces, { savedName, useSavedAddresses } from './scheduled/SavedPlaces';
import { addressText, type PatientAddress } from '../../../services/patientHelper';
import { addressAt, LOCATE_ERROR_TEXT, locateOnce, type LocateError } from '../../../services/location';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import { payOnline, PaymentCancelled, paymentErrorText, type PaidOnline } from '../../../services/razorpayCheckout';
import { WalletPayPanel, useWalletBalance, walletSplit } from '../../../components/wallet/WalletPayPanel';
import {
  ambulanceError, ambulancePolicyApi, bookAmbulanceApi, CONDITION_CHOICES, isNoAmbulance, MOBILITY, newIdempotencyKey, prepaidQuoteApi,
  routeEstimateApi, rupees, scheduledQuoteApi, TRANSFER_CHOICES, urgentRequestApi,
  type AmbulancePolicy, type PrepaidQuote, type Rates, type RouteEstimate, type ScheduledAvailability,
} from '../../../services/ambulanceHelper';
import './scheduled/ScheduledBooking.css';

// Shared booking form (prepaid) for scheduled and urgent trips, on one page with one button that asks for what is missing, then pays.
// The fare is fixed at booking (GET /ambulance/quote) and paid online before the request is sent out.
// Urgent mode has no date/time ("Now"), asks how the patient is.
const MAX_DAYS = 14;
const MAX_ATTENDANTS = 2;
const TYPES: { code: string; label: string; what: string; icon: typeof Truck }[] = [
  { code: 'PTA', label: 'Patient transport', what: 'Stable patients who need no medical care on the way: check-ups, discharge, dialysis.', icon: Truck },
  { code: 'BLS', label: 'Basic life support', what: 'Oxygen, stretcher and a trained EMT, for patients who may need basic care on the way.', icon: HeartPulse },
  { code: 'ALS', label: 'Advanced life support', what: 'Cardiac monitor, ventilator and a paramedic or nurse, for critical or closely monitored transfers.', icon: Activity },
];
// Planned trips only; the server decides whether it can be booked (a standard rate must exist).
const MORTUARY = { code: 'MORTUARY', label: 'Mortuary van', what: 'Dignified transport for a person who has passed away.', icon: Flower2 };
const SERIOUS = ['UNCONSCIOUS', 'BREATHING_DIFFICULTY', 'CHEST_PAIN', 'BLEEDING', 'ACCIDENT'];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const whenText = (d: Date) => d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const timeText = (min?: number | null, high?: number | null) => (min != null ? ` · about ${min}${high && high > min ? `–${high}` : ''} min` : '');
const routeText = (r: RouteEstimate | null) => (!r?.available || r.km === undefined ? null : `${r.km} km${timeText(r.minutes, r.minutes_high)}${r.approx ? ' (approximate)' : ''}`);
const quoteRoute = (q: PrepaidQuote) => `${q.km} km${timeText(q.minutes, q.minutes_high)}${q.approx ? ' (approximate)' : ''}`;
const NO_OPERATOR = /No ambulance operator near this pickup/i;

/** Desktop (≥1100 px) shows the summary card with the route; smaller screens show the route under the rows. */
function useDesktop() {
  const q = '(min-width: 1100px)';
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setOn(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return on;
}

/** The cancellation and refund policy, rendered from the server (never hard-coded numbers). */
export function PolicyDialog({ policy, error, onRetry, onClose }: { policy: AmbulancePolicy | null; error: string | null; onRetry: () => void; onClose: () => void }) {
  return (
    <VizitoDialog title={policy?.title || 'Payment, cancellation and refund policy'} onClose={onClose} className="sb-policy"
      footer={<button type="button" className="sb-policy-btn" onClick={onClose}>Close</button>}>
      {error ? <p role="alert">{error} <button type="button" className="sb-policy-link" onClick={onRetry}>Try again</button></p>
        : !policy ? <p role="status">Loading the policy…</p>
          : <>
            <p>{policy.payment}</p>
            <div className="sb-policy-table">
              <table>
                <thead><tr><th scope="col">If you cancel</th><th scope="col">Charge</th><th scope="col">Refund</th></tr></thead>
                <tbody>{policy.rules.map((r) => <tr key={r.when}><td>{r.when}</td><td>{r.charge}</td><td>{/^(scheduled|urgent) trip cancelled/i.test(r.when) && /^full refund$/i.test(r.refund) ? 'Fare back, ₹10 Vizito fee kept' : r.refund}</td></tr>)}</tbody>
              </table>
            </div>
            {policy.platform_fee && <p>{policy.platform_fee}</p>}
            <p>{policy.refunds}</p>
            <p><b>{policy.never_more}</b></p>
            <p className="sb-policy-ver">Policy version {policy.version}</p>
          </>}
    </VizitoDialog>
  );
}

type Need = 'pickup' | 'drop' | 'when' | 'type' | 'patient' | 'phone' | 'price' | 'accept';
const NONE_NEARBY = 'No ambulances available nearby';
const ACCEPT_MSG = 'Please accept the payment, cancellation and refund policy to continue.';

export default function ScheduledBookingForm({ info, transferType = 'DISCHARGE', mode = 'scheduled', onSent }: {
  info?: ScheduledAvailability; transferType?: string; mode?: 'scheduled' | 'urgent';
  /** Urgent: called with the urgent request ID after it is booked. */
  onSent?: (id: string) => void;
}) {
  const urgent = mode === 'urgent';
  const types = useMemo(() => (urgent ? TYPES : [...TYPES, MORTUARY]), [urgent]);
  const navigate = useNavigate();
  const desktop = useDesktop();
  const minLead = Math.max(info?.min_lead_minutes || 60, 1);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(t); }, []);
  // Trip
  const [pickup, setPickup] = useState<PickedPoint | null>(null);
  const [drop, setDrop] = useState<PickedPoint | null>(null);
  const [picker, setPicker] = useState<{ kind: 'pickup' | 'drop'; hint?: string; seed?: { label: string; query: string } } | null>(null);
  const saved = useSavedAddresses();
  const [choosing, setChoosing] = useState(true); // the pickup choices stay open until one is chosen
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const pickupRow = useRef<HTMLButtonElement>(null);
  const dropRow = useRef<HTMLButtonElement>(null);
  const whenRef = useRef<HTMLDivElement>(null);
  const typeRef = useRef<HTMLElement>(null);
  const patientRef = useRef<HTMLElement>(null);
  const priceRef = useRef<HTMLElement>(null);
  const acceptRef = useRef<HTMLInputElement>(null);
  // Never pre-filled: the patient must choose when the ambulance comes.
  const [day, setDay] = useState<'' | 'today' | 'tomorrow' | 'pick'>('');
  const [pickDate, setPickDate] = useState('');
  const [time, setTime] = useState('');
  const [transfer, setTransfer] = useState(transferType);
  const [route, setRoute] = useState<RouteEstimate | null>(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [rates, setRates] = useState<Record<string, Rates | null> | null>(null);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [type, setType] = useState('');
  // Patient
  const [forWho, setForWho] = useState('');
  const [, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [mobility, setMobility] = useState(urgent ? 'STRETCHER' : 'WALKING');
  const [conditions, setConditions] = useState<string[]>([]);
  const [attendants, setAttendants] = useState(1);
  // Price, policy, payment
  const [quote, setQuote] = useState<PrepaidQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteReload, setQuoteReload] = useState(0);
  const [policy, setPolicy] = useState<AmbulancePolicy | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);
  // Wallet pays first, Razorpay the rest (same rule as the server).
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  // Submit
  const [errors, setErrors] = useState<Partial<Record<Need, string>>>({});
  const [payError, setPayError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [refundNote, setRefundNote] = useState(false);
  const [busy, setBusy] = useState<'check' | 'pay' | 'book' | null>(null);

  // Vizito's standard rate per type: which types are bookable, and the fare rule shown on each card.
  const loadRates = useCallback(() => {
    setRatesError(null);
    Promise.all(types.map((t) => scheduledQuoteApi({ vehicle_type: t.code }).then((q) => [t.code, q.available && q.quote ? q.quote : null] as const)))
      .then((rows) => setRates(Object.fromEntries(rows)))
      .catch((e) => setRatesError(ambulanceError(e, 'Could not load ambulance types.')));
  }, [types]);
  useEffect(() => { void Promise.resolve().then(loadRates); }, [loadRates]);
  const loadPolicy = useCallback(() => {
    setPolicyError(null);
    ambulancePolicyApi().then(setPolicy).catch((e) => setPolicyError(ambulanceError(e, 'Could not load the policy.')));
  }, []);
  useEffect(() => { void Promise.resolve().then(loadPolicy); }, [loadPolicy]);

  const when = useMemo(() => {
    if (urgent || !day || !time) return null;
    const base = day === 'today' ? ymd(new Date(now)) : day === 'tomorrow' ? ymd(new Date(now + 86400000)) : pickDate;
    if (!base) return null;
    const d = new Date(`${base}T${time}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [urgent, day, pickDate, time, now]);
  // Earliest bookable pickup: now + lead time, rounded up to the 15-minute step.
  const earliest = new Date(Math.ceil((now + minLead * 60000) / 900000) * 900000);
  const todayYmd = ymd(new Date(now));
  const todayHasSlot = ymd(earliest) === todayYmd;
  const isToday = day === 'today' || (day === 'pick' && pickDate === todayYmd);
  const minTime = isToday && todayHasSlot ? `${String(earliest.getHours()).padStart(2, '0')}:${String(earliest.getMinutes()).padStart(2, '0')}` : undefined;
  const whenProblem = urgent ? null : !when ? 'Choose when the ambulance should come'
    : when.getTime() <= now ? 'That time has already passed. Choose a later time.'
    : when.getTime() < now + minLead * 60000 ? `Choose a time at least ${minLead} minutes from now.`
      : when.getTime() > now + MAX_DAYS * 86400000 ? `You can book up to ${MAX_DAYS} days ahead.` : null;

  // Distance and a traffic-adjusted time range (and the route line for the map), once both points are set.
  const whenIso = when?.toISOString();
  useEffect(() => {
    if (!pickup || !drop) return;
    let live = true;
    const t = window.setTimeout(() => {
      setRouteBusy(true);
      routeEstimateApi({ pickup_lat: pickup.lat, pickup_lng: pickup.lng, drop_lat: drop.lat, drop_lng: drop.lng, at: whenIso })
        .then((r) => { if (live) setRoute(r); })
        .catch((e) => { if (live) setRoute({ available: false, reason: ambulanceError(e, 'Could not work out the distance.') }); })
        .finally(() => { if (live) setRouteBusy(false); });
    }, 350);
    return () => { live = false; window.clearTimeout(t); };
  }, [pickup, drop, whenIso]);

  // The fixed fare the patient pays, once pickup, destination and type are set (debounced).
  const quoteQuery = () => ({ vehicle_type: type, pickup_lat: pickup!.lat, pickup_lng: pickup!.lng, drop_lat: drop!.lat, drop_lng: drop!.lng, at: whenIso, kind: urgent ? 'URGENT' as const : 'SCHEDULED' as const });
  const quoteReady = !!(pickup && drop && type);
  useEffect(() => {
    if (!pickup || !drop || !type) return;
    let live = true;
    const t = window.setTimeout(() => {
      setQuoteBusy(true); setQuoteError(null);
      prepaidQuoteApi(quoteQuery())
        .then((q) => { if (live) setQuote(q); })
        .catch((e) => { if (live) { setQuote(null); { const msg = ambulanceError(e, 'The price for this trip is not available right now.'); setQuoteError(/Cannot (GET|POST)|<\/?html|status code 5\d\d/i.test(msg) ? 'The price for this trip is not available right now. Try again in a moment.' : msg); } } })
        .finally(() => { if (live) setQuoteBusy(false); });
    }, 400);
    return () => { live = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup, drop, type, whenIso, quoteReload]);
  const shownQuote = quoteReady && !quoteBusy ? quote : null;
  // Nobody can take this trip right now: say so instead of asking for money. Missing = available.
  const noneNearby = shownQuote?.available === false;
  const shownRoute = pickup && drop ? route : null;

  const clearError = (k: Need) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));
  const openPicker = (kind: 'pickup' | 'drop', hint?: string, seed?: { label: string; query: string }) => setPicker({ kind, hint, seed });
  const chooseSaved = (a: PatientAddress) => {
    setLocateError(null);
    const text = addressText(a) || savedName(a);
    if (a.pin) { setPickup({ lat: a.pin.lat, lng: a.pin.lng, label: text, source: 'PIN', place: savedName(a) }); clearError('pickup'); setChoosing(false); }
    else openPicker('pickup', `${savedName(a)} has no map pin yet. Move the map so the pin sits on the exact spot.`, { label: text, query: [a.addressLine2, a.city, a.pincode].filter(Boolean).join(', ') || text });
  };
  const useCurrent = async () => {
    setLocating(true); setLocateError(null);
    try {
      const at = await locateOnce(true);
      if (at.accuracy && at.accuracy > 1000) { setLocateError('Your location is too approximate. Search the place or pick it on the map.'); return; }
      const addr = await addressAt(at).catch(() => null);
      setPickup({ lat: Number(at.lat.toFixed(6)), lng: Number(at.lng.toFixed(6)), label: addr?.text || `Current location (${at.lat.toFixed(5)}, ${at.lng.toFixed(5)})`, source: 'DEVICE' });
      clearError('pickup'); setChoosing(false);
    } catch (e) { setLocateError(LOCATE_ERROR_TEXT[e as LocateError] || 'Could not get your location. Search the place or pick it on the map.'); }
    finally { setLocating(false); }
  };
  const closePicker = useCallback(() => {
    const kind = picker?.kind;
    setPicker(null);
    // Back to the row that opened the window.
    window.setTimeout(() => (kind === 'drop' ? dropRow : pickupRow).current?.focus(), 0);
  }, [picker]);
  const confirmPoint = (p: PickedPoint) => {
    if (picker?.kind === 'drop') { setDrop(p); clearError('drop'); }
    else { setPickup(p); clearError('pickup'); setChoosing(false); }
    closePicker();
  };
  const swap = () => { const a = pickup, b = drop; setPickup(b ? { ...b, source: 'PIN', hospitalId: undefined } : null); setDrop(a ? { ...a, hospitalId: undefined } : null); };
  const toggleCondition = (code: string) => setConditions((c) => (c.includes(code) ? c.filter((x) => x !== code)
    : [...c.filter((x) => !(code === 'CONSCIOUS' && x === 'UNCONSCIOUS') && !(code === 'UNCONSCIOUS' && x === 'CONSCIOUS')), code]));

  // The first thing still missing, in page order: what the button asks for, and where it takes the patient.
  const digits = phone.replace(/\D/g, '');
  const missing: { key: Need; label: string; msg: string } | null =
    !pickup ? { key: 'pickup', label: 'Set the pickup point', msg: 'Set the pickup point on the map.' }
      : !drop ? { key: 'drop', label: 'Add the destination', msg: 'Set where the patient is going.' }
        : whenProblem ? { key: 'when', label: 'Choose pickup time', msg: whenProblem }
          : !type ? { key: 'type', label: 'Choose the ambulance type', msg: 'Choose the type of ambulance.' }
            : forWho === '__choose__' ? { key: 'patient', label: 'Choose the patient', msg: 'Choose the patient who needs the ambulance.' }
              : digits.length < 10 || digits.length > 15 ? { key: 'phone', label: 'Add a phone number', msg: 'Enter a phone number the crew can call.' }
                : quoteBusy || !shownQuote ? { key: 'price', label: quoteBusy || !quoteError ? 'Working out the price…' : 'Price unavailable', msg: '' }
                : noneNearby ? { key: 'price', label: 'Check again', msg: '' }
                  : null;

  const reveal = (k: Need) => {
    const target: HTMLElement | null = k === 'pickup' ? pickupRow.current : k === 'drop' ? dropRow.current
      : k === 'when' ? whenRef.current : k === 'type' ? typeRef.current : k === 'accept' ? acceptRef.current
        : k === 'price' ? priceRef.current : patientRef.current;
    if (!target) return;
    // After the error re-render (a scroll started in the same tick is cancelled by it), towards the whole row.
    const row = (k === 'accept' ? target.closest('label') : null) || target;
    window.setTimeout(() => {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = k === 'when' ? target.querySelector<HTMLElement>('button, input') : k === 'patient' || k === 'phone' ? target.querySelector<HTMLElement>('select, input, button') : target;
      window.setTimeout(() => focusable?.focus({ preventScroll: true }), 400);
    }, 60);
  };

  // One button: asks for what is missing, then pays and books. A refused booking is refunded by the server.
  const payAndBook = async () => {
    setSubmitError(null); setPayError(null); setRefundNote(false);
    if (noneNearby && missing?.key === 'price') { setQuoteReload((n) => n + 1); reveal('price'); return; }
    if (missing) {
      if (missing.msg) setErrors({ [missing.key]: missing.msg });
      reveal(missing.key);
      return;
    }
    if (!accepted || !shownQuote) {
      setErrors({ accept: ACCEPT_MSG });
      toast.error(ACCEPT_MSG);
      reveal('accept');
      return;
    }
    // Server says online booking is off: stop before Razorpay takes any money.
    if (shownQuote.online_enabled === false) {
      const msg = 'Online payment is not available right now, so ambulances cannot be booked in the app. Call 108 in an emergency.';
      setPayError(msg); toast.error(msg); return;
    }
    setErrors({});
    // Ask once more right before any money moves: the last ambulance may have been taken since the price loaded.
    setBusy('check');
    try {
      const fresh = await prepaidQuoteApi(quoteQuery());
      setQuote(fresh);
      if (fresh.available === false) { setBusy(null); reveal('price'); return; }
      if (fresh.amount !== shownQuote.amount) { const msg = `The price is now ${rupees(fresh.amount)}. Check it and press Pay again.`; setPayError(msg); toast(msg); setBusy(null); return; }
    } catch (e) {
      const msg = ambulanceError(e, 'Could not check for ambulances. Nothing was charged. Try again.');
      setPayError(msg); toast.error(msg); setBusy(null); return;
    }
    setBusy('pay');
    const split = walletSplit(shownQuote.amount, walletBal, useWallet);
    let paid: PaidOnline | undefined;
    try {
      if ((split.online ?? shownQuote.amount) > 0) paid = await payOnline({ amount: split.online ?? shownQuote.amount, purpose: 'ambulance', description: urgent ? 'Urgent ambulance' : 'Scheduled ambulance' });
    } catch (e) {
      const msg = paymentErrorText(e);
      setPayError(msg);
      if (e instanceof PaymentCancelled) toast(msg); else toast.error(msg);
      setBusy(null); return;
    }
    // Razorpay does not say which method was used here, so payment_method is left out.
    const common = {
      policy_accepted: true, policy_version: shownQuote.policy_version || policy?.version,
      payment: paid ? { razorpay_order_id: paid.razorpay_order_id, razorpay_payment_id: paid.razorpay_payment_id, razorpay_signature: paid.razorpay_signature } : undefined,
      use_wallet: split.wallet > 0 || undefined,
      pickup_address: pickup!.label.trim().slice(0, 300), drop_address: drop!.label.trim().slice(0, 300),
      latitude: pickup!.lat, longitude: pickup!.lng, pickup_source: pickup!.source, pickup_confirmed: true,
      drop_latitude: drop!.lat, drop_longitude: drop!.lng, destination_hospital_partner_id: drop!.hospitalId || undefined,
      mobility, vehicle_type: type, contact_phone: phone.trim() || undefined, family_member_id: forWho || undefined,
    };
    const key = newIdempotencyKey(); // one key per payment: a retried call returns the same booking
    setBusy('book');
    try {
      if (urgent) {
        const r = await urgentRequestApi({ ...common, patient_conditions: conditions }, key);
        onSent?.(r.id);
        return;
      }
      const trip = await bookAmbulanceApi({ ...common, transfer_type: transfer, scheduled_at: when!.toISOString(), attendants }, key);
      navigate(`/ambulance-trips?open=${encodeURIComponent(trip.id)}`);
    } catch (e) {
      if (isNoAmbulance(e)) setQuote({ ...shownQuote, available: false });
      setSubmitError(isNoAmbulance(e) ? `${NONE_NEARBY}.` : ambulanceError(e, 'The booking could not be completed.'));
      setRefundNote(!!paid || split.wallet > 0);
    } finally { setBusy(null); }
  };
  const noOperator = NO_OPERATOR.test(submitError || '') || submitError === `${NONE_NEARBY}.`;

  const typeMeta = types.find((t) => t.code === type);
  const priceLine = shownQuote ? rupees(shownQuote.amount) : null;
  const onlineDue = shownQuote ? walletSplit(shownQuote.amount, walletBal, useWallet).online : null;
  const dueLine = onlineDue != null ? rupees(onlineDue) : priceLine;
  const walletPart = shownQuote ? walletSplit(shownQuote.amount, walletBal, useWallet).wallet : 0;
  const payLabel = busy === 'check' ? 'Checking ambulances…' : busy === 'pay' ? 'Waiting for payment…' : busy === 'book' ? (urgent ? 'Sending request…' : 'Booking…')
    : missing ? missing.label : onlineDue === 0 ? 'Pay from wallet and book' : `Pay ${dueLine} and book`;
  const actions = (
    <div className="sb-actions">
      <button type="button" className={`sb-btn${urgent && !missing ? ' sb-btn--danger' : ''}${missing ? ' sb-btn--todo' : ''}`} onClick={() => void payAndBook()}
        disabled={!!busy} aria-busy={!!busy} aria-describedby={payError ? 'sb-pay-error' : undefined}>
        {urgent && !missing && <Siren aria-hidden="true" />}{noneNearby && !busy && <RefreshCw aria-hidden="true" />}{payLabel}{missing && !noneNearby && !busy && <ArrowRight aria-hidden="true" />}
      </button>
      {noneNearby && <a className="sb-btn sb-btn--danger" href="tel:108"><Phone aria-hidden="true" />Call 108</a>}
      {payError && <p className="sb-pay-error" role="alert" id="sb-pay-error">{payError}</p>}
    </div>
  );
  const routeBox = (
    <div className="sb-route" aria-live="polite">
      <Route aria-hidden="true" />
      {routeBusy ? <span>Working out the distance…</span>
        : routeText(shownRoute) ? <span><b>{routeText(shownRoute)}</b></span>
          : shownRoute && !shownRoute.available ? <span>{shownRoute.reason}</span>
            : <span>Distance and time appear when both points are set.</span>}
    </div>
  );
  const preview = pickup && drop ? (
    <ScheduledMap pickup={pickup} drop={drop} route={shownRoute?.available ? shownRoute.route ?? null : null} onPin={(k) => openPicker(k)} className="sb-map--preview"
      label={`Route from ${pickup.label} to ${drop.label}. Tap a pin to change it.`} />
  ) : null;

  const pointRow = (kind: 'pickup' | 'drop') => {
    const p = kind === 'pickup' ? pickup : drop;
    const Icon = kind === 'drop' && p?.hospitalId ? Building2 : MapPin;
    return (
      <button ref={kind === 'pickup' ? pickupRow : dropRow} type="button" className={`sb-point sb-point--${kind} ${p ? 'is-set' : ''} ${errors[kind] ? 'is-invalid' : ''}`} onClick={() => (kind === 'pickup' && p ? setChoosing((v) => !v) : openPicker(kind))} aria-expanded={kind === 'pickup' && p ? choosing : undefined}
        aria-invalid={!!errors[kind]} aria-label={`${kind === 'pickup' ? 'Pickup' : 'Destination'}: ${p ? p.label : 'not set'}. ${p ? 'Change' : 'Set'}.`}>
        <span className="sb-point-dot" aria-hidden="true"><Icon /></span>
        <span className="sb-point-body">
          <small>{kind === 'pickup' ? 'Pickup' : 'Destination'}</small>
          <b>{p ? p.label : kind === 'pickup' ? (urgent ? 'Where is the patient?' : 'Set the pickup point') : 'Hospital, clinic or address'}</b>
        </span>
        <span className="sb-point-act">{p ? 'Change' : 'Set'}<ChevronRight aria-hidden="true" /></span>
      </button>
    );
  };
  const chooseDay = (d: 'today' | 'tomorrow' | 'pick') => { setDay(d === 'today' && !todayHasSlot ? 'tomorrow' : d); clearError('when'); };

  return (
    <div className={`amb2 aj sb${urgent ? ' sb--urgent' : ''}`}>
      {urgent ? null : (
        <header className="sb-head">
          <div>
            <h1>Book a scheduled ambulance</h1>
            <p>For planned trips such as discharge, transfers and dialysis.</p>
          </div>
        </header>
      )}

      {noOperator && (
        <section className="sb-block" role="alert">
          <h2>{NONE_NEARBY}</h2>
          <p>{refundNote ? 'Your payment goes back to your Vizito wallet, usually within a few minutes.' : 'Nothing was charged.'} In an emergency, call 108.</p>
          <div className="sb-row">
            <a className="sb-btn sb-btn--danger" href="tel:108"><Phone aria-hidden="true" />Call 108</a>
            <button type="button" className="sb-btn sb-btn--ghost" onClick={() => { setSubmitError(null); setRefundNote(false); setQuoteReload((n) => n + 1); }}>Check again</button>
            <button type="button" className="sb-btn sb-btn--ghost" onClick={() => { setSubmitError(null); setRefundNote(false); reveal('pickup'); }}>Change the trip</button>
          </div>
        </section>
      )}

      <div className="sb-layout">
        <div className="sb-main">
          <section className="sb-card" aria-labelledby="sb-where">
            <h2 id="sb-where">Where</h2>
            <div className="sb-points">
              {pointRow('pickup')}
              <button type="button" className="sb-swap" onClick={swap} disabled={!pickup && !drop} aria-label="Swap pickup and destination"><ArrowUpDown aria-hidden="true" /></button>
              {pointRow('drop')}
            </div>
            {(choosing || !pickup) && <SavedPlaces rows={saved.rows} loading={saved.loading} selected={pickup} onSaved={chooseSaved} onCurrent={() => void useCurrent()} onMap={() => openPicker('pickup')} locating={locating} error={locateError} />}
            {errors.pickup && <p className="sb-field-error" role="alert">{errors.pickup}</p>}
            {errors.drop && <p className="sb-field-error" role="alert">{errors.drop}</p>}
            {routeBox}
            {!desktop && preview}
          </section>

          {!urgent && (
            <section className="sb-card" aria-labelledby="sb-when">
              <h2 id="sb-when">When</h2>
              <div ref={whenRef} className={`sb-when${(errors.when || (when && whenProblem)) ? ' is-invalid' : ''}`}>
                <p className={`sb-when-value${when && !whenProblem ? ' is-set' : ''}`} aria-live="polite">
                  {when && !whenProblem ? `Pickup ${whenText(when)}` : 'Choose pickup date and time'}
                </p>
                <div className="sb-chips sb-chips--scroll" role="radiogroup" aria-label="Pickup day">
                  {(todayHasSlot ? ['today', 'tomorrow', 'pick'] as const : ['tomorrow', 'pick'] as const).map((d) => (
                    <button key={d} type="button" role="radio" aria-checked={day === d} className={`sb-chip ${day === d ? 'is-on' : ''}`} onClick={() => chooseDay(d)}>
                      {d === 'today' ? 'Today' : d === 'tomorrow' ? 'Tomorrow' : 'Pick a date'}
                    </button>
                  ))}
                </div>
                <div className="sb-when-row">
                  {day === 'pick' && <label className="sb-field">Date<input type="date" value={pickDate} min={todayHasSlot ? todayYmd : ymd(new Date(now + 86400000))} max={ymd(new Date(now + MAX_DAYS * 86400000))} aria-invalid={!!errors.when} onChange={(e) => { setPickDate(e.target.value); clearError('when'); }} /></label>}
                  <label className="sb-field">Pickup time<input type="time" step={900} min={minTime} value={time} aria-invalid={!!errors.when} onChange={(e) => { setTime(e.target.value); clearError('when'); }} /></label>
                </div>
              </div>
              {(errors.when || (when && whenProblem))
                ? <p className="sb-field-error" role="alert">{(errors.when || (when && whenProblem))}</p>
                : <p className="sb-help">At least {minLead} minutes from now, up to {MAX_DAYS} days ahead.</p>}
              <h3 className="sb-sub">Type of trip</h3>
              <div className="sb-chips">
                {TRANSFER_CHOICES.map(([code, label]) => <button key={code} type="button" aria-pressed={transfer === code} className={`sb-chip ${transfer === code ? 'is-on' : ''}`} onClick={() => setTransfer(code)}>{label}</button>)}
              </div>
            </section>
          )}

          <section ref={typeRef} tabIndex={-1} className={`sb-card${errors.type ? ' is-invalid' : ''}`} aria-labelledby="sb-type">
            <h2 id="sb-type">Ambulance</h2>
            <p className="sb-help sb-help--top">One fixed price for the trip, paid online before {urgent ? 'the request goes out' : 'booking'}. Nothing more is charged later.</p>
            {ratesError ? <div className="sb-state"><p>{ratesError}</p><button type="button" className="sb-btn sb-btn--soft" onClick={loadRates}>Try again</button></div>
              : !rates ? <div className="sb-skel" aria-busy="true"><span /><span /><span /></div>
                : !Object.values(rates).some(Boolean) ? <div className="sb-state"><p>No ambulance type can be booked right now.</p><button type="button" className="sb-btn sb-btn--soft" onClick={loadRates}>Try again</button></div>
                  : (
                    <div className="sb-types">
                      {types.filter((t) => t.code !== 'MORTUARY' || rates.MORTUARY).map((t) => {
                        const q = rates[t.code];
                        const exact = type === t.code && shownQuote ? shownQuote.amount : null;
                        return (
                          <button key={t.code} type="button" className={`sb-type ${type === t.code ? 'is-on' : ''}`} aria-pressed={type === t.code} disabled={!q}
                            onClick={() => { setType(t.code); if (t.code === 'MORTUARY') setMobility('STRETCHER'); clearError('type'); }}>
                            <span className="sb-type-icon"><t.icon aria-hidden="true" /></span>
                            <span className="sb-type-body">
                              <b>{t.label}</b>
                              <span>{t.what}</span>
                              <small>{!q ? 'Not bookable on Vizito yet' : exact !== null ? <><strong>{rupees(exact)}</strong> for this trip</> : <>{rupees(q.base_fare)} for the first {q.included_km} km, then {rupees(q.per_km)} per km</>}</small>
                            </span>
                            <span className="sb-type-check" aria-hidden="true"><Check /></span>
                          </button>
                        );
                      })}
                    </div>
                  )}
            {errors.type && <p className="sb-field-error" role="alert">{errors.type}</p>}
          </section>

          <section ref={patientRef} className="sb-card" aria-labelledby="sb-patient">
            <h2 id="sb-patient">Patient</h2>
            <div className="sb-patient"><PatientChoice compact value={forWho} onChange={(v) => { setForWho(v); clearError('patient'); }} phone={phone} onPhone={(v) => { setPhone(v); clearError('phone'); }} onName={setName} /></div>
            {errors.patient && <p className="sb-field-error" role="alert">{errors.patient}</p>}
            {errors.phone && <p className="sb-field-error" role="alert">{errors.phone}</p>}
            {urgent && <>
              <h3 className="sb-sub">How is the patient?</h3>
              <div className="sb-chips" role="group" aria-label="Patient condition">
                {CONDITION_CHOICES.map(([code, label]) => <button key={code} type="button" aria-pressed={conditions.includes(code)} className={`sb-chip ${conditions.includes(code) ? 'is-on' : ''} ${SERIOUS.includes(code) ? 'sb-chip--serious' : ''}`} onClick={() => toggleCondition(code)}>{label}</button>)}
              </div>
            </>}
            {type !== 'MORTUARY' && <><h3 className="sb-sub">How will the patient travel?</h3>
            <div className="sb-chips">
              {MOBILITY.map((m) => <button key={m.code} type="button" aria-pressed={mobility === m.code} className={`sb-chip ${mobility === m.code ? 'is-on' : ''}`} onClick={() => setMobility(m.code)}>{m.label}</button>)}
            </div></>}
            {!urgent && <>
              <h3 className="sb-sub">{type === 'MORTUARY' ? 'Family members travelling along' : 'People travelling with the patient'}</h3>
              <div className="sb-stepper">
                <button type="button" aria-label="One less attendant" disabled={attendants <= 0} onClick={() => setAttendants((n) => Math.max(0, n - 1))}><Minus aria-hidden="true" /></button>
                <output aria-live="polite">{attendants}</output>
                <button type="button" aria-label="One more attendant" disabled={attendants >= MAX_ATTENDANTS} onClick={() => setAttendants((n) => Math.min(MAX_ATTENDANTS, n + 1))}><Plus aria-hidden="true" /></button>
                <span className="sb-help">Up to {MAX_ATTENDANTS}</span>
              </div>
            </>}
          </section>

          {!desktop && pickup && drop && (
            <section className="sb-card" aria-labelledby="sb-review">
              <h2 id="sb-review">Your trip</h2>
              <dl className="sb-sum">
                <div><dt>Pickup</dt><dd>{pickup.label}</dd></div>
                <div><dt>Destination</dt><dd>{drop.label}</dd></div>
                {routeText(shownRoute) && <div><dt>Distance</dt><dd>{routeText(shownRoute)}</dd></div>}
                <div><dt>When</dt><dd>{urgent ? 'Now' : when && !whenProblem ? whenText(when) : 'Not set yet'}</dd></div>
                <div><dt>Ambulance</dt><dd>{typeMeta?.label || 'Not chosen yet'}</dd></div>
              </dl>
            </section>
          )}

          <section ref={priceRef} tabIndex={-1} className="sb-card sb-price" aria-labelledby="sb-price-h" aria-live="polite">
            <h2 id="sb-price-h">Price and payment</h2>
            {!quoteReady ? <p className="sb-help sb-help--top">Set the pickup, destination and ambulance type to see the price.</p>
              : quoteBusy || (!quote && !quoteError) ? <div className="sb-skel" aria-busy="true"><span /></div>
                : quoteError || !shownQuote ? (
                  <div className="sb-state" role="alert">
                    <p>{quoteError || 'The price for this trip is not available right now.'} You can't pay until the price loads, so nothing has been charged.</p>
                    <button type="button" className="sb-btn sb-btn--soft" onClick={() => setQuoteReload((n) => n + 1)}>Try again</button>
                  </div>
                ) : noneNearby ? (
                  <div className="sb-none" role="alert">
                    <b>{NONE_NEARBY}</b>
                    <p>{shownQuote.unavailable_reason && !shownQuote.unavailable_reason.startsWith(NONE_NEARBY) ? shownQuote.unavailable_reason : urgent ? 'Nothing has been charged. If this is an emergency, call 108 now.' : 'Nothing has been charged. Try another time or ambulance type.'}</p>
                    <div className="sb-row">
                      <a className="sb-btn sb-btn--danger" href="tel:108"><Phone aria-hidden="true" />Call 108</a>
                      <button type="button" className="sb-btn sb-btn--ghost" onClick={() => setQuoteReload((n) => n + 1)}><RefreshCw aria-hidden="true" />Check again</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <dl className="sb-bill">
                      <div><dt>Ambulance fare<small>{quoteRoute(shownQuote)} · {rupees(shownQuote.fare.base_fare)} covers the first {shownQuote.fare.included_km} km, then {rupees(shownQuote.fare.per_km)} per km</small></dt><dd>{rupees(shownQuote.fare_amount ?? shownQuote.amount - (shownQuote.patient_fee ?? 0))}</dd></div>
                      {shownQuote.fee_waived ? <div><dt>Vizito fee<small>Free on this booking</small></dt><dd><s>{rupees(shownQuote.standard_fee)}</s> {rupees(0)}</dd></div>
                        : (shownQuote.patient_fee ?? 0) > 0 && <div><dt>Vizito fee<small>Not refunded if you cancel</small></dt><dd>{rupees(shownQuote.patient_fee)}</dd></div>}
                    </dl>
                    <WalletPayPanel balance={walletBal} total={shownQuote.amount} on={useWallet} onChange={setUseWallet} disabled={!!busy} />
                    <dl className="sb-bill">
                      {walletPart > 0 && <div className="sb-bill-wallet"><dt>From your Vizito wallet</dt><dd>−{rupees(walletPart)}</dd></div>}
                      <div className="sb-bill-total"><dt>Total to pay now</dt><dd>{dueLine}</dd></div>
                    </dl>
                    <p className="sb-help">{onlineDue === 0 ? 'Paid fully from your wallet. ' : ''}Fixed price. Nothing more is charged later.</p>
                  </>
                )}
            <div className="sb-pay">
              <ShieldCheck aria-hidden="true" />
              <p><b>Paid online before {urgent ? 'the request goes out' : 'booking'}. No cash.</b><span>UPI, card or net banking in a secure Razorpay window. {urgent ? 'Vizito asks the nearest ambulances right away.' : 'Vizito sends your request to ambulance operators nearby; you are told as soon as one accepts.'} If no ambulance takes it, you get a full refund.</span></p>
            </div>
            <label className={`sb-consent sb-accept${errors.accept ? ' is-invalid' : ''}`}>
              <input ref={acceptRef} type="checkbox" checked={accepted} aria-invalid={!!errors.accept} aria-describedby={errors.accept ? 'sb-accept-error' : undefined}
                onChange={(e) => { setAccepted(e.target.checked); if (e.target.checked) clearError('accept'); }} />
              <span>I have read and accept the <button type="button" className="sb-link sb-link--inline" onClick={() => setPolicyOpen(true)}>payment, cancellation and refund policy</button>.</span>
            </label>
            {errors.accept && <p id="sb-accept-error" className="sb-field-error" role="alert">{errors.accept}</p>}
          </section>

          {submitError && !noOperator && (
            <p className="sb-submit-error" role="alert">{submitError}{refundNote && ' Your payment goes back to your Vizito wallet, usually within a few minutes.'}</p>
          )}
        </div>

        {desktop && (
          <aside className="sb-summary" aria-label="Booking summary">
            {preview}
            <dl className="sb-sum">
              <div><dt>Pickup</dt><dd>{pickup?.label || 'Not set yet'}</dd></div>
              <div><dt>Destination</dt><dd>{drop?.label || 'Not set yet'}</dd></div>
              {routeText(shownRoute) && <div><dt>Distance</dt><dd>{routeText(shownRoute)}</dd></div>}
              <div><dt>When</dt><dd>{urgent ? 'Now' : when && !whenProblem ? whenText(when) : 'Not set yet'}</dd></div>
              {typeMeta && <div><dt>Ambulance</dt><dd>{typeMeta.label}</dd></div>}
            </dl>
            <div className="sb-sum-fare">
              <span>Total to pay now</span>
              <b>{quoteBusy ? '…' : noneNearby ? '—' : dueLine || '—'}</b>
              <small>{noneNearby ? `${NONE_NEARBY}.` : priceLine ? (walletPart > 0 ? `${rupees(walletPart)} of ${priceLine} comes from your wallet.` : 'Fixed price. Nothing more later.') : quoteReady && quoteError ? 'Price unavailable right now.' : 'Set the trip and the ambulance to see the price.'}</small>
            </div>
            <div className="sb-sum-actions">{actions}</div>
          </aside>
        )}
      </div>

      {!desktop && (
        <div className="sb-bar">
          <div className="sb-bar-info">
            {noneNearby ? <span>No ambulances nearby</span> : priceLine ? <><small>Total to pay now</small><b>{dueLine}</b></> : <span>{quoteBusy ? 'Working out the price…' : quoteReady && quoteError ? 'Price unavailable' : 'Set the trip and the ambulance'}</span>}
          </div>
          <div className="sb-bar-actions">{actions}</div>
        </div>
      )}

      {picker && <MapPickerModal kind={picker.kind} initial={picker.kind === 'pickup' ? pickup : drop} hint={picker.hint} seed={picker.seed} onClose={closePicker} onConfirm={confirmPoint} />}
      {policyOpen && <PolicyDialog policy={policy} error={policyError} onRetry={loadPolicy} onClose={() => setPolicyOpen(false)} />}
    </div>
  );
}
