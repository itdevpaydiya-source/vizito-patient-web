import { NoticeToast } from '../../components/motion/Motion';
import { dedupeAddressParts } from '../../../utils/address';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Filter, MapPin, MoreVertical, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { hcMineApi, hcOrderApi, type HcOrder } from '../../../services/homecareHelper';
import { getProvidersApi } from '../../../services/patientHelper';
import type { ProviderItem } from '../../../services/types';
import { labError, rupees } from '../../../services/labHelper';
import ProviderImage from '../bookings/ProviderImage';
import BookingDialog from '../bookings/BookingDialog';
import { StateLoading, StateEmpty, StateError, StateFilteredEmpty, StateNotFound } from '../bookings/BookingStates';
import { dateLabel, timeLabel } from '../bookings/bookingsPresentation';
import {
  careGroups, careGroup, careStatus, careGroupLabels, nextCareVisit, carePlan, printCareDocument, type CareGroup,
} from './homeCareVisitsData';
import HomeCareVisitDetails, { AgencyCall, CarePaymentChip, CareLiveStatus } from './HomeCareVisitDetails';
import HomeCareVisitActions from './HomeCareVisitActions';
import TodayVisits from './TodayVisits';
import EnquiriesList from './components/EnquiriesList';
import { CareActionsChip } from './HomeCareCare';
import { OrderCard } from './HomeCareMine';
import EmergencySosSheet from './components/EmergencySosSheet';
import '../bookings/BookingsReference.css';
import '../labs/LabBookingsReference.css';
import './HomeCareVisits.css';
import { Tabs, TabsList, TabsTrigger } from '../../../components/ui/tabs';

type Filters = { category: string; plan: string; from: string; to: string };
const emptyFilters: Filters = { category: 'All', plan: 'All', from: '', to: '' };

// The "My care" hub (?tab=mine): one place for agency visits (single, course, 12h / 24h),
// doctor home visits (?view=doctor) and long-term quotes and care plans (?view=quotes).
type Section = 'visits' | 'doctor' | 'quotes';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'visits', label: 'Home care visits' },
  { id: 'doctor', label: 'Doctor visits' },
  { id: 'quotes', label: 'Quotes & care plans' },
];

