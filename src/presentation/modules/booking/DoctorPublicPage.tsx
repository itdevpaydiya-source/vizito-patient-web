import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronDown,
  Globe,
  House,
  Link2,
  LockKeyhole,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Star,
  Video,
  Clock,
} from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import api from '../../../services';
import { photoUrl } from '../../../services/patientHelper';
import { formatSlotTime } from '../../../services/bookingHelper';
import { rupees } from '../../../services/labHelper';
import { formatDoctorName } from '../../../utils/doctorLabel';
import logo from '../../../assets/vizito_logo.png';
import TermsDialog from '../../components/legal/TermsDialog';
import {
  BottomSheet,
  EmptyState,
  ErrorState,
  LineSkeleton,
  SlotGridSkeleton,
  StatusBadge,
  StickyActionBar,
} from '../../components/ui';
import { PATIENT_PROFILE_TERMS, PATIENT_TERMS, type LegalDoc } from '../../../legal';
import './DoctorPublicPage.css';

type VisitType = 'IN_PERSON' | 'VIDEO' | 'HOME_VISIT';

interface Slot {
  slot_date: string;
  start_time: string;
  time_slot_id?: number;
  facility_id?: number;
  facility_name?: string;
  fee: number;
}

interface Visit {
  type: VisitType;
  fee: number | null;
  next_available: Slot | null;
  days: { date: string; slots: Slot[] }[];
}

interface Clinic {
  facility_id: number;
  hospital_partner_id?: string | null;
  name: string;
  street: string;
  address: string;
  city: string | null;
  state: string | null;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  hours: { day: string; open: string; close: string }[];
}

interface Review {
  name: string;
  rating: number;
  date: string;
  visit_type: string | null;
  text: string;
  partner_response?: string | null;
  responded_at?: string | null;
}

interface Reviews {
  count: number;
  average: number | null;
  next_offset: number | null;
  reviews: Review[];
}

interface FaqItem {
  question: string;
  answer: string;
}

interface PublicDoctor {
  id: string;
  image_url: string | null;
  doctor: {
    full_name: string;
    specialization: string | null;
    qualification: string | null;
    experience_years: number | null;
    languages: string | null;
    expertise: string[];
    registration_verified: boolean;
    medical_registration_number: string | null;
    medical_council_name: string | null;
    short_bio: string | null;
    about_biography: string | null;
    education: { degree: string; college: string; year: number }[];
    experience: { role: string; hospital: string; from: number; to?: number }[];
  };
  visits: Visit[];
  clinics: Clinic[];
  reviews: Reviews;
  cancellation_hours: number;
  faq?: FaqItem[];
}

const visitLabels: Record<VisitType, string> = {
  IN_PERSON: 'Clinic visit',
  VIDEO: 'Video consult',
  HOME_VISIT: 'Home visit',
};

const visitShortLabels: Record<VisitType, string> = {
  IN_PERSON: 'Clinic',
  VIDEO: 'Video',
  HOME_VISIT: 'Home',
};

const visitIcons: Record<VisitType, typeof Building2> = {
  IN_PERSON: Building2,
  VIDEO: Video,
  HOME_VISIT: House,
};

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });

const timeLabel = (slot: Slot) => formatSlotTime(slot.start_time);

const slotKey = (slot: Slot) =>
  slot.time_slot_id != null ? `id:${slot.time_slot_id}` : `dt:${slot.slot_date}|${slot.start_time.slice(0, 5)}`;

const slotEpoch = (slot: Slot) =>
  Date.parse(`${slot.slot_date}T${slot.start_time.slice(0, 5)}:00+05:30`);

