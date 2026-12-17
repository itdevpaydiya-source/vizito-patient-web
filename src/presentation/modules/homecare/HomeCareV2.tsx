import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowLeft, ArrowRight, BadgeCheck, CalendarCheck, CalendarDays, Check, CheckCircle2, ChevronRight,
  Clock, Copy, FileText, FlaskConical, HeartHandshake, Home, Info, MapPin, Minus, Phone, Plus, RotateCcw, ShieldCheck,
  Stethoscope, Syringe, Trash2, Upload, User, UserCheck, Wallet, X, Building2, Star, Share2, Receipt,
} from 'lucide-react';
import HomeCareInvoiceModal from './components/HomeCareInvoiceModal';
import { payOnline, PaymentCancelled, type PaidOnline } from '../../../services/razorpayCheckout';
import { WalletPayPanel, useWalletBalance, walletSplit } from '../../../components/wallet/WalletPayPanel';
import { usePlatformFeeQuote } from '../../../services/walletPolicy';
import {
  hcBookApi, hcCancelApi, hcCatalogueApi, hcCoverageApi, hcMineApi, hcOrderApi, hcRescheduleApi, TAB_OF,
  type HcCategory, type HcCoverage, type HcEnquiry, type HcOrder, type HcPayment, type HcReferral, type HcService, hcRateApi,
  hcClosedDaysApi,
  hcUnstaffedTimesApi,
} from '../../../services/homecareHelper';
import { getAddressesApi, type PatientAddress } from '../../../services/patientHelper';
import { getFamilyMembersApi, getMyUserId, type PatientFamilyMember } from '../../../services/familyHelper';
import { useFamilyBookingSelection } from '../family/BookingForChip';
import { useSearchArea, getSearchArea, setSearchArea, pinLookup, addressAt, locateOnce, locationWasDenied, type LatLng } from '../../../services/location';
import { labError, myHomeVisitsApi, type MyHomeVisit } from '../../../services/labHelper';
import { homeVisitView } from '../consultations/homeVisitStatus';
import { PAYMENTS_SIMULATED, refundText, TestPaymentNote } from '../../../config/payments';
import { recordsApi, type DocumentRecord } from '../records/recordsApi';
import LocationBar from '../../components/location/LocationBar';
import HomePinField from '../../components/location/HomePinField';
import BookingDialog from '../bookings/BookingDialog';
import { HcCalendar, monthOf, weekdayOf } from './components/HcCalendar';
import LongTermEnquiryModal from './components/LongTermEnquiryModal';
import { CareActionsChip } from './HomeCareCare';
import {
  BOOK_AHEAD_DAYS, addOrderToCalendar, agenciesForPackage, agencyCountOfPackage, buildPackages, dateLong, dateTiny, dayChips,
  durationText, earliestDate, earliestKeyOf, endTime, fullAddress, initialsOf, isoAdd, isoFrom, money, monthYear,
  otherAgenciesForCategory, packageKeyOf, perLabel, personYears, professionalRole, resolveExplicitSelection,
  slotGroups, statusText, time12, VISIT_STATUS_LABEL,
  type HcPackage,
} from './homeCareV2Data';
import './HomeCareV2.css';
import TodayVisits from './TodayVisits';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../../components/ui/accordion';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import { Sheet, SheetContent } from '../../../components/ui/sheet';
import { providerLabel } from './homeCareProviderLabel';
import { useLiveRefresh } from '../../../utils/useNotificationSocket';

const TABS = ['nursing', 'physio', 'caregiver'] as const;
export type Tab = typeof TABS[number];

const CATEGORY_OF: Record<Tab, HcCategory> = { nursing: 'NURSING', physio: 'PHYSIOTHERAPY', caregiver: 'CAREGIVER' };

const CATEGORY_COPY: Record<Tab, { title: string; short: string; text: string; icon: typeof Syringe }> = {
  nursing: { title: 'Nursing care at home', short: 'Nursing care', text: 'Professional nursing support at the comfort of your home.', icon: Syringe },
  physio: { title: 'Physiotherapy at home', short: 'Physiotherapy', text: 'One-to-one physiotherapy for recovery, mobility and pain relief.', icon: Activity },
  caregiver: { title: 'Caregiver support at home', short: 'Caregiver support', text: 'Help with daily activities, mobility and company at home.', icon: HeartHandshake },
};

const MOBILITY = [
  { value: 'Walks independently', label: 'Walks independently', hint: 'No support needed', icon: UserCheck },
  { value: 'Can walk with support', label: 'Walks with support', hint: 'Needs some assistance', icon: User },
  { value: 'Uses a wheelchair', label: 'Wheelchair', hint: 'Uses a wheelchair', icon: Activity },
  { value: 'Needs care in bed', label: 'Bed-bound', hint: 'Mostly in bed', icon: Home },
];

// Quick reasons per care type; "Other" needs a short description.
const REASONS: Record<Tab, string[]> = {
  nursing: ['Injection', 'Wound dressing', 'Post-surgery care', 'Elderly nursing', 'Other'],
  physio: ['Post-surgery rehab', 'Back or neck pain', 'Stroke recovery', 'Mobility and balance', 'Other'],
  caregiver: ['Elderly care', 'Support after hospital stay', 'Daily assistance', 'Other'],
};

function reasonProblem(d: { reason: string; condition: string }): string {
  if (!d.reason) return d.condition.trim().length >= 10 ? '' : 'Choose a reason for care.';
  if (d.reason === 'Other' && d.condition.trim().length < 5) return 'Describe the care needed (at least 5 characters).';
  return '';
}

const PIN_RE = /^[1-9]\d{5}$/;
const SELF_NAME = (() => {
  try { const u = JSON.parse(localStorage.getItem('vizito_user') || '{}'); return u?.fullName || u?.full_name || 'You'; } catch { return 'You'; }
})();

export interface Draft {
  who: string;
  reason: string;
  condition: string;
  mobility: string;
  notes: string;
  sessions: number;
  date: string;
  time: string;
  gender: 'ANY' | 'FEMALE' | 'MALE';
  address: { line: string; area: string; city: string; pincode: string; landmark: string };
  homePin: { lat: number; lng: number } | null;
  referralDoc: DocumentRecord | null;
  referralType: string;
  addressOpen: boolean;
}

const EMPTY_ADDRESS = { line: '', area: '', city: '', pincode: '', landmark: '' };

