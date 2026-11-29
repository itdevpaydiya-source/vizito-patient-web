import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BadgeCheck, CalendarDays, Check, Clock, FileText, Home, KeyRound, MapPin, RotateCcw, Search, ShieldCheck,
  Stethoscope, User,
} from 'lucide-react';
import BookingForChip, { useBookingFamily } from '../family/BookingForChip';
import { payOnline, PaymentCancelled, type PaidOnline } from '../../../services/razorpayCheckout';
import HomePinField from '../../components/location/HomePinField';
import CancellationRefundPolicy from '../../components/CancellationRefundPolicy';
import { paidLabel, TestPaymentNote } from '../../../config/payments';
import {
  bookHomeVisitApi, cancelHomeVisitApi, homeVisitDoctorsApi, homeVisitOfferApi, labError, myHomeVisitsApi, rupees,
  type HomeVisitDoctor, type MyHomeVisit,
} from '../../../services/labHelper';
import { getAddressesApi } from '../../../services/patientHelper';
import { useSearchArea } from '../../../services/location';
import { validatePinCode } from '../../../utils/validators/india';
import { dateLong, dateTiny, dayChips, time12 } from './homeCareV2Data';
import { Crumbs, StepBar } from './HomeCareV2';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../../components/ui/accordion';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import './HomeCareV2.css';
import './HomeCareDoctor.css';

// Doctor at home, in the same 4-step shell as nursing / physio / caregiver:
// doctor → details (who, reason, address, date & time on one page) → review & pay → confirmed.
const STEPS = ['Doctor', 'Details', 'Review & pay', 'Confirmed'];
type Step = 'doctor' | 'who' | 'review';
const STEP_NO: Record<Step, number> = { doctor: 1, who: 2, review: 3 };
const STEP_LABEL: Record<Step, string> = { doctor: 'Choose a doctor', who: 'Details', review: 'Review & pay' };
type Section = 'reason' | 'address' | 'when';

const PIN_RE = /^[1-9]\d{5}$/;
const partOfDay = (t: string) => (t < '12:00' ? 'Morning' : t < '17:00' ? 'Afternoon' : 'Evening');