export default function HomeCareVisits({ onBookAgain, doctorVisits }: { onBookAgain: (o: HcOrder) => void; doctorVisits: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const id = params.get('open');
  const view = params.get('view');
  const section: Section = view === 'doctor' || view === 'quotes' ? view : 'visits';
  const [orders, setOrders] = useState<HcOrder[]>([]);
  const [detail, setDetail] = useState<HcOrder | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [extraError, setExtraError] = useState('');
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState<'reschedule' | 'cancel' | null>(null);
  const [sosOpen, setSosOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  // Under "All", past groups show the first few; "Show all" reveals the rest (they used to start collapsed).
  const [showAll, setShowAll] = useState<Partial<Record<CareGroup, boolean>>>({});
  const tab = (careGroups.includes(params.get('status') as CareGroup) ? params.get('status') : 'all') as 'all' | CareGroup;
  const query = params.get('q') || '';
  const filters: Filters = {
    category: params.get('category') || 'All',
    plan: params.get('plan') || 'All',
    from: params.get('from') || '',
    to: params.get('to') || '',
  };

  const update = (values: Record<string, string>, replace = true) => {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.set('tab', 'mine');
    setParams(next, { replace });
  };

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setMissing(false);
    setDetail(null);
    const request = id
      ? hcOrderApi(id).then((o) => { if (alive) setDetail(o); })
      : hcMineApi().then(async (rows) => {
        // The list endpoint can omit phone / payments / timeline; fetch the full order when it does.
        const full = await Promise.all(rows.map((o) =>
          o.agency_phone !== undefined && Array.isArray(o.payments) && Array.isArray(o.timeline) ? Promise.resolve(o) : hcOrderApi(o.id)));
        if (alive) setOrders(full);
      });
    request
      .catch((e) => {
        if (!alive) return;
        if (id && (e as { response?: { status?: number } })?.response?.status === 404) setMissing(true);
        else setError(labError(e, 'Unable to load home care visits.'));
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);

  useEffect(() => load(), [load]);

  const loadProviders = useCallback(() => {
    setExtraError('');
    getProvidersApi('homecare').then(setProviders).catch(() => setExtraError('Unable to load agency images and reviews.'));
  }, []);
  useEffect(loadProviders, [loadProviders]);

  const open = (o: HcOrder, next?: 'reschedule' | 'cancel') => {
    setNotice('');
    setAction(next || null);
    update({ open: o.id }, false);
    setMenu(null);
  };
  const clear = () => {
    update({ status: '', q: '', category: '', plan: '', from: '', to: '' });
  };
  const changed = (message: string) => {
    setNotice(message);
    setAction(null);
    load();
  };
  const provider = (o: HcOrder) => providers.find((p) => p.id === o.agency_id);
  const download = (o: HcOrder) => {
    setMenu(null);
    try { printCareDocument(o); } catch (e) { setExtraError((e as Error).message); }
  };

  if (id) {
    return (
      <div className="booking-reference-page homecare-visits-page hc-ui hc-theme care-details-page">
        <header className="lab-detail-heading">
          <button aria-label="Back to my care" onClick={() => { setAction(null); update({ open: '', view: '' }); }}><ArrowLeft /></button>
          <h1>{missing ? 'Visit not found' : error ? 'Unable to load visit details' : 'Home care visit details'}</h1>
          {detail && <CareLiveStatus status={careStatus(detail)} />}
          {/* QA M1 (safety): SOS must be one tap away on any open booking, not inside a menu. */}
          {detail && !['COMPLETED', 'CANCELLED'].includes(detail.status) && (
            <button type="button" className="care-sos-button" data-testid="details-sos-btn" onClick={() => setSosOpen(true)}><ShieldAlert aria-hidden="true" />Emergency SOS</button>
          )}
        </header>
        {detail && sosOpen && (
          <EmergencySosSheet isOpen onClose={() => setSosOpen(false)} orderId={detail.id} agencyName={detail.agency_name || undefined}
            agencyPhone={(detail as any).agency_emergency_phone || (detail as any).branch_phone || undefined} patientName={detail.patient_name || undefined} />
        )}
        {extraError && (
          <p className="lab-action-error" role="alert">{extraError} <button className="booking-button" onClick={loadProviders}>Retry agency details</button></p>
        )}
        {loading ? <StateLoading layout="detail" />
          : error ? (
            <StateError
              title="Unable to load visit details"
              description="Something went wrong while fetching the visit details. Please try again."
              retry={load}
              back="/home-care"
              backLabel="Go to home care"
            />
          ) : missing ? (
            <StateNotFound
              title="Visit not found"
              description="This home care visit could not be found. It may have been cancelled or removed."
              back="/home-care"
              backLabel="Go to home care"
            >
              <Link className="booking-button" to="/home-care?tab=mine">View all bookings</Link>
            </StateNotFound>
          ) : detail && (
            <>
              {notice && <NoticeToast message={notice} />}
              <HomeCareVisitDetails
                key={detail.id}
                order={detail}
                logo={provider(detail)?.logo}
                rating={provider(detail)?.rating}
                onAction={setAction}
                onBookAgain={onBookAgain}
              />
              {view === 'care-tools' && (
                <section aria-label="Care plan and support">
                  <OrderCard o={detail} expanded toolsOnly onToggle={() => update({ view: '' })} onChanged={() => load()} onReload={load} onBookAgain={onBookAgain} />
                </section>
              )}
              {action && ((action === 'cancel' && detail.can_cancel) || (action === 'reschedule' && detail.can_reschedule)) && (
                <HomeCareVisitActions order={detail} action={action} onClose={() => setAction(null)} onChanged={changed} />
              )}
            </>
          )}
      </div>
    );
  }

  const counts = Object.fromEntries(careGroups.map((group) => [group, orders.filter((o) => careGroup(o) === group).length]));
  const filtered = orders
    .filter((o) => {
      const v = nextCareVisit(o);
      const date = v?.date || o.created_at.slice(0, 10);
      const text = [o.order_number, o.service_name, o.agency_name, ...o.visits.map((x) => x.professional?.name)].join(' ').toLowerCase();
      const planOk = filters.plan === 'All'
        || (filters.plan === 'single' ? o.kind === 'VISIT' && o.sessions === 1
          : filters.plan === 'course' ? o.kind === 'VISIT' && o.sessions > 1
            : filters.plan === String(o.shift_hours) && o.kind === 'SHIFT');
      return (!query || text.includes(query.toLowerCase()))
        && (filters.category === 'All' || o.category === filters.category)
        && planOk
        && (!filters.from || date >= filters.from)
        && (!filters.to || date <= filters.to);
    })
    .sort((a, b) => {
      const x = nextCareVisit(a);
      const y = nextCareVisit(b);
      return `${x?.date} ${x?.start_time}`.localeCompare(`${y?.date} ${y?.start_time}`);
    });

  return (
    <div className="booking-reference-page homecare-visits-page hc-ui hc-theme">
      <header className="care-list-header">
        <Link className="care-mobile-back" to="/bookings" aria-label="Back to bookings"><ArrowLeft /></Link>
        <div>
          <p className="booking-eyebrow">Home care</p>
          <h1>My care</h1>
          <p>Your home care visits, doctor home visits and long-term care quotes in one place.</p>
        </div>
        <Link className="booking-button primary" to="/home-care">
          <Plus /><span className="care-book-desktop">Book home care</span><span className="care-book-mobile">Book</span>
        </Link>
      </header>

      <Tabs value={section} onValueChange={(v) => update({ view: v === 'visits' ? '' : v })} className="hcm-sections">
        <TabsList aria-label="My care sections">
          {SECTIONS.map((s) => (
            <TabsTrigger key={s.id} value={s.id}>
              {s.label}{s.id === 'visits' && !loading && !error ? <span className="hc2-count">{orders.length}</span> : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {section === 'quotes' && <EnquiriesList initialEnquiryId={params.get('enquiry')} onQuoteAccepted={() => { update({ view: '', enquiry: '' }); load(); }} />}
      {section === 'doctor' && doctorVisits}

      {section === 'visits' && (
        <>
          {!loading && <TodayVisits />}
          <div className="hcm-status" role="group" aria-label="Home care visit status">
            {(['all', ...careGroups] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => update({ status: t === 'all' ? '' : t })}>
                {t === 'all' ? 'All' : careGroupLabels[t]} <span>{t === 'all' ? orders.length : counts[t]}</span>
              </button>
            ))}
          </div>

          <div className="lab-list-toolbar">
            <label className="booking-search">
              <Search />
              <input
                aria-label="Search home care visits"
                placeholder="Search service, agency, professional or booking ID"
                value={query}
                onChange={(e) => update({ q: e.target.value })}
              />
            </label>
            <button className="booking-button" aria-label="Filter home care visits" onClick={() => setFilterOpen(true)}><Filter /><span>Filter</span></button>
            <button className="booking-button lab-date-button" onClick={() => setFilterOpen(true)}>
              <CalendarDays />{filters.from || filters.to ? `${filters.from || 'From'} – ${filters.to || 'To'}` : 'Select date range'}
            </button>
          </div>

          {extraError && (
            <p role="alert" className="lab-action-error">{extraError} <button className="booking-button" onClick={loadProviders}>Retry agency details</button></p>
          )}

          {loading ? <StateLoading layout="rows" />
            : error ? (
              <StateError title="Unable to load home care visits" description="Something went wrong while fetching your visits. Please try again." retry={load} />
            ) : !orders.length ? (
              <StateEmpty
                art="homecare"
                title="No home care visits yet"
                description="Book nursing, physiotherapy or caregiver visits and manage them here."
              >
                <div className="booking-state-actions">
                  <Link className="booking-button primary" to="/home-care">Book home care</Link>
                  <Link className="booking-button" to="/healthcare-services">Explore services</Link>
                </div>
              </StateEmpty>
            ) : !filtered.some((o) => tab === 'all' || careGroup(o) === tab) ? (
              <StateFilteredEmpty clear={clear} title="No visits found" description="We couldn’t find any home care visits matching your filters.">
                <Link className="booking-button primary" to="/home-care">Book home care</Link>
              </StateFilteredEmpty>
            ) : (
              <div className="lab-order-groups">
                {careGroups.filter((g) => tab === 'all' || g === tab).map((group) => {
                  const rows = filtered.filter((o) => careGroup(o) === group);
                  // Only groups that have visits are shown, so the status pills are the one way to filter.
                  if (!rows.length) return null;
                  const capped = tab === 'all' && (group === 'completed' || group === 'cancelled') && !showAll[group] && rows.length > 3;
                  const shown = capped ? rows.slice(0, 3) : rows;
                  return (
                    <section key={group} aria-label={careGroupLabels[group]}>
                      {tab === 'all' && <h2 className="hcm-group">{careGroupLabels[group]} <span>{rows.length}</span></h2>}
                      {(
                        <div className="lab-order-list">
                          {shown.map((o) => (
                            <VisitCard
                              key={o.id}
                              o={o}
                              p={provider(o)}
                              menuOpen={menu === o.id}
                              onMenu={() => setMenu(menu === o.id ? null : o.id)}
                              onOpen={(next) => open(o, next)}
                              onCareTools={() => { open(o); update({ open: o.id, view: 'care-tools' }); }}
                              onDownload={() => download(o)}
                            />
                          ))}
                        </div>
                      )}
                      {capped && (
                        <button type="button" className="booking-button hcm-more" onClick={() => setShowAll((cur) => ({ ...cur, [group]: true }))}>Show all {rows.length} {careGroupLabels[group].toLowerCase()} visits</button>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
        </>
      )}

      {filterOpen && (
        <CareFilters
          value={filters}
          onClose={() => setFilterOpen(false)}
          onApply={(f) => {
            update({ category: f.category === 'All' ? '' : f.category, plan: f.plan === 'All' ? '' : f.plan, from: f.from, to: f.to });
            setFilterOpen(false);
          }}
        />
      )}
    </div>
  );
}

function VisitCard({ o, p, menuOpen, onMenu, onOpen, onCareTools, onDownload }: {
  o: HcOrder; p?: ProviderItem; menuOpen: boolean; onMenu: () => void;
  onOpen: (next?: 'reschedule' | 'cancel') => void; onCareTools: () => void; onDownload: () => void;
}) {
  const v = nextCareVisit(o);
  const pro = v?.professional;
  return (
    <article className="care-visit-card" data-care-order-id={o.id}>
      <div className="care-card-service">
        <ProviderImage type="homecare" service name={o.service_name} url={p?.logo} />
        <div>
          <h2>{o.service_name}</h2>
          <p>{o.agency_name}{o.branch_name && ` · ${o.branch_name}`}</p>
          {p?.rating && p.rating.count > 0 && <p className="care-rating">★ {p.rating.average.toFixed(1)} ({p.rating.count} reviews)</p>}
          <span className="care-plan-chip">
            {o.long_term ? `Cycle ${o.long_term.cycle_no} of ${o.long_term.total_cycles} · ${carePlan(o)}` : carePlan(o)}
          </span>
          {o.long_term?.coverage && (
            <p className="text-xs font-bold text-teal-900 mt-1" data-testid="visit-card-coverage">
              {o.long_term.coverage.summary} ({o.long_term.coverage.covered_days}/{o.long_term.coverage.total_days})
              {o.long_term.coverage.renewal_ended ? ' · Care ends after this cycle' : ''}
            </p>
          )}
        </div>
      </div>
      <div className="care-card-professional">
        <ProviderImage type="doctor" name={pro?.name} />
        <div>
          {pro ? (
            <>
              <strong>{pro.name}</strong>
              <p>{pro.role_label}</p>
              {pro.experience_years != null && <p>{pro.experience_years} years experience</p>}
            </>
          ) : <p>Professional will be assigned</p>}
        </div>
      </div>
      <div className="care-card-status">
        <CareLiveStatus status={careStatus(o)} />
        <CareActionsChip o={o} />
        <div><CarePaymentChip order={o} /><strong>{rupees(o.total_amount)}</strong></div>
      </div>
      <footer>
        <div className="care-card-date">
          <CalendarDays />
          <span>
            {v ? dateLabel(v.date) : 'Date not provided'}
            <small>{v ? `${timeLabel(v.start_time)} – ${timeLabel(v.end_time)}${v.ends_next_day ? ' (next day)' : ''}` : ''}</small>
          </span>
        </div>
        <div className="care-card-place"><MapPin /><span>{dedupeAddressParts(o.address, o.pincode)}</span></div>
        <div className="care-card-actions">
          <button className="booking-button" onClick={() => onOpen()}>View details</button>
          {o.can_reschedule && <button className="booking-button" onClick={() => onOpen('reschedule')}>Reschedule</button>}
          {v && ['ON_THE_WAY', 'ARRIVED'].includes(v.status) && (
            <span className="care-track-status"><MapPin />{v.status === 'ON_THE_WAY' ? 'Professional is on the way' : 'Professional has arrived'}</span>
          )}
          <AgencyCall order={o} />
          <div className="care-menu">
            <button className="booking-button" aria-label={`More options for ${o.order_number}`} aria-expanded={menuOpen} onClick={onMenu}><MoreVertical /></button>
            {menuOpen && (
              <div className="lab-options">
                {o.agency_phone && <a className="care-mobile-call" href={`tel:${o.agency_phone}`}>Call agency</a>}
                {o.can_cancel && <button onClick={() => onOpen('cancel')}>Cancel booking</button>}
                <button onClick={onCareTools}>Care plan &amp; support</button>
                <button onClick={onDownload}>{['PAID', 'REFUNDED'].includes(o.payment_status || '') ? 'Download receipt' : 'Download booking slip'}</button>
              </div>
            )}
          </div>
        </div>
      </footer>
    </article>
  );
}

function CareFilters({ value, onClose, onApply }: { value: Filters; onClose: () => void; onApply: (f: Filters) => void }) {
  const [draft, setDraft] = useState(value);
  const badRange = !!draft.from && !!draft.to && draft.from > draft.to;
  return (
    <BookingDialog label="Filter home care visits" className="booking-filter" onClose={onClose}>
      <header><h2>Filter visits</h2><button aria-label="Close filters" onClick={onClose}><X /></button></header>
      <div className="booking-filter-body">
        <fieldset>
          <legend>Service type</legend>
          <div className="booking-chips">
            {[['All', 'All'], ['NURSING', 'Nursing'], ['PHYSIOTHERAPY', 'Physiotherapy'], ['CAREGIVER', 'Caregiver']].map(([v, label]) => (
              <button aria-pressed={draft.category === v} key={v} onClick={() => setDraft({ ...draft, category: v })}>{label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Plan</legend>
          <div className="booking-chips">
            {[['All', 'All'], ['single', 'Single visit'], ['course', 'Course'], ['12', '12-hour care'], ['24', '24-hour care']].map(([v, label]) => (
              <button aria-pressed={draft.plan === v} key={v} onClick={() => setDraft({ ...draft, plan: v })}>{label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Date range</legend>
          <div className="booking-date-inputs">
            {(['from', 'to'] as const).map((k) => (
              <label key={k}>
                <span>{k === 'from' ? 'From date' : 'To date'}</span>
                <input type="date" aria-label={k === 'from' ? 'From date' : 'To date'} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
                <CalendarDays />
              </label>
            ))}
          </div>
        </fieldset>
        {badRange && <p role="alert">To date must be on or after From date.</p>}
      </div>
      <footer>
        <button className="booking-button" onClick={() => setDraft(emptyFilters)}>Clear</button>
        <button className="booking-button primary" disabled={badRange} onClick={() => onApply(draft)}>Apply</button>
      </footer>
    </BookingDialog>
  );
}