const initials = (name: string) =>
  name
    .replace(/^dr\.?\s+/i, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase();

const cleanText = (val?: string | null) => {
  const s = String(val || '').trim();
  return s && !/^null$/i.test(s) && !/^undefined$/i.test(s) ? s : null;
};

const realSpecialization = (val?: string | null) => {
  const s = cleanText(val);
  return s && !/^doctor$/i.test(s) ? s : null;
};

const hasPatientSession = (): boolean => {
  try {
    const raw = localStorage.getItem('vizito_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) return true;
    }
    return Boolean(localStorage.getItem('vizito_token'));
  } catch {
    return false;
  }
};

const privacyChoices = {
  ...PATIENT_PROFILE_TERMS,
  title: 'Patient privacy choices',
  summary: 'Privacy choices, retention and account closure from the Vizito Patient Profile Terms.',
  sections: PATIENT_PROFILE_TERMS.sections.filter((section) => /^Privacy choices/.test(section.heading)),
};

const pageUrl = () => new URL(window.location.pathname, window.location.origin).href;

function bookingPath(doc: PublicDoctor, type: VisitType, slot: Slot | null) {
  const clinic = doc.clinics.find((c) => c.facility_id === slot?.facility_id);
  const params = new URLSearchParams({
    doctor: doc.id,
    book: '1',
    mode: type === 'VIDEO' ? 'video' : type === 'HOME_VISIT' ? 'home' : 'clinic',
  });
  if (slot) {
    params.set('date', slot.slot_date);
    if (type === 'HOME_VISIT') params.set('hv_time', slot.start_time);
    if (slot.time_slot_id != null) params.set('slot', String(slot.time_slot_id));
    if (slot.facility_id != null) params.set('clinic', String(slot.facility_id));
  }
  if (clinic?.hospital_partner_id) {
    params.set('provider', clinic.hospital_partner_id);
    params.set('branch', String(clinic.facility_id));
    return '/find-hospitals?' + params.toString();
  }
  return '/find-doctors?' + params.toString();
}

function findNearestSlots(visit: Visit | undefined, target: Slot, limit = 4): Slot[] {
  if (!visit) return [];
  const all = visit.days.flatMap((d) => d.slots);
  if (!all.length) return visit.next_available ? [visit.next_available] : [];
  const ref = slotEpoch(target);
  return [...all]
    .sort((a, b) => Math.abs(slotEpoch(a) - ref) - Math.abs(slotEpoch(b) - ref))
    .slice(0, limit);
}

function sameSlot(a: Slot, b: Slot) {
  if (a.time_slot_id != null && b.time_slot_id != null) return a.time_slot_id === b.time_slot_id;
  return a.slot_date === b.slot_date && a.start_time.slice(0, 5) === b.start_time.slice(0, 5);
}

function findSlotInVisit(visit: Visit | undefined, target: Slot): Slot | null {
  if (!visit) return null;
  for (const d of visit.days) {
    const match = d.slots.find((s) => sameSlot(s, target));
    if (match) return match;
  }
  if (visit.next_available && sameSlot(visit.next_available, target)) return visit.next_available;
  return null;
}

function useDoctorMetadata(doc: PublicDoctor, name: string, photo: string) {
  useEffect(() => {
    const doctor = doc.doctor;
    const clinic = doc.clinics[0];
    const spec = realSpecialization(doctor.specialization);
    const description =
      cleanText(doctor.short_bio) ||
      `View ${name}’s verified profile, clinic timings and book a consultation on Vizito.`;
    const oldTitle = document.title;
    document.title = `${name}${spec ? ` – ${spec}` : ''}${clinic?.city ? ` in ${clinic.city}` : ''} | Vizito`;

    const restore: (() => void)[] = [];
    const setMeta = (attribute: string, key: string, content: string) => {
      const existing = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      const element = existing ?? document.createElement('meta');
      const previous = element.content;
      element.setAttribute(attribute, key);
      element.content = content;
      if (!existing) document.head.append(element);
      restore.push(() => {
        if (existing) existing.content = previous;
        else element.remove();
      });
    };

    const canonicalUrl = pageUrl();
    const existingCanonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonicalEl = existingCanonical ?? document.createElement('link');
    const prevCanonicalHref = canonicalEl.href;
    canonicalEl.rel = 'canonical';
    canonicalEl.href = canonicalUrl;
    if (!existingCanonical) document.head.append(canonicalEl);
    restore.push(() => {
      if (existingCanonical) existingCanonical.href = prevCanonicalHref;
      else canonicalEl.remove();
    });

    setMeta('name', 'description', description);
    setMeta('property', 'og:type', 'profile');
    setMeta('property', 'og:title', document.title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:url', canonicalUrl);
    setMeta('name', 'twitter:card', photo ? 'summary_large_image' : 'summary');
    setMeta('name', 'twitter:title', document.title);
    setMeta('name', 'twitter:description', description);
    if (photo) {
      const absPhoto = new URL(photo, window.location.origin).href;
      setMeta('property', 'og:image', absPhoto);
      setMeta('name', 'twitter:image', absPhoto);
    }

    const schema = document.createElement('script');
    schema.type = 'application/ld+json';
    const physician: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Physician',
      name,
      url: canonicalUrl,
      description,
      ...(photo ? { image: new URL(photo, window.location.origin).href } : {}),
      ...(spec ? { medicalSpecialty: spec, knowsAbout: spec } : {}),
      ...(doctor.qualification ? { hasCredential: doctor.qualification } : {}),
      ...(clinic?.address
        ? {
            address: {
              '@type': 'PostalAddress',
              streetAddress: clinic.street || undefined,
              addressLocality: clinic.city || undefined,
              addressRegion: clinic.state || undefined,
              postalCode: clinic.pincode || undefined,
            },
          }
        : {}),
      ...(clinic?.lat != null && clinic.lng != null
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: clinic.lat,
              longitude: clinic.lng,
            },
          }
        : {}),
      ...(clinic?.phone ? { telephone: clinic.phone } : {}),
      ...(doc.reviews.count > 0 && doc.reviews.average != null
        ? {
            aggregateRating: {
              '@type': 'AggregateRating',
              ratingValue: Number(doc.reviews.average.toFixed(1)),
              reviewCount: doc.reviews.count,
            },
          }
        : {}),
    };
    schema.textContent = JSON.stringify(physician);
    document.head.append(schema);

    return () => {
      document.title = oldTitle;
      restore.forEach((fn) => fn());
      schema.remove();
    };
  }, [doc, name, photo]);
}

function Logo() {
  return (
    <Link className="dp-logo" to="/" aria-label="Vizito home">
      <span aria-hidden="true" className="dp-logo-mark" style={{ backgroundImage: `url(${logo})` }} />
      <span>Vizito</span>
    </Link>
  );
}

interface BookingPanelProps {
  doc: PublicDoctor;
  slug: string;
  onDocRefresh: (fresh: PublicDoctor) => void;
  type: VisitType | undefined;
  onTypeChange: (next: VisitType) => void;
  day: string | undefined;
  onDayChange: (next: string) => void;
  selected: Slot | null;
  onSelectSlot: (slot: Slot | null) => void;
  showAllSlots: boolean;
  onToggleShowAllSlots: () => void;
  inSheet?: boolean;
}