export default function HomeCareDoctor() {
  const area = useSearchArea();
  const [step, setStep] = useState<Step>('doctor');
  const [familyMemberId, setFamilyMemberId] = useState('');
  const { family, error: familyError } = useBookingFamily(setFamilyMemberId);
  const [pincode, setPincode] = useState(() => (area?.pincode && PIN_RE.test(area.pincode) ? area.pincode : ''));
  const [pinError, setPinError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searched, setSearched] = useState('');
  const [doctors, setDoctors] = useState<HomeVisitDoctor[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [doc, setDoc] = useState<HomeVisitDoctor | null>(null);
  const days = dayChips(8).slice(1); // the doctor's home-visit offer starts tomorrow
  const [date, setDate] = useState(days[0].iso);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState('');
  const [addr, setAddr] = useState({ line: '', area: '', landmark: '', city: '' });
  const [visitPin, setVisitPin] = useState<{ lat: number; lng: number } | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Awaited<ReturnType<typeof bookHomeVisitApi>> | null>(null);
  const [open, setOpen] = useState<Section[]>(['reason', 'address', 'when']);
  const alertRef = useRef<HTMLDivElement>(null);
  const lastSearch = useRef('');

  const go = (next: Step) => {
    setErr(null);
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const search = useCallback(async (pin: string) => {
    const pinRes = validatePinCode(pin);
    if (!pinRes.ok) { setPinError(pinRes.message); return; }
    lastSearch.current = pin;
    setPinError(''); setSearchError(''); setDoc(null); setDoctors(null); setSearching(true);
    try { const rows = await homeVisitDoctorsApi(pin); if (lastSearch.current === pin) { setDoctors(rows); setSearched(pin); } }
    catch (e2) { if (lastSearch.current === pin) setSearchError(labError(e2, 'Could not search for doctors.')); }
    finally { if (lastSearch.current === pin) setSearching(false); }
  }, []);

  // Open on the patient's own PIN: the chosen search area first, then the default saved address
  // (which also fills the visit address, so Details starts filled in).
  useEffect(() => {
    let alive = true;
    const first = area?.pincode && PIN_RE.test(area.pincode) ? area.pincode : '';
    const timer = first ? window.setTimeout(() => { if (alive) void search(first); }, 0) : 0;
    getAddressesApi().then((list) => {
      if (!alive) return;
      const d = list.find((a) => a.isDefault && PIN_RE.test(a.pincode || '')) || list.find((a) => PIN_RE.test(a.pincode || ''));
      if (!d) return;
      setAddr((cur) => (cur.line ? cur : { line: d.addressLine1 || '', area: d.addressLine2 || '', landmark: d.landmark || '', city: d.city || '' }));
      if (d.pin) setVisitPin((cur) => cur || d.pin || null);
      if (!first && d.pincode) { setPincode(d.pincode); void search(d.pincode); }
    }).catch(() => undefined);
    return () => { alive = false; window.clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!doc) return;
    homeVisitOfferApi(doc.doctor_partner_id, date)
      .then((o) => setSlots(o.slots || []))
      .catch((e) => { setSlots([]); setErr(labError(e, 'Could not load times.')); });
  }, [doc, date]);

  const onPinChange = (value: string) => {
    const pin = value.replace(/\D/g, '').slice(0, 6);
    setPincode(pin);
    setPinError('');
    if (pin.length === 6 && pin !== lastSearch.current) void search(pin);
  };

  const pick = (d: HomeVisitDoctor) => { setDoc(d); setSlots(null); setTime(''); go('who'); };

  const fail = (message: string, section: Section) => {
    setErr(message);
    setOpen((cur) => (cur.includes(section) ? cur : [...cur, section]));
    window.setTimeout(() => alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 20);
  };

  // Same rules as before: address, then reason, then a time.
  const continueDetails = () => {
    if (addr.line.trim().length < 5 || addr.city.trim().length < 2) return fail('Enter your house/flat, street and city.', 'address');
    if (reason.trim().length < 5) return fail('Tell the doctor briefly why you need a home visit.', 'reason');
    if (!time) return fail('Choose a visit time.', 'when');
    go('review');
  };

  const book = async () => {
    if (!doc || !time || busy) return;
    setBusy(true); setErr(null);
    let payment: PaidOnline | undefined;
    try {
      payment = await payOnline({ amount: Number(doc.fee), purpose: 'home_visit', description: `Home visit by ${doc.name}` });
    } catch (e) {
      setErr(e instanceof PaymentCancelled ? e.message : 'Payment failed. Please try again.');
      setBusy(false);
      return;
    }
    try {
      setDone(await bookHomeVisitApi({
        family_member_id: familyMemberId || undefined,
        doctor_partner_id: doc.doctor_partner_id,
        visit_date: date,
        visit_time: time,
        reason: reason.trim(),
        address: {
          ...(visitPin ? { pin: visitPin } : {}),
          line: addr.line.trim(),
          area: addr.area.trim() || undefined,
          landmark: addr.landmark.trim() || undefined,
          city: addr.city.trim(),
          pincode,
        },
        payment_mode: 'UPI',
        payment,
      }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setErr(`${labError(e, 'Could not book. Please try again.')}${payment ? ' Your payment is being refunded (5–7 working days).' : ''}`);
    } finally {
      setBusy(false);
    }
  };

  if (done) return <DoctorConfirmed done={done} />;

  const addressText = [addr.line, addr.area, addr.city, pincode].map((s) => s.trim()).filter(Boolean).join(', ');
  const member = family.find((f) => String(f.memberUserId) === familyMemberId);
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
    return (
      <div className="hc2 hcd">
        <Crumbs items={[{ label: 'Doctor at home' }]} />
        <StepBar current={1} steps={STEPS} />
        <h1 className="hc2-page-title">Find a doctor who visits your home</h1>

        <form className="hc2-card hcd-search" onSubmit={(e) => { e.preventDefault(); void search(pincode); }} aria-label="Find a doctor">
          <div className="hcd-search-row">
            <label htmlFor="hcd-pin">Home PIN code
              <input
                id="hcd-pin"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                aria-invalid={!!pinError}
                aria-describedby={pinError ? 'hcd-pin-error' : 'hcd-pin-hint'}
                onChange={(e) => onPinChange(e.target.value)}
                placeholder="6-digit PIN"
              />
            </label>
            <button type="submit" className="hc2-btn hc2-btn--primary hc2-btn--lg" disabled={searching}><Search aria-hidden="true" /> {searching ? 'Searching…' : 'Find doctors'}</button>
          </div>
          {pinError
            ? <p id="hcd-pin-error" className="hcd-field-error" role="alert">{pinError}</p>
            : <p id="hcd-pin-hint" className="hcd-hint">Where the doctor should come. Results appear as soon as you enter 6 digits.</p>}
        </form>

        <section className="hcd-results" aria-live="polite" aria-label="Doctors who visit">
          {searching && (
            <div className="hcd-grid" role="status" aria-label={`Finding doctors near ${pincode}`}>
              {[0, 1, 2].map((i) => <div key={i} className="hc2-card hcd-skel" />)}
            </div>
          )}
          {!searching && searchError && (
            <div className="hc2-error" role="alert"><p>{searchError}</p><button type="button" onClick={() => void search(pincode)}>Retry</button></div>
          )}
          {!searching && !searchError && doctors && !doctors.length && (
            <div className="hc2-card hc2-empty">
              <Stethoscope />
              <h3>No doctor visits {searched} yet</h3>
              <p>Try another PIN close by, or book a clinic or video consultation instead.</p>
              <Link className="hc2-btn hc2-btn--ghost" to="/consultations">Book a consultation</Link>
            </div>
          )}
          {!searching && !searchError && doctors && doctors.length > 0 && (
            <>
              <p className="hcd-count">{doctors.length} {doctors.length === 1 ? 'doctor visits' : 'doctors visit'} {searched}</p>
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
                      {d.experience ? <div><dt>Experience</dt><dd>{d.experience} yrs</dd></div> : null}
                      <div><dt>Visit length</dt><dd>About {d.visit_minutes} min</dd></div>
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
          {!searching && !searchError && !doctors && (
            <div className="hcd-how">
              {[
                { icon: MapPin, title: 'Enter your PIN', text: 'See doctors who make home visits there, with their fee.' },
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
                  <AccordionTrigger>{head('B', 'Visit address', addressText || `PIN code ${pincode}`, addr.line.trim().length >= 5 && addr.city.trim().length >= 2)}</AccordionTrigger>
                  <AccordionContent>
                    <p className="hcd-hint">The doctor comes here. PIN code {pincode} — <button type="button" className="hc2-text-link" onClick={() => go('doctor')}>change</button></p>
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
                    <HomePinField value={visitPin} onChange={setVisitPin} who="doctor" />
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="when">
                  <AccordionTrigger>{head('C', `When should ${doc.name} come?`, time ? `${dateTiny(date)}, ${time12(time)}` : 'Choose a date and time', !!time)}</AccordionTrigger>
                  <AccordionContent>
                    <div className="hc2-field-label">Date</div>
                    <div className="hc2-days" role="group" aria-label="Visit date">
                      {days.map((d) => (
                        <button key={d.iso} type="button" aria-pressed={date === d.iso} className={date === d.iso ? 'is-active' : ''} onClick={() => { setDate(d.iso); setSlots(null); setTime(''); }}>
                          <span>{d.week}</span><b>{d.day}</b><small>{d.month}</small>
                        </button>
                      ))}
                    </div>
                    <div className="hc2-field-label">Free home-visit times</div>
                    {!slots ? (
                      <p className="hc2-muted" role="status">Loading times…</p>
                    ) : !slots.length ? (
                      <p className="hc2-warn">{doc.name} has no home-visit time free that day. Choose another day.</p>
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
                  { key: 'Doctor', icon: Stethoscope, body: <><b>{doc.name}</b><small>{[doc.specialization || doc.qualification, `about ${doc.visit_minutes} min`].filter(Boolean).join(' · ')}</small></>, edit: 'doctor' as Step },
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
                <CancellationRefundPolicy service="homecare" />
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
              <div><b>{doc.name}</b><span>{doc.specialization || doc.qualification || 'Home visit'}</span><small>Visit about {doc.visit_minutes} min</small></div>
              <div className="hc2-sum-price"><b>{rupees(doc.fee)}</b><small>per visit</small></div>
            </div>
          </div>
          <div className="hc2-sum-block">
            <small>Date &amp; time</small>
            <p className="hc2-sum-line"><CalendarDays />{dateLong(date)}</p>
            {time && <p className="hc2-sum-line"><Clock />{time12(time)}</p>}
          </div>
          <div className="hc2-sum-total"><span>Total</span><b>{rupees(doc.fee)}</b></div>

          {step === 'who' && (
            <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block" onClick={continueDetails}>Continue to review <ArrowRight /></button>
          )}
          {step === 'review' && (
            <>
              <p className="hc2-pay-online">
                <ShieldCheck />
                <span><b>Pay online now</b><small>UPI, card or net banking. Secured by Razorpay.</small></span>
              </p>
              <TestPaymentNote />
              <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block hc2-btn--lg" disabled={busy} onClick={() => void book()}>
                {busy ? 'Opening payment…' : `Pay ${rupees(doc.fee)} & book`} {!busy && <ArrowRight />}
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

function DoctorConfirmed({ done }: { done: Awaited<ReturnType<typeof bookHomeVisitApi>> }) {
  const forWho = done.patient?.family_member_id
    ? `${done.patient.name} (${done.patient.relationship})`
    : done.patient?.name || 'yourself';
  return (
    <div className="hc2 hcd">
      <Crumbs items={[{ label: 'Doctor at home', to: '/home-care?tab=doctor' }, { label: 'Home visit booked' }]} />
      <StepBar current={4} steps={STEPS} />
      <section className="hc2-confirm-hero">
        <div className="hc2-confirm-copy">
          <span className="hc2-confirm-check"><Check /></span>
          <div>
            <h1>Home visit booked</h1>
            <p>{done.doctor_name} will visit {forWho} on {dateLong(done.visit_date)} at {time12(done.visit_time)}.</p>
            <div className="hc2-booking-id">
              <span className={`hc2-paidbadge ${done.payment_status === 'PAID' ? 'is-paid' : ''}`}>
                {rupees(done.fee)} · {done.payment_status === 'PAID' ? paidLabel() : 'Payment pending'}
              </span>
            </div>
          </div>
        </div>
      </section>
      <div className="hcd-confirm-grid">
        <section className="hc2-card hc2-code-card" aria-label="Visit code">
          <span className="hc2-code-icon"><KeyRound /></span>
          <div>
            <small>Visit code</small>
            <b className="hc2-code">{done.visit_code}</b>
            <p>Give it to the doctor at your door, so you know it is really them. Never share it on a call.</p>
          </div>
        </section>
        <section className="hc2-card hc2-rlist" aria-label="Visit details">
          {[
            { key: 'Doctor', icon: Stethoscope, body: <b>{done.doctor_name}</b> },
            { key: 'Patient', icon: User, body: <b>{forWho}</b> },
            { key: 'When', icon: CalendarDays, body: <><b>{dateLong(done.visit_date)}</b><small>{time12(done.visit_time)}</small></> },
            { key: 'Address', icon: MapPin, body: <b>{done.address}</b> },
            { key: 'Payment', icon: BadgeCheck, body: <><b>{rupees(done.fee)}</b><small>{done.payment_status === 'PAID' ? paidLabel() : 'Payment pending'}</small></> },
          ].map((row) => (
            <div className="hc2-rrow hcd-rrow" key={row.key}>
              <span className="hc2-rrow-icon"><row.icon /></span>
              <span className="hc2-rrow-label">{row.key}</span>
              <div className="hc2-rrow-body">{row.body}</div>
            </div>
          ))}
        </section>
      </div>
      <div className="hcd-confirm-actions">
        <Link className="hc2-btn hc2-btn--primary hc2-btn--lg" to="/home-care?tab=mine&view=doctor">My doctor visits <ArrowRight /></Link>
        <Link className="hc2-btn hc2-btn--ghost hc2-btn--lg" to="/home-care">Back to home care</Link>
      </div>
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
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
  v.payment_status === 'PAID' ? paidLabel()
    : v.payment_status === 'REFUNDED' ? 'Refunded'
      : 'Payment pending';

// Doctor home visits, shown in the "My care" hub.
export function DoctorHomeVisits() {
  const [rows, setRows] = useState<MyHomeVisit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    myHomeVisitsApi().then((r) => { setError(null); setRows(r); }).catch((e) => setError(labError(e, 'Could not load your home visits.')));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  const cancel = async (v: MyHomeVisit) => {
    try {
      const r = await cancelHomeVisitApi(v.booking_id, 'Cancelled by patient');
      const refunded = r?.refund?.status === 'REFUNDED' || r?.data?.refund?.status === 'REFUNDED';
      setMsg(refunded ? 'Cancelled. Your payment has been refunded.' : 'Home visit cancelled.');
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
          const s = STATUS[v.status] || STATUS.SCHEDULED;
          return (
            <li key={v.id} className="hc2-card">
              <div className="hcd-visit-head">
                <div>
                  <b>{dateLong(v.visit_date)}, {time12(v.visit_time)}</b>
                  <p><MapPin aria-hidden="true" />{v.address}, {v.pincode}</p>
                  {v.reason && <p><FileText aria-hidden="true" />{v.reason}</p>}
                </div>
                <div className="hcd-visit-side">
                  <span className={`hc2-status ${s.cls}`}>{s.label}</span>
                  <small>{rupees(v.fee)} · {paymentText(v)}</small>
                </div>
              </div>
              {v.visit_code && (
                <p className="hcd-code" aria-label="Visit code"><b className="hc2-code">{v.visit_code}</b><span>Visit code: give it to the doctor at your door.</span></p>
              )}
              {v.status === 'FAILED' && v.failed_reason && <p className="hc2-warn">Doctor: {v.failed_reason}</p>}
              {v.status === 'CANCELLED' && v.cancellation_reason && (
                <p className="hc2-muted">Cancelled{v.cancelled_by && v.cancelled_by !== 'PATIENT' ? ' by the doctor' : ''}: {v.cancellation_reason}</p>
              )}
              {v.status === 'COMPLETED' && <p className="hc2-muted">Your prescription is in Medical Records.</p>}
              {['SCHEDULED', 'FAILED'].includes(v.status) && (cancelling === v.id ? (
                <div className="hcd-confirm">
                  <span>Cancel this visit?{v.payment_status === 'PAID' ? ' Your payment will be refunded.' : ''}</span>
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
