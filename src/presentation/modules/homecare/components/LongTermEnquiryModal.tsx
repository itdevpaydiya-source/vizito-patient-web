import ThemedSelect from '../../../components/forms/ThemedSelect';
import BookingForChip,{useFamilyBookingSelection} from '../../family/BookingForChip';
import MemberEditor from '../../family/MemberEditor';
import BookingDialog from '../../bookings/BookingDialog';
import React, { useState, useEffect } from 'react';
import HomePinField from '../../../components/location/HomePinField';
import { Sun, Moon, Home as HomeIcon, X, Calendar, User, MapPin, Activity, ShieldCheck, HeartHandshake, AlertCircle, Clock, ChevronRight, CheckCircle2, Users } from 'lucide-react';
import { hcEnquireApi, hcLtOptionsApi, hcCatalogueApi, type HcEnquiry, type HcService } from '../../../../services/homecareHelper';
import { getMyUserId, getFamilyMembersApi, type PatientFamilyMember } from '../../../../services/familyHelper';
import { getAddressesApi } from '../../../../services/patientHelper';
import { validatePinCode } from '../../../../utils/validators/india';

interface LongTermEnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (enquiry: HcEnquiry) => void;
  preselectedAgencyId?: string;
  preselectedAgencyName?: string;
  preselectedCareType?: string;
  preselectedShiftPattern?: string;
  agencies?: { id: string; name: string; pincodes?: string[] }[];
  /** Render in the page instead of a dialog (the /home-care?tab=long-term page). */
  inline?: boolean;
  /** Lets the page take over a server error (e.g. an already-open enquiry). Return true when handled. */
  onError?: (message: string) => boolean;
}

const CARE_TYPE_OPTIONS = [
  { id: 'ELDER_CARE', label: 'Elder care & companionship', desc: 'Bathing, feeding, mobility assistance, vitals' },
  { id: 'ATTENDANT', label: 'General Duty Attendant (GDA)', desc: 'Bedside personal care & daily routine' },
  { id: 'NURSE', label: 'Skilled Nursing (12h / 24h)', desc: 'Post-op recovery, injections, catheter, RT feed' },
  { id: 'POST_SURGERY', label: 'Post-surgery rehabilitation', desc: 'Wound care, safe transfers, medication schedule' },
  { id: 'BEDRIDDEN', label: 'Bedridden patient care', desc: '2-hourly turning, pressure-sore prevention, diaper care' },
];

const SHIFT_OPTIONS = [
  { id: 'DAY_12', label: '12-Hour Day (8:00 AM – 8:00 PM)', icon: Sun, hint: 'Active daytime assistance & meals' },
  { id: 'NIGHT_12', label: '12-Hour Night (8:00 PM – 8:00 AM)', icon: Moon, hint: 'Nocturnal monitoring & fall prevention' },
  { id: 'LIVE_IN_24', label: '24-Hour Live-in Care', icon: HomeIcon, hint: 'Round-the-clock continuous residential support' },
];

const MOBILITY_OPTIONS = [
  { id: 'INDEPENDENT', label: 'Walks on own', hint: 'Fully mobile, needs minimal supervision' },
  { id: 'ASSISTED', label: 'Walks with help', hint: 'Uses cane, walker, or family support' },
  { id: 'WHEELCHAIR', label: 'Uses a wheelchair', hint: 'Requires assistance with chair transfers' },
  { id: 'BEDRIDDEN', label: 'Needs care in bed', hint: 'Requires full in-bed care & 2-hr positioning' },
];