function BookingPanel({
  doc,
  slug,
  onDocRefresh,
  type,
  onTypeChange,
  day,
  onDayChange,
  selected,
  onSelectSlot,
  showAllSlots,
  onToggleShowAllSlots,
  inSheet = false,
}: BookingPanelProps) {
  const navigate = useNavigate();
  const [refreshing, setRefreshing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [takenNotice, setTakenNotice] = useState<{ message: string; alternatives: Slot[] } | null>(null);

  const visit = doc.visits.find((v) => v.type === type) ?? doc.visits[0];
  const activeDay = visit?.days.find((d) => d.date === day) ?? visit?.days.find((d) => d.slots.length) ?? visit?.days[0];
  const daySlots = activeDay?.slots ?? [];
  const multipleClinicsInDay = useMemo(
    () => new Set(daySlots.map((s) => s.facility_id).filter((id) => id != null)).size > 1,
    [daySlots],
  );

  const refreshAvailability = useCallback(async (): Promise<PublicDoctor | null> => {
    setRefreshing(true);
    setRefreshError('');
    try {
      const response = await api.get<{ data: PublicDoctor }>(`/patients/doctors/page/${encodeURIComponent(slug)}`);
      const fresh = response.data?.data;
      if (fresh?.doctor) {
        onDocRefresh(fresh);
        return fresh;
      }
      return null;
    } catch {
      setRefreshError('Could not refresh live availability. Please try again.');
      return null;
    } finally {
      setRefreshing(false);
    }
  }, [onDocRefresh, slug]);

  const handleSelectType = (nextType: VisitType) => {
    onTypeChange(nextType);
    const nextVisit = doc.visits.find((v) => v.type === nextType);
    onDayChange(nextVisit?.days.find((d) => d.slots.length)?.date ?? nextVisit?.days[0]?.date ?? '');
    onSelectSlot(null);
    setTakenNotice(null);
    void refreshAvailability();
  };

  const handleContinue = async () => {
    if (!visit || !selected || verifying) return;
    setVerifying(true);
    setTakenNotice(null);
    setRefreshError('');
    try {
      const fresh = await refreshAvailability();
      const freshDoc = fresh ?? doc;
      const freshVisit = freshDoc.visits.find((v) => v.type === visit.type);
      const stillOpen = fresh ? findSlotInVisit(freshVisit, selected) : selected;
      if (!stillOpen) {
        const alternatives = findNearestSlots(freshVisit, selected, 4);
        onSelectSlot(null);
        setTakenNotice({
          message: alternatives.length
            ? 'That time slot was just taken. Choose one of the nearest available slots below.'
            : 'That time slot was just taken and no more slots are open for this consultation type right now.',
          alternatives,
        });
        return;
      }
      navigate(bookingPath(freshDoc, visit.type, stillOpen));
    } finally {
      setVerifying(false);
    }
  };

  const selectedClinic = useMemo(() => {
    if (!selected) return null;
    if (selected.facility_name) return selected.facility_name;
    if (selected.facility_id != null) {
      return doc.clinics.find((c) => c.facility_id === selected.facility_id)?.name ?? null;
    }
    return visit?.type === 'HOME_VISIT' ? 'At your address' : doc.clinics[0]?.name ?? null;
  }, [doc.clinics, selected, visit?.type]);

  const summaryFee = selected?.fee ?? visit?.fee ?? null;
  const visibleSlots = showAllSlots ? daySlots : daySlots.slice(0, 6);
  const policyText =
    doc.cancellation_hours > 0
      ? `Pay securely online at checkout. Cancel at least ${doc.cancellation_hours} ${doc.cancellation_hours === 1 ? 'hour' : 'hours'} before for a refund of the consultation fee to your Vizito wallet.`
      : 'Pay securely online at checkout. Cancellation terms are shown before you pay.';

  if (!visit) {
    return (
      <div className="dp-book-panel">
        {!inSheet && (
          <div className="dp-book-heading">
            <h2>Book an appointment</h2>
          </div>
        )}
        <EmptyState
          icon={<CalendarDays aria-hidden="true" />}
          title="Online booking unavailable"
          description="This doctor has no consultation types open for online booking right now."
        />
      </div>
    );
  }

  return (
    <div className="dp-book-panel">
      {!inSheet && (
        <div className="dp-book-heading">
          <h2>Book an appointment</h2>
          <button
            type="button"
            className="dp-text-btn"
            disabled={refreshing}
            onClick={() => void refreshAvailability()}
            aria-label="Refresh available slots"
          >
            <RefreshCw aria-hidden="true" />
            <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
          </button>
        </div>
      )}

      <div>
        <p className="dp-step-label">1. Consultation type</p>
        <div className="dp-mode-grid" role="group" aria-label="Consultation type">
          {doc.visits.map((item) => {
            const Icon = visitIcons[item.type];
            const isSelected = item.type === visit.type;
            return (
              <button
                key={item.type}
                type="button"
                className="dp-mode-btn"
                aria-pressed={isSelected}
                onClick={() => handleSelectType(item.type)}
              >
                <span className="dp-mode-top">
                  <Icon aria-hidden="true" />
                  <span>{visitShortLabels[item.type]}</span>
                </span>
                <span className="dp-mode-fee">
                  {item.fee != null ? rupees(item.type === visit.type && selected ? selected.fee : item.fee) : 'Fee on slot'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {visit.next_available && (
        <button
          type="button"
          className="dp-next-btn"
          onClick={() => {
            const next = visit.next_available!;
            onDayChange(next.slot_date);
            onSelectSlot(next);
            setTakenNotice(null);
          }}
        >
          <span>
            Next available:{' '}
            <strong>
              {dayLabel(visit.next_available.slot_date, { weekday: 'short', day: 'numeric', month: 'short' })},{' '}
              {timeLabel(visit.next_available)}
            </strong>
          </span>
          <ArrowRight aria-hidden="true" />
        </button>
      )}

      <div>
        <p className="dp-step-label">2. Choose a date</p>
        <div className="dp-date-strip" role="group" aria-label="Appointment date">
          {visit.days.map((item, idx) => (
            <button
              key={item.date}
              type="button"
              className="dp-date-btn"
              aria-pressed={activeDay?.date === item.date}
              onClick={() => {
                onDayChange(item.date);
                onSelectSlot(null);
                setTakenNotice(null);
              }}
            >
              <span className="dp-date-day">
                {idx === 0 ? 'Today' : dayLabel(item.date, { weekday: 'short' })}
              </span>
              <span className="dp-date-num">{dayLabel(item.date, { day: 'numeric', month: 'short' })}</span>
              <span className="dp-date-count">
                {item.slots.length > 0 ? `${item.slots.length} open` : 'No slots'}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="dp-step-label">3. Choose a time</p>
        {refreshing && !daySlots.length ? (
          <SlotGridSkeleton slots={6} />
        ) : daySlots.length > 0 ? (
          <>
            <div className="dp-slot-grid" role="group" aria-label="Appointment time">
              {visibleSlots.map((slot) => (
                <button
                  key={slotKey(slot)}
                  type="button"
                  className="dp-slot-btn"
                  aria-pressed={selected ? sameSlot(selected, slot) : false}
                  onClick={() => {
                    onSelectSlot(slot);
                    setTakenNotice(null);
                  }}
                >
                  <span>{timeLabel(slot)}</span>
                  {multipleClinicsInDay && slot.facility_name && <small>{slot.facility_name}</small>}
                </button>
              ))}
            </div>
            {daySlots.length > 6 && (
              <button
                type="button"
                className="dp-text-btn"
                aria-expanded={showAllSlots}
                onClick={onToggleShowAllSlots}
              >
                {showAllSlots ? 'Show fewer times' : `Show all ${daySlots.length} times`}
              </button>
            )}
          </>
        ) : (
          <p className="dp-empty-slots">
            No open slots on this date.
            {visit.next_available
              ? ` Next available is ${dayLabel(visit.next_available.slot_date, { weekday: 'short', day: 'numeric', month: 'short' })} at ${timeLabel(visit.next_available)}.`
              : ' Try switching the consultation type above.'}
          </p>
        )}
        {refreshing && daySlots.length > 0 && (
          <p className="dp-refresh-note" role="status">Checking latest availability…</p>
        )}
      </div>

      {refreshError && (
        <p className="dp-empty-slots" role="alert">
          {refreshError}
        </p>
      )}

      {takenNotice && (
        <div className="dp-alert" role="alert">
          <p>{takenNotice.message}</p>
          {takenNotice.alternatives.length > 0 && (
            <div className="dp-nearest-grid">
              {takenNotice.alternatives.map((alt) => (
                <button
                  key={slotKey(alt)}
                  type="button"
                  className="dp-slot-btn"
                  onClick={() => {
                    onDayChange(alt.slot_date);
                    onSelectSlot(alt);
                    setTakenNotice(null);
                  }}
                >
                  <span>{timeLabel(alt)}</span>
                  <small>{dayLabel(alt.slot_date, { day: 'numeric', month: 'short' })}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {selected && (
        <dl className="dp-summary" aria-label="Booking summary">
          <div className="dp-summary-row">
            <dt>Type</dt>
            <dd>{visitLabels[visit.type]}</dd>
          </div>
          {selectedClinic && (
            <div className="dp-summary-row">
              <dt>{visit.type === 'HOME_VISIT' ? 'Location' : 'Clinic'}</dt>
              <dd>{selectedClinic}</dd>
            </div>
          )}
          <div className="dp-summary-row">
            <dt>Date &amp; time</dt>
            <dd>
              {dayLabel(selected.slot_date, { weekday: 'short', day: 'numeric', month: 'short' })},{' '}
              {timeLabel(selected)}
            </dd>
          </div>
          {summaryFee != null && (
            <div className="dp-summary-row">
              <dt>Consultation fee</dt>
              <dd>{rupees(summaryFee)}</dd>
            </div>
          )}
        </dl>
      )}

      <button
        type="button"
        className="vz-btn vz-btn--primary dp-book-cta"
        disabled={!selected || verifying}
        onClick={() => void handleContinue()}
      >
        {verifying && <span className="vz-btn__spinner" aria-hidden="true" />}
        <span>{selected ? 'Continue' : 'Select a time to continue'}</span>
        {!verifying && <ArrowRight aria-hidden="true" />}
      </button>

      <p className="dp-policy-note">
        <LockKeyhole aria-hidden="true" />
        <span>{policyText}</span>
      </p>
    </div>
  );
}

function ReviewSection({ initial, slug, doctorName }: { initial: Reviews; slug: string; doctorName: string }) {
  const [results, setResults] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const loadMore = async () => {
    if (busy || results.next_offset == null) return;
    setBusy(true);
    setError(false);
    try {
      const response = await api.get<{ data: Reviews }>(
        `/patients/doctors/page/${encodeURIComponent(slug)}/reviews`,
        { params: { offset: results.next_offset } },
      );
      setResults({
        ...response.data.data,
        reviews: [...results.reviews, ...response.data.data.reviews],
      });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="reviews" className="dp-section" aria-labelledby="reviews-heading">
      <div className="dp-section-header">
        <h2 id="reviews-heading" className="dp-section-title">Patient reviews</h2>
        {results.average != null && results.count > 0 && (
          <div className="dp-review-summary">
            <Star className="dp-star-icon" aria-hidden="true" />
            <strong>{results.average.toFixed(1)}</strong>
            <span>({results.count} {results.count === 1 ? 'review' : 'reviews'})</span>
          </div>
        )}
      </div>

      {results.reviews.length === 0 ? (
        <EmptyState
          title="No published reviews yet"
          description="Patient reviews appear here after completed consultations."
        />
      ) : (
        <div className="dp-review-list">
          {results.reviews.map((review, index) => (
            <article key={`${review.name}-${review.date}-${index}`} className="dp-review-item">
              <div className="dp-review-top">
                <div className="dp-review-author">
                  <span className="dp-review-avatar" aria-hidden="true">
                    {initials(review.name).slice(0, 1) || 'P'}
                  </span>
                  <div>
                    <p className="dp-review-name">{review.name}</p>
                    <p className="dp-review-meta">
                      {[
                        visitLabels[review.visit_type as VisitType] ?? review.visit_type,
                        new Date(review.date).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <span
                  className={`dp-review-stars ${review.rating <= 2 ? 'dp-review-stars--low' : ''}`}
                  aria-label={`${review.rating} out of 5 stars`}
                >
                  <Star aria-hidden="true" />
                  {review.rating.toFixed(1)}
                </span>
              </div>
              {review.text && <p className="dp-review-text">{review.text}</p>}
              {review.partner_response && (
                <div className="dp-review-reply">
                  <div className="dp-review-reply-head">
                    <strong>Response from {doctorName}</strong>
                    {review.responded_at && (
                      <small>
                        {new Date(review.responded_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </small>
                    )}
                  </div>
                  <p>{review.partner_response}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {error && (
        <p className="dp-empty-slots" role="alert">
          Unable to load more reviews. Please try again.
        </p>
      )}

      {results.next_offset != null && (
        <div className="dp-review-footer">
          <button
            type="button"
            className="vz-btn vz-btn--secondary"
            onClick={() => void loadMore()}
            disabled={busy}
          >
            {busy ? 'Loading…' : error ? 'Retry loading reviews' : `View all ${results.count} reviews`}
          </button>
        </div>
      )}
    </section>
  );
}

function DoctorProfile({ initialDoc, slug }: { initialDoc: PublicDoctor; slug: string }) {
  const [doc, setDoc] = useState<PublicDoctor>(initialDoc);
  const doctor = doc.doctor;
  const name = formatDoctorName(doctor.full_name) ?? doctor.full_name;
  const specialization = realSpecialization(doctor.specialization);
  const [imageFailed, setImageFailed] = useState(false);
  const photo = imageFailed ? '' : photoUrl(doc.image_url);
  const [expandedBio, setExpandedBio] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileBookOpen, setMobileBookOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState('');
  const [legal, setLegal] = useState<LegalDoc | null>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);
  const location = useLocation();
  const loggedIn = useMemo(() => hasPatientSession(), []);

  // Shared booking selection state (stays in sync between desktop rail & mobile bottom sheet)
  const initialVisit = doc.visits.find((v) => v.next_available) ?? doc.visits[0];
  const [selectedType, setSelectedType] = useState<VisitType | undefined>(initialVisit?.type);
  const [selectedDay, setSelectedDay] = useState<string | undefined>(
    initialVisit?.days.find((d) => d.slots.length)?.date ?? initialVisit?.days[0]?.date,
  );
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [showAllSlots, setShowAllSlots] = useState(false);

  const aboutLead = cleanText(doctor.short_bio) || cleanText(doctor.about_biography);
  const hasMoreBio =
    Boolean(cleanText(doctor.short_bio)) &&
    Boolean(cleanText(doctor.about_biography)) &&
    doctor.about_biography !== doctor.short_bio;
  const hasHistory = doctor.education.length > 0 || doctor.experience.length > 0;
  const hasFaq = Array.isArray(doc.faq) && doc.faq.length > 0;
  const languages = cleanText(doctor.languages);
  const hasVerifiedReg = Boolean(doctor.registration_verified);
  const regText =
    hasVerifiedReg && cleanText(doctor.medical_registration_number)
      ? [cleanText(doctor.medical_council_name), cleanText(doctor.medical_registration_number)]
          .filter(Boolean)
          .join(' · ')
      : null;

  const lowestFee = useMemo(() => {
    const fees = doc.visits
      .map((v) => v.fee)
      .filter((f): f is number => typeof f === 'number' && Number.isFinite(f) && f > 0);
    return fees.length ? Math.min(...fees) : null;
  }, [doc.visits]);

  const sections = useMemo(
    () =>
      [
        aboutLead ? { id: 'about', label: 'About' } : null,
        doctor.expertise.length > 0 ? { id: 'services', label: 'Services' } : null,
        hasHistory ? { id: 'education', label: 'Education & experience' } : null,
        doc.clinics.length > 0 ? { id: 'clinics', label: 'Clinics' } : null,
        doc.reviews.count > 0 ? { id: 'reviews', label: 'Reviews' } : null,
        hasFaq ? { id: 'faq', label: 'FAQ' } : null,
      ].filter((item): item is { id: string; label: string } => Boolean(item)),
    [aboutLead, doc.clinics.length, doc.reviews.count, doctor.expertise.length, hasFaq, hasHistory],
  );

  const [activeSection, setActiveSection] = useState<string>(
    () => location.hash.slice(1) || sections[0]?.id || '',
  );

  useDoctorMetadata(doc, name, photo);

  useEffect(() => {
    if (!sections.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) setActiveSection(visible[0].target.id);
      },
      { rootMargin: '-20% 0px -65% 0px', threshold: 0 },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sections]);

  useEffect(() => {
    if (!shareFeedback) return;
    const t = window.setTimeout(() => setShareFeedback(''), 3500);
    return () => window.clearTimeout(t);
  }, [shareFeedback]);

  const currentUrl = pageUrl();
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`Book a consultation with ${name} on Vizito: ${currentUrl}`)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setShareFeedback('Link copied.');
    } catch {
      setShareFeedback('Could not copy automatically. Select the link below to copy.');
    }
  };

  const handleDownloadQr = () => {
    if (!qrRef.current) return;
    const link = document.createElement('a');
    link.href = qrRef.current.toDataURL('image/png');
    link.download = `vizito-${slug}-qr.png`;
    link.click();
  };

  const credentialLine = [specialization, cleanText(doctor.qualification)].filter(Boolean).join(' · ');

  const bookingPanelProps: BookingPanelProps = {
    doc,
    slug,
    onDocRefresh: setDoc,
    type: selectedType,
    onTypeChange: (next) => {
      setSelectedType(next);
      setShowAllSlots(false);
    },
    day: selectedDay,
    onDayChange: (next) => {
      setSelectedDay(next);
      setShowAllSlots(false);
    },
    selected: selectedSlot,
    onSelectSlot: setSelectedSlot,
    showAllSlots,
    onToggleShowAllSlots: () => setShowAllSlots((prev) => !prev),
  };

  return (
    <div className="dp">
      <header className="dp-topbar">
        <div className="dp-shell dp-topbar-inner">
          <Logo />
          <div className="dp-topbar-actions">
            <button
              type="button"
              className="vz-btn vz-btn--secondary"
              onClick={() => {
                setShareFeedback('');
                setShareOpen(true);
              }}
            >
              <Share2 aria-hidden="true" />
              <span>Share</span>
            </button>
            <Link
              className="vz-btn vz-btn--ghost"
              to={loggedIn ? '/dashboard' : `/auth/login?next=${encodeURIComponent(location.pathname)}`}
            >
              {loggedIn ? 'Dashboard' : 'Sign in'}
            </Link>
          </div>
        </div>
      </header>

      <div className="dp-hero-wrap">
        <div className="dp-shell dp-hero">
          <div className="dp-avatar">
            {photo ? (
              <img src={photo} alt={name} onError={() => setImageFailed(true)} />
            ) : (
              <span aria-hidden="true">{initials(name)}</span>
            )}
          </div>
          <div className="dp-hero-body">
            <div className="dp-hero-title-row">
              <h1 className="dp-name">{name}</h1>
              {hasVerifiedReg && (
                <StatusBadge
                  tone="success"
                  label="Registration verified"
                  icon={<ShieldCheck aria-hidden="true" />}
                />
              )}
            </div>

            {credentialLine && <p className="dp-cred-line">{credentialLine}</p>}

            <div className="dp-meta-row">
              {Number(doctor.experience_years) > 0 && (
                <span className="dp-meta-item">
                  <CalendarDays aria-hidden="true" />
                  <span>{doctor.experience_years} {doctor.experience_years === 1 ? 'year' : 'years'} experience</span>
                </span>
              )}

              {doc.reviews.count > 0 && doc.reviews.average != null && (
                <a
                  href="#reviews"
                  className="dp-rating-link"
                  onClick={() => setActiveSection('reviews')}
                >
                  <Star className="dp-star-icon" aria-hidden="true" />
                  <span>
                    {doc.reviews.average.toFixed(1)} ({doc.reviews.count}{' '}
                    {doc.reviews.count === 1 ? 'review' : 'reviews'})
                  </span>
                </a>
              )}

              {languages && (
                <span className="dp-meta-item">
                  <Globe aria-hidden="true" />
                  <span>{languages}</span>
                </span>
              )}
            </div>

            {regText && <p className="dp-reg-line">Reg. No. {regText}</p>}
          </div>
        </div>
      </div>

      <main className="dp-body">
        <div className="dp-shell dp-layout">
          <div className="dp-content-col">
            {sections.length > 0 && (
              <nav className="dp-section-nav" aria-label="Doctor profile sections">
                {sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="dp-nav-link"
                    aria-current={activeSection === section.id ? 'location' : undefined}
                    onClick={() => setActiveSection(section.id)}
                  >
                    {section.label}
                  </a>
                ))}
              </nav>
            )}

            <div className="dp-sections">
              {aboutLead && (
                <section id="about" className="dp-section" aria-labelledby="about-heading">
                  <div className="dp-section-header">
                    <h2 id="about-heading" className="dp-section-title">About</h2>
                  </div>
                  <p className="dp-prose">{aboutLead}</p>
                  {hasMoreBio && (
                    <>
                      {expandedBio && <p className="dp-prose">{doctor.about_biography}</p>}
                      <button
                        type="button"
                        className="dp-text-btn"
                        aria-expanded={expandedBio}
                        onClick={() => setExpandedBio((prev) => !prev)}
                      >
                        {expandedBio ? 'Read less' : 'Read more'}
                      </button>
                    </>
                  )}
                </section>
              )}

              {doctor.expertise.length > 0 && (
                <section id="services" className="dp-section" aria-labelledby="services-heading">
                  <div className="dp-section-header">
                    <h2 id="services-heading" className="dp-section-title">Services &amp; special interests</h2>
                  </div>
                  <ul className="dp-tag-list">
                    {doctor.expertise.map((item) => (
                      <li key={item} className="dp-tag">{item}</li>
                    ))}
                  </ul>
                </section>
              )}

              {hasHistory && (
                <section id="education" className="dp-section" aria-labelledby="education-heading">
                  <div className="dp-section-header">
                    <h2 id="education-heading" className="dp-section-title">Education &amp; experience</h2>
                  </div>
                  {doctor.education.length > 0 && (
                    <>
                      <h3 className="dp-subheading">Education</h3>
                      <ul className="dp-simple-list">
                        {doctor.education.map((entry, idx) => (
                          <li key={`edu-${idx}`} className="dp-simple-item">
                            <div className="dp-simple-primary">
                              <strong>{entry.degree}</strong>
                              {entry.college && <span>{entry.college}</span>}
                            </div>
                            {entry.year > 0 && <time className="dp-simple-year">{entry.year}</time>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {doctor.experience.length > 0 && (
                    <>
                      <h3 className="dp-subheading">Experience</h3>
                      <ul className="dp-simple-list">
                        {doctor.experience.map((entry, idx) => (
                          <li key={`exp-${idx}`} className="dp-simple-item">
                            <div className="dp-simple-primary">
                              <strong>{entry.role}</strong>
                              {entry.hospital && <span>{entry.hospital}</span>}
                            </div>
                            <span className="dp-simple-year">
                              {entry.from} – {entry.to ?? 'Present'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              )}

              {doc.clinics.length > 0 && (
                <section id="clinics" className="dp-section" aria-labelledby="clinics-heading">
                  <div className="dp-section-header">
                    <h2 id="clinics-heading" className="dp-section-title">
                      {doc.clinics.length === 1 ? 'Clinic' : 'Clinics'}
                    </h2>
                  </div>
                  <div className="dp-clinic-list">
                    {doc.clinics.map((clinic) => {
                      const destination =
                        clinic.lat != null && clinic.lng != null
                          ? `${clinic.lat},${clinic.lng}`
                          : clinic.address;
                      return (
                        <article key={clinic.facility_id} className="dp-clinic-row">
                          <div className="dp-clinic-head">
                            <span className="dp-clinic-icon" aria-hidden="true">
                              <MapPin />
                            </span>
                            <div className="dp-clinic-info">
                              <h3 className="dp-clinic-name">{clinic.name}</h3>
                              {clinic.address && <p className="dp-clinic-addr">{clinic.address}</p>}
                            </div>
                          </div>

                          {clinic.hours.length > 0 && (
                            <details className="dp-clinic-timings">
                              <summary>
                                <Clock aria-hidden="true" />
                                <span>Clinic timings</span>
                                <ChevronDown aria-hidden="true" />
                              </summary>
                              <dl className="dp-hours-grid">
                                {clinic.hours.map(({ day, open, close }) => (
                                  <div key={`${day}-${open}`} className="dp-hours-row">
                                    <dt>{day.toLowerCase()}</dt>
                                    <dd>
                                      {formatSlotTime(open)} – {formatSlotTime(close)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </details>
                          )}

                          <div className="dp-clinic-actions">
                            {destination && (
                              <a
                                className="vz-btn vz-btn--secondary"
                                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <Navigation aria-hidden="true" />
                                <span>Directions</span>
                              </a>
                            )}
                            {clinic.phone && (
                              <a
                                className="vz-btn vz-btn--secondary"
                                href={`tel:${clinic.phone.replace(/[^+\d]/g, '')}`}
                              >
                                <Phone aria-hidden="true" />
                                <span>Call clinic</span>
                              </a>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {doc.reviews.count > 0 && (
                <ReviewSection initial={doc.reviews} slug={slug} doctorName={name} />
              )}

              {hasFaq && (
                <section id="faq" className="dp-section" aria-labelledby="faq-heading">
                  <div className="dp-section-header">
                    <h2 id="faq-heading" className="dp-section-title">Frequently asked questions</h2>
                  </div>
                  <div>
                    {doc.faq!.map((item, idx) => (
                      <details key={idx} className="dp-faq-item">
                        <summary>
                          <span>{item.question}</span>
                          <ChevronDown aria-hidden="true" />
                        </summary>
                        <p>{item.answer}</p>
                      </details>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>

          <aside className="dp-rail-col" aria-label="Book an appointment">
            <div className="vz-card dp-book-card">
              <BookingPanel {...bookingPanelProps} />
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile sticky bottom bar opening the booking BottomSheet */}
      <div className="dp-mobile-bar">
        <StickyActionBar
          price={lowestFee != null ? `from ${rupees(lowestFee)}` : undefined}
          caption={
            selectedSlot
              ? `${dayLabel(selectedSlot.slot_date, { day: 'numeric', month: 'short' })}, ${timeLabel(selectedSlot)}`
              : doc.visits.length > 0
                ? 'Choose type, date & time'
                : 'Currently unavailable'
          }
          primaryLabel="Book appointment"
          disabled={doc.visits.length === 0}
          disabledReason="Online booking unavailable"
          onPrimary={() => setMobileBookOpen(true)}
        />
      </div>

      <footer className="dp-footer">
        <div className="dp-shell dp-footer-inner">
          <div className="dp-footer-brand">
            <Logo />
            <span>Powered by Vizito</span>
          </div>
          <div className="dp-footer-links">
            <button type="button" className="dp-text-btn" onClick={() => setLegal(privacyChoices)}>
              Privacy
            </button>
            <button type="button" className="dp-text-btn" onClick={() => setLegal(PATIENT_TERMS)}>
              Terms
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Booking Sheet */}
      <BottomSheet
        open={mobileBookOpen}
        onClose={() => setMobileBookOpen(false)}
        title="Book an appointment"
        subtitle={name}
        size="md"
      >
        <BookingPanel {...bookingPanelProps} inSheet />
      </BottomSheet>

      {/* Share Dialog (WhatsApp, Copy link, QR inside dialog) */}
      <BottomSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share profile"
        subtitle={`Share ${name}’s booking page.`}
        size="sm"
      >
        <div className="dp-share-sheet">
          <div className="dp-share-actions">
            <a
              className="vz-btn vz-btn--brand"
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <button type="button" className="vz-btn vz-btn--secondary" onClick={() => void handleCopy()}>
              <Link2 aria-hidden="true" />
              <span>Copy link</span>
            </button>
          </div>

          <div className="dp-share-url">
            <input
              type="text"
              readOnly
              value={currentUrl}
              aria-label="Doctor profile link"
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>

          {shareFeedback && (
            <p className="dp-share-feedback" role="status">
              {shareFeedback}
            </p>
          )}

          <div className="dp-share-qr">
            <QRCodeCanvas
              ref={qrRef}
              value={currentUrl}
              size={320}
              marginSize={4}
              title={`QR code for ${name}’s booking page`}
            />
            <p>Scan to open this booking page</p>
            <button type="button" className="dp-text-btn" onClick={handleDownloadQr}>
              Download QR
            </button>
          </div>
        </div>
      </BottomSheet>

      {legal && <TermsDialog doc={legal} onClose={() => setLegal(null)} />}
    </div>
  );
}

function DoctorPublicSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading doctor profile">
      <div className="dp-hero-wrap">
        <div className="dp-shell dp-skel-hero">
          <div className="vz-skel dp-skel-avatar" />
          <div className="dp-skel-lines">
            <LineSkeleton width="14rem" height={26} />
            <LineSkeleton width="10rem" height={16} />
            <LineSkeleton width="18rem" height={14} />
          </div>
        </div>
      </div>
      <div className="dp-body">
        <div className="dp-shell dp-layout">
          <div className="dp-content-col dp-skel-stack">
            <LineSkeleton width="8rem" height={18} />
            <LineSkeleton width="100%" height={14} />
            <LineSkeleton width="88%" height={14} />
            <LineSkeleton width="45%" height={14} />
          </div>
          <div className="dp-rail-col">
            <div className="vz-card dp-skel-card">
              <LineSkeleton width="11rem" height={20} />
              <SlotGridSkeleton slots={6} />
              <LineSkeleton width="100%" height={44} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DoctorPublicPage() {
  const { name = '' } = useParams();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ slug: string; state: 'ok' | 'missing' | 'error'; doc?: PublicDoctor }>();

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<{ data: PublicDoctor }>(`/patients/doctors/page/${encodeURIComponent(name)}`, {
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setResult({ slug: name, state: data.data?.doctor ? 'ok' : 'missing', doc: data.data });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ slug: name, state: error?.response?.status === 404 ? 'missing' : 'error' });
        }
      });
    return () => controller.abort();
  }, [name, retry]);

  if (result?.slug === name && result.doc && result.state === 'ok') {
    return <DoctorProfile key={name} initialDoc={result.doc} slug={name} />;
  }

  const state = result?.slug === name ? result.state : 'loading';
  return (
    <div className="dp">
      <header className="dp-topbar">
        <div className="dp-shell dp-topbar-inner">
          <Logo />
        </div>
      </header>
      <main className="dp-body">
        {state === 'loading' ? (
          <DoctorPublicSkeleton />
        ) : (
          <div className="dp-shell dp-state-wrap">
            {state === 'missing' ? (
              <EmptyState
                title="This doctor page is not available"
                description="The link may have changed or the profile is no longer published."
                secondaryAction={
                  <Link className="vz-btn vz-btn--brand" to="/find-doctors">
                    Search doctors
                  </Link>
                }
              />
            ) : (
              <ErrorState
                title="Could not load doctor profile"
                message="Check your connection and try again."
                onRetry={() => {
                  setResult(undefined);
                  setRetry((prev) => prev + 1);
                }}
                retryLabel="Try again"
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
