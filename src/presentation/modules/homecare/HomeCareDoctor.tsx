import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import ViewWalletLink from '../../components/ViewWalletLink';
import {
  ArrowLeft, ArrowRight, CalendarDays, Check, Clock, FileText, Home, KeyRound, Loader2, LocateFixed, MapPin, Navigation, RotateCcw, ShieldCheck,
  Stethoscope, User,
} from 'lucide-react';
import BookingForChip, { useBookingFamily } from '../family/BookingForChip';
import { payOnline, PaymentCancelled, type PaidOnline } from '../../../services/razorpayCheckout';
import { usePlatformFeeQuote } from '../../../services/walletPolicy';
import { WalletPayPanel, useWalletBalance, walletSplit, paidViaLabel } from '../../../components/wallet/WalletPayPanel';
import HomePinField from '../../components/location/HomePinField';
import CancellationRefundPolicy from '../../components/CancellationRefundPolicy';
import { paidLabel, TestPaymentNote } from '../../../config/payments';
import {
  bookHomeVisitApi, cancelHomeVisitApi, checkHomeVisitApi, homeVisitDoctorsApi, homeVisitLength, homeVisitOfferApi, labError, myHomeVisitsApi, rupees,
  type HomeVisitDoctor, type MyHomeVisit,
} from '../../../services/labHelper';
import { getAddressesApi, type PatientAddress } from '../../../services/patientHelper';
import { addressAt, locateOnce, locationWasDenied, setSearchArea, type LatLng, type LocateError, type SearchArea } from '../../../services/location';
import ServiceLocationDialog from '../../components/location/ServiceLocationDialog';
import { dateLong, dateTiny, dayChips, nextDayToTry, time12 } from './homeCareV2Data';
import { doctorCancelledAfterConfirm } from '../consultations/homeVisitStatus';
import { Crumbs, StepBar } from './HomeCareV2';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../../components/ui/accordion';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import './HomeCareV2.css';
import './HomeCareDoctor.css';
import { useLiveRefresh } from '../../../utils/useNotificationSocket';

// Doctor at home, in the same 4-step shell as nursing / physio / caregiver:
// doctor → details (who, reason, address, date & time on one page) → review & pay → confirmed.
const STEPS = ['Doctor', 'Details', 'Review & pay', 'Confirmed'];
type Step = 'doctor' | 'who' | 'review';
const STEP_NO: Record<Step, number> = { doctor: 1, who: 2, review: 3 };
const STEP_LABEL: Record<Step, string> = { doctor: 'Choose a doctor', who: 'Details', review: 'Review & pay' };
type Section = 'reason' | 'address' | 'when';

const partOfDay = (t: string) => (t < '12:00' ? 'Morning' : t < '17:00' ? 'Afternoon' : 'Evening');
const savedName = (d: PatientAddress) => (d.addressType === 'HOME' ? 'Home' : d.addressType === 'WORK' ? 'Work' : (d.label || 'Saved address'));
const samePoint = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
// Errors about where the visit is (outside the doctor's radius, no map pin) belong next to the address.
const ADDRESS_ERROR = /travels up to|km away|on the map|map pin|where the doctor should come/i;
const GPS_NOTE: Record<LocateError, string> = {
  denied: 'Location access is off for Vizito',
  unavailable: 'We couldn’t find your current location',
  timeout: 'Finding your current location took too long',
  unsupported: 'This browser can’t share your location',
  insecure: 'Your current location needs a secure (https) connection',
};
const kmAway = (km?: number | null) => (km != null && Number.isFinite(Number(km)) ? `${Number(km).toFixed(1)} km away` : '');