export default function LongTermEnquiryModal({
  isOpen,
  onClose,
  onSuccess,
  preselectedAgencyId,
  preselectedAgencyName,
  preselectedCareType = 'ELDER_CARE',
  preselectedShiftPattern = 'DAY_12',
  agencies = [],
  inline = false,
  onError,
}: LongTermEnquiryModalProps) {
  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Family Members & Recipient
  const [familyMembers, setFamilyMembers] = useState<PatientFamilyMember[]>([]);
  const [familyMemberId, setFamilyMemberId] = useState<string>('');
  const [myUserId, setMyUserId] = useState<number | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  useFamilyBookingSelection(familyMembers,setFamilyMemberId);

  // Form State
  const [agenciesAll, setAgenciesList] = useState<{ id: string; name: string; mode?: string | null; rating?: number | null; ratings?: number; hours?: string; shiftPrices?: Record<number, number>; distance?: number | null }[]>(agencies);
  const [agencyId, setAgencyId] = useState<string>(preselectedAgencyId || '');
  const [careType, setCareType] = useState<string>(preselectedCareType);
  const [shiftPattern, setShiftPattern] = useState<string>(preselectedShiftPattern);
  // O6: only agencies that offer the chosen shift length can receive the enquiry.
  // Step 1 lists agencies that offer any shift care; step 2 greys out shifts the picked agency lacks.
  const agenciesList = agenciesAll.filter((a) => !a.shiftPrices || Object.keys(a.shiftPrices).length > 0);
  const priceHours = (a: { shiftPrices?: Record<number, number> }) => (a.shiftPrices?.[12] != null ? 12 : 24);
  const pickedPrices = agenciesAll.find((a) => a.id === agencyId)?.shiftPrices;
  useEffect(() => {
    if (!pickedPrices) return;
    const want = shiftPattern === 'LIVE_IN_24' ? 24 : 12;
    if (pickedPrices[want] == null) setShiftPattern(pickedPrices[12] != null ? 'DAY_12' : 'LIVE_IN_24');
  }, [agencyId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mobility, setMobility] = useState<string>('ASSISTED');
  const [durationDays, setDurationDays] = useState<number>(30);
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date(Date.now() + 2 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [conditions, setConditions] = useState<string>('');
  const [needs, setNeeds] = useState<string>('');
  const [language, setLanguage] = useState<string>('Telugu, Hindi');
  const [preferredGender, setPreferredGender] = useState<'ANY' | 'FEMALE' | 'MALE'>('FEMALE');

  // Address
  const [addressLine, setAddressLine] = useState<string>('');
  const [addressArea, setAddressArea] = useState<string>('');
  const [addressCity, setAddressCity] = useState<string>('');
  const [addressPincode, setAddressPincode] = useState<string>('');
  const [homePin, setHomePin] = useState<{ lat: number; lng: number } | null>(null);
  // Agencies are only ever the ones that serve THIS pincode — never another city's as a fallback.
  const [noneServes, setNoneServes] = useState<string | null>(null);
  const [addressLandmark, setAddressLandmark] = useState<string>('');
  const [highlightField, setHighlightField] = useState<string | null>(null);

  const getMissingEnquiryField = () => {
    if (!agencyId && !preselectedAgencyId) {
      return { step: 1, key: 'agency', label: 'Choose an agency to receive your enquiry', id: 'lt-agency-select' };
    }
    if (needs.trim().length < 20) {
      return { step: 1, key: 'needs', label: 'Describe daily care needs in at least 20 characters', id: 'enquiry-field-needs' };
    }
    if (!startDate) {
      return { step: 2, key: 'startDate', label: 'Select expected start date', id: 'enquiry-field-start-date' };
    }
    if (!addressLine.trim()) {
      return { step: 3, key: 'addressLine', label: 'Enter house / flat number and street', id: 'enquiry-field-addr-line' };
    }
    if (!addressCity.trim()) {
      return { step: 3, key: 'addressCity', label: 'Enter your city', id: 'enquiry-field-addr-city' };
    }
    const pinRes = validatePinCode(addressPincode);
    if (!pinRes.ok) {
      return { step: 3, key: 'addressPincode', label: pinRes.message || 'Enter a valid 6-digit PIN code', id: 'enquiry-field-addr-pincode' };
    }
    return null;
  };

  useEffect(() => {
    if (preselectedAgencyId) setAgencyId(preselectedAgencyId);
    if (preselectedCareType) setCareType(preselectedCareType);
    if (preselectedShiftPattern) setShiftPattern(preselectedShiftPattern);
  }, [preselectedAgencyId, preselectedCareType, preselectedShiftPattern]);

  useEffect(() => {
    if (agencies && agencies.length > 0) {
      setAgenciesList(agencies);
      return;
    }
    const pin = addressPincode;
    if (/^[1-9]\d{5}$/.test(pin)) {
      hcCatalogueApi(pin)
        .then((cat) => {
          const list = cat?.services || [];
          setNoneServes(list.length === 0 ? pin : null);
          if (list.length === 0) {
            setAgenciesList([]);
            if (!preselectedAgencyId) setAgencyId('');
            return;
          }
          const entries: [string, { id: string; name: string; mode?: string | null; rating?: number | null; ratings?: number; hours?: string }][] = list
            .filter((s: HcService) => Boolean(s.agency?.id))
            .map((s: HcService) => [
              s.agency.id,
              {
                id: s.agency.id,
                name: s.agency.name,
                mode: s.agency.mode || s.agency.homecare_mode,
                rating: s.agency.rating ?? null,
                ratings: s.agency.ratings ?? 0,
                hours: s.agency.hours,
              },
            ]);
          // O2/O6: per agency, the shift lengths it really offers, its lowest shift price and distance.
          const unique = Array.from(new Map(entries).values()).map((a) => {
            const shifts = list.filter((s: HcService) => s.agency?.id === a.id && s.kind === 'SHIFT' && s.shift_hours);
            const prices: Record<number, number> = {};
            for (const s of shifts) { const h = Number(s.shift_hours); prices[h] = Math.min(prices[h] ?? Infinity, s.price); }
            return { ...a, shiftPrices: prices, distance: list.find((s: HcService) => s.agency?.id === a.id)?.agency.distance_km ?? null };
          });
          if (unique.length > 0) {
            setAgenciesList(unique);
            setAgencyId((curr) => {
              if (preselectedAgencyId) return curr || preselectedAgencyId;
              return curr && unique.some((u) => u.id === curr) ? curr : '';
            });
          }
        })
        .catch(() => undefined);
    }
  }, [addressPincode, agencies, preselectedAgencyId]);

  useEffect(() => {
    getMyUserId().then((id) => { if (id) setMyUserId(Number(id)); return id ? getFamilyMembersApi(id) : []; })
      .then((m) => setFamilyMembers(Array.isArray(m) ? m : []))
      .catch(() => setFamilyMembers([]));

    getAddressesApi()
      .then((addrs) => {
        const def = addrs.find((a) => a.isDefault) || addrs[0];
        if (def) {
          setAddressLine((cur) => cur || def.addressLine1 || '');
          setAddressArea((cur) => cur || def.addressLine2 || '');
          setAddressCity((cur) => cur || def.city || '');
          setAddressPincode((cur) => cur || (def.pincode ? String(def.pincode) : ''));
          setAddressLandmark((cur) => cur || def.landmark || '');
          if ((def as any).pin) setHomePin((cur) => cur || (def as any).pin);
        }
      })
      .catch(() => undefined);
  }, []);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const missing = getMissingEnquiryField();
    if (missing) {
      if (missing.step !== step) {
        setStep(missing.step);
      }
      setTimeout(() => {
        const el = document.getElementById(missing.id);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          (el as HTMLElement).focus?.();
          setHighlightField(missing.key);
          setTimeout(() => setHighlightField(null), 2500);
        }
      }, 50);
      return;
    }

    const targetAgencyId = agencyId || preselectedAgencyId;
    if (!targetAgencyId) {
      setError('Please choose which home care agency should receive your request.');
      return;
    }
    if (needs.trim().length < 20) {
      setError('Please describe the patient care needs in at least 20 characters.');
      return;
    }
    const pinRes = validatePinCode(addressPincode);
    if (!pinRes.ok) {
      setError(pinRes.message);
      return;
    }
    if (!addressLine.trim() || !addressCity.trim()) {
      setError('Please provide the full street address and city.');
      return;
    }

    setLoading(true);
    try {
      const payload: any = {
        agency_id: targetAgencyId,
        care_type: careType,
        shift_pattern: shiftPattern,
        mobility,
        start_date: startDate,
        duration_days: Number(durationDays),
        conditions: conditions.trim() || undefined,
        needs: needs.trim(),
        language: language.trim() || undefined,
        preferred_gender: preferredGender,
        address: {
          line: addressLine.trim(),
          area: addressArea.trim() || undefined,
          city: addressCity.trim(),
          pincode: addressPincode.trim(),
          landmark: addressLandmark.trim() || undefined,
          ...(homePin ? { pin: homePin } : {}),
        },
      };

      if (familyMemberId) {
        payload.family_member_id = familyMemberId;
      }

      const result = await hcEnquireApi(payload);
      onSuccess(result);
      if (!inline) onClose();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      const text = Array.isArray(msg) ? msg.join(' ') : msg || 'Unable to submit enquiry. Please verify all details.';
      if (!onError?.(text)) setError(text);
    } finally {
      setLoading(false);
    }
  };

  const body = (
      <div
        className={inline ? "bg-white rounded-2xl w-full border border-slate-200 overflow-hidden flex flex-col" : "bg-white rounded-3xl max-w-2xl w-full border border-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"}
      >
        {/* Header */}
        <div className="bg-white border-b border-[var(--hc-line)] text-slate-900 p-4 sm:p-5 relative">
          {!inline && <>
          <button
            onClick={onClose}
            className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-[var(--hc-deep)] text-[13px] font-bold mb-1">
            <HeartHandshake className="w-4 h-4" />
            <span>Long-Term Care Planning (12h / 24h)</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black">Request a quote for long-term care</h2>
          <p className="text-slate-600 text-xs sm:text-sm mt-1 max-w-lg">
            No instant automated matching. A clinical coordinator will call to review needs and arrange a home assessment.
          </p>

          </>}
          <BookingForChip family={familyMembers} value={familyMemberId} onChange={setFamilyMemberId}/>{/* Stepper Indicator */}
          <ol className="mt-3 grid grid-cols-[auto_auto_auto] sm:grid-cols-3 justify-start sm:justify-stretch gap-2" aria-label="Enquiry steps">
            {['Care needs', 'Shift & schedule', 'Address'].map((label, i) => {
              const n = i + 1;
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => setStep(n)}
                    aria-current={step === n ? 'step' : undefined}
                    className={`flex w-full min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[12.5px] font-bold transition focus-visible:outline-2 focus-visible:outline-[var(--hc-orange)] ${
                      step === n ? 'border-[var(--hc-orange)] bg-white text-[var(--hc-ink)]' : step > n ? 'border-[var(--hc-line)] bg-[var(--hc-mint)] text-[var(--hc-deep)]' : 'border-[var(--hc-line)] bg-white text-slate-500'
                    }`}
                  >
                    <span className={`grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] ${step === n ? 'bg-[var(--hc-orange)] text-white' : step > n ? 'bg-[var(--hc-green)] text-white' : 'bg-slate-100 text-slate-500'}`}>{step > n ? <CheckCircle2 className="size-3.5" /> : n}</span>
                    <span className={`min-w-0 leading-tight ${step === n ? '' : 'max-sm:sr-only'}`}>{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Error message */}
        {error && (
          <div role="alert" className="mx-6 mt-4 p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-xs text-rose-800 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="break-words min-w-0">{error}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {step === 1 && (
            <div className="space-y-4">
              {/* Patient / Family Member Selection */}
              <div>
                <label className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1.5 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[var(--hc-deep)]" />
                  <span>Who is this care for?</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setFamilyMemberId('')}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                      !familyMemberId
                        ? 'bg-[var(--hc-deep)] text-white border-[var(--hc-deep)]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    Self
                  </button>
                  {familyMembers.map((m) => (
                    <button
                      key={m.memberUserId}
                      type="button"
                      onClick={() => setFamilyMemberId(String(m.memberUserId))}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                        familyMemberId === String(m.memberUserId)
                          ? 'bg-[var(--hc-deep)] text-white border-[var(--hc-deep)]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {m.name || (m as any).fullName || 'Family Member'} ({m.relationship}{m.age != null ? `, ${m.age} y` : ''})
                    </button>
                  ))}
                  {/* O1: most long-term care is for a parent: add them right here. */}
                  {myUserId && (
                    <button type="button" onClick={() => setAddingMember(true)}
                      className="px-3 py-1.5 rounded-xl border border-dashed border-[var(--hc-deep)] text-xs font-bold text-[var(--hc-deep)] bg-white">
                      + Add family member
                    </button>
                  )}
                </div>
                {addingMember && myUserId && (
                  <MemberEditor userId={myUserId} onClose={() => setAddingMember(false)} onSaved={() => {
                    setAddingMember(false);
                    getFamilyMembersApi(myUserId).then((m) => {
                      const list = Array.isArray(m) ? m : [];
                      const added = list.find((x) => !familyMembers.some((o) => o.memberUserId === x.memberUserId));
                      setFamilyMembers(list);
                      if (added) setFamilyMemberId(String(added.memberUserId));
                    }).catch(() => undefined);
                  }} />
                )}
              </div>

              {/* Agency Selection (explicit choice required — never auto-selected) */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <label htmlFor="lt-agency-select" className="block text-[13px] font-bold text-[var(--hc-ink)]">
                    Choose home care agency <span className="text-rose-600">*</span>
                  </label>
                  {addressPincode && agenciesList.length > 0 && (
                    <span className="text-[11px] font-semibold text-slate-500">Serving PIN {addressPincode}</span>
                  )}
                </div>
                {preselectedAgencyId && preselectedAgencyName ? (
                  <div className="p-3 bg-[var(--hc-mint)] border border-[var(--hc-deep)] rounded-xl text-xs font-bold text-[var(--hc-ink)] flex items-center justify-between gap-2">
                    <span>Requesting quote from: {preselectedAgencyName}</span>
                    <CheckCircle2 className="w-4 h-4 text-[var(--hc-deep)] shrink-0" />
                  </div>
                ) : agenciesList.length > 0 ? (
                  agenciesList.length <= 6 ? (
                    <div
                      id="lt-agency-select"
                      data-testid="agency-select"
                      role="radiogroup"
                      tabIndex={-1}
                      aria-label="Choose home care agency"
                      className={`space-y-2 rounded-xl transition-all duration-300 ${
                        highlightField === 'agency' ? 'ring-4 ring-orange-200 p-1 -m-1' : ''
                      }`}
                    >
                      <p className="text-[11.5px] text-slate-600">
                        No agency is pre-selected. Your enquiry goes only to the agency you choose below.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {agenciesList.map((ag) => {
                          const picked = agencyId === ag.id;
                          return (
                            <button
                              key={ag.id}
                              type="button"
                              role="radio"
                              aria-checked={picked}
                              onClick={() => { setAgencyId(ag.id); setError(null); }}
                              className={`text-left px-3 py-2.5 rounded-xl border transition flex items-start justify-between gap-2 ${
                                picked
                                  ? 'border-[var(--hc-deep)] bg-[var(--hc-mint)] text-[var(--hc-ink)] ring-1 ring-[var(--hc-deep)]'
                                  : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold truncate">{ag.name}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {[
                                    ag.mode === 'INDIVIDUAL' ? 'Individual professional' : 'Home care agency',
                                    ag.rating != null && (ag.ratings || 0) > 0 ? `★ ${Number(ag.rating).toFixed(1)} (${ag.ratings})` : 'New on Vizito',
                                    ag.distance != null ? `${Number(ag.distance).toFixed(1)} km` : '',
                                  ].filter(Boolean).join(' · ')}
                                </div>
                                <div className="text-[11px] font-bold text-[var(--hc-deep)] mt-0.5">
                                  {[
                                    ag.shiftPrices?.[priceHours(ag)] != null ? `From ₹${Math.round(ag.shiftPrices[priceHours(ag)]).toLocaleString('en-IN')} per ${priceHours(ag)}-hour shift` : '',
                                  ].filter(Boolean).join(' · ')}
                                </div>
                              </div>
                              {picked && <CheckCircle2 className="w-4 h-4 text-[var(--hc-deep)] shrink-0 mt-0.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-[11.5px] text-slate-600">
                        No agency is pre-selected. Choose which agency should receive your enquiry.
                      </p>
                      <ThemedSelect
                        id="lt-agency-select"
                        value={agencyId}
                        onChange={(e) => { setAgencyId(e.target.value); setError(null); }}
                        data-testid="agency-select"
                        className={`w-full rounded-xl border border-slate-200 p-2.5 text-sm font-semibold text-slate-800 focus:ring-4 focus:ring-teal-600/10 focus:border-teal-600 ${
                          highlightField === 'agency' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                        }`}
                        required
                      >
                        <option value="">-- Select an agency ({agenciesList.length} available) --</option>
                        {agenciesList.map((ag) => (
                          <option key={ag.id} value={ag.id}>
                            {[ag.name, ag.shiftPrices?.[priceHours(ag)] != null ? `from ₹${Math.round(ag.shiftPrices[priceHours(ag)]).toLocaleString('en-IN')}/${priceHours(ag)}h shift` : '', ag.rating != null && (ag.ratings || 0) > 0 ? `★ ${Number(ag.rating).toFixed(1)}` : '', ag.distance != null ? `${Number(ag.distance).toFixed(1)} km` : ''].filter(Boolean).join(' · ')}
                          </option>
                        ))}
                      </ThemedSelect>
                    </div>
                  )
                ) : (
                  <div className="space-y-2">
                  {!preselectedAgencyName && (
                    <label className="block">
                      <span className="text-xs font-bold text-slate-700">PIN code of the home</span>
                      <input
                        aria-label="PIN code of the home"
                        inputMode="numeric"
                        maxLength={6}
                        value={addressPincode}
                        onChange={(e) => setAddressPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit PIN code"
                        className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 text-sm font-semibold text-slate-800"
                      />
                    </label>
                  )}
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words">{preselectedAgencyName || (noneServes ? `No home care agency serves PIN code ${noneServes} on Vizito yet. Check the PIN code, or try a nearby one.` : addressPincode ? 'Loading agencies serving your area…' : 'Enter the PIN code of the home to see agencies.')}</span>
                  </div>
                  </div>
                )}
              </div>

              {/* Care Type */}
              <div>
                <label className="block text-[13px] font-bold text-[var(--hc-ink)] mb-2">
                  What kind of care is required?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {CARE_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCareType(opt.id)}
                      className={`text-left px-3 py-2.5 rounded-xl border transition ${
                        careType === opt.id
                          ? 'border-[var(--hc-deep)] bg-[var(--hc-mint)] text-[var(--hc-ink)] ring-1 ring-[var(--hc-deep)]'
                          : 'border-slate-200 hover:border-slate-300 text-slate-700'
                      }`}
                    >
                      <div className="text-xs font-black">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 font-normal mt-0.5 leading-snug">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Mobility */}
              <div>
                <label className="block text-[13px] font-bold text-[var(--hc-ink)] mb-2">
                  Mobility
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {MOBILITY_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMobility(m.id)}
                      className={`text-left p-2.5 rounded-xl border transition ${
                        mobility === m.id
                          ? 'border-[var(--hc-deep)] bg-[var(--hc-mint)] text-[var(--hc-ink)] ring-1 ring-[var(--hc-deep)]'
                          : 'border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">{m.label}</div>
                      <div className="text-[10px] text-slate-500 font-normal leading-tight mt-0.5">{m.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Conditions & Needs */}
              <div className="space-y-3">
                <div>
                  <label htmlFor="lt-conditions" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Medical conditions (optional)
                  </label>
                  <input
                    id="lt-conditions"
                    type="text"
                    value={conditions}
                    onChange={(e) => setConditions(e.target.value)}
                    placeholder="e.g. Post-stroke recovery (Jul 2026), Type-2 Diabetes, Hypertension"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="enquiry-field-needs" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Daily care needs <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    id="enquiry-field-needs"
                    rows={3}
                    value={needs}
                    onChange={(e) => setNeeds(e.target.value)}
                    placeholder="e.g. Father, 74, requires help bathing, diaper changing, feeding, and walking with support. Blood pressure and sugar checks twice daily."
                    className={`w-full rounded-xl border border-slate-200 p-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none transition-all duration-300 ${
                      highlightField === 'needs' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                    }`}
                    required
                  />
                  <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                    <span>Minimum 20 characters required</span>
                    <span className={needs.trim().length >= 20 ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                      {needs.trim().length} chars
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-col items-end gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!agencyId && !preselectedAgencyId) {
                      setError('Please choose an agency before continuing.');
                      const el = document.getElementById('lt-agency-select');
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      (el as HTMLElement)?.focus?.();
                      setHighlightField('agency');
                      setTimeout(() => setHighlightField(null), 2500);
                      return;
                    }
                    if (needs.trim().length < 20) {
                      setError('Please describe daily needs in at least 20 characters before continuing.');
                      const el = document.getElementById('enquiry-field-needs');
                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      (el as HTMLElement)?.focus?.();
                      setHighlightField('needs');
                      setTimeout(() => setHighlightField(null), 2500);
                      return;
                    }
                    setError(null);
                    setStep(2);
                  }}
                  className={`bg-[var(--hc-orange)] hover:bg-[var(--hc-orange-dark)] text-white font-bold text-[13px] px-5 min-h-11 rounded-xl flex items-center gap-1.5 transition ${
                    (!agencyId && !preselectedAgencyId) || needs.trim().length < 20 ? 'opacity-60 cursor-pointer' : ''
                  }`}
                >
                  <span>Continue to Shift & Schedule</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
                {(!agencyId && !preselectedAgencyId) ? (
                  <p role="alert" className="text-[12px] text-rose-700 font-semibold text-right">Choose an agency to receive your enquiry</p>
                ) : needs.trim().length < 20 && (
                  <p role="alert" className="text-[12px] text-rose-700 font-semibold text-right">Describe daily care needs in at least 20 characters</p>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {/* Shift Pattern */}
              <div>
                <label className="block text-[13px] font-bold text-[var(--hc-ink)] mb-2">
                  Shift
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {SHIFT_OPTIONS.map((s) => {
                    const offered = pickedPrices ? pickedPrices[s.id === 'LIVE_IN_24' ? 24 : 12] != null : true;
                    return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!offered}
                      title={offered ? undefined : 'This agency does not offer this shift'}
                      onClick={() => setShiftPattern(s.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border transition flex items-center gap-2.5 ${
                        shiftPattern === s.id
                          ? 'border-[var(--hc-deep)] bg-[var(--hc-mint)] text-[var(--hc-ink)] ring-1 ring-[var(--hc-deep)]'
                          : 'border-slate-200 hover:border-slate-300 text-slate-700'
                      }`}
                    >
                      <s.icon className="size-5 shrink-0 text-[var(--hc-orange)]" aria-hidden="true" />
                      <div className="flex-1">
                        <div className="text-xs font-bold">{s.label}</div>
                        <div className="text-[11px] text-slate-500 font-normal leading-tight mt-0.5">{offered ? s.hint : 'Not offered by this agency'}</div>
                      </div>
                      {shiftPattern === s.id && <CheckCircle2 className="size-4 shrink-0 text-[var(--hc-deep)]" />}
                    </button>
                    );
                  })}
                </div>
              </div>

              {/* Schedule Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="enquiry-field-start-date" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Start date
                  </label>
                  <input
                    id="enquiry-field-start-date"
                    type="date"
                    value={startDate}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={`w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none transition-all duration-300 ${
                      highlightField === 'startDate' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                    }`}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="lt-duration" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Duration
                  </label>
                  <ThemedSelect
                    id="lt-duration"
                    value={durationDays}
                    onChange={(e) => setDurationDays(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none"
                  >
                    <option value={7}>1 Week (7 shifts trial)</option>
                    <option value={14}>2 Weeks (14 shifts cycle)</option>
                    <option value={30}>1 Month (30 shifts continuous)</option>
                    <option value={60}>2 Months (60 shifts)</option>
                    <option value={90}>3 Months (90 shifts)</option>
                  </ThemedSelect>
                </div>
              </div>

              {/* Preferences: Gender & Language */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Preferred caregiver
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'FEMALE', label: 'Female' },
                      { id: 'MALE', label: 'Male' },
                      { id: 'ANY', label: 'Any' },
                    ].map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setPreferredGender(g.id as any)}
                        className={`py-2 px-1 text-center rounded-xl text-xs font-bold border transition ${
                          preferredGender === g.id
                            ? 'bg-[var(--hc-deep)] text-white border-[var(--hc-deep)]'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="lt-language" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    Languages
                  </label>
                  <input
                    id="lt-language"
                    type="text"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="e.g. Telugu, Hindi, English"
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="border border-[var(--hc-line-strong)] hover:bg-[var(--hc-mint)] text-[var(--hc-deep)] font-bold text-[13px] px-4 min-h-11 rounded-xl transition"
                >
                  Back
                </button>
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (!startDate) {
                        const el = document.getElementById('enquiry-field-start-date');
                        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        (el as HTMLElement)?.focus?.();
                        setHighlightField('startDate');
                        setTimeout(() => setHighlightField(null), 2500);
                        return;
                      }
                      setStep(3);
                    }}
                    className={`bg-[var(--hc-orange)] hover:bg-[var(--hc-orange-dark)] text-white font-bold text-[13px] px-5 min-h-11 rounded-xl flex items-center gap-1.5 transition ${
                      !startDate ? 'opacity-60 cursor-pointer' : ''
                    }`}
                  >
                    <span>Continue to Address</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  {!startDate && (
                    <p role="alert" className="text-[12px] text-rose-700 font-semibold text-right">Select expected start date</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-3">
                <div>
                  <label htmlFor="enquiry-field-addr-line" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">
                    House / flat, building, street <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="enquiry-field-addr-line"
                    type="text"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    placeholder="e.g. Flat 302, Sai Balaji Enclave, Road No. 4"
                    className={`w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none transition-all duration-300 ${
                      highlightField === 'addressLine' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                    }`}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="lt-addr-area" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">Area</label>
                    <input
                      id="lt-addr-area"
                      type="text"
                      value={addressArea}
                      onChange={(e) => setAddressArea(e.target.value)}
                      placeholder="e.g. Madhapur"
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="enquiry-field-addr-city" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">City <span className="text-rose-600">*</span></label>
                    <input
                      id="enquiry-field-addr-city"
                      type="text"
                      value={addressCity}
                      onChange={(e) => setAddressCity(e.target.value)}
                      placeholder="e.g. Hyderabad"
                      className={`w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none transition-all duration-300 ${
                        highlightField === 'addressCity' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                      }`}
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="enquiry-field-addr-pincode" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">PIN code <span className="text-rose-600">*</span></label>
                    <input
                      id="enquiry-field-addr-pincode"
                      type="text"
                      value={addressPincode}
                      onChange={(e) => setAddressPincode(e.target.value)}
                      placeholder="e.g. 500081"
                      maxLength={6}
                      className={`w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none transition-all duration-300 ${
                        highlightField === 'addressPincode' ? 'ring-4 ring-orange-200 border-[var(--hc-orange)]' : ''
                      }`}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="lt-addr-landmark" className="block text-[13px] font-bold text-[var(--hc-ink)] mb-1">Landmark (optional)</label>
                    <input
                      id="lt-addr-landmark"
                      type="text"
                      value={addressLandmark}
                      onChange={(e) => setAddressLandmark(e.target.value)}
                      placeholder="e.g. Near Metro Pillar 14"
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-xs font-semibold text-slate-800 focus:border-[var(--hc-green)] focus:ring-4 focus:ring-teal-600/10 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2">
                  <HomePinField
                    value={homePin}
                    onChange={setHomePin}
                    who="care manager and caregiver"
                    currentAddress={{
                      line: addressLine,
                      area: addressArea,
                      city: addressCity,
                      pincode: addressPincode,
                      landmark: addressLandmark,
                    }}
                    onAddressResolved={(r) => {
                      if (r.line) setAddressLine(r.line);
                      if (r.area) setAddressArea(r.area);
                      if (r.city) setAddressCity(r.city);
                      if (r.pincode) setAddressPincode(r.pincode);
                      if (r.landmark) setAddressLandmark(r.landmark);
                      if (r.pin !== undefined) setHomePin(r.pin);
                    }}
                  />
                </div>
              </div>

              {/* Selected Agency Confirmation before Submitting */}
              <div className="bg-white border border-[var(--hc-line-strong)] rounded-xl p-3 text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold text-slate-500">Sending enquiry to</span>
                  <b className="block text-sm text-[var(--hc-ink)] truncate">
                    {agenciesList.find((a) => a.id === agencyId)?.name || preselectedAgencyName || 'No agency selected yet'}
                  </b>
                </div>
                {!preselectedAgencyId && (
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-bold text-[var(--hc-deep)] hover:underline shrink-0"
                  >
                    Change
                  </button>
                )}
              </div>

              {/* Service SLA Callout */}
              <div className="bg-[var(--hc-mint)] border border-[var(--hc-line)] rounded-xl p-3 text-xs text-[var(--hc-ink)] flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[var(--hc-green)] shrink-0 mt-0.5" />
                <div>
                  <b className="block">What happens next</b>
                  <p className="mt-0.5 text-slate-600 text-[12px] leading-relaxed">
                    Once submitted, our clinical care manager calls you to assess patient acuity, calculate rates, and schedule the home visit before any payment is taken.
                  </p>
                </div>
              </div>

              <div className="pt-2 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="border border-[var(--hc-line-strong)] hover:bg-[var(--hc-mint)] text-[var(--hc-deep)] font-bold text-[13px] px-4 min-h-11 rounded-xl transition"
                >
                  Back
                </button>
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="submit"
                    disabled={loading}
                    aria-disabled={Boolean(getMissingEnquiryField())}
                    data-testid="submit-enquiry-btn"
                    className={`bg-[var(--hc-orange)] hover:bg-[var(--hc-orange-dark)] text-white font-bold text-[13px] px-6 min-h-11 rounded-xl flex items-center gap-2 shadow-sm transition ${
                      Boolean(getMissingEnquiryField()) || loading ? 'opacity-50 cursor-pointer' : ''
                    }`}
                  >
                    {loading ? 'Submitting Enquiry...' : 'Submit Care Enquiry'}
                  </button>
                  {getMissingEnquiryField() && (
                    <p role="alert" className="text-[12px] text-rose-700 font-semibold text-right max-w-[220px] text-wrap">
                      {getMissingEnquiryField()?.label}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
  );

  if (inline) return body;
  return (
    <BookingDialog label="Book Long-Term Home Care" onClose={onClose} className="hcj-quote-dialog">
      {body}
    </BookingDialog>
  );
}