export default function HomeCareV2({ referral, prefill, onBookAgain }: { referral?: HcReferral | null; prefill?: HcOrder | null; onBookAgain?: (o: HcOrder) => void }) {
  const [params, setParams] = useSearchParams();
  const area = useSearchArea();
  const navigate = useNavigate();

  const rawTab = params.get('tab');
  const tab: Tab | '' = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : '';
  const category = tab ? CATEGORY_OF[tab] : undefined;
  const step = params.get('step') || '';
  const packageKey = params.get('package');
  const agencyId = params.get('agency');
  const serviceId = params.get('service');
  const orderId = params.get('order');

  // QA J2: a rebook keeps the PIN of the original care address.
  // F3: the last PIN survives a refresh.
  const [pin, setPin] = useState(() => {
    if (prefill?.pincode && PIN_RE.test(prefill.pincode)) return prefill.pincode;
    try { const s = localStorage.getItem('hc_pin') || ''; return PIN_RE.test(s) ? s : ''; } catch { return ''; }
  });
  useEffect(() => { try { if (PIN_RE.test(pin)) localStorage.setItem('hc_pin', pin); } catch { /* private mode */ } }, [pin]);
  const [savedPin, setSavedPin] = useState('');
  const [areaPincode, setAreaPincode] = useState('');
  const [services, setServices] = useState<HcService[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [savedAddresses, setSavedAddresses] = useState<PatientAddress[]>([]);
  const [family, setFamily] = useState<PatientFamilyMember[]>([]);
  const [familyError, setFamilyError] = useState('');
  const [deepLinkCoverage, setDeepLinkCoverage] = useState<{ id: string; data: HcCoverage } | null>(null);
  const [slotNotice, setSlotNotice] = useState('');
  const prefillApplied = useRef(false);

  // Old "long-term care" links (?track=longterm) land on the long-term enquiry page.
  useEffect(() => {
    if (!rawTab && params.get('track') === 'longterm') setParams({ tab: 'long-term' }, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [draft, setDraft] = useState<Draft>(() => ({
    who: '', reason: '', condition: referral ? [referral.diagnosis, referral.instructions].filter(Boolean).join('. ').slice(0, 300) : '',
    // Y1: a doctor-advised course starts with the advised visit count. Y4: mobility starts unanswered.
    mobility: '', notes: '', sessions: Math.max(1, Math.min(30, referral?.sessions || 1)), date: isoAdd(1), time: '', gender: 'ANY',
    address: { ...EMPTY_ADDRESS }, homePin: null, referralDoc: null, referralType: 'PRESCRIPTION', addressOpen: true,
  }));

  // Location: the chosen search area wins, then a saved address, so the catalogue opens on the
  // patient's own PIN without asking again.
  useEffect(() => {
    if (area?.pincode && PIN_RE.test(area.pincode)) setAreaPincode(area.pincode);
    else setAreaPincode('');
  }, [area?.pincode]);

  // Care address autofill (Ravi R3), first that gives a full address: the top-bar location, else the
  // device GPS, else the default saved address, else the patient types it. Never overwrites a typed address.
  const [addressSource, setAddressSource] = useState<'location' | 'saved' | null>(null);
  useEffect(() => {
    let off = false;
    // Street + area + city + PIN from the map point; the top-bar label/city/PIN fill what the lookup misses.
    const fromPoint = async (p: LatLng, fallback?: { label?: string; city?: string; pincode?: string }) => {
      const r = await addressAt(p).catch(() => null);
      const out = {
        line1: r?.line1 || '', area: r?.area || (fallback?.label && fallback.label !== 'Your current location' ? fallback.label.split(',')[0].trim() : ''),
        city: r?.city || fallback?.city || '', pincode: PIN_RE.test(r?.pincode || '') ? r!.pincode : fallback?.pincode || '',
      };
      return out.city && PIN_RE.test(out.pincode) ? { r: out, p } : null;
    };
    void (async () => {
      const list = await getAddressesApi().catch(() => [] as PatientAddress[]);
      if (off) return;
      setSavedAddresses(list);
      const d = list.find(a => a.isDefault && PIN_RE.test(a.pincode || '')) || list.find(a => PIN_RE.test(a.pincode || ''));
      if (d?.pincode) setSavedPin(d.pincode);
      let hit = area ? await fromPoint({ lat: area.lat, lng: area.lng }, area) : null;
      if (!hit && !area && !locationWasDenied()) hit = await locateOnce().then(g => fromPoint({ lat: g.lat, lng: g.lng })).catch(() => null);
      if (off) return;
      if (hit) {
        const { r, p } = hit;
        setDraft(cur => cur.address.line ? cur : { ...cur, address: { line: r.line1, area: r.area, city: r.city, pincode: r.pincode, landmark: '' }, homePin: p, addressOpen: !r.line1 });
        setAddressSource('location');
      } else if (d) {
        setDraft(cur => cur.address.line ? cur : {
          ...cur,
          address: { line: d.addressLine1 || '', area: d.addressLine2 || '', city: d.city || '', pincode: d.pincode || '', landmark: d.landmark || '' },
          homePin: d.pin || null,
          addressOpen: !d.addressLine1 || !d.city,
        });
        if (d.addressLine1 && d.city) setAddressSource('saved');
      }
    })();
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Coverage follows the care address: a new valid PIN re-runs the agency/service check for that PIN.
  // F4: mid-booking, a PIN the chosen agency doesn't serve stays on the address with an error
  // instead of reloading the catalogue and throwing the patient back to step 1.
  const [addrPinProblem, setAddrPinProblem] = useState('');
  useEffect(() => {
    const p = draft.address.pincode;
    setAddrPinProblem('');
    if (!PIN_RE.test(p) || p === pin) return;
    if (!agencyId || !serviceId) { setPin(p); return; }
    let alive = true;
    hcCatalogueApi(p).then(r => {
      if (!alive) return;
      if (r.services.some(s => s.id === serviceId && s.agency.id === agencyId)) setPin(p);
      else setAddrPinProblem(`This agency doesn't visit PIN ${p}. Check the PIN, or go back and choose an agency that covers it.`);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [draft.address.pincode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!pin && (areaPincode || savedPin)) setPin(areaPincode || savedPin); }, [areaPincode, savedPin, pin]);
  useEffect(() => { if (!draft.address.pincode && pin) setDraft(cur => ({ ...cur, address: { ...cur.address, pincode: pin } })); }, [pin, draft.address.pincode]);

  useEffect(() => {
    getMyUserId().then(id => (id ? getFamilyMembersApi(id) : [])).then(rows => { setFamily(rows); setFamilyError(''); })
      .catch(e => setFamilyError(labError(e, 'Could not load your family members.')));
  }, []);

  useFamilyBookingSelection(family, useCallback((value: string) => setDraft(cur => ({ ...cur, who: value })), []), '');

  const activeStep: 'home' | 'service' | 'agency' | 'schedule' | 'review' | 'confirmed' =
    orderId ? 'confirmed'
      : !tab ? 'home'
        : step === 'when' ? 'schedule'
          : step === 'agency' || step === 'schedule' || step === 'review' ? step
            : 'service';

  const hasPin = PIN_RE.test(pin);

  useEffect(() => {
    if (!hasPin) { setServices(null); setLoading(false); setError(''); return; }
    let alive = true;
    setLoading(true); setError('');
    hcCatalogueApi(pin, undefined, area?.lat, area?.lng)
      .then(r => { if (alive) setServices(r.services); })
      .catch(e => { if (alive) { setServices(null); setError(labError(e, 'Unable to load home care services. Please try again.')); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [pin, hasPin, area?.lat, area?.lng, retry]);

  // If a deep-linked ?agency= doesn't serve this PIN/category, look up its coverage name so we can warn explicitly.
  const deepLinkUnavailable = Boolean(
    agencyId && category && services !== null && !services.some(s => s.category === category && s.agency.id === agencyId),
  );
  useEffect(() => {
    if (!agencyId || !deepLinkUnavailable) return;
    let alive = true;
    hcCoverageApi(agencyId)
      .then(data => { if (alive) setDeepLinkCoverage({ id: agencyId, data }); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [agencyId, deepLinkUnavailable]);
  const resolvedDeepLinkCoverage = agencyId && deepLinkUnavailable && deepLinkCoverage?.id === agencyId ? deepLinkCoverage.data : null;

  const { pkg, service: selectedService } = useMemo(() => {
    if (!services) return { pkg: null, service: null };
    return resolveExplicitSelection(services, category, packageKey, agencyId, serviceId);
  }, [services, category, packageKey, agencyId, serviceId]);

  const isRebook = Boolean(
    prefill && selectedService && prefill.agency_id === selectedService.agency.id && prefill.service_name === selectedService.name,
  );

  // A rebook ("Book again") opens the schedule with the original service and preferences.
  useEffect(() => {
    if (!prefill || !services?.length || prefillApplied.current) return;
    const match = services.find(s => s.agency.id === prefill.agency_id && s.name === prefill.service_name);
    if (!match) return;
    prefillApplied.current = true;
    setDraft(cur => ({
      ...cur,
      who: prefill.patient_profile_id ? String(prefill.patient_profile_id) : cur.who,
      condition: prefill.care_needs || cur.condition,
      sessions: Math.max(1, Math.min(30, prefill.sessions || 1)),
      date: prefill.visits?.[0]?.date || cur.date,
      time: prefill.visits?.[0]?.start_time?.slice(0, 5) || cur.time,
      gender: prefill.preferred_gender === 'MALE' || prefill.preferred_gender === 'FEMALE' ? prefill.preferred_gender : cur.gender,
    }));
    go({ tab: TAB_OF[match.category], step: 'schedule', package: packageKeyOf(match), agency: match.agency.id, service: match.id }, true);
  }, [prefill, services]); // eslint-disable-line react-hooks/exhaustive-deps

  // Details must be complete before "Review & pay".
  const reviewReady = !!(selectedService && pkg && !addrPinProblem && !reasonProblem(draft) && draft.address.line.trim().length >= 5
    && draft.address.city.trim().length >= 2 && PIN_RE.test(draft.address.pincode) && draft.time);

  function go(next: Record<string, string | null>, replace = false, keepScroll = false) {
    setParams(prev => {
      const n = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(next)) { if (v === null) n.delete(k); else n.set(k, v); }
      return n;
    }, { replace });
    if (!keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const openService = (nextTab: Tab) => {
    setSlotNotice('');
    go({ tab: nextTab, step: null, package: null, agency: null, service: null, order: null });
  };
  const openQuote = () => go({ tab: 'long-term', step: null, package: null, agency: null, service: null, order: null });

  const openDoctor = () => go({ tab: 'doctor', step: null, package: null, agency: null, service: null, order: null });
  const toService = () => { setSlotNotice(''); go({ step: null, agency: null, service: null }); };
  const toAgency = () => go({ step: 'agency' });

  const handleSelectAgency = (nextAgencyId: string, nextServiceId: string, nextPkgKey: string) => {
    const nextSvc = (services || []).find(s => s.id === nextServiceId && s.agency.id === nextAgencyId);
    if (nextSvc) {
      const nextMinDate = earliestDate(nextSvc);
      if (draft.date < nextMinDate) {
        setSlotNotice(`Start date moved to ${dateTiny(nextMinDate)} to match ${nextSvc.agency.name}'s earliest availability.`);
      } else if (draft.time && !slotGroups(nextSvc, draft.date).some(g => g.slots.includes(draft.time))) {
        setSlotNotice(`Time adjusted to match ${nextSvc.agency.name}'s available slots.`);
      } else {
        setSlotNotice('');
      }
    } else {
      setSlotNotice('');
    }
    go({ step: 'schedule', package: nextPkgKey, agency: nextAgencyId, service: nextServiceId, order: null });
  };

  const resolveStage = (): 'home' | 'service' | 'agency' | 'schedule' | 'review' | 'confirmed' => {
    if (activeStep === 'confirmed' && orderId) return 'confirmed';
    if (!tab || activeStep === 'home') return 'home';
    if (activeStep === 'service') return 'service';
    if (services === null) return activeStep; // waiting on PIN or catalogue fetch; handled cleanly below
    if (activeStep === 'review') {
      if (!pkg) return 'service';
      if (!selectedService) return 'agency';
      return reviewReady ? 'review' : 'schedule';
    }
    if (activeStep === 'schedule') {
      if (!pkg) return 'service';
      if (!selectedService) return 'agency';
      return 'schedule';
    }
    if (activeStep === 'agency') {
      return pkg ? 'agency' : 'service';
    }
    return 'service';
  };
  const pageStage = resolveStage();

  const landing = (
    <>
      <LandingPage onService={openService} onDoctor={openDoctor} onLab={() => navigate('/lab-tests?visit=HOME')} onQuote={openQuote} />
      
    </>
  );

  if (pageStage === 'confirmed' && orderId) {
    return (
      <>
        <ConfirmedPage orderId={orderId} onBookAgain={o => (onBookAgain ? onBookAgain(o) : openService(tab || 'nursing'))} />
      </>
    );
  }

  if (rawTab === 'long-term') return <LongTermPage onBack={() => go({ tab: null, step: null })} />;
  if (pageStage === 'home' || !tab) return landing;

  const serviceStep = (
    <>
      <LocationRow pin={pin} onPin={setPin} />
      <ServiceStep
        tab={tab}
        pin={pin}
        services={services}
        agencyId={agencyId}
        serviceId={serviceId}
        packageKey={packageKey}
        deepLinkCoverage={resolvedDeepLinkCoverage}
        loading={loading}
        error={error}
        hasPin={hasPin}
        onRetry={() => setRetry(n => n + 1)}
        onTab={openService}
        onDoctor={openDoctor}
        onPickPackage={key => go({ package: key }, true, true)}
        onPickDirectService={(agency, service) => go({ agency, service }, true, true)}
        onClearAgency={() => go({ agency: null, service: null }, true, true)}
        onChooseAgency={pkgKey => go({ step: 'agency', package: pkgKey, agency: null, service: null, order: null })}
        onContinueDirect={s => go({ step: 'schedule', package: packageKeyOf(s), agency: s.agency.id, service: s.id, order: null })}
        onQuote={openQuote}
      />
      
    </>
  );

  if (pageStage === 'service') return serviceStep;

  if ((pageStage === 'agency' || pageStage === 'schedule' || pageStage === 'review') && services === null) {
    const stepNo = pageStage === 'agency' ? 2 : pageStage === 'schedule' ? 3 : 4;
    const copy = CATEGORY_COPY[tab];
    return (
      <div className="hc2">
        <LocationRow pin={pin} onPin={setPin} />
        <Crumbs items={[{ label: copy.short, to: `/home-care?tab=${tab}` }, { label: CARE_STEPS[stepNo - 1] }]} />
        <StepBar current={stepNo} />
        {loading && <div className="hc2-card hc2-state" role="status">Loading {copy.short.toLowerCase()} near you…</div>}
        {!loading && error && <div className="hc2-error" role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
        {!loading && !error && !hasPin && (
          <div className="hc2-card hc2-empty">
            <MapPin />
            <h3>Set your location to continue</h3>
            <p>Enter your 6-digit home PIN above to load agencies and packages for your area.</p>
          </div>
        )}
      </div>
    );
  }

  if (pageStage === 'agency' && pkg) {
    return (
      <>
        <LocationRow pin={pin} onPin={setPin} />
        <AgencyStep
          tab={tab}
          pin={pin}
          pkg={pkg}
          services={services || []}
          selectedAgencyId={agencyId}
          loading={loading}
          error={error}
          onRetry={() => setRetry(n => n + 1)}
          onBack={toService}
          onSelect={(agency, service, nextPkgKey) => handleSelectAgency(agency, service, nextPkgKey || pkg.key)}
          onQuote={openQuote}
        />
      </>
    );
  }

  if ((pageStage === 'schedule' || pageStage === 'review') && pkg && selectedService) {
    const total = selectedService.price * draft.sessions;
    return (
      <>
        {pageStage === 'schedule' ? (
          <SchedulePage
            tab={tab}
            pkg={pkg}
            service={selectedService}
            draft={draft}
            setDraft={setDraft}
            family={family}
            familyError={familyError}
            savedAddresses={savedAddresses}
            addressSource={addressSource}
            onAddressEdited={() => setAddressSource(null)}
            isRebook={isRebook}
            slotNotice={slotNotice}
            onClearSlotNotice={() => setSlotNotice('')}
            pinProblem={addrPinProblem}
            onBack={toAgency}
            onChangeAgency={toAgency}
            onChangePackage={toService}
            onContinue={() => go({ step: 'review' })}
          />
        ) : (
          <ReviewPage
            tab={tab}
            pkg={pkg}
            service={selectedService}
            draft={draft}
            family={family}
            total={total}
            referralId={referral?.id}
            onEdit={target => go({ step: target === 'agency' ? 'agency' : target === 'service' ? null : 'schedule', ...(target === 'service' ? { agency: null, service: null } : {}) })}
            onBack={() => go({ step: 'schedule' })}
            onBooked={order => go({ tab, step: 'confirmed', order: order.id, package: null, agency: null, service: null })}
          />
        )}
        
      </>
    );
  }

  return serviceStep;
}

// ── shared bits ─────────────────────────────────────────────────────────────

function LocationRow({ pin, onPin }: { pin: string; onPin: (p: string) => void }) {
  const [value, setValue] = useState(pin);
  useEffect(() => setValue(pin), [pin]);
  return (
    <div className="hc2-locrow">
      <LocationBar compact purpose="find home care near you" />
      <form className="hc2-pinform" onSubmit={e => {
        e.preventDefault();
        if (!PIN_RE.test(value)) return;
        onPin(value);
        // F2: one location everywhere: a checked PIN becomes the top-bar search area too.
        const cur = getSearchArea();
        if (cur?.pincode !== value) void pinLookup(value).then(r => {
          if (r) setSearchArea({ lat: r.lat, lng: r.lng, city: r.city, pincode: value, label: `${r.city} ${value}`, source: 'manual', at: Date.now() });
        }).catch(() => undefined);
      }}>
        <label htmlFor="hc2-pin">Home PIN for service coverage</label>
        <div>
          <input id="hc2-pin" inputMode="numeric" maxLength={6} value={value} onChange={e => setValue(e.target.value.replace(/\D/g, ''))} placeholder="6-digit PIN" />
          <button type="submit" disabled={!PIN_RE.test(value)}>Check</button>
        </div>
      </form>
    </div>
  );
}

export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav className="hc2-crumbs" aria-label="Breadcrumb">
      <Link to="/home-care">Home Care</Link>
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`}>
          <ChevronRight aria-hidden="true" />
          {item.to ? <Link to={item.to}>{item.label}</Link> : <b aria-current="page">{item.label}</b>}
        </span>
      ))}
    </nav>
  );
}

function Hero({ compact = false, title, eyebrow, text, children }: { compact?: boolean; title: string; eyebrow?: string; text?: string; children?: React.ReactNode }) {
  return (
    <header className={`hc2-hero ${compact ? 'is-compact' : ''}`}>
      <div className="hc2-hero-copy">
        {eyebrow && <p className="hc2-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {text && <p className="hc2-sub">{text}</p>}
        {children && <div className="hc2-hero-actions">{children}</div>}
      </div>
      <img src="/images/healthcare/banners/homecare-hero.webp" alt="" />
    </header>
  );
}

const CARE_STEPS = ['Service', 'Agency', 'Details', 'Review & pay', 'Confirmed'];

export function StepBar({ current, steps = CARE_STEPS }: { current: number; steps?: string[] }) {
  return (
    <ol className="hc2-steps" aria-label="Booking steps">
      {steps.map((label, i) => {
        const n = i + 1;
        return (
          <li key={label} className={n < current ? 'is-done' : n === current ? 'is-current' : ''} aria-current={n === current ? 'step' : undefined}>
            <span>{n < current ? <Check /> : n}</span><b>{label}</b>
          </li>
        );
      })}
    </ol>
  );
}

function AgencyLogo({ service, size = 'md' }: { service: HcService; size?: 'sm' | 'md' }) {
  const src = service.agency.logo_url;
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const broken = Boolean(src && brokenSrc === src);
  return (
    <div className={`hc2-logo hc2-logo--${size}`} aria-hidden="true">
      {src && !broken ? <img src={src} alt="" onError={() => setBrokenSrc(src)} /> : <span>{initialsOf(service.agency.name)}</span>}
    </div>
  );
}

function PackageIcon({ kind, category }: { kind: 'VISIT' | 'SHIFT'; category: HcCategory }) {
  if (kind === 'SHIFT') return <Clock />;
  if (category === 'PHYSIOTHERAPY') return <Activity />;
  if (category === 'CAREGIVER') return <HeartHandshake />;
  return <Syringe />;
}

// ── landing ────────────────────────────────────────────────────────────────

function LandingPage({ onService, onDoctor, onLab, onQuote }: { onService: (t: Tab) => void; onDoctor: () => void; onLab: () => void; onQuote: () => void }) {
  const [rows, setRows] = useState<HcOrder[] | null>(null);
  const [doctorVisits, setDoctorVisits] = useState<MyHomeVisit[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    setError('');
    hcMineApi().then(list => { if (alive) setRows(list); })
      .catch(e => { if (alive) { setRows(null); setError(labError(e, 'Could not load your home visits.')); } });
    myHomeVisitsApi().then(list => { if (alive) setDoctorVisits(list); }).catch(() => { if (alive) setDoctorVisits([]); });
    return () => { alive = false; };
  }, [retry]);

  // Agency orders and doctor home visits in one "upcoming" list, soonest first.
  const nextOf = (o: HcOrder) => o.visits?.find(v => ['SCHEDULED', 'ON_THE_WAY', 'ARRIVED', 'IN_PROGRESS'].includes(v.status)) || o.visits?.[0];
  const upcoming = [
    ...(rows || []).filter(o => ['REQUESTED', 'CONFIRMED', 'IN_PROGRESS'].includes(o.status)).map(o => ({ at: `${nextOf(o)?.date || '9999'}${nextOf(o)?.start_time || ''}`, order: o, hv: null as MyHomeVisit | null })),
    ...doctorVisits.filter(h => ['REQUESTED', 'SCHEDULED', 'ON_THE_WAY', 'ARRIVED', 'IN_CONSULTATION'].includes(String(h.status).toUpperCase())).map(h => ({ at: `${String(h.visit_date).slice(0, 10)}${h.visit_time}`, order: null as HcOrder | null, hv: h })),
  ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 3);

  const cards: { key: string; label: string; hint: string; icon: typeof Syringe; action: () => void; cta: string; long?: boolean }[] = [
    { key: 'nursing', label: 'Nursing care', hint: 'Injections, wound dressing, nursing procedures', icon: Syringe, action: () => onService('nursing'), cta: 'Select' },
    { key: 'physio', label: 'Physiotherapy', hint: 'Recovery, rehabilitation, pain relief', icon: Activity, action: () => onService('physio'), cta: 'Select' },
    { key: 'caregiver', label: 'Caregivers', hint: 'Elderly care and daily assistance', icon: HeartHandshake, action: () => onService('caregiver'), cta: 'Select' },
    { key: 'doctor', label: 'Doctor at home', hint: 'Consultation and check-up at home', icon: Stethoscope, action: onDoctor, cta: 'Select' },
    { key: 'lab', label: 'Lab tests', hint: 'Sample collection at home', icon: FlaskConical, action: onLab, cta: 'Select' },
    { key: 'long', label: 'Long-term care', hint: '12-hour, 24-hour and ongoing care', icon: Clock, action: onQuote, cta: 'Request a quote', long: true },
  ];

  return (
    <div className="hc2">
      <Hero title="Healthcare at your doorstep." text="Qualified nurses, physiotherapists, caregivers and doctors, right at home.">
        <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--lg" onClick={() => onService('nursing')}>Book home care <ArrowRight /></button>
        <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--lg" onClick={onQuote}>Request long-term care</button>
      </Hero>

      <TodayVisits />
      <section className="hc2-section" aria-labelledby="hc2-services-title">
        <h2 id="hc2-services-title" className="hc2-section-title">What care do you need?</h2>
        <div className="hc2-svc-grid">
          {cards.map(c => (
            <button key={c.key} type="button" className={`hc2-svc ${c.long ? 'is-long' : ''}`} onClick={c.action}>
              <span className="hc2-svc-icon"><c.icon /></span>
              <b>{c.label}</b>
              <small>{c.hint}</small>
              <span className="hc2-svc-cta">{c.cta} <ChevronRight /></span>
            </button>
          ))}
        </div>
      </section>

      {error && <div className="hc2-error" role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
      {upcoming.length > 0 && (
        <section className="hc2-section" aria-labelledby="hc2-upcoming-title">
          <div className="hc2-section-head">
            <h2 id="hc2-upcoming-title" className="hc2-section-title">Your upcoming home visits</h2>
            <Link to="/home-care?tab=mine">View all</Link>
          </div>
          {upcoming.map(({ order, hv }) => {
            if (hv) {
              const view = homeVisitView(hv);
              return (
                <article className="hc2-card hc2-upnext" key={`hv-${hv.id}`}>
                  <span className="hc2-svc-icon"><Stethoscope /></span>
                  <div>
                    <b>Doctor home visit</b>
                    <small>{[hv.doctor_name ? `Dr. ${hv.doctor_name.replace(/^dr\.?\s*/i, '')}` : null, `${dateTiny(String(hv.visit_date).slice(0, 10))}, ${time12(hv.visit_time)}`].filter(Boolean).join(' · ')}</small>
                  </div>
                  <span className="hc2-upnext-tags"><span className={`hc2-status is-hv-${view.tone}`}>{view.label}</span></span>
                  <Link className="hc2-btn hc2-btn--primary hc2-btn--sm" to={`/my-consultations?type=Doctor&open=${encodeURIComponent(hv.booking_id)}`}>View details</Link>
                </article>
              );
            }
            if (!order) return null;
            const visit = nextOf(order);
            const pro = order.visits?.find(v => v.professional)?.professional;
            return (
              <article className="hc2-card hc2-upnext" key={order.id}>
                <span className="hc2-svc-icon"><CalendarDays /></span>
                <div>
                  <b>{order.service_name}</b>
                  <small>{[pro?.name || order.agency_name, visit ? `${dateTiny(visit.date)}, ${time12(visit.start_time)}` : 'Time to be confirmed'].filter(Boolean).join(' · ')}</small>
                </div>
                <span className="hc2-upnext-tags"><CareActionsChip o={order} /><span className={`hc2-status is-${order.status.toLowerCase()}`}>{statusText[order.status] || order.status}</span></span>
                <Link className="hc2-btn hc2-btn--primary hc2-btn--sm" to={`/home-care?tab=${TAB_OF[order.category] || 'nursing'}&order=${encodeURIComponent(order.id)}`}>View details</Link>
              </article>
            );
          })}
        </section>
      )}

      <div className="hc2-trust">
        <span><UserCheck />Qualified professionals</span>
        <span><Wallet />The agency's own price, shown before you pay</span>
        <span><ShieldCheck />Secure online payment</span>
      </div>
    </div>
  );
}

// ── step 1: service & package (multi-agency catalogue, no silent agency choice) ──

export function ServiceStep({
  tab, pin, services, agencyId, serviceId, packageKey, deepLinkCoverage, loading, error, hasPin,
  onRetry, onTab, onDoctor, onPickPackage, onPickDirectService, onClearAgency, onChooseAgency, onContinueDirect, onQuote,
}: {
  tab: Tab; pin: string; services: HcService[] | null; agencyId: string | null; serviceId: string | null;
  packageKey: string | null; deepLinkCoverage: HcCoverage | null; loading: boolean; error: string; hasPin: boolean;
  onRetry: () => void; onTab: (t: Tab) => void; onDoctor: () => void;
  onPickPackage: (packageKey: string) => void;
  onPickDirectService: (agency: string, service: string) => void;
  onClearAgency: () => void;
  onChooseAgency: (packageKey: string) => void;
  onContinueDirect: (s: HcService) => void;
  onQuote: () => void;
}) {
  const copy = CATEGORY_COPY[tab];
  const loaded = services !== null;
  const inCategory = useMemo(() => (services || []).filter(s => s.category === CATEGORY_OF[tab]), [services, tab]);
  const packages = useMemo(() => buildPackages(inCategory, CATEGORY_OF[tab]), [inCategory, tab]);

  // Explicit deep-link mode (?agency=<id> from Explore Providers) vs standard multi-agency discovery.
  const directServices = useMemo(
    () => (agencyId ? inCategory.filter(s => s.agency.id === agencyId).sort((a, b) => a.price - b.price) : []),
    [agencyId, inCategory],
  );
  const directActive = Boolean(agencyId && directServices.length > 0);
  const directUnavailable = Boolean(agencyId && loaded && !loading && !error && hasPin && directServices.length === 0);
  const selectedDirect = directServices.find(s => s.id === serviceId) || directServices[0] || null;

  const activePkg = useMemo(
    // Old links (category:v45, before the service name joined the key) still land on their service.
    () => packages.find(p => p.key === packageKey) || (serviceId ? packages.find(p => p.services.some(s => s.id === serviceId)) : undefined) || packages[0] || null,
    [packages, packageKey, serviceId],
  );
  const pkgAgencyCount = activePkg ? agencyCountOfPackage(activePkg) : 0;
  const totalCategoryAgencies = useMemo(() => new Set(inCategory.map(s => s.agency.id)).size, [inCategory]);

  return (
    <div className="hc2">
      <Crumbs items={[{ label: copy.short }]} />
      <StepBar current={1} />
      <h1 className="hc2-page-title">What care do you need?</h1>

      <div className="hc2-svc-switch" role="tablist" aria-label="Care type">
        {TABS.map(t => {
          const Icon = CATEGORY_COPY[t].icon;
          return <button key={t} type="button" role="tab" aria-selected={t === tab} className={t === tab ? 'is-active' : ''} onClick={() => onTab(t)}><Icon />{CATEGORY_COPY[t].short}</button>;
        })}
        <button type="button" role="tab" aria-selected={false} onClick={onDoctor}><Stethoscope />Doctor at home</button>
      </div>

      {directUnavailable && (
        <div className="hc2-agency-alert" role="status">
          <AlertCircle />
          <div>
            <b>{deepLinkCoverage?.name || 'Your selected agency'} isn’t available for {copy.short.toLowerCase()} in PIN {pin}.</b>
            <p>
              {deepLinkCoverage?.pincodes?.length && !deepLinkCoverage.pincodes.includes(pin)
                ? `They currently serve PIN${deepLinkCoverage.pincodes.length === 1 ? '' : 's'} ${deepLinkCoverage.pincodes.slice(0, 5).join(', ')}. `
                : ''}
              Choose a package below to compare agencies serving PIN {pin}.
            </p>
          </div>
          <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={onClearAgency}>Dismiss</button>
        </div>
      )}

      {directActive && selectedDirect && (
        <div className="hc2-chosen-banner" role="region" aria-label="Selected agency">
          <AgencyLogo service={selectedDirect} size="sm" />
          <div>
            <small>Showing packages from your chosen provider</small>
            <b>{selectedDirect.agency.name}</b>
            <span>{providerLabel(selectedDirect)}</span>
          </div>
          <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={onClearAgency}>Compare all agencies</button>
        </div>
      )}

      <div className="hc2-step1">
        {loading && <div className="hc2-card hc2-state" role="status">Loading {copy.short.toLowerCase()} near you…</div>}
        {!loading && error && <div className="hc2-error" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Retry</button></div>}
        {!loading && !error && !hasPin && <div className="hc2-card hc2-empty"><MapPin /><h3>Set your location to see packages</h3><p>Enter your home PIN above. Packages and prices depend on the agencies that serve your PIN.</p></div>}
        {!loading && !error && hasPin && loaded && !inCategory.length && (
          <div className="hc2-card hc2-empty"><Home /><h3>No {copy.short.toLowerCase()} at this PIN yet</h3><p>Try another PIN, or ask agencies for a 12h / 24h care quote.</p><button type="button" className="hc2-btn hc2-btn--primary" onClick={onQuote}>Request a quote</button></div>
        )}

        {!loading && !error && directActive && selectedDirect && (
          <>
            <section className="hc2-card hc2-next-agency">
              <div className="hc2-reco-head">
                <small>Selected provider</small>
                <button type="button" className="hc2-text-link" onClick={onClearAgency}>Compare all ({totalCategoryAgencies})</button>
              </div>
              <div className="hc2-reco-row">
                <AgencyLogo service={selectedDirect} />
                <div>
                  <b>{selectedDirect.agency.name}</b>
                  <small>{[
                    selectedDirect.earliest_start ? `Earliest visit ${dateTiny(selectedDirect.earliest_start.date) === dateTiny(isoAdd(0)) ? 'today' : dateTiny(selectedDirect.earliest_start.date)}, ${time12(selectedDirect.earliest_start.time)}` : selectedDirect.agency.hours,
                    selectedDirect.team?.available_genders?.includes('FEMALE') ? 'Female professional available' : '',
                  ].filter(Boolean).join(' · ')}</small>
                </div>
              </div>
            </section>

            <section className="hc2-card hc2-pkgs" aria-labelledby="hc2-packages-title">
              <h2 id="hc2-packages-title" className="hc2-card-title">Packages from {selectedDirect.agency.name}</h2>
              <div className="hc2-packagelist" role="radiogroup" aria-label="Packages">
                {directServices.map(s => {
                  const active = s.id === selectedDirect.id;
                  return (
                    <button key={s.id} type="button" role="radio" aria-checked={active} className={`hc2-package ${active ? 'is-active' : ''}`} onClick={() => onPickDirectService(selectedDirect.agency.id, s.id)}>
                      <span className="hc2-radio" aria-hidden="true" />
                      <span className="hc2-package-icon"><PackageIcon kind={s.kind} category={s.category} /></span>
                      <span className="hc2-package-copy">
                        <b>{s.name}</b>
                        <small>{durationText(s.duration_minutes, s.shift_hours)}</small>
                        {s.description && <p>{s.description}</p>}
                      </span>
                      <span className="hc2-package-price"><b>{money(s.price)}</b><span>{perLabel(s.duration_minutes, s.shift_hours, s.kind)}</span></span>
                    </button>
                  );
                })}
              </div>
              {selectedDirect.includes && (
                <details className="hc2-included"><summary>What's included</summary><p>{selectedDirect.includes}</p></details>
              )}
              <button type="button" className="hc2-quote-link" onClick={onQuote}><Clock />Need 12-hour or 24-hour care? Request a quote</button>
            </section>

            <StickyBar
              total={selectedDirect.price}
              sub={perLabel(selectedDirect.duration_minutes, selectedDirect.shift_hours, selectedDirect.kind)}
              context={selectedDirect.agency.name}
              label="Continue"
              onClick={() => onContinueDirect(selectedDirect)}
            />
          </>
        )}

        {!loading && !error && !directActive && activePkg && (
          <>
            <section className="hc2-card hc2-next-agency" aria-label="Next step: choose agency">
              <div className="hc2-next-eyebrow">Step 2 · Choose your agency</div>
              <b>{activePkg.name}</b>
              <p>
                {pkgAgencyCount} verified {pkgAgencyCount === 1 ? 'provider offers' : 'providers offer'} this package in PIN {pin}.
                You’ll compare agencies, prices, ratings, and availability on the next screen before booking.
              </p>
            </section>

            <section className="hc2-card hc2-pkgs" aria-labelledby="hc2-packages-title">
              <div className="hc2-pkgs-head">
                <h2 id="hc2-packages-title" className="hc2-card-title">Select a care package</h2>
                <span className="hc2-pkgs-meta">{totalCategoryAgencies} {totalCategoryAgencies === 1 ? 'agency' : 'agencies'} in PIN {pin}</span>
              </div>
              <div className="hc2-packagelist" role="radiogroup" aria-label="Packages">
                {packages.map(p => {
                  const active = p.key === activePkg.key;
                  const count = agencyCountOfPackage(p);
                  return (
                    <button key={p.key} type="button" role="radio" aria-checked={active} className={`hc2-package ${active ? 'is-active' : ''}`} onClick={() => onPickPackage(p.key)}>
                      <span className="hc2-radio" aria-hidden="true" />
                      <span className="hc2-package-icon"><PackageIcon kind={p.kind} category={p.category} /></span>
                      <span className="hc2-package-copy">
                        <b>{p.name}</b>
                        <small>{p.duration} · {count} {count === 1 ? 'agency' : 'agencies'}</small>
                        {p.description && <p>{p.description}</p>}
                      </span>
                      <span className="hc2-package-price">
                        <small>From</small>
                        <b>{money(p.from)}</b>
                        <span>{perLabel(p.minutes, p.shiftHours, p.kind)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {activePkg.includes.length > 0 && (
                <details className="hc2-included"><summary>What's included</summary><p>{activePkg.includes.join(' · ')}</p></details>
              )}
              <button type="button" className="hc2-quote-link" onClick={onQuote}><Clock />Need 12-hour or 24-hour care? Request a quote</button>
            </section>

            <StickyBar
              prefix="From"
              total={activePkg.from}
              sub={perLabel(activePkg.minutes, activePkg.shiftHours, activePkg.kind)}
              context={`${pkgAgencyCount} ${pkgAgencyCount === 1 ? 'agency' : 'agencies'} available`}
              label="Choose agency"
              onClick={() => onChooseAgency(activePkg.key)}
            />
          </>
        )}
      </div>
    </div>
  );
}

function StickyBar({ total, prefix, sub, context, label, onClick, mobileOnly = false }: {
  total: number; prefix?: string; sub?: string; context?: string; label: string; onClick: () => void; mobileOnly?: boolean;
}) {
  const detail = [sub, context].filter(Boolean).join(' · ');
  return (
    <div className={`hc2-sticky ${mobileOnly ? 'is-mobile-only' : ''}`}>
      <div><b>{prefix ? `${prefix} ` : ''}{money(total)}</b>{detail && <small>{detail}</small>}</div>
      <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--lg" onClick={onClick}>{label} <ArrowRight /></button>
    </div>
  );
}

// ── long-term (12h / 24h) enquiry page ─────────────────────────────────────

function LongTermPage({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState<HcEnquiry | null>(null);
  const [openEnquiry, setOpenEnquiry] = useState('');
  const track = '/home-care?tab=mine&view=quotes';

  return (
    <div className="hc2">
      <Crumbs items={[{ label: 'Long-term care' }]} />
      <h1 className="hc2-page-title">Long-term care enquiry</h1>
      <p className="hc2-lt-sub">Tell us what care you need. The agency you choose reviews it, calls you, and sends a quote you can accept or decline.</p>

      <ol className="hc2-lt-flow" aria-label="How long-term care works">
        {['Send your care needs', 'Agency reviews and calls you', 'Quote arrives in My care', 'Accept and pay online'].map((label, i) => (
          <li key={label} className={sent ? (i === 0 ? 'is-done' : i === 1 ? 'is-current' : '') : i === 0 ? 'is-current' : ''}><span>{sent && i === 0 ? <Check /> : i + 1}</span>{label}</li>
        ))}
      </ol>

      {sent ? (
        <section className="hc2-card hc2-lt-result" role="status">
          <span className="hc2-lt-icon"><CheckCircle2 /></span>
          <h2>Enquiry sent{sent.agency?.name ? ` to ${sent.agency.name}` : ''}</h2>
          <p>Enquiry <b>{sent.enquiry_number}</b> is with <b>{sent.agency?.name || 'your chosen agency'}</b>. They will call you to plan the care and send a quote. You can accept or decline it under My care → Quotes.</p>
          <div className="hc2-lt-actions">
            <Link className="hc2-btn hc2-btn--primary hc2-btn--lg" to={track}>Track enquiry <ArrowRight /></Link>
            <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--lg" onClick={onBack}>Back to home care</button>
          </div>
        </section>
      ) : (
        <>
        {openEnquiry && <section className="hc2-card hc2-lt-result hc2-lt-open" role="alert">
          <span className="hc2-lt-icon is-warm"><Info /></span>
          <h2>You already have an open enquiry</h2>
          <p>{openEnquiry} Track it to see the agency's quote, or wait for it to close before sending a new one.</p>
          <div className="hc2-lt-actions">
            <Link className="hc2-btn hc2-btn--primary hc2-btn--lg" to={track}>Track my enquiry <ArrowRight /></Link>
            <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--lg" onClick={() => setOpenEnquiry('')}>Dismiss</button>
          </div>
        </section>}
        <LongTermEnquiryModal
          isOpen
          inline
          onClose={onBack}
          onSuccess={setSent}
          onError={message => (/already have an open enquiry/i.test(message) ? (setOpenEnquiry(message), window.scrollTo({ top: 0, behavior: 'smooth' }), true) : false)}
        />
        </>
      )}
    </div>
  );
}

// ── step 2: explicit agency selection (URL step=agency, never auto-selected) ─

export function AgencyStep({
  tab, pin, pkg, services, selectedAgencyId, loading, error, onRetry, onBack, onSelect, onQuote,
}: {
  tab: Tab; pin: string; pkg: HcPackage; services: HcService[]; selectedAgencyId: string | null;
  loading: boolean; error: string; onRetry: () => void; onBack: () => void;
  onSelect: (agencyId: string, serviceId: string, packageKey?: string) => void; onQuote: () => void;
}) {
  const copy = CATEGORY_COPY[tab];
  const rows = useMemo(() => agenciesForPackage(pkg), [pkg]);
  const otherAgencies = useMemo(() => otherAgenciesForCategory(services, CATEGORY_OF[tab], pkg), [services, tab, pkg]);
  const languages = useMemo(() => [...new Set(rows.flatMap(r => r.service.team?.languages || []))].sort(), [rows]);
  const distances = rows.some(r => r.service.agency.distance_km != null);
  const rated = rows.some(r => r.service.agency.rating != null && r.service.agency.ratings > 0);

  const [langs, setLangs] = useState<string[]>([]);
  const [femaleOnly, setFemaleOnly] = useState(false);
  const [rating, setRating] = useState('');
  const [band, setBand] = useState('');
  const [sort, setSort] = useState<'earliest' | 'price' | 'nearest' | 'rating'>('earliest');

  const earliestWinnerId = useMemo(() => {
    if (rows.length <= 1) return null;
    const sorted = [...rows].sort((a, b) => earliestKeyOf(a.service).localeCompare(earliestKeyOf(b.service)) || a.service.price - b.service.price);
    return sorted[0]?.service.earliest_start ? sorted[0].id : null;
  }, [rows]);

  const lowestPriceId = useMemo(() => {
    const uniquePrices = new Set(rows.map(r => r.service.price));
    if (uniquePrices.size <= 1) return null;
    return [...rows].sort((a, b) => a.service.price - b.service.price)[0]?.id || null;
  }, [rows]);

  const filtered = rows.filter(({ service: s }) => {
    if (langs.length && !langs.every(l => s.team?.languages.includes(l))) return false;
    if (femaleOnly && !s.team?.available_genders.includes('FEMALE')) return false;
    if (rating && (s.agency.rating == null || Number(s.agency.rating) < Number(rating))) return false;
    if (band === 'low' && s.price > 800) return false;
    if (band === 'mid' && (s.price < 801 || s.price > 1200)) return false;
    if (band === 'high' && (s.price < 1201 || s.price > 1500)) return false;
    if (band === 'premium' && s.price <= 1500) return false;
    return true;
  }).sort((a, b) => {
    if (sort === 'price') return a.service.price - b.service.price || earliestKeyOf(a.service).localeCompare(earliestKeyOf(b.service));
    if (sort === 'rating') return (b.service.agency.rating ?? -1) - (a.service.agency.rating ?? -1) || a.service.price - b.service.price;
    if (sort === 'nearest') return (a.service.agency.distance_km ?? Infinity) - (b.service.agency.distance_km ?? Infinity);
    return earliestKeyOf(a.service).localeCompare(earliestKeyOf(b.service)) || a.service.price - b.service.price;
  });

  const reset = () => { setLangs([]); setFemaleOnly(false); setRating(''); setBand(''); };

  return (
    <div className="hc2">
      <Crumbs items={[{ label: copy.short, to: `/home-care?tab=${tab}` }, { label: 'Choose agency' }]} />
      <StepBar current={2} />

      <div className="hc2-pkg-context">
        <span className="hc2-package-icon"><PackageIcon kind={pkg.kind} category={pkg.category} /></span>
        <div>
          <small>Selected service</small>
          <b>{pkg.name}{pkg.duration ? ` · ${pkg.duration}` : ''}</b>
        </div>
        <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={onBack}>Change package</button>
      </div>

      <h1 className="hc2-page-title">Choose an agency</h1>
      <p className="hc2-page-sub">
        {rows.length === 1
          ? `1 verified provider offers ${pkg.name} in PIN ${pin}. Review the provider details and select to continue.`
          : `${rows.length} providers offer ${pkg.name} in PIN ${pin}. No agency is pre-selected — compare and choose who you want to book with.`}
      </p>

      <section className="hc2-card hc2-cmp-toolbar" aria-label="Filter and sort agencies">
        <div className="hc2-cmp-tools">
          <label className="hc2-cmp-sort">Sort
            <select value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
              <option value="earliest">Earliest visit</option>
              <option value="price">Lowest price</option>
              {rated && <option value="rating">Highest rated</option>}
              {distances && <option value="nearest">Nearest</option>}
            </select>
          </label>
          <label className="hc2-cmp-sort">Price
            <select value={band} onChange={e => setBand(e.target.value)}>
              <option value="">Any</option>
              <option value="low">Up to ₹800</option>
              <option value="mid">₹801 – ₹1,200</option>
              <option value="high">₹1,201 – ₹1,500</option>
              <option value="premium">Above ₹1,500</option>
            </select>
          </label>
          {rated && (
            <label className="hc2-cmp-sort">Rating
              <select value={rating} onChange={e => setRating(e.target.value)}>
                <option value="">Any</option>
                {['4.5', '4.0', '3.5'].map(v => <option key={v} value={v}>{v} &amp; above</option>)}
              </select>
            </label>
          )}
          <button type="button" aria-pressed={femaleOnly} className={`hc2-filter-chip ${femaleOnly ? 'is-active' : ''}`} onClick={() => setFemaleOnly(v => !v)}>Female professional</button>
          {languages.map(l => (
            <button key={l} type="button" aria-pressed={langs.includes(l)} className={`hc2-filter-chip ${langs.includes(l) ? 'is-active' : ''}`} onClick={() => setLangs(cur => cur.includes(l) ? cur.filter(x => x !== l) : [...cur, l])}>{l}</button>
          ))}
        </div>
        <p className="hc2-cmp-count" aria-live="polite">
          {loading ? 'Loading agencies…' : `Showing ${filtered.length} of ${rows.length} ${rows.length === 1 ? 'agency' : 'agencies'} for ${pkg.name}`}
        </p>
      </section>

      {error && <div className="hc2-error" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Retry</button></div>}
      {!loading && !error && !filtered.length && (
        <div className="hc2-card hc2-empty">
          <Home />
          <h3>No agency matches these filters</h3>
          <p>Clear the filters to see all available providers, or ask for a 12h / 24h care quote.</p>
          <div className="hc2-empty-actions">
            <button type="button" className="hc2-btn hc2-btn--ghost" onClick={reset}>Clear filters</button>
            <button type="button" className="hc2-btn hc2-btn--primary" onClick={onQuote}>Request a quote</button>
          </div>
        </div>
      )}

      <div className="hc2-agency-grid">
        {!loading && !error && filtered.map(({ service: s }) => {
          const a = s.agency;
          const genders = s.team?.available_genders || [];
          const genderText = genders.length === 2 ? 'Male and female' : genders.includes('FEMALE') ? 'Female' : genders.includes('MALE') ? 'Male' : '';
          const hasRating = a.ratings > 0 && a.rating != null;
          const isCurrent = selectedAgencyId === a.id;
          return (
            <article className={`hc2-card hc2-agency-pick-card ${isCurrent ? 'is-current' : ''}`} key={a.id} data-agency-id={a.id}>
              <div className="hc2-cmp-top">
                <AgencyLogo service={s} size="md" />
                <div className="hc2-cmp-name">
                  <div className="hc2-cmp-badges">
                    {isCurrent && <span className="hc2-tag is-current">Currently selected</span>}
                    {a.id === earliestWinnerId && <span className="hc2-tag is-mint">Earliest visit</span>}
                    {a.id === lowestPriceId && <span className="hc2-tag is-warm">Lowest price</span>}
                  </div>
                  <h3>{a.name}</h3>
                  <small data-testid="hc-provider-type">{providerLabel(s)}{a.on_vizito_since ? ` · On Vizito since ${monthYear(a.on_vizito_since)}` : ''}</small>
                </div>
                <div className="hc2-cmp-price">
                  <b>{money(s.price)}</b>
                  <small>{perLabel(s.duration_minutes, s.shift_hours, s.kind)}</small>
                </div>
              </div>

              {s.name !== pkg.name && <p className="hc2-cmp-svcname">Package: <b>{s.name}</b></p>}

              <dl className="hc2-cmp-facts">
                <div><dt>Earliest visit</dt><dd>{s.earliest_start ? `${dateTiny(s.earliest_start.date) === dateTiny(isoAdd(0)) ? 'Today' : dateTiny(s.earliest_start.date)}, ${time12(s.earliest_start.time)}` : a.hours}</dd></div>
                {genderText && <div><dt>Professionals</dt><dd>{genderText}{s.professionals > 0 ? ` · ${s.professionals}` : ''}</dd></div>}
                {(s.team?.languages || []).length > 0 && <div><dt>Languages</dt><dd>{s.team!.languages.join(', ')}</dd></div>}
                {((s.team?.qualifications || []).length > 0 || s.avg_experience != null) && <div><dt>Team</dt><dd>{[(s.team?.qualifications || []).slice(0, 2).join(', '), s.avg_experience != null ? `avg ${s.avg_experience} yrs` : ''].filter(Boolean).join(' · ')}</dd></div>}
                {hasRating && <div><dt>Rating</dt><dd>★ {Number(a.rating).toFixed(1)} ({a.ratings})</dd></div>}
                {a.distance_km != null && <div><dt>Distance</dt><dd>{a.distance_km < 10 ? a.distance_km.toFixed(1) : Math.round(a.distance_km)} km</dd></div>}
              </dl>

              <div className="hc2-pick-footer">
                <span className="hc2-muted">Hours: {a.hours}</span>
                <button
                  type="button"
                  className="hc2-btn hc2-btn--primary"
                  aria-label={`Select ${a.name} and continue`}
                  onClick={() => onSelect(a.id, s.id, pkg.key)}
                >
                  {isCurrent ? 'Keep & continue' : 'Select & continue'} <ArrowRight />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {!loading && !error && otherAgencies.length > 0 && (
        <section className="hc2-other-agencies" aria-labelledby="hc2-other-agencies-title">
          <h2 id="hc2-other-agencies-title">Other {copy.short.toLowerCase()} agencies in PIN {pin}</h2>
          <p className="hc2-muted">These providers offer {copy.short.toLowerCase()} with different visit durations or shift hours.</p>
          <div className="hc2-other-list">
            {otherAgencies.map(group => {
              const first = group.services[0];
              return (
                <article className="hc2-card hc2-other-card" key={group.id}>
                  <div className="hc2-cmp-top">
                    <AgencyLogo service={first} size="sm" />
                    <div className="hc2-cmp-name">
                      <h3>{group.agency.name}</h3>
                      <small>{providerLabel(first)}{group.agency.rating != null && group.agency.ratings > 0 ? ` · ★ ${Number(group.agency.rating).toFixed(1)} (${group.agency.ratings})` : ''}</small>
                    </div>
                  </div>
                  <div className="hc2-other-pkgs">
                    {group.services.map(s => (
                      <button
                        key={s.id}
                        type="button"
                        className="hc2-other-pkg-btn"
                        onClick={() => onSelect(group.id, s.id, packageKeyOf(s))}
                      >
                        <span><b>{s.name}</b><small>{durationText(s.duration_minutes, s.shift_hours)}</small></span>
                        <strong>{money(s.price)} <ArrowRight /></strong>
                      </button>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <button type="button" className="hc2-text-link hc2-back" onClick={onBack}><ArrowLeft />Back to packages</button>
    </div>
  );
}

// Step 3 — Details. One page, sections in an accordion so only what is still needed is open;
// the address form lives in a sheet (bottom sheet on phones) instead of pushing the page down.
type DetailSection = 'who' | 'reason' | 'when' | 'referral' | 'more';

export function SchedulePage({
  tab, pkg, service, draft, setDraft, family, familyError, savedAddresses, addressSource, onAddressEdited, isRebook, slotNotice, onClearSlotNotice, pinProblem,
  onBack, onChangeAgency, onChangePackage, onContinue,
}: {
  tab: Tab; pkg: HcPackage; service: HcService; draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  family: PatientFamilyMember[]; familyError: string; savedAddresses: PatientAddress[]; addressSource?: 'location' | 'saved' | null; onAddressEdited?: () => void; isRebook?: boolean;
  slotNotice?: string; onClearSlotNotice?: () => void; pinProblem?: string;
  onBack: () => void; onChangeAgency: () => void; onChangePackage: () => void; onContinue: () => void;
}) {
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [course, setCourse] = useState(draft.sessions > 1);
  const [open, setOpen] = useState<DetailSection[]>(['who', 'reason', 'when', 'more']);
  const [addressSheet, setAddressSheet] = useState(false);
  const [addressError, setAddressError] = useState('');
  const alertRef = useRef<HTMLDivElement>(null);
  const days = dayChips(7);
  const lastDate = isoAdd(BOOK_AHEAD_DAYS);
  const [moreDates, setMoreDates] = useState(false);
  const laterDate = draft.date > days[days.length - 1].iso ? draft.date : '';
  // Days nobody works (weekly off, leave, time off) are greyed out instead of failing after a tap.
  const [closed, setClosed] = useState<string[]>([]);
  const pin = draft.address.pincode;
  useEffect(() => {
    setClosed([]);
    if (!PIN_RE.test(pin)) return;
    let live = true;
    hcClosedDaysApi(service.id, pin).then(d => { if (live) setClosed(d); }).catch(() => undefined);
    return () => { live = false; };
  }, [service.id, pin]);
  const minDate = earliestDate(service);
  const rawGroups = slotGroups(service, draft.date);
  const rawKey = rawGroups.flatMap(g => g.slots).join(',');
  // QA G1/G3/W1/V3: hide times nobody on the agency's team can cover (hours, days off, leave, live-in, already booked).
  const [staffing, setStaffing] = useState<{ key: string; blocked: Record<string, string> } | null>(null);
  const staffKey = `${service.id}|${draft.date}|${draft.address.pincode}|${draft.sessions}|${rawKey}`;
  useEffect(() => {
    if (!rawKey || !/^[1-9]\d{5}$/.test(draft.address.pincode)) return;
    let live = true;
    hcUnstaffedTimesApi(service.id, { pincode: draft.address.pincode, date: draft.date, times: rawKey.split(','), sessions: draft.sessions })
      .then(blocked => { if (live) setStaffing({ key: staffKey, blocked }); })
      .catch(() => { if (live) setStaffing({ key: staffKey, blocked: {} }); });
    return () => { live = false; };
  }, [staffKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = staffing?.key === staffKey ? staffing.blocked : {};
  const hiddenCount = Object.keys(blocked).length;
  const groups = rawGroups.map(g => ({ ...g, slots: g.slots.filter(s => !blocked[s]) })).filter(g => g.slots.length);
  const allSlots = groups.flatMap(g => g.slots);
  const genders = service.team?.available_genders?.length ? service.team.available_genders : ['FEMALE', 'MALE'] as const;
  const total = service.price * draft.sessions;
  const unit = service.kind === 'VISIT' ? 'visit' : 'shift';
  const reasons = REASONS[tab];

  useEffect(() => {
    if (draft.time && allSlots.includes(draft.time)) return;
    setDraft(cur => ({ ...cur, time: allSlots[0] || '' }));
  }, [draft.date, draft.time, allSlots.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  // A service whose earliest start is later than the default "tomorrow" opens on that first real day.
  // F5: until the patient picks a day, the schedule opens on the agency's earliest visit (today included).
  const datePicked = useRef(false);
  useEffect(() => {
    if (draft.date < minDate || (!datePicked.current && draft.date !== minDate)) {
      setDraft(cur => ({ ...cur, date: minDate, time: '' }));
    }
  }, [minDate]); // eslint-disable-line react-hooks/exhaustive-deps
  // The day we chose for the patient is a day off: open on the next working day instead.
  useEffect(() => {
    if (datePicked.current || !closed.includes(draft.date)) return;
    for (let d = draft.date; d <= lastDate; d = isoFrom(d, 1)) {
      if (!closed.includes(d)) { setDraft(cur => ({ ...cur, date: d, time: '' })); return; }
    }
  }, [closed, draft.date]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickDate = (date: string) => { datePicked.current = true; setDraft(cur => ({ ...cur, date, time: '' })); setError(''); onClearSlotNotice?.(); };
  const setSessions = (n: number) => setDraft(cur => ({ ...cur, sessions: Math.max(1, Math.min(30, n)) }));
  const openSection = (s: DetailSection) => setOpen(cur => (cur.includes(s) ? cur : [...cur, s]));

  const applyAddress = (a: PatientAddress) => setDraft(cur => ({
    ...cur,
    address: { line: a.addressLine1 || '', area: a.addressLine2 || '', city: a.city || '', pincode: a.pincode || cur.address.pincode, landmark: a.landmark || '' },
    homePin: a.pin || null,
  }));

  const upload = async (file?: File) => {
    if (!file) return;
    setUploadError('');
    if (file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) {
      setUploadError('Choose a PDF, JPG or PNG file up to 10 MB.'); return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('doc_type', draft.referralType);
      form.append('subject', draft.who || 'self');
      const doc = await recordsApi.upload(form);
      setDraft(cur => ({ ...cur, referralDoc: doc }));
    } catch (e) {
      setUploadError(labError(e, 'Unable to upload the referral. Please try again.'));
    } finally { setUploading(false); }
  };

  const addressProblem = () => {
    if (!draft.address.line.trim() || draft.address.line.trim().length < 5) return 'Enter the house / flat number and street.';
    if (draft.address.city.trim().length < 2) return 'Enter your city.';
    if (!PIN_RE.test(draft.address.pincode)) return 'Enter a valid 6-digit home PIN in the care address.';
    return '';
  };

  const fail = (message: string, section: DetailSection) => {
    setError(message);
    openSection(section);
    window.setTimeout(() => alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 20);
  };

  const submit = () => {
    setError('');
    const reasonError = reasonProblem(draft);
    if (reasonError) return fail(reasonError, 'reason');
    const addr = addressProblem();
    if (addr) { fail(addr, 'when'); setAddressError(addr); setAddressSheet(true); return; }
    if (!draft.time) return fail('Choose a visit time.', 'when');
    onContinue();
  };

  const saveAddress = () => {
    const addr = addressProblem();
    setAddressError(addr);
    if (!addr) { setAddressSheet(false); setError(''); onAddressEdited?.(); }
  };

  const addressText = [draft.address.line, draft.address.area, draft.address.city, draft.address.pincode].map(s => (s || '').trim()).filter((s, i, a) => s && a.findIndex(x => x.toLowerCase() === s.toLowerCase()) === i).join(', ');
  const member = draft.who ? family.find(f => String(f.memberUserId) === draft.who) : null;
  const whoText = member ? `${member.name} · ${member.relationship}` : `${SELF_NAME} · Myself`;
  const reasonText = draft.reason ? [draft.reason, draft.condition.trim()].filter(Boolean).join(' — ') : 'Required';
  const endLabel = draft.time ? time12(endTime(draft.time, service.kind === 'SHIFT' ? (service.shift_hours || 12) * 60 : (service.duration_minutes || 60)).time) : '';
  const whenText = draft.time ? `${dateTiny(draft.date)}, ${time12(draft.time)} · ${draft.sessions} ${unit}${draft.sessions === 1 ? '' : 's'}` : 'Choose a date and time';
  const moreText = [draft.mobility, draft.gender === 'ANY' ? '' : `${draft.gender === 'FEMALE' ? 'Female' : 'Male'} professional`].filter(Boolean).join(' · ');

  const head = (letter: string, title: string, summary: string, done: boolean) => (
    <span className="hc2-acc-head">
      <span className={`hc2-acc-mark ${done ? 'is-done' : ''}`}>{done ? <Check /> : letter}</span>
      <span className="hc2-acc-copy"><b>{title}</b><small>{summary}</small></span>
    </span>
  );

  return (
    <div className="hc2">
      <Crumbs items={[
        { label: CATEGORY_COPY[tab].short, to: `/home-care?tab=${tab}` },
        { label: 'Choose agency', to: `/home-care?tab=${tab}&step=agency&package=${encodeURIComponent(pkg.key)}` },
        { label: 'Details' },
      ]} />
      <StepBar current={3} />

      <section className="hc2-provider-bar" aria-label="Selected agency and package">
        <AgencyLogo service={service} size="sm" />
        <div className="hc2-provider-bar-copy">
          <div className="hc2-provider-bar-eyebrow">
            <span>{isRebook ? 'Rebooking with' : 'Booking with'}</span>
            {isRebook && <span className="hc2-tag is-mint">Previous provider</span>}
          </div>
          <b>{service.agency.name}</b>
          <small>{service.name}{pkg.duration ? ` · ${pkg.duration}` : ''} · {money(service.price)} {perLabel(pkg.minutes, pkg.shiftHours, pkg.kind)}</small>
        </div>
        <div className="hc2-provider-bar-actions">
          <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={onChangeAgency}>Change agency</button>
        </div>
      </section>

      <div className="hc2-booking-layout">
        <div className="hc2-booking-main">
          <h1 className="hc2-page-title">Tell us about the visit</h1>
          {slotNotice && <div className="hc2-slot-notice" role="status"><Info /><p>{slotNotice}</p></div>}
          {error && <div className="hc2-error" role="alert" ref={alertRef}><p>{error}</p><button type="button" onClick={() => setError('')} aria-label="Dismiss">×</button></div>}

          <Accordion type="multiple" value={open} onValueChange={v => setOpen(v as DetailSection[])} className="hc2-acc">
            <AccordionItem value="who">
              <AccordionTrigger>{head('A', 'Who needs care?', whoText, true)}</AccordionTrigger>
              <AccordionContent>
                <div className="hc2-family" role="group" aria-label="Who needs care">
                  <button type="button" aria-pressed={draft.who === ''} className={draft.who === '' ? 'is-active' : ''} onClick={() => setDraft(cur => ({ ...cur, who: '' }))}>
                    <span className="hc2-avatar">{initialsOf(SELF_NAME)}</span><span><b>{SELF_NAME}</b><small>Myself</small></span>
                  </button>
                  {family.map(f => (
                    <button key={f.memberUserId} type="button" aria-pressed={draft.who === String(f.memberUserId)} className={draft.who === String(f.memberUserId) ? 'is-active' : ''} onClick={() => setDraft(cur => ({ ...cur, who: String(f.memberUserId) }))}>
                      <span className="hc2-avatar is-warm">{initialsOf(f.name)}</span><span><b>{f.name}</b><small>{f.relationship}</small></span>
                    </button>
                  ))}
                  <Link to="/family-profiles" className="hc2-add-member"><Plus />Add new</Link>
                </div>
                {familyError && <p className="hc2-warn">{familyError} You can still book for yourself.</p>}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="reason">
              <AccordionTrigger>{head('B', 'What is the reason?', reasonText, !reasonProblem(draft))}</AccordionTrigger>
              <AccordionContent>
                <div className="hc2-chips" role="radiogroup" aria-label="Reason for care">
                  {reasons.map(r => (
                    <button key={r} type="button" role="radio" aria-checked={draft.reason === r} className={draft.reason === r ? 'is-active' : ''} onClick={() => { setDraft(cur => ({ ...cur, reason: r })); setError(''); }}>{r}</button>
                  ))}
                </div>
                <label className="hc2-field">{draft.reason === 'Other' ? 'Describe the care needed' : 'Add a description (optional)'}
                  <textarea maxLength={300} rows={2} value={draft.condition} onChange={e => setDraft(cur => ({ ...cur, condition: e.target.value }))} placeholder="E.g. dressing on the left knee after surgery, twice a week" />
                  <small>{draft.condition.length}/300</small>
                </label>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="when">
              <AccordionTrigger>{head('C', 'Where and when?', addressText ? `${whenText}` : 'Add the care address, then pick a time', !addressProblem() && !!draft.time)}</AccordionTrigger>
              <AccordionContent>
                <div className="hc2-address-row">
                  <MapPin />
                  <div><b>{addressText || 'No care address yet'}</b>{draft.address.landmark && <small>{draft.address.landmark}</small>}{addressText && addressSource && <small className="hc2-address-source">{addressSource === 'location' ? 'Using your current location' : 'Using your saved address'} · {draft.address.line ? 'check the house number before you book' : 'add your house / flat number'}</small>}</div>
                  <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={() => { setAddressError(''); setAddressSheet(true); }}>{addressText ? 'Change' : 'Add address'}</button>
                </div>

                <div className="hc2-when-grid">
                  <div>
                    <div className="hc2-field-label">Plan</div>
                    <div className="hc2-seg" role="radiogroup" aria-label="Plan type">
                      <button type="button" role="radio" aria-checked={!course} className={!course ? 'is-active' : ''} onClick={() => { setCourse(false); setSessions(1); }}>Single {unit}</button>
                      <button type="button" role="radio" aria-checked={course} className={course ? 'is-active' : ''} onClick={() => { setCourse(true); setSessions(Math.max(2, draft.sessions)); }}>Course of {unit}s</button>
                    </div>
                  </div>
                  {course && (
                    <div className="hc2-counter">
                      <span>Number of {unit}s</span>
                      <div>
                        <button type="button" aria-label={`Fewer ${unit}s`} onClick={() => setSessions(draft.sessions - 1)} disabled={draft.sessions <= 2}><Minus /></button>
                        <b>{draft.sessions}</b>
                        <button type="button" aria-label={`More ${unit}s`} onClick={() => setSessions(draft.sessions + 1)} disabled={draft.sessions >= 30}><Plus /></button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="hc2-field-label">Date</div>
                <div className="hc2-days" role="group" aria-label="Start date">
                  {days.map(d => (
                    <button key={d.iso} type="button" disabled={d.iso < minDate || closed.includes(d.iso)} title={closed.includes(d.iso) ? 'Not working this day' : undefined} aria-pressed={draft.date === d.iso} className={draft.date === d.iso ? 'is-active' : ''} onClick={() => pickDate(d.iso)}>
                      <span>{d.week}</span><b>{d.day}</b><small>{closed.includes(d.iso) ? 'Closed' : d.month}</small>
                    </button>
                  ))}
                  <button type="button" className={laterDate ? 'is-active' : ''} aria-haspopup="dialog" aria-label={laterDate ? `${dateLong(laterDate)} chosen. Choose another date` : 'More dates'} onClick={() => setMoreDates(true)}>
                    {laterDate ? <><span>{weekdayOf(laterDate)}</span><b>{laterDate.slice(8)}</b><small>{monthOf(laterDate)} · Change</small></> : <><CalendarDays className="hc2-days-more" /><small>More dates</small></>}
                  </button>
                </div>
                {moreDates && <HcCalendar value={draft.date} min={minDate} max={lastDate} closed={closed} onClose={() => setMoreDates(false)} onPick={d => { setMoreDates(false); pickDate(d); }} />}

                <div className="hc2-field-label">Available time slots</div>
                {groups.length ? (
                  <Tabs defaultValue={groups.find(g => g.slots.includes(draft.time))?.label || groups[0].label} key={draft.date} className="hc2-slot-tabs">
                    <TabsList aria-label="Part of day">
                      {groups.map(g => <TabsTrigger key={g.label} value={g.label}>{g.label} <span className="hc2-count">{g.slots.length}</span></TabsTrigger>)}
                    </TabsList>
                    {groups.map(g => (
                      <TabsContent key={g.label} value={g.label}>
                        <div className="hc2-slot-grid">{g.slots.map(t => <button key={t} type="button" aria-pressed={draft.time === t} className={draft.time === t ? 'is-active' : ''} onClick={() => setDraft(cur => ({ ...cur, time: t }))}>{time12(t)}</button>)}</div>
                      </TabsContent>
                    ))}
                  </Tabs>
                ) : <p className="hc2-warn">{hiddenCount ? `${service.agency.name} has no one free on this date${draft.sessions > 1 ? ` for all ${draft.sessions} ${unit}s` : ''}. Choose another date${draft.sessions > 1 ? ` or fewer ${unit}s` : ''}.` : 'No times left on this date. Choose another date.'}</p>}
                {draft.date === isoAdd(0) && service.kind === 'VISIT' && <p className="hc2-muted">{allSlots.length ? `Book at least 2 hours ahead. Earliest today: ${time12(allSlots[0])}.` : 'Visits need at least 2 hours’ notice, so today is full.'}</p>}
                {groups.length > 0 && hiddenCount > 0 && <p className="hc2-muted">{hiddenCount} time{hiddenCount === 1 ? '' : 's'} hidden: no professional free{draft.sessions > 1 ? ` for every ${unit}` : ''}.</p>}
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="referral">
              <AccordionTrigger>{head('D', 'Doctor referral', draft.referralDoc ? draft.referralDoc.file_name : 'Optional — prescription or doctor’s note', !!draft.referralDoc)}</AccordionTrigger>
              <AccordionContent>
                <div className="hc2-referral">
                  {draft.referralDoc ? (
                    <div className="hc2-file-done">
                      <FileText /><span>{draft.referralDoc.file_name}</span>
                      <button type="button" onClick={() => setDraft(cur => ({ ...cur, referralDoc: null }))} aria-label="Remove referral"><Trash2 /></button>
                    </div>
                  ) : (
                    <label className="hc2-upload">
                      <Upload />
                      <span>{uploading ? 'Uploading…' : 'Upload prescription or doctor’s note'}</span>
                      <small>PDF, JPG, PNG up to 10 MB</small>
                      <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={uploading} onChange={e => void upload(e.target.files?.[0])} />
                    </label>
                  )}
                  {uploadError && <p className="hc2-warn">{uploadError}</p>}
                </div>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="more">
              <AccordionTrigger>{head('E', 'Additional details', moreText || 'Mobility, preferred professional and notes', false)}</AccordionTrigger>
              <AccordionContent>
                <fieldset className="hc2-mobility">
                  <legend>Mobility</legend>
                  <div>
                    {MOBILITY.map(m => (
                      <button key={m.value} type="button" aria-pressed={draft.mobility === m.value} className={draft.mobility === m.value ? 'is-active' : ''} onClick={() => setDraft(cur => ({ ...cur, mobility: m.value }))}>
                        <span className="hc2-radio" aria-hidden="true" />
                        <m.icon />
                        <span><b>{m.label}</b><small>{m.hint}</small></span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="hc2-gender">
                  <legend>Preferred professional</legend>
                  {([['ANY', 'No preference'], ['FEMALE', 'Female'], ['MALE', 'Male']] as const).filter(([v]) => v === 'ANY' || (genders as readonly string[]).includes(v)).map(([v, label]) => (
                    <label key={v}><input type="radio" name="hc2-gender" checked={draft.gender === v} onChange={() => setDraft(cur => ({ ...cur, gender: v }))} />{label}</label>
                  ))}
                </fieldset>
                <label className="hc2-field">Notes for the professional (optional)
                  <textarea maxLength={200} rows={2} value={draft.notes} onChange={e => setDraft(cur => ({ ...cur, notes: e.target.value }))} placeholder="E.g. ring the bell twice, pet at home" />
                </label>
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          <button type="button" className="hc2-text-link hc2-back" onClick={onBack}><ArrowLeft />Back to agencies</button>
        </div>

        <aside className="hc2-card hc2-summary hc2-summary--details" aria-label="Booking summary">
          <h2>Booking summary</h2>
          <div className="hc2-sum-block">
            <div className="hc2-sum-title"><small>Service</small><button type="button" className="hc2-text-link" onClick={onChangePackage}>Change</button></div>
            <div className="hc2-sum-pkg">
              <span className="hc2-package-icon"><PackageIcon kind={pkg.kind} category={pkg.category} /></span>
              <div><b>{service.name}</b><span>{pkg.duration}</span></div>
              <div className="hc2-sum-price"><b>{money(service.price)}</b><small>{perLabel(pkg.minutes, pkg.shiftHours, pkg.kind)}</small></div>
            </div>
          </div>
          <div className="hc2-sum-block">
            <div className="hc2-sum-title"><small>Agency</small><button type="button" className="hc2-text-link" onClick={onChangeAgency}>Change</button></div>
            <div className="hc2-sum-agency">
              <AgencyLogo service={service} size="sm" />
              <div><b>{service.agency.name}</b><small>{providerLabel(service)}</small></div>
            </div>
          </div>
          <div className="hc2-sum-block">
            <small>Date &amp; time</small>
            <p className="hc2-sum-line"><CalendarDays />{dateLong(draft.date)}</p>
            {draft.time && <p className="hc2-sum-line"><Clock />{time12(draft.time)} – {endLabel}</p>}
            <p className="hc2-sum-line"><User />{draft.sessions} {unit}{draft.sessions === 1 ? '' : 's'}</p>
          </div>
          <div className="hc2-sum-total"><span>Total</span><b>{money(total)}</b></div>
          <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block" onClick={submit}>Continue to review <ArrowRight /></button>
        </aside>
      </div>

      <StickyBar total={total} sub={`${draft.sessions} ${unit}${draft.sessions === 1 ? '' : 's'}`} context={service.agency.name} label="Continue" onClick={submit} mobileOnly />

      <Sheet open={addressSheet} onOpenChange={setAddressSheet}>
        <SheetContent
          title="Care address"
          description="Where the professional will come."
          footer={<button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block hc2-btn--lg" onClick={saveAddress}>Save address</button>}
        >
          <div className="hc2-address-fields">
            {addressError && <p className="hc2-warn" role="alert">{addressError}</p>}
            {pinProblem && <p className="hc2-warn" role="alert">{pinProblem}</p>}
            {savedAddresses.length > 0 && (
              <label className="hc2-field">Saved addresses
                <select value="" onChange={e => { const a = savedAddresses.find(x => String(x.addressId) === e.target.value); if (a) applyAddress(a); }}>
                  <option value="">Choose a saved address</option>
                  {savedAddresses.map(a => <option key={a.addressId} value={a.addressId}>{a.label || 'Home'} — {a.addressLine1}, {a.pincode}</option>)}
                </select>
              </label>
            )}
            <div className="hc2-address-grid">
              <label className="hc2-field is-wide">House / flat and street<input value={draft.address.line} maxLength={180} onChange={e => setDraft(cur => ({ ...cur, address: { ...cur.address, line: e.target.value } }))} placeholder="Flat 101, Sai Residency" /></label>
              <label className="hc2-field">Area<input value={draft.address.area} maxLength={120} onChange={e => setDraft(cur => ({ ...cur, address: { ...cur.address, area: e.target.value } }))} placeholder="Kondapur" /></label>
              <label className="hc2-field">City<input value={draft.address.city} maxLength={60} onChange={e => setDraft(cur => ({ ...cur, address: { ...cur.address, city: e.target.value } }))} placeholder="Hyderabad" /></label>
              <label className="hc2-field">PIN code<input inputMode="numeric" maxLength={6} value={draft.address.pincode} onChange={e => setDraft(cur => ({ ...cur, address: { ...cur.address, pincode: e.target.value.replace(/\D/g, '') } }))} placeholder="500084" /></label>
              <label className="hc2-field">Landmark (optional)<input value={draft.address.landmark} maxLength={120} onChange={e => setDraft(cur => ({ ...cur, address: { ...cur.address, landmark: e.target.value } }))} placeholder="Near the park" /></label>
            </div>
            <HomePinField
              value={draft.homePin}
              onChange={pin => setDraft(cur => ({ ...cur, homePin: pin }))}
              who="care professional"
              currentAddress={draft.address}
              onAddressResolved={r => {
                setDraft(cur => ({
                  ...cur,
                  address: {
                    ...cur.address,
                    line: r.line || cur.address.line,
                    area: r.area || cur.address.area,
                    city: r.city || cur.address.city,
                    pincode: r.pincode || cur.address.pincode,
                    landmark: r.landmark || cur.address.landmark,
                  },
                  ...(r.pin !== undefined ? { homePin: r.pin } : {}),
                }));
              }}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

// ── review & pay ───────────────────────────────────────────────────────────

export function ReviewPage({ tab, pkg, service, draft, family, total, referralId, onEdit, onBack, onBooked }: {
  tab: Tab; pkg: HcPackage; service: HcService; draft: Draft;
  family: PatientFamilyMember[];
  total: number; referralId?: string; onEdit: (target: 'schedule' | 'agency' | 'service') => void; onBack: () => void;
  onBooked: (order: HcOrder) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Wallet pays first, Razorpay the rest (same rule as the server).
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  // Vizito platform fee on top of the price; ₹0 once after an in-time cancel of home care (free rebook).
  const feeQuote = usePlatformFeeQuote('HOME_CARE');
  const platformFee = feeQuote?.fee ?? null;
  const payTotal = platformFee == null ? null : total + platformFee;
  const split = walletSplit(payTotal, walletBal, useWallet);
  const onlineDue = split.online ?? payTotal ?? total;
  const unit = service.kind === 'VISIT' ? 'visit' : 'shift';
  const member = draft.who ? family.find(f => String(f.memberUserId) === draft.who) : null;
  const person = member?.name || (draft.who ? 'Family member' : SELF_NAME);
  const personSub = member?.relationship || (draft.who ? 'Family member' : 'Self');
  const end = draft.time ? endTime(draft.time, service.kind === 'SHIFT' ? (service.shift_hours || 12) * 60 : (service.duration_minutes || 60)) : null;
  const addressText = [draft.address.line, draft.address.area, draft.address.city, draft.address.pincode].map(s => (s || '').trim()).filter((s, i, a) => s && a.findIndex(x => x.toLowerCase() === s.toLowerCase()) === i).join(', ');

  const book = async () => {
    if (busy || payTotal == null) return;
    setBusy(true); setError('');
    let payment: PaidOnline | undefined;
    // Re-check staffing just before money moves (someone may have booked the last free professional).
    try {
      const gone = await hcUnstaffedTimesApi(service.id, { pincode: draft.address.pincode, date: draft.date, times: [draft.time], sessions: draft.sessions });
      if (gone[draft.time]) { setError(`${service.agency.name} has no one free at this time any more (${gone[draft.time]}). Go back and choose another time. Nothing was charged.`); setBusy(false); return; }
    } catch { /* the booking itself checks again */ }
    if (onlineDue > 0) try {
      payment = await payOnline({ amount: onlineDue, purpose: 'home_care', description: `${pkg.name} · ${draft.sessions} ${unit}${draft.sessions === 1 ? '' : 's'}` });
    } catch (e) {
      setError(e instanceof PaymentCancelled ? e.message : 'Payment failed. Please try again.');
      setBusy(false); return;
    }
    try {
      const order = await hcBookApi({
        service_id: service.id,
        sessions: draft.sessions,
        start_date: draft.date,
        start_time: draft.time,
        weekdays: [],
        address: {
          line: draft.address.line.trim(), area: draft.address.area.trim() || undefined, landmark: draft.address.landmark.trim() || undefined,
          city: draft.address.city.trim(), pincode: draft.address.pincode, pin: draft.homePin || undefined,
        },
        care_needs: [draft.reason, draft.condition.trim(), draft.mobility ? `Mobility: ${draft.mobility}` : '', draft.notes.trim()].filter(Boolean).join('. ').slice(0, 500),
        preferred_gender: draft.gender,
        family_member_id: draft.who || undefined,
        payment_mode: payment ? 'UPI' : 'WALLET',
        payment,
        use_wallet: split.wallet > 0 || undefined,
        referral_id: referralId,
        referral_document_id: draft.referralDoc?.id,
      });
      onBooked(order);
    } catch (e) {
      const msg = labError(e, 'Unable to book home care. Please try again.');
      setError(`${msg}${payment && !/refunded/i.test(msg) ? ' Your payment is being refunded (3–5 working days).' : !payment && split.wallet > 0 ? ' Nothing was taken from your wallet.' : ''}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="hc2">
      <Crumbs items={[
        { label: CATEGORY_COPY[tab].short, to: `/home-care?tab=${tab}` },
        { label: 'Choose agency', to: `/home-care?tab=${tab}&step=agency&package=${encodeURIComponent(pkg.key)}` },
        { label: 'Review & pay' },
      ]} />
      <StepBar current={4} />
      <h1 className="hc2-page-title">Review your booking</h1>
      <p className="hc2-page-sub">Verify your chosen agency, service, and visit details before paying.</p>

      <div className="hc2-review-layout">
        <div className="hc2-review-main">
          <section className="hc2-card hc2-review-provider" aria-label="Selected home care provider">
            <AgencyLogo service={service} size="md" />
            <div className="hc2-review-provider-copy">
              <small>Your care provider</small>
              <h2>{service.agency.name}</h2>
              <p>
                {providerLabel(service)}
                {service.agency.rating != null && service.agency.ratings > 0 ? ` · ★ ${Number(service.agency.rating).toFixed(1)} (${service.agency.ratings})` : ''}
                {(service.team?.qualifications || []).length > 0 ? ` · ${(service.team!.qualifications).slice(0, 2).join(', ')}` : ''}
              </p>
            </div>
            <button type="button" className="hc2-btn hc2-btn--ghost hc2-btn--sm" onClick={() => onEdit('agency')}>Change agency</button>
          </section>

          <section className="hc2-card hc2-rlist" aria-label="Booking summary">
            {([
              { key: 'Patient', icon: User, edit: 'schedule', body: <><b>{person}</b><small>{personSub}</small></> },
              { key: 'Service', icon: Home, edit: 'service', body: <><b>{service.name}</b><small>{[CATEGORY_COPY[tab].short, pkg.duration].filter(Boolean).join(' · ')}</small></> },
              { key: 'Agency', icon: BadgeCheck, edit: 'agency', body: <><b>{service.agency.name}</b><small>{[providerLabel(service), service.agency.hours].filter(Boolean).join(' · ')}</small></> },
              { key: 'Schedule', icon: CalendarDays, edit: 'schedule', body: <><b>{dateLong(draft.date)}</b><small>{time12(draft.time)}{end ? ` – ${time12(end.time)}${end.nextDay ? ' (next day)' : ''}` : ''} · {draft.sessions > 1 ? `1 ${unit} a day for ${draft.sessions} days` : `1 ${unit}`}</small>{draft.sessions > 1 && <small className="hc2-course-dates">{Array.from({ length: draft.sessions }, (_, i) => dateTiny(isoFrom(draft.date, i))).join(' · ')}</small>}</> },
              { key: 'Care address', icon: MapPin, edit: 'schedule', body: <><b>{addressText}</b>{draft.address.landmark && <small>{draft.address.landmark}</small>}</> },
              { key: 'Reason for care', icon: FileText, edit: 'schedule', body: <p className="hc2-review-needs">{[draft.reason, draft.condition.trim().replace(/[.\s]+$/, ''), draft.mobility].filter(Boolean).join('. ')}.{draft.referralDoc ? ` Referral attached: ${draft.referralDoc.file_name}.` : ''}</p> },
            ] as const).map(row => (
              <div className="hc2-review-card hc2-rrow" key={row.key}>
                <span className="hc2-rrow-icon"><row.icon /></span>
                <span className="hc2-rrow-label">{row.key}</span>
                <div className="hc2-rrow-body">{row.body}</div>
                <button type="button" className="hc2-text-link" onClick={() => onEdit(row.edit)} aria-label={`Edit ${row.key.toLowerCase()}`}>Edit</button>
              </div>
            ))}
          </section>
        </div>

        <aside className="hc2-review-side">
          <section className="hc2-card hc2-price-card" aria-label="Price details">
            <h2>Price details</h2>
            <div className="hc2-price-line"><span>{pkg.name}{pkg.duration ? ` (${pkg.duration})` : ''}<small>{money(service.price)} × {draft.sessions} {unit}{draft.sessions === 1 ? '' : 's'}</small></span><b>{money(total)}</b></div>
            <div className="hc2-price-line"><span>Platform fee{feeQuote?.waived ? <small style={{ color: '#047857' }}>Free rebook (waived)</small> : <small>Not refunded if you cancel</small>}</span><b>{platformFee != null ? money(platformFee) : 'Checking…'}</b></div>
            <div className="hc2-price-total"><span>Total</span><b>{payTotal != null ? money(payTotal) : 'Checking…'}</b></div>
          </section>

          <section className="hc2-card hc2-pay-card" aria-label="Payment">
            <h2>Payment</h2>
            <p className="hc2-pay-agency-note">Booking with <b>{service.agency.name}</b></p>
            <WalletPayPanel balance={walletBal} total={payTotal} on={useWallet} onChange={setUseWallet} disabled={busy} />
            {onlineDue > 0 && <div className="hc2-pay-options">
              <p className="hc2-pay-online">
                <ShieldCheck />
                <span><b>Pay online now</b><small>UPI, card or net banking. Secured by Razorpay.</small></span>
              </p>
            </div>}
            {onlineDue > 0 && <TestPaymentNote />}
            {error && <p className="hc2-pay-error" role="alert">{error}</p>}
            <button
              type="button"
              className="hc2-btn hc2-btn--primary hc2-btn--block hc2-btn--lg"
              disabled={busy || payTotal == null}
              aria-label={onlineDue > 0 ? `Confirm and pay ${money(onlineDue)} for ${service.agency.name}` : `Confirm and pay from wallet for ${service.agency.name}`}
              onClick={() => void book()}
            >
              {busy ? (onlineDue > 0 ? 'Opening payment…' : 'Booking…') : onlineDue > 0 ? `Confirm & pay ${money(onlineDue)}` : 'Confirm & pay from wallet'} {!busy && <ArrowRight />}
            </button>
            <p className="hc2-secure"><ShieldCheck />Your payment is secure and encrypted.</p>
          </section>


          <section className="hc2-card hc2-policy">
            <div className="hc2-review-head"><Info /><h2>Cancellation policy</h2></div>
            <ul>
              <li>Cancel up to 2 hours before your next visit: the price of unused visits goes back to your Vizito wallet.</li>
              <li>The platform fee is not refunded when you cancel. Your next home care booking within 7 days has no platform fee.</li>
              <li>Within 2 hours of a visit, cancelling is not possible online. Call the agency or Vizito support.</li>
              <li>If the professional has already set out, half of one visit (at most ₹300) is kept for the agency.</li>
              <li>If the agency cannot serve you, you get everything back, platform fee included.</li>
              <li><Link to="/cancellation-policy#homecare">Full cancellation policy</Link></li>
            </ul>
          </section>

          <button type="button" className="hc2-text-link" onClick={onBack}><ArrowLeft />Back to details</button>
        </aside>
      </div>
    </div>
  );
}

// ── confirmation ───────────────────────────────────────────────────────────

function ConfirmedPage({ orderId, onBookAgain }: { orderId: string; onBookAgain: (o: HcOrder) => void }) {
  const [order, setOrder] = useState<HcOrder | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const [rateNote, setRateNote] = useState('');
  const [rateBusy, setRateBusy] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');

  const load = useCallback((quiet = false) => {
    if (!quiet) setLoading(true);
    hcOrderApi(orderId).then(o => { setOrder(o); setError(''); }).catch(e => setError(labError(e, 'Could not load this booking.'))).finally(() => setLoading(false));
  }, [orderId]);

  useEffect(() => { load(); }, [load]);
  useLiveRefresh(() => load(true), { enabled: !!order && !['CANCELLED', 'COMPLETED'].includes(order.status) });

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard can be blocked in some browsers */ }
    setCopied(key);
    window.setTimeout(() => setCopied(''), 2000);
  };

  if (loading && !order) {
    return <div className="hc2"><Crumbs items={[{ label: 'My bookings', to: '/home-care?tab=mine' }, { label: 'Home care booked' }]} /><div className="hc2-card hc2-state" role="status">Loading your booking…</div></div>;
  }
  if (error && !order) {
    return <div className="hc2"><Crumbs items={[{ label: 'My bookings', to: '/home-care?tab=mine' }, { label: 'Home care booked' }]} /><div className="hc2-card hc2-error" role="alert"><p>{error}</p><button type="button" onClick={() => { setRetry(n => n + 1); load(); }}>Retry</button></div></div>;
  }
  if (!order) return null;

  const cancelled = order.status === 'CANCELLED';
  // The next visit still to happen (multi-visit/shift bookings): its code is the one to share at the door.
  const visit = order.visits?.find(v => !['COMPLETED', 'CANCELLED', 'FAILED', 'NO_SHOW'].includes(v.status)) || order.visits?.[0];
  const proVisit = (visit?.professional ? visit : order.visits.find(v => v.professional)) || visit;
  const pro = proVisit?.professional || null;
  const byWallet = order.payment_mode === 'WALLET';
  const paidOnline = order.payment_mode === 'UPI' || order.payment_mode === 'ONLINE' || byWallet;
  const paid = order.payment_status === 'PAID';
  const paidAmount = order.payments.reduce((n, p) => n + Number(p.amount || 0), 0) || order.total_amount;
  // Wallet part of a split payment (wallet first, Razorpay the rest).
  const walletPart = order.payments.filter(p => p.status === 'PAID').reduce((n, p) => n + Number(p.wallet_amount || 0), 0);
  const split = !byWallet && walletPart > 0;
  const paidHow = byWallet ? 'Paid from Vizito wallet' : split ? `Vizito wallet ${money(walletPart)} + online ${money(paidAmount - walletPart)} ·` : 'Paid online';
  const refund = order.refund;
  const refunded = order.payment_status === 'REFUNDED' || refund?.status === 'REFUNDED';
  const badgeText = cancelled
    ? refunded ? `Refunded ${money(refund?.amount || paidAmount)}` : paidOnline && paid ? 'Refund pending' : 'No payment taken'
    : paidOnline
      ? `${paid ? (PAYMENTS_SIMULATED && !byWallet && !split ? 'Paid online · test mode' : paidHow) : 'Online payment pending'}${paid ? ` ${money(paidAmount)}` : ''}`
      : `Cash at visit (older booking) · ${money(order.total_amount)}`;
  const nextActionable = order.visits.some(v => !['COMPLETED', 'CANCELLED', 'FAILED', 'NO_SHOW'].includes(v.status));
  const pausedNow = !!order.pause?.resume_on && order.pause.resume_on > isoAdd(0) && (!order.pause.from || order.pause.from <= isoAdd(0));
  const liveVisit = order.visits.find(v => ['ON_THE_WAY', 'ARRIVED', 'IN_PROGRESS'].includes(v.status));
  const allDone = !cancelled && order.visits.length > 0 && !nextActionable;
  const anyDone = order.visits.some(v => v.status === 'COMPLETED');
  const liveWho = liveVisit?.professional?.name || 'Your professional';
  const finished = order.status === 'COMPLETED' || allDone;
  const heroTitle = cancelled ? 'Home care cancelled'
    : finished ? (anyDone ? 'Care completed' : 'Visits not done')
    : liveVisit?.status === 'ON_THE_WAY' ? `${liveWho} is on the way`
    : liveVisit?.status === 'ARRIVED' ? `${liveWho} has arrived`
    : liveVisit?.status === 'IN_PROGRESS' ? 'Visit in progress'
    : pausedNow ? 'Care paused'
    : 'Home care booked';
  const heroText = cancelled ? (refund?.status === 'REFUNDED' ? 'Your booking was cancelled and the refund is recorded.' : 'Your booking was cancelled.')
    : finished ? (anyDone ? 'All visits are finished. You can rate the care and download the invoice.' : 'None of the visits took place. Check Progress for what happens next.')
    : liveVisit?.status === 'ON_THE_WAY' ? 'Keep your visit code ready to share at the door.'
    : liveVisit?.status === 'ARRIVED' ? 'Share your visit code with them to start the visit.'
    : liveVisit?.status === 'IN_PROGRESS' ? 'Care is under way. Each visit is listed in Progress.'
    : pro ? `${pro.name} is assigned. Your home care is confirmed.`
    : 'Your booking is in. The agency will assign a professional before the visit.';
  const rateVisit = order.visits.find(v => v.status === 'COMPLETED' && !v.patient_rating);
  const submitRating = () => {
    if (!rateVisit || rateBusy) return;
    setRateBusy(true);
    hcRateApi(rateVisit.id, stars, rateNote.trim())
      .then(o => { setOrder(o); setNotice('Thank you. Your rating is saved.'); setStars(0); setRateNote(''); })
      .catch(e => setNotice(labError(e, 'Could not save the rating. Please try again.')))
      .finally(() => setRateBusy(false));
  };
  const shareBooking = async () => {
    const text = `${order.service_name} from ${order.agency_name || 'agency'} · Booking ${order.order_number}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Home care booking', text, url: window.location.href });
      else { await navigator.clipboard.writeText(`${text}\n${window.location.href}`); setNotice('Booking link copied. Paste it to share.'); }
    } catch { /* share sheet closed */ }
  };
  const payRef =(p?: HcPayment) => { const r = p?.receipt_number || p?.transaction_number || p?.payment_reference || ''; return /^wallet:/i.test(r) ? 'Vizito wallet payment' : r; };

  return (
    <div className="hc2">
      <Crumbs items={[{ label: 'My bookings', to: '/home-care?tab=mine' }, { label: cancelled ? 'Home care cancelled' : 'Home care booked' }]} />

      {!cancelled && <StepBar current={5} />}
      <section className={`hc2-confirm-hero ${cancelled ? 'is-cancelled' : ''}`}>
        <div className="hc2-confirm-copy">
          <span className="hc2-confirm-check">{cancelled ? <X /> : <Check />}</span>
          <div>
            <h1>{heroTitle}</h1>
            <p>{heroText}</p>
            <div className="hc2-booking-id">
              <span>Booking ID: <b>{order.order_number}</b></span>
              <button type="button" aria-label="Copy booking ID" onClick={() => void copy(order.order_number, 'order')}>{copied === 'order' ? <Check /> : <Copy />}</button>
              <span className={`hc2-paidbadge ${paid || refunded ? 'is-paid' : ''}`}>{badgeText}</span>
            </div>
          </div>
        </div>
        <img src="/images/healthcare/banners/homecare-hero.webp" alt="" />
      </section>

      {notice && <div className="hc2-cancel-notice" role="status"><CheckCircle2 /><p>{notice}</p></div>}
      {!cancelled && pausedNow && order.pause && <div className="hc2-cancel-notice is-paused" role="status"><AlertCircle /><p><b>Care is paused</b> from {order.pause.from} · restarts {order.pause.resume_on}{order.pause.reason ? ` · ${order.pause.reason}` : ''}. No visits happen while paused.</p></div>}
      {cancelled && refund && !notice && (
        <div className="hc2-cancel-notice" role="status"><RotateCcw /><p>
          {refund.status === 'REFUNDED' ? refundText(money(refund.amount)) : refund.status === 'NEEDS_SUPPORT' ? `Your ${money(refund.amount)} refund is being processed by our support team.` : 'No payment was taken, so there is nothing to refund.'}
        </p></div>
      )}

      <div className="hc2-confirm-grid">
        <div className="hc2-confirm-main">
          <Tabs defaultValue="overview" className="hc2-confirm-tabs">
          <TabsList aria-label="Booking information">
            <TabsTrigger value="overview"><UserCheck />Overview</TabsTrigger>
            <TabsTrigger value="progress"><Clock />Progress</TabsTrigger>
            <TabsTrigger value="details"><FileText />Details &amp; payment</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
          <div className="hc2-confirm-cards">
            {rateVisit && (
              <section className="hc2-card hc2-rate-card" aria-label="Rate your care">
                <div className="hc2-review-head"><Star /><h2>How was your visit?</h2></div>
                <p>Rate visit {rateVisit.seq}{rateVisit.professional ? ` with ${rateVisit.professional.name}` : ''}. Your rating helps the agency improve.</p>
                <div className="hc2-rate-row">
                  {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-label={`${n} star${n === 1 ? '' : 's'}`} aria-pressed={n <= stars} className={n <= stars ? 'is-on' : ''} onClick={() => setStars(n)}><Star /></button>)}
                </div>
                {stars > 0 && (
                  <div className="hc2-rate-row">
                    <input aria-label="Feedback" value={rateNote} maxLength={300} onChange={e => setRateNote(e.target.value)} placeholder="Anything to share? (optional)" />
                    <button type="button" className="hc2-rate-submit" disabled={rateBusy} onClick={submitRating}>{rateBusy ? 'Saving…' : 'Submit rating'}</button>
                  </div>
                )}
              </section>
            )}
            <section className="hc2-card hc2-code-card">
              <span className="hc2-code-icon"><BadgeCheck /></span>
              <div>
                <small>Visit code</small>
                {finished || cancelled ? <p>{cancelled ? 'No visit code is needed for a cancelled booking.' : 'All visits are finished, so no code is needed.'}</p> : visit?.visit_code ? <>
                  <b className="hc2-code">{visit.visit_code}</b>
                  <p>Share this code only when the professional arrives at your home.</p>
                </> : <p>The visit code appears here once the visit is scheduled.</p>}
              </div>
            </section>

            <section className="hc2-card hc2-pro-card">
              <div className="hc2-review-head"><UserCheck /><h2>Assigned professional</h2></div>
              {pro ? (
                <div className="hc2-pro">
                  <span className="hc2-logo hc2-logo--md" aria-hidden><span>{initialsOf(pro.name)}</span></span>
                  <div>
                    <b>{pro.name}</b>
                    <span>{professionalRole(pro.role_label)}</span>
                    {(pro.qualification || pro.experience_years != null) && <small>{[pro.qualification, personYears(pro.experience_years)].filter(Boolean).join(' · ')}</small>}
                    <p>{pro.name} will contact you before the visit. You can also reach out to the agency if needed.</p>
                  </div>
                </div>
              ) : (
                <div className="hc2-unassigned">
                  <span className="hc2-logo hc2-logo--md" aria-hidden><UserCheck /></span>
                  <div><b>Being assigned</b><p>The agency assigns a qualified professional. Their name, qualification and experience will appear here before the visit.</p></div>
                </div>
              )}
            </section>

            <section className="hc2-card hc2-agency-mini">
              <div className="hc2-review-head"><BadgeCheck /><h2>Agency</h2></div>
              <div className="hc2-agency-mini-row">
                <span className="hc2-logo hc2-logo--md"><span>{initialsOf(order.agency_name || 'Agency')}</span></span>
                <div><b>{order.agency_name || 'Agency'}</b><small>{order.service_name} · {order.sessions} {order.kind === 'VISIT' ? 'visit' : 'shift'}{order.sessions === 1 ? '' : 's'}</small></div>
                {order.agency_phone && <a className="hc2-text-link" href={`tel:${order.agency_phone}`}><Phone />Call</a>}
              </div>
              {order.branch_name && (
                <div className="hc2-agency-mini-row">
                  <span className="hc2-logo hc2-logo--md" aria-hidden><Building2 /></span>
                  <div><b>{order.branch_name}</b><small>Branch serving you{order.branch_phone ? ` · ${order.branch_phone}` : ''}</small></div>
                  {order.branch_phone && <a className="hc2-text-link" href={`tel:${order.branch_phone}`} aria-label={`Call ${order.branch_name}`}><Phone />Call</a>}
                </div>
              )}
            </section>
          </div>
          </TabsContent>
          <TabsContent value="progress">

          <section className="hc2-card hc2-timeline" aria-label="Booking progress">
            {order.timeline?.map((step, i) => (
              <div key={step.code} className={`hc2-timeline-step is-${step.state}`}>
                <span>{step.state === 'completed' ? <Check /> : i + 1}</span>
                <b>{step.label}</b>
                <small>{step.occurred_at ? new Date(step.occurred_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : step.state === 'current' ? 'Next' : 'Pending'}</small>
              </div>
            ))}
          </section>
          </TabsContent>
          <TabsContent value="details">

          <section className="hc2-card hc2-details" aria-label="Booking details">
            <div className="hc2-card-head"><h2>Booking details</h2></div>
            <div className="hc2-details-grid">
              <div>
                <small>Service</small>
                <div className="hc2-detail-service"><span className="hc2-package-icon"><PackageIcon kind={order.kind} category={order.category} /></span><div><b>{order.service_name}</b><p>{[order.duration_minutes ? durationText(order.duration_minutes, null) : durationText(null, order.shift_hours), order.category_label].filter(Boolean).join(' · ')}</p></div></div>
                <small>Date &amp; time</small>
                {order.visits.map(v => <p className="hc2-detail-line" key={v.id}><CalendarDays />{dateLong(v.date)} · {time12(v.start_time)}{v.end_time ? ` – ${time12(v.end_time)}` : ''}{v.ends_next_day ? ' (next day)' : ''}</p>)}
                <small>Care address</small>
                <p className="hc2-detail-line"><MapPin />{fullAddress(order)}{order.pincode ? ` – ${order.pincode}` : ''}</p>
              </div>
              <div>
                <small>Patient</small>
                <p className="hc2-detail-line"><User />{order.patient_name || 'You'}</p>
                <small>{order.kind === 'VISIT' ? 'Visits' : 'Shifts'}</small>
                <p className="hc2-detail-line"><User />{order.sessions} {order.kind === 'VISIT' ? 'visit' : 'shift'}{order.sessions === 1 ? '' : 's'}</p>
                <small>Agency</small>
                <p className="hc2-detail-line"><BadgeCheck />{order.agency_name || 'Agency'}</p>
                {order.branch_name && <><small>Branch</small><p className="hc2-detail-line"><Building2 />{order.branch_name}{order.branch_phone && <> · <a href={`tel:${order.branch_phone}`}>{order.branch_phone}</a></>}</p></>}
                <small>Payment</small>
                <div className="hc2-payment-block">
                  {paidOnline ? (
                    paid ? <><b>{paidHow} {money(paidAmount)}</b><span>{order.payments[0]?.paid_at ? `Paid on ${new Date(order.payments[0].paid_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</span><small>{payRef(order.payments[0])}</small></> :
                      <><b>Online payment pending</b><small>The agency will share a payment link if needed.</small></>
                  ) : (
                    <><b>Cash at visit · {money(order.total_amount)}</b><span>Booked before online-only payment. Pay the agency at the visit.</span></>
                  )}
                  {order.payments.length > 0 && <details><summary>View payment details</summary>{order.payments.map(p => <p key={`${p.receipt_number}-${p.amount}`}>{p.status} · {money(p.amount)} · {p.method || 'Online'}{p.receipt_number ? ` · ${p.receipt_number}` : ''}</p>)}</details>}
                </div>
              </div>
            </div>
          </section>
            <section className="hc2-card hc2-helpful">
              <div className="hc2-review-head"><Info /><h2>Helpful information</h2></div>
              <ul>
                <li>Share the visit code only when the professional arrives.</li>
                <li>Keep prescriptions and medicines ready before the visit.</li>
                <li>No live location is shared. Track professional shows the visit status updated by the agency.</li>
              </ul>
            </section>
            </TabsContent>
          </Tabs>
        </div>

        <aside className="hc2-confirm-side">
          <section className="hc2-card hc2-actions-card" aria-label="Actions">
            <div className="hc2-card-head"><h2>Actions</h2></div>
            {!cancelled && nextActionable && (
              <button type="button" className="hc2-action is-primary" onClick={() => setTrackOpen(true)}><MapPin /><span><b>Track professional</b><small>See the visit status — no live map</small></span><ChevronRight /></button>
            )}
            {!cancelled && nextActionable && order.can_reschedule !== false && (
              <button type="button" className="hc2-action" onClick={() => setRescheduleOpen(true)}><CalendarDays /><span><b>Reschedule visit</b><small>{order.reschedule_unavailable_reason || 'Pick a new date and time'}</small></span><ChevronRight /></button>
            )}
            {!cancelled && order.can_cancel !== false && (
              <button type="button" className="hc2-action is-danger" onClick={() => setCancelOpen(true)}><X /><span><b>Cancel booking</b><small>Refund follows the cancellation policy</small></span><ChevronRight /></button>
            )}
            {cancelled && (
              <button type="button" className="hc2-action is-primary" onClick={() => onBookAgain(order)}><RotateCcw /><span><b>Book again</b><small>Same agency and service</small></span><ChevronRight /></button>
            )}
            {!cancelled && nextActionable && (
              <button type="button" className="hc2-action" onClick={() => addOrderToCalendar(order)}><CalendarCheck /><span><b>Add to calendar</b><small>Save the visit to your calendar</small></span><ChevronRight /></button>
            )}
            {order.agency_phone && (
              <a className="hc2-action" href={`tel:${order.agency_phone}`}><Phone /><span><b>Contact agency</b><small>{order.agency_phone}</small></span><ChevronRight /></a>
            )}
            {paid && <button type="button" className="hc2-action" onClick={() => setInvoiceOpen(true)}><Receipt /><span><b>Invoice</b><small>View, download PDF or print</small></span><ChevronRight /></button>}
            <button type="button" className="hc2-action" onClick={() => void shareBooking()}><Share2 /><span><b>Share booking</b><small>Send the details to family</small></span><ChevronRight /></button>
            <Link className="hc2-action" to={`/home-care?tab=mine&open=${encodeURIComponent(order.id)}`}><FileText /><span><b>Booking details</b><small>Visit log, invoice and more</small></span><ChevronRight /></Link>
            {order.can_cancel === false && !cancelled && <p className="hc2-actions-note">{order.cancel_unavailable_reason || 'This booking can no longer be cancelled here. Contact support for help.'}</p>}
          </section>

        </aside>
      </div>

      {cancelOpen && <CancelDialog order={order} onClose={() => setCancelOpen(false)} onDone={(message, updated) => { setCancelOpen(false); setNotice(message); if (updated) setOrder(updated); else load(true); }} />}
      {invoiceOpen && <HomeCareInvoiceModal isOpen onClose={() => setInvoiceOpen(false)} orderId={order.id} />}
      {trackOpen && <TrackDialog order={order} onClose={() => setTrackOpen(false)} />}
      {rescheduleOpen && <RescheduleDialog order={order} onClose={() => setRescheduleOpen(false)} onDone={message => { setRescheduleOpen(false); setNotice(message); load(true); }} />}
    </div>
  );
}

function CancelDialog({ order, onClose, onDone }: { order: HcOrder; onClose: () => void; onDone: (message: string, updated?: HcOrder) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const onWay = order.visits.some(v => v.status === 'ON_THE_WAY');
  // QA J1: say how much comes back before the patient confirms (the server's figure is shown after).
  const estimate = useMemo(() => {
    const paidRows = order.payments.filter(p => p.status === 'PAID');
    if (!paidRows.length) return null;
    const total = paidRows.reduce((n, p) => n + Number(p.amount || 0), 0);
    const fee = paidRows.reduce((n, p) => n + Number(p.platform_fee || 0), 0);
    const price = paidRows.reduce((n, p) => n + Number(p.price ?? (Number(p.amount || 0) - Number(p.platform_fee || 0))), 0);
    const unit = order.visits.length ? price / order.visits.length : price;
    const unused = order.visits.filter(v => ['SCHEDULED', 'ON_THE_WAY'].includes(v.status)).length;
    const late = onWay ? Math.min(Math.round(unit / 2), 300) : 0;
    const back = Math.max(0, Math.round(unit * unused) - late);
    const used = Math.max(0, Math.round(price - unit * unused));
    return { back, fee, late, used, kept: Math.max(0, total - back) };
  }, [order, onWay]);

  const cancel = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await hcCancelApi(order.id, reason.trim());
      const feeNote = r.cancellation_fee ? ` A late cancellation fee of ${money(r.cancellation_fee)} was kept because the professional was already on the way.` : '';
      const message = (r.refund.status === 'REFUNDED'
        ? `Cancelled. ${refundText(money(r.refund.amount))}`
        : r.refund.status === 'NEEDS_SUPPORT'
          ? `Cancelled. Your ${money(r.refund.amount)} refund is being processed by our support team.`
          : 'Cancelled. No online payment was taken, so there is nothing to refund.') + feeNote;
      onDone(message);
    } catch (e) {
      setError(labError(e, 'Could not cancel this booking. Please try again.'));
    } finally { setBusy(false); }
  };

  return (
    <BookingDialog label="Cancel home care booking" onClose={onClose}>
      <div className="hc2-dialog">
        <h2>Cancel this booking?</h2>
        <p>Booking <b>{order.order_number}</b> · {order.service_name}.</p>
        <div className="hc2-dialog-policy">
          {estimate && <p className="hc2-dialog-refund"><b>You get about {money(estimate.back)} back</b> to your Vizito wallet{estimate.kept > 0 ? `; ${money(estimate.kept)} is kept (${[estimate.fee > 0 ? `${money(estimate.fee)} platform fee` : '', estimate.late > 0 ? `${money(estimate.late)} late cancellation` : '', estimate.used > 0 ? `${money(estimate.used)} for visits already done` : ''].filter(Boolean).join(', ')})` : ''}.</p>}
          {onWay ? <p><b>The professional is already on the way.</b> Half of one visit (at most ₹300) is kept and the rest of the unused visits goes back to your Vizito wallet. The platform fee is not refunded.</p> : <p>The price of every unused visit goes back to your Vizito wallet. The platform fee is not refunded.</p>}
        </div>
        <label className="hc2-field">Reason (optional)<textarea rows={2} maxLength={200} value={reason} onChange={e => setReason(e.target.value)} placeholder="Tell us why you are cancelling" /></label>
        {error && <p className="hc2-pay-error" role="alert">{error}</p>}
        <div className="hc2-dialog-actions">
          <button type="button" className="hc2-btn hc2-btn--ghost" onClick={onClose}>Keep booking</button>
          <button type="button" className="hc2-btn hc2-btn--danger" disabled={busy} onClick={() => void cancel()}>{busy ? 'Cancelling…' : 'Cancel booking'}</button>
        </div>
      </div>
    </BookingDialog>
  );
}

function TrackDialog({ order, onClose }: { order: HcOrder; onClose: () => void }) {
  return (
    <BookingDialog label="Track professional" onClose={onClose}>
      <div className="hc2-dialog">
        <h2>Visit status</h2>
        <p>Live location is not shared. The agency updates each visit's status here.</p>
        {order.visits.map(v => (
          <article className="hc2-track" key={v.id}>
            <div className="hc2-track-head">
              <span className="hc2-track-dot" />
              <div><b>{dateLong(v.date)} · {time12(v.start_time)}</b></div>
              <span className={`hc2-status is-${v.status.toLowerCase()}`}>{VISIT_STATUS_LABEL[v.status] || v.status}</span>
            </div>
            {v.professional ? <p>{v.professional.name} · {professionalRole(v.professional.role_label)}{v.professional.qualification ? ` · ${v.professional.qualification}` : ''}</p> : <p className="hc2-muted">The agency is assigning a professional.</p>}
            <div className="hc2-track-times">
              {([['On the way', v.on_the_way_at], ['Arrived', v.arrived_at], ['Started', v.started_at], ['Done', v.completed_at]] as [string, string | null | undefined][]).map(([label, at], i, all) => { const done = all.slice(i).some(([, x]) => !!x); return <span key={label} className={done ? 'is-done' : ''}><b>{label}</b><small>{at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : done ? 'Done' : 'Pending'}</small></span>; })}
            </div>
            {v.visit_code && <p className="hc2-track-code">Visit code <b>{v.visit_code}</b></p>}
          </article>
        ))}
        <button type="button" className="hc2-btn hc2-btn--primary hc2-btn--block" onClick={onClose}>Close</button>
      </div>
    </BookingDialog>
  );
}

function RescheduleDialog({ order, onClose, onDone }: { order: HcOrder; onClose: () => void; onDone: (message: string) => void }) {
  const visit = order.visits.find(v => !['COMPLETED', 'CANCELLED', 'FAILED', 'NO_SHOW'].includes(v.status)) || order.visits[0];
  const [date, setDate] = useState(visit?.date || isoAdd(1));
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState<Record<string, string>>({});
  const curDate = visit?.date || '';
  const curTime = visit?.start_time?.slice(0, 5) || '';
  // QA J8: offer only the agency's real slots (open hours, 2 h ahead, staff free), never a free time box.
  const slots = useMemo(() => {
    if (order.kind === 'SHIFT') return Number(order.shift_hours) === 12 ? ['08:00', '20:00'] : curTime ? [curTime] : ['08:00'];
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const open = toMin(order.day_open || '07:00'), close = toMin(order.day_close || '20:00');
    const dur = Number(order.duration_minutes || 60);
    const out: string[] = [];
    for (let m = open; m + dur <= close; m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    return out;
  }, [order, curTime]);
  const usable = slots.filter(t => {
    if (date === curDate && t === curTime) return false;
    const at = new Date(`${date}T${t}:00+05:30`).getTime();
    return at >= Date.now() + 2 * 3600000 && !blocked[t];
  });
  useEffect(() => {
    setBlocked({});
    if (!order.service_id || !date) return;
    let live = true;
    hcUnstaffedTimesApi(order.service_id, { pincode: order.pincode, date, times: slots, sessions: 1 }).then(b => { if (live) setBlocked(b); }).catch(() => undefined);
    return () => { live = false; };
  }, [order.service_id, order.pincode, date, slots]);
  useEffect(() => { if (time && !usable.includes(time)) setTime(''); }, [usable, time]);

  const save = async () => {
    if (!visit || busy || !time) return;
    setBusy(true); setError('');
    try {
      await hcRescheduleApi(visit.id, date, time);
      onDone(`Visit moved to ${dateLong(date)} at ${time12(time)}.`);
    } catch (e) {
      setError(labError(e, 'Could not reschedule this visit.'));
    } finally { setBusy(false); }
  };

  return (
    <BookingDialog label="Reschedule visit" onClose={onClose}>
      <div className="hc2-dialog">
        <h2>Reschedule visit</h2>
        <p>The agency confirms the professional and time again after a change.</p>
        {curDate && <p>Now booked: <b>{dateLong(curDate)} · {time12(curTime)}</b></p>}
        <label className="hc2-field">New date<input type="date" min={isoAdd(0)} max={isoAdd(60)} value={date} onChange={e => setDate(e.target.value)} /></label>
        <div className="hc2-field" role="group" aria-label="New start time">New start time
          {usable.length ? (
            <div className="hc2-slot-grid">
              {usable.map(t => <button key={t} type="button" className={`hc2-slot ${time === t ? 'is-on' : ''}`} aria-pressed={time === t} onClick={() => setTime(t)}>{time12(t)}</button>)}
            </div>
          ) : <p className="hc2-muted">No free time on this date. Choose another date.</p>}
          {Object.keys(blocked).length > 0 && usable.length > 0 && <small className="hc2-muted">{Object.keys(blocked).length} times hidden: no professional free.</small>}
        </div>
        {error && <p className="hc2-pay-error" role="alert">{error}</p>}
        <div className="hc2-dialog-actions">
          <button type="button" className="hc2-btn hc2-btn--ghost" onClick={onClose}>Keep current</button>
          <button type="button" className="hc2-btn hc2-btn--primary" disabled={busy || !date || !time} onClick={() => void save()}>{busy ? 'Saving…' : 'Save new time'}</button>
        </div>
      </div>
    </BookingDialog>
  );
}