export default function HomeCareDoctor() {
  const [step, setStep] = useState<Step>('doctor');
  const [familyMemberId, setFamilyMemberId] = useState('');
  const { family, error: familyError } = useBookingFamily(setFamilyMemberId);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [pincode, setPincode] = useState('');
  const [searchError, setSearchError] = useState('');
  const [doctors, setDoctors] = useState<HomeVisitDoctor[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [doc, setDoc] = useState<HomeVisitDoctor | null>(null);
  // Online payment = visit fee + Vizito platform fee; the wallet pays first, Razorpay the rest (same rule as the server).
  // APPOINTMENT quote: home visits share the doctor/hospital free rebook; the server charges the same amount.
  const feeQuote = usePlatformFeeQuote('APPOINTMENT');
  const platformFee = feeQuote?.fee ?? null;
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  const payTotal = doc && platformFee != null ? Number(doc.fee) + platformFee : null;
  const split = walletSplit(payTotal, walletBal, useWallet);
  const walletPart = split.wallet;
  const amountDue = split.online;
  const days = dayChips(8); // today + 7 days; the backend only offers times that are still bookable today
  const [date, setDate] = useState(days[0].iso);
  const [slots, setSlots] = useState<string[] | null>(null);
  /** The visit length of each time. A doctor's visits can be longer on some days. */
  const [minutesAt, setMinutesAt] = useState<Record<string, number>>({});
  const [time, setTime] = useState('');
  const [addr, setAddr] = useState({ line: '', area: '', landmark: '', city: '' });
  const [visitPin, setVisitPin] = useState<LatLng | null>(null);
  const [addrErr, setAddrErr] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [open, setOpen] = useState<Section[]>(['reason', 'address', 'when']);
  const alertRef = useRef<HTMLDivElement>(null);
  const addrErrRef = useRef<HTMLParagraphElement>(null);
  const lastSearch = useRef('');
  const resolveRun = useRef(0);
  const [saved, setSaved] = useState<PatientAddress[]>([]);
  const [loc, setLoc] = useState<{ title: string; sub: string; gps?: boolean } | null>(null);
  const [booting, setBooting] = useState(true);
  const [locNote, setLocNote] = useState('');
  const [picking, setPicking] = useState(false);

  const go = (next: Step) => {
    setErr(null);
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Doctors whose home-visit radius reaches this point, nearest first.
  const search = useCallback(async (at: LatLng) => {
    const key = `${at.lat},${at.lng}`;
    lastSearch.current = key;
    setSearchError(''); setDoc(null); setDoctors(null); setSearching(true);
    try { const rows = await homeVisitDoctorsApi(at); if (lastSearch.current === key) setDoctors(rows); }
    catch (e2) { if (lastSearch.current === key) setSearchError(labError(e2, 'Could not search for doctors.')); }
    finally { if (lastSearch.current === key) setSearching(false); }
  }, []);

  // A saved address with a map pin: the doctor comes here, so it also fills the visit address in Details.
  const pickSaved = useCallback((d: PatientAddress, at: LatLng, note = '') => {
    resolveRun.current++;
    setLoc({ title: savedName(d), sub: [d.addressLine1, d.addressLine2, d.city].filter(Boolean).join(', ') });
    setAddr({ line: d.addressLine1 || '', area: d.addressLine2 || '', landmark: d.landmark || '', city: d.city || '' });
    setPincode(d.pincode || '');
    setPoint(at); setVisitPin(at); setAddrErr(''); setLocNote(note);
    void search(at);
  }, [search]);

  // A point (current location or a searched area): search at once, then name the area from the map
  // and pre-fill area and city; the patient adds the house number in Details.
  const pickPoint = useCallback(async (a: SearchArea, list: PatientAddress[]) => {
    const at = { lat: a.lat, lng: a.lng };
    const match = list.find((s) => s.pin && samePoint(s.pin, at));
    if (match) { pickSaved(match, at); return; }
    const token = ++resolveRun.current;
    const gps = a.source === 'gps';
    setLoc({ title: gps ? 'Using your current location' : a.label || 'Selected location', sub: gps && a.label !== 'Your current location' ? a.label : '', gps });
    setAddr({ line: '', area: '', landmark: '', city: a.city || '' });
    setPincode(a.pincode || '');
    setPoint(at); setVisitPin(at); setAddrErr(''); setLocNote('');
    void search(at);
    let found: Awaited<ReturnType<typeof addressAt>> = null;
    try { found = await addressAt(at); } catch { /* keep the coordinates; the area name is only a label */ }
    if (token !== resolveRun.current || !found) return;
    const areaName = [found.area, found.city].filter(Boolean).join(', ') || found.text;
    if (gps) setLoc({ title: 'Using your current location', sub: areaName, gps });
    const f = found;
    setAddr((cur) => ({ ...cur, area: cur.area || f.area, city: cur.city || f.city }));
    setPincode((cur) => cur || f.pincode);
  }, [search, pickSaved]);

  // Open on where the patient is now. If location is off or fails, use the default saved address that
  // has a map pin; with neither, ask them to choose a location.
  useEffect(() => {
    let alive = true;
    const token = ++resolveRun.current;
    const list = getAddressesApi().catch(() => [] as PatientAddress[]);
    const here: Promise<SearchArea | LocateError> = locationWasDenied()
      ? Promise.resolve('denied' as LocateError)
      : locateOnce().catch((e: unknown) => (typeof e === 'string' ? e : 'unavailable') as LocateError);
    void list.then((l) => { if (alive) setSaved(l); });
    void Promise.all([list, here]).then(([l, got]) => {
      if (!alive) return;
      setBooting(false);
      if (token !== resolveRun.current) return; // the patient chose a location meanwhile
      if (typeof got !== 'string') { void pickPoint(got, l); return; }
      const d = l.find((a) => a.isDefault && a.pin) || l.find((a) => a.pin);
      if (d?.pin) pickSaved(d, d.pin, `${GPS_NOTE[got]}, so we’re showing doctors near your ${savedName(d) === 'Home' ? 'home' : 'saved address'}.`);
      else setLocNote(`${GPS_NOTE[got]}. Choose a saved address or search for your area.`);
    });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const applyLocation = (a: SearchArea | null) => {
    setSearchArea(a);
    setBooting(false);
    if (a) { void pickPoint(a, saved); return; }
    resolveRun.current++; lastSearch.current = '';
    setLoc(null); setPoint(null); setDoctors(null); setSearching(false); setSearchError(''); setLocNote(''); setPincode('');
    setAddr({ line: '', area: '', landmark: '', city: '' }); setVisitPin(null); setAddrErr('');
  };

  // slotsKey: re-picking the same doctor (after Back) must load the times again.
  const [slotsKey, setSlotsKey] = useState(0);
  // Until the patient taps a date, an opening day with no free times moves on to the next day.
  const autoDate = useRef(false), autoStart = useRef('');
  useEffect(() => {
    if (!doc) return;
    let alive = true;
    homeVisitOfferApi(doc.doctor_partner_id, date)
      .then((o) => {
        if (!alive) return;
        const free = o.slots || [];
        setMinutesAt(o.slot_minutes || {});
        const next = nextDayToTry(dayChips(8).map((x) => x.iso), date, free.length, autoDate.current);
        if (next) { setDate(next); return; }
        // No free time on any day shown: go back to the opening day and show the empty message.
        const back = autoDate.current && !free.length && autoStart.current !== date;
        autoDate.current = false;
        if (back) { setDate(autoStart.current); return; }
        setSlots(free);
      })
      .catch((e) => { if (alive) { autoDate.current = false; setSlots([]); setErr(labError(e, 'Could not load times.')); } });
    return () => { alive = false; };
  }, [doc, date, slotsKey]);

  // Open on the doctor's first free day (today when they still have a time today).
  const pick = (d: HomeVisitDoctor) => {
    const first = days.find((x) => x.iso === d.next_slot?.date)?.iso || days[0].iso;
    autoDate.current = true; autoStart.current = first; setDoc(d); setDate(first); setSlots(null); setTime(''); setSlotsKey((k) => k + 1); go('who');
  };

  const fail = (message: string, section: Section) => {
    setErr(message);
    setOpen((cur) => (cur.includes(section) ? cur : [...cur, section]));
    window.setTimeout(() => alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 20);
  };

  // Same rules as before: address (now with its map pin), then reason, then a time.
  const continueDetails = () => {
    if (addr.line.trim().length < 5 || addr.city.trim().length < 2) return fail('Enter your house/flat, street and city.', 'address');
    if (!visitPin) return fail('Pin the visit address on the map so the doctor can find it.', 'address');
    if (reason.trim().length < 5) return fail('Tell the doctor briefly why you need a home visit.', 'reason');
    if (!time) return fail('Choose a visit time.', 'when');
    go('review');
  };

  const book = async () => {
    if (!doc || !time || !visitPin || busy) return;
    setBusy(true); setErr(null);
    const request = {
      family_member_id: familyMemberId || undefined,
      doctor_partner_id: doc.doctor_partner_id,
      visit_date: date,
      visit_time: time,
      reason: reason.trim(),
      address: {
        pin: visitPin,
        line: addr.line.trim(),
        area: addr.area.trim() || undefined,
        landmark: addr.landmark.trim() || undefined,
        city: addr.city.trim(),
        pincode: pincode || undefined,
      },
    };
    // Check the time is still free and the address is in the doctor's radius before taking any money.
    try { await checkHomeVisitApi(request); } catch (e) {
      const message = labError(e, 'This visit can’t be booked. Please check the details.');
      setBusy(false);
      if (ADDRESS_ERROR.test(message)) {
        // Back to the address, with the reason right next to it.
        go('who');
        setAddrErr(message);
        setOpen((cur) => (cur.includes('address') ? cur : [...cur, 'address']));
        window.setTimeout(() => addrErrRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      } else setErr(message);
      return;
    }
    let payment: PaidOnline | undefined;
    if (amountDue == null) { setErr('Checking the platform fee. Please try again in a moment.'); setBusy(false); return; }
    if (amountDue > 0) {
      try {
        payment = await payOnline({ amount: amountDue, purpose: 'home_visit', description: `Home visit by ${doc.name}` });
      } catch (e) {
        setErr(e instanceof PaymentCancelled ? e.message : 'Payment failed. Please try again.');
        setBusy(false);
        return;
      }
    }
    try {
      const booked = await bookHomeVisitApi({ ...request, payment_mode: payment ? 'UPI' : 'WALLET', payment, use_wallet: walletPart > 0 || undefined });
      const when = `${dateLong(booked.visit_date)} at ${time12(booked.visit_time)}`;
      navigate('/home-care?tab=mine&view=doctor', {
        replace: true,
        state: { bookedNotice: booked.visit_code
          ? `Home visit booked with ${booked.doctor_name} for ${when}.`
          : `Request sent to ${booked.doctor_name} for ${when}. You'll get your visit code here once they confirm.` },
      });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setErr(`${labError(e, 'Could not book. Please try again.')}${payment ? ' Your payment is being refunded (5–7 working days).' : walletPart > 0 ? ' Nothing was taken from your wallet.' : ''}`);
    } finally {
      setBusy(false);
    }
  };

  const addressText = [addr.line, addr.area, addr.city, pincode].map((s) => s.trim()).filter((s, i, a) => s && a.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i).join(', ');
  const member = family.find((f) => String(f.memberUserId) === familyMemberId);
  const lengthText = (d: HomeVisitDoctor) => (time && minutesAt[time] ? `${minutesAt[time]} min` : homeVisitLength(d));
  const groups = (slots || []).reduce<{ label: string; slots: string[] }[]>((acc, t) => {
    const label = partOfDay(t);
    const g = acc.find((x) => x.label === label);
    if (g) g.slots.push(t); else acc.push({ label, slots: [t] });
    return acc;
  }, []);
  const head = (letter: string, title: string, summary: string, ok: boolean) => (
    <span className="hc2-acc-head">
      <span className={`hc2-acc-mark ${ok ? 'is-done' : ''}`}>{ok ? <Check /> : letter}</span>
      <span className="hc2-acc-copy"><b>{title}</b><small>{summary}</small></span>
    </span>
  );

  // ── Step 1: find a doctor (full width, no empty summary column) ──
  if (step === 'doctor') {
    const near = loc?.gps ? 'near you' : `near ${loc?.title || 'this location'}`;
    return (
      <div className="hc2 hcd">
        <Crumbs items={[{ label: 'Doctor at home' }]} />
        <StepBar current={1} steps={STEPS} />
        <h1 className="hc2-page-title">Find a doctor who visits your home</h1>

        <section className="hc2-card hcd-where" aria-label="Visit location">
          <span className="hcd-where-icon" aria-hidden="true">{loc?.gps ? <LocateFixed /> : <MapPin />}</span>
          <div className="hcd-where-copy" aria-live="polite">
            <small>Doctor visits you at</small>
            {booting
              ? <b className="hcd-where-loading"><Loader2 className="hcd-spin" aria-hidden="true" />Finding your location…</b>
              : loc
                ? <><b>{loc.title}</b>{loc.sub && <span>{loc.sub}</span>}</>
                : <><b>Where should the doctor come?</b><span>Use your current location or choose a saved address.</span></>}
          </div>
          <button type="button" className={`hc2-btn ${loc || booting ? 'hc2-btn--ghost' : 'hc2-btn--primary'} hcd-where-btn`} onClick={() => setPicking(true)}>
            {loc ? 'Change' : 'Choose location'}
          </button>
        </section>
        {locNote && <p className="hcd-hint hcd-note hcd-alt" role="status">{locNote}</p>}

        {picking && <ServiceLocationDialog onClose={() => setPicking(false)} onApply={applyLocation} context="service" />}

        <section className="hcd-results" aria-live="polite" aria-label="Doctors who visit">
          {searching && (
            <div className="hcd-grid" role="status" aria-label={`Finding doctors ${near}`}>
              {[0, 1, 2].map((i) => <div key={i} className="hc2-card hcd-skel" />)}
            </div>
          )}
          {!searching && searchError && (
            <div className="hc2-error" role="alert"><p>{searchError}</p>{point && <button type="button" onClick={() => void search(point)}>Retry</button>}</div>
          )}
          {!searching && !searchError && doctors && !doctors.length && (
            <div className="hc2-card hc2-empty">
              <Stethoscope />
              <h3>No doctors visit this area yet</h3>
              <p>No doctor’s home-visit area reaches {loc?.gps ? 'your current location' : loc?.title || 'this location'} yet. Try another address, or book a clinic or video consultation instead.</p>
              <div className="hcd-empty-actions">
                <button type="button" className="hc2-btn hc2-btn--primary" onClick={() => setPicking(true)}>Change location</button>
                <Link className="hc2-btn hc2-btn--ghost" to="/consultations">Book a consultation</Link>
              </div>
            </div>
          )}
          {!searching && !searchError && doctors && doctors.length > 0 && (
            <>
              <p className="hcd-count">{doctors.length} {doctors.length === 1 ? 'doctor visits' : 'doctors visit'} {near} · nearest first</p>
              <ul className="hcd-grid">
                {doctors.map((d) => (
                  <li key={d.doctor_partner_id} className="hc2-card hcd-card">
                    <div className="hcd-card-top">
                      <span className="hcd-avatar" aria-hidden="true"><Stethoscope /></span>
                      <div className="hcd-card-name">
                        <h3>{d.name}</h3>
                        <small>{[d.specialization, d.qualification].filter(Boolean).join(' · ') || 'Doctor'}</small>
                      </div>
                    </div>
                    <dl className="hcd-facts">
                      {kmAway(d.distance_km) && <div><dt>Distance</dt><dd className="hcd-dist"><Navigation aria-hidden="true" />{kmAway(d.distance_km)}</dd></div>}
                      {d.experience ? <div><dt>Experience</dt><dd>{d.experience} yrs</dd></div> : null}
                      <div><dt>Visit length</dt><dd>About {homeVisitLength(d)}</dd></div>
                    </dl>
                    <div className="hcd-card-foot">
                      <div><b>{rupees(d.fee)}</b><small>per home visit</small></div>
                      <button type="button" className="hc2-btn hc2-btn--primary" onClick={() => pick(d)} aria-label={`Select ${d.name}`}>Select <ArrowRight /></button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!searching && !searchError && !doctors && !booting && (
            <div className="hcd-how">
              {[
                { icon: MapPin, title: 'Choose your location', text: 'See doctors who make home visits there, nearest first, with their fee.' },
                { icon: CalendarDays, title: 'Pick a time', text: 'Choose from the doctor’s free home-visit slots.' },
                { icon: KeyRound, title: 'Pay and get a visit code', text: 'Show the code to the doctor at your door.' },
              ].map((item, i) => (
                <div key={item.title} className="hc2-card"><span>{i + 1}</span><item.icon aria-hidden="true" /><b>{item.title}</b><small>{item.text}</small></div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  if (!doc) return null;

  return (
    <div className="hc2 hcd">
      <Crumbs items={[{ label: 'Doctor at home', to: '/home-care?tab=doctor' }, { label: STEP_LABEL[step] }]} />
      <StepBar current={STEP_NO[step]} steps={STEPS} />

      <div className="hc2-booking-layout">
        <div className="hc2-booking-main">
          <h1 className="hc2-page-title">{step === 'review' ? 'Review your home visit' : 'Tell us about the visit'}</h1>
          {err && <div className="hc2-error" role="alert" ref={alertRef}><p>{err}</p><button type="button" onClick={() => setErr(null)} aria-label="Dismiss">×</button></div>}

          {step === 'who' && (
            <>
              <BookingForChip family={family} value={familyMemberId} onChange={setFamilyMemberId} />
              {familyError && <p className="hc2-warn">{familyError} You can still book for yourself.</p>}
              <Accordion type="multiple" value={open} onValueChange={(v) => setOpen(v as Section[])} className="hc2-acc">
                <AccordionItem value="reason">
                  <AccordionTrigger>{head('A', 'Why do you need the doctor?', reason.trim() || 'Required', reason.trim().length >= 5)}</AccordionTrigger>
                  <AccordionContent>
                    <label className="hc2-field">Why do you need a home visit?
                      <textarea
                        rows={3}
                        maxLength={300}
                        value={reason}
                        onChange={(e) => setReason(e.target.value.slice(0, 300))}
                        placeholder="e.g. Father, 78, fever for 3 days and too weak to travel"
                      />
                      <small>{reason.length}/300</small>
                    </label>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="address">
                  <AccordionTrigger>{head('B', 'Visit address', addressText || 'Add your house / flat and street', addr.line.trim().length >= 5 && addr.city.trim().length >= 2 && !!visitPin)}</AccordionTrigger>
                  <AccordionContent>
                    <p className="hcd-hint">The doctor comes to the map pin below{loc ? ` (${loc.gps ? 'your current location' : loc.title})` : ''}. <button type="button" className="hc2-text-link" onClick={() => go('doctor')}>Change location</button></p>
                    <div className="hc2-address-grid">
                      <label className="hc2-field is-wide">House / flat and street
                        <input value={addr.line} maxLength={120} onChange={(e) => setAddr({ ...addr, line: e.target.value })} placeholder="Flat 101, Sai Residency" />
                      </label>
                      <label className="hc2-field">Area
                        <input value={addr.area} maxLength={60} onChange={(e) => setAddr({ ...addr, area: e.target.value })} placeholder="Kondapur" />
                      </label>
                      <label className="hc2-field">City
                        <input value={addr.city} maxLength={40} onChange={(e) => setAddr({ ...addr, city: e.target.value.replace(/[^A-Za-z .-]/g, '') })} placeholder="Hyderabad" />
                      </label>
                      <label className="hc2-field">Landmark (optional)
                        <input value={addr.landmark} maxLength={60} onChange={(e) => setAddr({ ...addr, landmark: e.target.value })} placeholder="Near the park" />
                      </label>
                    </div>
                    <HomePinField
                      value={visitPin}
                      onChange={(p) => { setVisitPin(p); setAddrErr(''); }}
                      who="doctor"
                      currentAddress={{ ...addr, pincode }}
                      onAddressResolved={(r) => {
                        setAddr((cur) => ({
                          line: r.line || cur.line,
                          area: r.area || cur.area,
                          landmark: r.landmark || cur.landmark,
                          city: r.city || cur.city,
                        }));
                        if (r.pincode) setPincode(r.pincode);
                        if (r.pin !== undefined) setVisitPin(r.pin);
                        setAddrErr('');
                      }}
                    />
                    {addrErr
                      ? <p ref={addrErrRef} className="hcd-field-error" role="alert">{addrErr}</p>
                      : !visitPin && <p className="hcd-field-error">Pin the visit address on the map so the doctor can find it.</p>}
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="when">
                  <AccordionTrigger>{head('C', `When should ${doc.name} come?`, time ? `${dateTiny(date)}, ${time12(time)}` : 'Choose a date and time', !!time)}</AccordionTrigger>
                  <AccordionContent>
                    <div className="hc2-field-label">Date</div>
                    <div className="hc2-days" role="group" aria-label="Visit date">
                      {days.map((d) => (
                        <button key={d.iso} type="button" aria-pressed={date === d.iso} className={date === d.iso ? 'is-active' : ''} onClick={() => { if (d.iso === date) return; autoDate.current = false; setDate(d.iso); setSlots(null); setTime(''); }}>
                          <span>{d.week}</span><b>{d.day}</b><small>{d.month}</small>
                        </button>
                      ))}
                    </div>
                    <div className="hc2-field-label">Free home-visit times</div>
                    {!slots ? (
                      <p className="hc2-muted" role="status">Loading times…</p>
                    ) : !slots.length ? (
                      <p className="hc2-warn">{doc.name} has no home-visit time free that day. {date === days[0].iso ? 'Visits must be booked at least 2 hours ahead. ' : ''}Choose another day.</p>
                    ) : (
                      <Tabs defaultValue={groups.find((g) => g.slots.includes(time))?.label || groups[0].label} key={date} className="hc2-slot-tabs">
                        <TabsList aria-label="Part of day">
                          {groups.map((g) => <TabsTrigger key={g.label} value={g.label}>{g.label} <span className="hc2-count">{g.slots.length}</span></TabsTrigger>)}
                        </TabsList>
                        {groups.map((g) => (
                          <TabsContent key={g.label} value={g.label}>
                            <div className="hc2-slot-grid" role="group" aria-label="Visit time">
                              {g.slots.map((t) => <button key={t} type="button" aria-pressed={time === t} className={time === t ? 'is-active' : ''} onClick={() => setTime(t)}>{time12(t)}</button>)}
                            </div>
                          </TabsContent>
                        ))}
                      </Tabs>
                    )}
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
              <button type="button" className="hc2-text-link hc2-back" onClick={() => go('doctor')}><ArrowLeft />Back to doctors</button>
            </>
          )}

          {step === 'review' && (
            <>
              <section className="hc2-card hc2-rlist" aria-label="Booking summary">
                {[
                  { key: 'Patient', icon: User, body: <><b>{member ? member.name : 'Yourself'}</b>{member && <small>{member.relationship}</small>}</> },
                  { key: 'Doctor', icon: Stethoscope, body: <><b>{doc.name}</b><small>{[doc.specialization || doc.qualification, `about ${lengthText(doc)}`].filter(Boolean).join(' · ')}</small></>, edit: 'doctor' as Step },
                  { key: 'Schedule', icon: CalendarDays, body: <><b>{dateLong(date)}</b><small>{time12(time)}</small></> },
                  { key: 'Visit address', icon: Home, body: <><b>{addressText}</b>{addr.landmark.trim() && <small>{addr.landmark.trim()}</small>}</> },
                  { key: 'Reason', icon: FileText, body: <p className="hc2-review-needs">{reason.trim()}</p> },
                ].map((row) => (
                  <div className="hc2-review-card hc2-rrow" key={row.key}>
                    <span className="hc2-rrow-icon"><row.icon /></span>
                    <span className="hc2-rrow-label">{row.key}</span>
                    <div className="hc2-rrow-body">{row.body}</div>
                    <button type="button" className="hc2-text-link" onClick={() => go(row.edit || 'who')} aria-label={`Edit ${row.key.toLowerCase()}`}>Edit</button>
                  </div>
                ))}
              </section>
              <section className="hc2-card hc2-policy">
                <CancellationRefundPolicy service="doctor" />
              </section>
            </>
          )}
        </div>

        <aside className={`hc2-card hc2-summary ${step === 'who' ? 'hc2-summary--details' : ''}`} aria-label="Booking summary">
          <h2>Booking summary</h2>
          <div className="hc2-sum-block">
            <div className="hc2-sum-title"><small>Doctor</small><button type="button" className="hc2-text-link" onClick={() => go('doctor')}>Change</button></div>
            <div className="hc2-sum-pkg">
              <span className="hc2-package-icon"><Stethoscope /></span>
              <div><b>{doc.name}</b><span>{doc.specialization || doc.qualification || 'Home visit'}</span><small>Visit about {lengthText(doc)}</small></div>
              <div className="hc2-sum-price"><b>{rupees(doc.fee)}</b><small>per visit</small></div>
            </div>
          </div>
          <div className="hc2-sum-block">
            <small>Date &amp; time</small>
            <p className="hc2-sum-line"><CalendarDays />{dateLong(date)}</p>
            {time && <p className="hc2-sum-line"><Clock />{time12(time)}</p>}
          </div>
          {step === 'review' && <div className="hc2-sum-total hc2-sum-sub"><span>Platform fee{feeQuote?.waived && <small style={{ display: 'block', fontWeight: 400, color: '#047857' }}>Free rebook (waived)</small>}</span><b>{platformFee != null ? rupees(platformFee) : 'Checking…'}</b></div>}
          <div className="hc2-sum-total"><span>Total</span><b>{rupees(payTotal != null ? payTotal : doc.fee)}</b>{step !== 'review' && platformFee != null && platformFee > 0 && <small style={{ display: 'block', fontWeight: 400 }}>incl. {rupees(platformFee)} platform fee</small>}</div>

          {step === 'who' && (
            <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block" onClick={continueDetails}>Continue to review <ArrowRight /></button>
          )}
          {step === 'review' && (
            <>
              {amountDue !== 0 && <p className="hc2-pay-online">
                <ShieldCheck />
                <span><b>Pay online now</b><small>UPI, card or net banking. Secured by Razorpay.</small></span>
              </p>}
              <WalletPayPanel balance={walletBal} total={payTotal} on={useWallet} onChange={setUseWallet} disabled={busy} />
              {amountDue !== 0 && <TestPaymentNote />}
              <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block hc2-btn--lg" disabled={busy || amountDue == null} onClick={() => void book()}>
                {busy ? (amountDue ? 'Opening payment…' : 'Booking…') : amountDue === 0 ? 'Pay from wallet & book' : `Pay ${rupees(amountDue ?? doc.fee)} & book`} {!busy && <ArrowRight />}
              </button>
              <button type="button" className="hc2-text-link" onClick={() => go('who')}><ArrowLeft />Back to details</button>
            </>
          )}
        </aside>
      </div>

      {step === 'who' && (
        <div className="hc2-sticky is-mobile-only">
          <div><b>{rupees(doc.fee)}</b><small>{time ? `${dateTiny(date)}, ${time12(time)}` : 'per home visit'}</small></div>
          <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--lg" onClick={continueDetails}>Continue <ArrowRight /></button>
        </div>
      )}
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: 'Waiting for doctor', cls: 'is-pending' },
  DECLINED: { label: 'Declined by doctor', cls: 'is-cancelled' },
  EXPIRED: { label: 'Not confirmed in time', cls: 'is-cancelled' },
  SCHEDULED: { label: 'Booked', cls: 'is-confirmed' },
  ON_THE_WAY: { label: 'Doctor on the way', cls: 'is-in_progress' },
  ARRIVED: { label: 'Doctor with you', cls: 'is-in_progress' },
  IN_CONSULTATION: { label: 'In consultation', cls: 'is-in_progress' },
  COMPLETED: { label: 'Completed', cls: 'is-completed' },
  FAILED: { label: 'Visit did not happen', cls: 'is-cancelled' },
  CANCELLED: { label: 'Cancelled', cls: 'is-cancelled' },
  NO_SHOW: { label: 'Missed', cls: 'is-cancelled' },
};

const paymentText = (v: MyHomeVisit) =>
  v.payment_status === 'PAID' ? (v.wallet_paid ? paidViaLabel(v.total_amount ?? v.fee, v.wallet_paid, rupees) : paidLabel())
    : v.payment_status === 'REFUNDED' ? 'Refunded'
      : 'Payment pending';

// Doctor home visits, shown in the "My care" hub.
export function DoctorHomeVisits() {
  const location = useLocation();
  const [rows, setRows] = useState<MyHomeVisit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  // One-time notice handed over by the booking flow; cleared from history so a refresh doesn't repeat it.
  const [msg, setMsg] = useState<string | null>(() => (location.state as { bookedNotice?: string } | null)?.bookedNotice ?? null);
  useEffect(() => {
    if ((location.state as { bookedNotice?: string } | null)?.bookedNotice) window.history.replaceState({ ...window.history.state, usr: null }, '');
  }, [location.state]);

  const load = useCallback(() => {
    myHomeVisitsApi().then((r) => { setError(null); setRows(r); }).catch((e) => setError(labError(e, 'Could not load your home visits.')));
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLiveRefresh(load);

  const cancel = async (v: MyHomeVisit) => {
    try {
      const r = await cancelHomeVisitApi(v.booking_id, 'Cancelled by patient');
      const refunded = r?.refund?.status === 'REFUNDED' || r?.data?.refund?.status === 'REFUNDED';
      const amt = r?.refund?.amount ?? r?.data?.refund?.amount;
      setMsg(refunded ? `Cancelled. ${amt != null ? rupees(amt) : 'Your refund'} is in your Vizito wallet.` : 'Home visit cancelled.');
      setCancelling(null);
      load();
    } catch (e) {
      setError(labError(e, 'Could not cancel.'));
    }
  };

  if (error) {
    return (
      <div className="hcj-state" role="alert">
        <h2>Unable to load your doctor visits</h2>
        <p>{error}</p>
        <button type="button" onClick={() => { setError(null); load(); }}><RotateCcw aria-hidden="true" /> Retry</button>
      </div>
    );
  }
  if (!rows) return <p className="hc2-muted" role="status">Loading your doctor visits…</p>;
  if (!rows.length) {
    return (
      <div className="hcj-state">
        <h2>No doctor home visits yet</h2>
        <p>A doctor can come to your home for a consultation.</p>
        <Link className="hcj-primary" to="/home-care?tab=doctor">Book a doctor visit</Link>
      </div>
    );
  }

  return (
    <div className="hcd-visits">
      {msg && <p role="status" className="hc2-cancel-notice"><Check />{msg}</p>}
      <ul aria-label="My doctor home visits">
        {rows.map((v) => {
          const s = doctorCancelledAfterConfirm(v) ? { ...STATUS.DECLINED, label: 'Cancelled by doctor' } : STATUS[v.status] || STATUS.SCHEDULED;
          return (
            <li key={v.id} className="hc2-card">
              <div className="hcd-visit-head">
                <div>
                  <b>{dateLong(v.visit_date)}, {time12(v.visit_time)}</b>
                  <p><MapPin aria-hidden="true" />{[v.address, v.pincode].filter(Boolean).join(', ')}</p>
                  {v.reason && <p><FileText aria-hidden="true" />{v.reason}</p>}
                </div>
                <div className="hcd-visit-side">
                  <span className={`hc2-status ${s.cls}`}>{s.label}</span>
                  <small>{v.payment_status === 'PAID' && !v.wallet_paid ? `${rupees(v.total_amount ?? v.fee)} · ` : v.payment_status === 'REFUNDED' && (v.status !== 'CANCELLED' || v.cancelled_by !== 'PATIENT') ? `${rupees(v.total_amount ?? v.fee)} · ` /* doctor side: full refund incl. platform fee */ : v.payment_status !== 'PAID' ? `${rupees(v.fee)} · ` : ''}{paymentText(v)}</small>
                </div>
              </div>
              {v.visit_code && (
                <p className="hcd-code" aria-label="Visit code"><b className="hc2-code">{v.visit_code}</b><span>Visit code: give it to the doctor at your door.</span></p>
              )}
              {v.status === 'FAILED' && v.failed_reason && <p className="hc2-warn">Doctor: {v.failed_reason}</p>}
              {v.status === 'CANCELLED' && v.cancellation_reason && (
                <p className="hc2-muted">Cancelled{v.cancelled_by && v.cancelled_by !== 'PATIENT' ? ' by the doctor' : ''}: {v.cancellation_reason}</p>
              )}
              {v.status === 'DECLINED' && v.cancellation_reason && <p className="hc2-muted">{doctorCancelledAfterConfirm(v) ? 'The doctor cancelled this visit' : 'The doctor couldn’t take this visit'}: {v.cancellation_reason}</p>}
              {['DECLINED', 'EXPIRED'].includes(v.status) && v.payment_status === 'REFUNDED' && <p className="hc2-muted">Your payment went back to your Vizito wallet. You can book another doctor. <ViewWalletLink /></p>}
              {v.status === 'COMPLETED' && <p className="hc2-muted">Your prescription is in Medical Records.</p>}
              {v.status === 'REQUESTED' && <p className="hc2-muted">Waiting for the doctor to confirm. Your visit code appears here once they do.</p>}
              {['REQUESTED', 'SCHEDULED', 'FAILED'].includes(v.status) && (cancelling === v.id ? (
                <div className="hcd-confirm">
                  <span>Cancel this visit?{v.payment_status === 'PAID' ? ` ${rupees(v.fee)} goes back to your Vizito wallet instantly${Number(v.total_amount ?? v.fee) > Number(v.fee) ? `; the ${rupees(Number(v.total_amount) - Number(v.fee))} platform fee is not refunded` : ''}.` : ''}</span>
                  <button type="button" className="hc2-btn hc2-btn--sm hcd-danger" onClick={() => void cancel(v)}>Yes, cancel</button>
                  <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={() => setCancelling(null)}>Keep</button>
                </div>
              ) : (
                <button type="button" className="hc2-text-link hcd-cancel" onClick={() => setCancelling(v.id)}>Cancel visit</button>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
