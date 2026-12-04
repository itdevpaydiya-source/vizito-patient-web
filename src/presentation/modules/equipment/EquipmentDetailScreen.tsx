import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  MapPin,
  Minus,
  Phone,
  Plus,
  ShieldCheck,
  Star,
  Truck,
} from 'lucide-react';
import MediaImage from '../../components/MediaImage';
import type { PatientEquipmentItem, RentalQuote } from './types';
import { equipmentService } from './equipmentService';
import { getPatientProfileApi, type PatientAddress } from '../../../services/patientHelper';
import { calculateAddressDistanceKm } from './distanceUtils';
import { PartnerProfileModal, type InitialPartnerInfo } from './PartnerProfileModal';
import { useSearchArea } from '../../../services/location';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import { formatInr, pluralize } from './components/rentalUiUtils';
import {
  bestPerPartner,
  displayName,
  fitsDuration,
  isInStock,
  offerTotal,
  productKey,
  rankOffers,
} from './components/productGroup';

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};
const span = (a: string, b: string) =>
  Math.max(1, Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86400000));

const categoryLabel = (raw?: string) => {
  const c = String(raw || '').toUpperCase();
  if (c === 'OXYGEN' || c === 'RESPIRATORY') return 'Respiratory & Oxygen';
  if (c === 'BED' || c === 'HOSPITAL_BEDS') return 'Hospital Beds';
  if (c === 'MOBILITY') return 'Mobility Aids';
  if (c === 'MONITOR' || c === 'MONITORING') return 'Patient Monitors';
  return 'Medical Equipment';
};

interface DetailLoadState {
  id: string;
  version: number;
  status: 'loading' | 'ready' | 'error' | 'missing';
  item: PatientEquipmentItem | null;
}

/**
 * Patient equipment detail view with responsive pricing calculator, safety notes, and provider details.
 */
export const EquipmentDetailScreen: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const searchPin = useSearchArea()?.pincode || '';
  const pin = /^\d{6}$/.test(searchPin) ? searchPin : '';

  const [loadState, setLoadState] = useState<DetailLoadState>({
    id: '',
    version: -1,
    status: 'loading',
    item: null,
  });
  const [version, setVersion] = useState(0);
  const [image, setImage] = useState(0);
  const [partner, setPartner] = useState<InitialPartnerInfo | null>(null);
  const [patientAddress, setPatientAddress] = useState<PatientAddress | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [catalogue, setCatalogue] = useState<PatientEquipmentItem[]>([]);
  const topRef = useRef<HTMLDivElement>(null);
  const [partnerSheetOpen, setPartnerSheetOpen] = useState(false);
  const [partnerSort, setPartnerSort] = useState<'cheapest' | 'nearest'>('cheapest');

  // Switching to another offer reuses this screen: reset per-listing state and jump back to the top
  // so the patient sees the newly selected partner instead of the unchanged bottom of the page.
  useEffect(() => {
    setImage(0);
    setQuantity(1);
    setPartnerSheetOpen(false);
    topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [id]);

  useEffect(() => {
    if (!pin) return;
    let live = true;
    equipmentService
      .loadCatalogue(undefined, pin)
      .then((x) => {
        if (live) setCatalogue(x.filter((i) => !i.approvalStatus || i.approvalStatus === 'approved'));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pin]);

  const today = dayKey(new Date());
  const [start, setStart] = useState(addDays(today, 1));
  const [end, setEnd] = useState(addDays(today, 8));

  useEffect(() => {
    if (!id) return;
    let live = true;
    equipmentService
      .getEquipmentById(id, pin || undefined)
      .then((x) => {
        if (live) {
          setLoadState({
            id,
            version,
            status: x ? 'ready' : 'missing',
            item: x,
          });
        }
      })
      .catch(() => {
        if (live) {
          setLoadState({
            id,
            version,
            status: 'error',
            item: null,
          });
        }
      });
    return () => {
      live = false;
    };
  }, [id, version, pin]);

  useEffect(() => {
    getPatientProfileApi()
      .then((p) => {
        const chosen =
          p?.addresses?.find((a) => a.isDefault) ||
          p?.addresses?.[0] ||
          null;
        setPatientAddress(chosen);
      })
      .catch(() => undefined);
  }, []);

  const isCurrentLoad = loadState.id === id && loadState.version === version;
  const state = isCurrentLoad ? loadState.status : 'loading';
  const item = isCurrentLoad ? loadState.item : null;

  // Same product listed by other partners (or as a separate listing) — compare in one place.
  const otherOffers = useMemo(() => {
    if (!item) return [];
    const k = productKey(item);
    return catalogue
      .filter((x) => x.id !== item.id && productKey(x) === k)
      .sort((a, b) => Number(isInStock(b)) - Number(isInStock(a)) || a.dailyRate - b.dailyRate);
  }, [catalogue, item]);

  const images = useMemo(
    () =>
      item
        ? [item.imageUrl, ...(item.additionalImages || [])].filter(
            (x, i, a) => Boolean(x) && a.indexOf(x) === i
          )
        : [],
    [item]
  );

  const distance = useMemo(
    () =>
      item
        ? calculateAddressDistanceKm(
            patientAddress
              ? {
                  latitude: patientAddress.pin?.lat,
                  longitude: patientAddress.pin?.lng,
                  pincode: patientAddress.pincode,
                  text: [patientAddress.addressLine1, patientAddress.addressLine2, patientAddress.city]
                    .filter(Boolean)
                    .join(' '),
                }
              : null,
            {
              latitude: item.providerLatitude,
              longitude: item.providerLongitude,
              pincode: item.providerZipcode,
              text: item.providerAddress || item.providerLocation,
            }
          )
        : null,
    [item, patientAddress]
  );

  if (state === 'loading') {
    return (
      <div className="max-w-7xl mx-auto py-8 space-y-4" aria-busy="true" aria-label="Loading equipment details">
        <div className="h-6 w-56 animate-pulse rounded bg-[#F5ECE3]" />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_380px]">
          <div className="h-96 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
          <div className="h-96 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="max-w-lg mx-auto py-8">
        <RentalStateCard
          tone="error"
          icon={<AlertCircle className="w-6 h-6" />}
          title="Unable to load equipment"
          description="Please retry loading the equipment details."
          actionLabel="Retry"
          onAction={() => setVersion((v) => v + 1)}
          secondaryLabel="Back to equipment"
          onSecondaryAction={() => navigate('/equipment-rental')}
        />
      </div>
    );
  }

  if (state === 'missing' || !item) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <RentalStateCard
          icon={<AlertCircle className="w-6 h-6" />}
          title="Equipment not found"
          description="This item is no longer available in the approved rental catalogue."
          actionLabel="Back to equipment"
          onAction={() => navigate('/equipment-rental')}
        />
      </div>
    );
  }

  const duration = span(start, end);
  const stock = item.availableStock ?? item.totalStock ?? 1;
  const out = item.isAvailable === false || stock <= 0;
  const invalid = duration < item.minDurationDays || duration > item.maxDurationDays;
  const rentalFee = item.dailyRate * duration * quantity;
  const deliveryFee = item.deliveryFee ?? 250;
  const total = rentalFee + deliveryFee;

  const provider = {
    id: item.providerId || '',
    name: item.providerName || 'Provider name unavailable',
    verified: Boolean(item.providerVerified),
    location: item.providerLocation || item.providerAddress || 'Location unavailable',
    distanceText: distance != null ? `${distance} km away` : 'Distance unavailable',
    distanceKm: distance ?? undefined,
    rentalPrice: item.dailyRate,
    deposit: item.securityDeposit,
    image: item.providerLogo || '',
  };

  const proceed = () => {
    if (out || invalid || quantity > stock) return;
    const quote: RentalQuote = {
      equipmentId: item.id,
      startDate: start,
      endDate: end,
      durationDays: duration,
      dailyRate: item.dailyRate,
      securityDeposit: item.securityDeposit * quantity,
      rentalFee,
      deliveryFee,
      totalOrderValue: total,
      depositNotice:
        'Refundable deposit is paid online with the order and refunded after the return inspection.',
    };
    navigate('/equipment-rental/checkout', { state: { item, quote, provider, quantity } });
  };

  const openPartner = () =>
    item.providerName &&
    setPartner({
      providerId: item.providerId,
      name: item.providerName,
      address: item.providerAddress,
      location: item.providerLocation,
      phone: item.providerPhone,
      email: item.providerEmail,
      logo: item.providerLogo,
      banner: item.providerBanner,
      rating: item.rating,
      reviewCount: item.reviewCount,
      rentalPrice: item.dailyRate,
      verified: item.providerVerified,
    });

  const savedAddressText = patientAddress
    ? [
        patientAddress.addressLine1,
        patientAddress.addressLine2,
        patientAddress.city,
        patientAddress.pincode,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  const offerKm = (o: PatientEquipmentItem) =>
    patientAddress
      ? calculateAddressDistanceKm(
          {
            latitude: patientAddress.pin?.lat,
            longitude: patientAddress.pin?.lng,
            pincode: patientAddress.pincode,
            text: [patientAddress.addressLine1, patientAddress.addressLine2, patientAddress.city].filter(Boolean).join(' '),
          },
          {
            latitude: o.providerLatitude,
            longitude: o.providerLongitude,
            pincode: o.providerZipcode,
            text: o.providerAddress || o.providerLocation,
          }
        )
      : null;

  // Same product across partners: each partner collapsed to its best branch for these dates.
  const allOffers = [item, ...otherOffers];
  const partnerOptions = bestPerPartner(allOffers, duration, quantity, offerKm);
  const best = rankOffers(allOffers, duration, quantity, offerKm)[0];
  const bookable = (o: PatientEquipmentItem) =>
    isInStock(o) && fitsDuration(o, duration) && (o.availableStock == null || o.availableStock >= quantity);
  const isBest = !best || best.id === item.id || offerTotal(best, duration, quantity) >= offerTotal(item, duration, quantity);
  const cheaper = !isBest && best && bookable(best) ? best : null;
  const sortedPartners =
    partnerSort === 'nearest'
      ? [...partnerOptions].sort((a, b) => (offerKm(a) ?? Infinity) - (offerKm(b) ?? Infinity))
      : partnerOptions;

  return (
    <div ref={topRef} className="min-w-0 space-y-4 pb-12 max-w-7xl mx-auto scroll-mt-4">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: item.name },
        ]}
      />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_390px]">
        {/* Left Main Content Stack */}
        <div className="min-w-0 space-y-4">
          {/* Overview Hero Card */}
          <section className="flex flex-col gap-5 rounded-2xl border border-[#E7DDD3] bg-white p-5 sm:p-6 md:flex-row md:items-start shadow-2xs">
            <div className="w-full md:w-[270px] lg:w-[290px] shrink-0 space-y-2.5">
              <EquipmentMediaBox
                src={images[image] || item.imageUrl}
                name={item.name}
                category={item.mediaCategory}
                fit="cover"
                className="aspect-[4/3] w-full"
              />
              {images.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {images.slice(0, 5).map((src, i) => (
                    <button
                      key={`${src}-${i}`}
                      type="button"
                      aria-label={`View image ${i + 1}`}
                      onClick={() => setImage(i)}
                      className={`aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-lg border-2 cursor-pointer transition-colors ${
                        image === i ? 'border-[#B45F28]' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <MediaImage
                        kind="equipment"
                        category={item.mediaCategory}
                        src={src}
                        name=""
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 flex flex-col gap-3.5">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#9C4119]">
                  {categoryLabel(item.mediaCategory)}
                </p>
                <h1 className="mt-1 text-2xl font-extrabold text-slate-900 leading-tight tracking-tight">
                  {displayName(item.name)}
                </h1>
                {(item.manufacturer || item.modelNumber) && (
                  <p className="mt-1 text-sm sm:text-base text-slate-600 font-medium">
                    {[item.manufacturer, item.modelNumber].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {item.isAvailable !== false && stock > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>
                      Available now
                      {item.availableStock != null
                        ? ` · ${pluralize(item.availableStock, 'unit')}`
                        : ''}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-800">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Currently out of stock</span>
                  </span>
                )}

                {item.rating > 0 && item.reviewCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF7F1] border border-[#F3DEC9] px-3 py-1 text-xs text-slate-800">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                    <strong>{item.rating.toFixed(1)}</strong>
                    <span className="text-slate-600">({pluralize(item.reviewCount, 'review')})</span>
                  </span>
                )}

                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-[#FAF7F4] px-3 py-1 text-xs font-semibold text-slate-700">
                  <Clock className="h-3.5 w-3.5 text-[#9C4119]" aria-hidden="true" />
                  <span>
                    {item.maxDurationDays
                      ? `${item.minDurationDays}–${item.maxDurationDays} days rental`
                      : `Min ${pluralize(item.minDurationDays, 'day')}`}
                  </span>
                </span>
              </div>

              {item.fullDescription && (
                <p className="text-sm leading-relaxed text-slate-600">
                  {item.fullDescription}
                </p>
              )}

              <div className="mt-auto rounded-xl border border-[#F0DFCF] bg-[#FDF7F1]/75 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-1">
                  <strong className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tabular-nums">
                    {formatInr(item.dailyRate)}
                  </strong>
                  <span className="text-sm text-slate-600 font-medium">/ day</span>
                </div>
                <div className="text-left">
                  <p className="text-xs font-bold text-slate-900">
                    Refundable deposit: <span className="tabular-nums">{formatInr(item.securityDeposit)}</span>
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Paid online with the order · refunded after inspection
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* What's Included */}
          {item.includedAccessories.length > 0 && (
            <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs">
              <h2 className="text-base font-extrabold text-slate-900">What’s included</h2>
              <div
                className={`mt-3 grid gap-2.5 ${
                  item.includedAccessories.length === 1
                    ? 'grid-cols-1'
                    : item.includedAccessories.length === 2
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {item.includedAccessories.map((x, idx) => (
                  <div
                    key={`${idx}-${x}`}
                    className="flex items-center gap-2 rounded-xl bg-[#FAF7F4] border border-[#EFE6DD] p-3 text-sm text-slate-800 font-medium"
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>{x}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Specifications — compact 2–3 column metric tiles instead of wide empty-center rows */}
          {item.specifications.length > 0 && (
            <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs">
              <h2 className="text-base font-extrabold text-slate-900">Specifications</h2>
              <dl
                className={`mt-3 grid gap-3 ${
                  item.specifications.length === 1
                    ? 'grid-cols-1'
                    : item.specifications.length === 2
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {item.specifications.map((s, idx) => (
                  <div
                    key={`${idx}-${s.label}`}
                    className="rounded-xl border border-[#EFE6DD] bg-[#FAF7F4]/70 px-4 py-3"
                  >
                    <dt className="text-xs font-medium text-slate-600">{s.label}</dt>
                    <dd className="mt-0.5 text-sm font-extrabold text-slate-900">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {/* Safety, Sanitation & Usage Notes */}
          {(item.safetyGuidelines.length > 0 || item.clinicalUsageNotice) && (
            <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-3">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Safety &amp; usage notes</span>
              </h2>
              {item.safetyGuidelines.length > 0 && (
                <ul className="space-y-2 text-sm text-slate-700">
                  {item.safetyGuidelines.map((x, idx) => (
                    <li key={`${idx}-${x}`} className="flex items-start gap-2.5">
                      <CheckCircle2 className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{x}</span>
                    </li>
                  ))}
                </ul>
              )}
              {item.clinicalUsageNotice && (
                <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span className="font-medium">{item.clinicalUsageNotice}</span>
                </div>
              )}
            </section>
          )}

          {/* Best price for the patient's dates — the system picks partner + branch */}
          {(partnerOptions.length > 1 || cheaper) && (
            <section className="rounded-2xl border border-[#E7DDD3] bg-white p-4 shadow-2xs space-y-2">
              {isBest && partnerOptions.length > 1 ? (
                <p className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Best price for your dates
                  <span className="font-medium text-slate-500">
                    · compared across {pluralize(partnerOptions.length, 'partner')}
                  </span>
                </p>
              ) : cheaper ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">
                  <p className="flex-1 text-sm text-amber-900">
                    <strong>Save {formatInr(offerTotal(item, duration, quantity) - offerTotal(cheaper, duration, quantity))}</strong>{' '}
                    — {cheaper.providerName || 'another partner'} offers these dates for{' '}
                    <strong className="tabular-nums">{formatInr(offerTotal(cheaper, duration, quantity))}</strong>
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/equipment-rental/item/${cheaper.id}`, { replace: true })}
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#B45F28] px-4 text-xs font-bold text-white hover:bg-[#93491D] cursor-pointer"
                  >
                    Switch
                  </button>
                </div>
              ) : null}
              {partnerOptions.length > 1 && (
              <button
                type="button"
                onClick={() => setPartnerSheetOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-bold text-[#9C4119] hover:underline cursor-pointer"
              >
                Change partner ({partnerOptions.length} available)
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              )}
            </section>
          )}

          {/* Provider Card */}
          {item.providerName && (
            <section className="flex flex-col gap-4 rounded-2xl border border-[#E7DDD3] bg-white p-5 sm:flex-row sm:items-center shadow-2xs">
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <EquipmentMediaBox
                  src={item.providerLogo}
                  name={item.providerName}
                  kind="business"
                  businessType="equipment"
                  fit="cover"
                  className="h-14 w-14 rounded-xl shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-500">
                    Rental Provider
                  </p>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    <h2 className="text-base font-extrabold text-slate-900 truncate">{item.providerName}</h2>
                    {item.providerVerified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 shrink-0">
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        Verified
                      </span>
                    )}
                  </div>
                  {(item.providerLocation || item.providerAddress || distance != null) && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 text-[#9C4119] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {[
                          item.providerLocation || item.providerAddress || 'Address on file',
                          distance != null ? `${distance} km approx.` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={openPartner}
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] rounded-xl border border-[#E7DDD3] bg-[#FDF7F1]/70 hover:bg-[#FDF7F1] px-4 py-2 text-sm font-bold text-[#9C4119] transition-colors cursor-pointer"
                >
                  <span>View provider details</span>
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
                {item.providerPhone && (
                  <a
                    href={`tel:${item.providerPhone}`}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-[#B45F28] px-4 py-2 text-sm font-bold text-[#9C4119] hover:bg-[#FDF7F1] transition-colors"
                  >
                    <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Call</span>
                  </a>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Right Sticky Booking Calculator & Policy */}
        <aside className="space-y-4 xl:sticky xl:top-4">
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900">Book this equipment</h2>

            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-bold text-slate-800 block">
                  <span>Start date</span>
                  <input
                    type="date"
                    min={today}
                    value={start}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setStart(nextStart);
                      if (nextStart && span(nextStart, end) < item.minDurationDays) {
                        setEnd(addDays(nextStart, item.minDurationDays));
                      }
                    }}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </label>
                <label className="text-xs font-bold text-slate-800 block">
                  <span>Return date</span>
                  <input
                    type="date"
                    min={addDays(start, item.minDurationDays)}
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </label>
              </div>

              <div
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                  invalid
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-[#EFE6DD] bg-[#FAF7F4] text-slate-700'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Calendar className="h-3.5 w-3.5 text-[#9C4119]" aria-hidden="true" />
                  <span>Rental period</span>
                </span>
                <span className="font-bold tabular-nums">
                  {pluralize(duration, 'day')} selected
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <span className="block text-xs font-bold text-slate-800">Quantity</span>
                {item.availableStock != null && (
                  <small className="block text-xs text-slate-500">
                    Available: {pluralize(item.availableStock, 'unit')}
                  </small>
                )}
              </div>
              <div className="inline-flex items-center rounded-xl border border-slate-300 overflow-hidden bg-white">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((q) => q - 1)}
                  className="inline-flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="w-10 text-center text-sm font-extrabold text-slate-900 tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={quantity >= stock}
                  onClick={() => setQuantity((q) => q + 1)}
                  className="inline-flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#EFE6DD] bg-[#FAF7F4] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  {savedAddressText ? 'Delivering to' : 'Fulfilment'}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-[#9C4119]">
                  <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Provider delivery</span>
                </span>
              </div>
              <p className="flex items-start gap-1.5 text-slate-700 leading-relaxed">
                <MapPin className="h-3.5 w-3.5 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {savedAddressText || 'Doorstep delivery and collection arranged directly by the provider.'}
                </span>
              </p>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3.5 text-sm">
              <p className="flex justify-between gap-3 text-slate-700">
                <span>
                  Rental ({formatInr(item.dailyRate)} × {pluralize(duration, 'day')} × {quantity})
                </span>
                <strong className="text-slate-900 tabular-nums shrink-0">{formatInr(rentalFee)}</strong>
              </p>
              <p className="flex justify-between gap-3 text-slate-700">
                <span>Delivery fee</span>
                <strong className="text-slate-900 tabular-nums shrink-0">{formatInr(deliveryFee)}</strong>
              </p>
              <p className="flex justify-between gap-3 border-t border-slate-200 pt-2.5 text-base font-extrabold text-slate-900">
                <span>Total (excluding deposit)</span>
                <span className="tabular-nums shrink-0">{formatInr(total)}</span>
              </p>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong className="font-bold">
                  Refundable deposit: {formatInr(item.securityDeposit * quantity)}
                </strong>
                <p className="text-amber-900 mt-0.5">Paid online with the order · refunded on return.</p>
              </div>
            </div>

            {invalid && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                Choose between {item.minDurationDays} and {item.maxDurationDays} rental days.
              </p>
            )}

            <button
              type="button"
              disabled={out || invalid || quantity > stock}
              title={
                out
                  ? 'This item is currently out of stock'
                  : invalid
                  ? 'Choose a valid rental period'
                  : undefined
              }
              onClick={proceed}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#B45F28] px-4 py-3 text-sm font-bold text-white hover:bg-[#93491D] disabled:bg-slate-200 disabled:text-slate-600 transition-colors cursor-pointer"
            >
              Continue to checkout
            </button>
          </section>

          <section className="rounded-2xl border border-[#E7DDD3] bg-[#FDFCFB] p-4 shadow-2xs">
            <h2 className="text-sm font-extrabold text-slate-900">Rental policy</h2>
            <ul className="mt-2.5 space-y-2 text-xs text-slate-600">
              <li className="flex items-start gap-2">
                <Info className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>Deposit is returned after inspection if equipment is in good condition.</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>Extensions depend on availability.</span>
              </li>
              <li className="flex items-start gap-2">
                <Calendar className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>Pickup is arranged for the selected return date.</span>
              </li>
            </ul>
          </section>
        </aside>
      </div>

      {partnerSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a rental partner"
          onClick={() => setPartnerSheetOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Choose a rental partner</h2>
                <p className="text-xs text-slate-500">
                  Totals for {pluralize(duration, 'day')} × {quantity}, including delivery. Deposit is separate.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPartnerSheetOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 flex gap-2" role="group" aria-label="Sort partners">
              {(['cheapest', 'nearest'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={partnerSort === k}
                  onClick={() => setPartnerSort(k)}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold cursor-pointer ${
                    partnerSort === k ? 'border-[#B45F28] bg-[#FDF7F1] text-[#93491D]' : 'border-slate-200 text-slate-700'
                  }`}
                >
                  {k === 'cheapest' ? 'Cheapest' : 'Nearest'}
                </button>
              ))}
            </div>
            <ul className="mt-3 divide-y divide-[#F0E6DC]">
              {sortedPartners.map((o) => {
                const km = offerKm(o);
                const current = o.id === item.id;
                const why = !isInStock(o)
                  ? 'Out of stock'
                  : !fitsDuration(o, duration)
                  ? `Rents ${o.minDurationDays}–${o.maxDurationDays || '∞'} days only`
                  : o.availableStock != null && o.availableStock < quantity
                  ? `Only ${o.availableStock} available`
                  : '';
                return (
                  <li key={o.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <span className="truncate">{o.providerName || 'Rental partner'}</span>
                        {o.providerVerified && (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-label="Verified provider" />
                        )}
                        {best && o.id === best.id && !why && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            Best price
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-600">
                        <strong className="text-slate-900 tabular-nums">{formatInr(offerTotal(o, duration, quantity))}</strong>{' '}
                        total · {formatInr(o.dailyRate)}/day · deposit {formatInr(o.securityDeposit)}
                        {km != null ? ` · ${km} km` : ''}
                      </p>
                      {why && <p className="text-[11px] font-semibold text-rose-700">{why}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={current || Boolean(why)}
                      onClick={() => navigate(`/equipment-rental/item/${o.id}`, { replace: true })}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-[#B45F28] px-4 text-xs font-bold text-[#9C4119] hover:bg-[#FDF7F1] disabled:border-slate-200 disabled:text-slate-500 cursor-pointer"
                    >
                      {current ? 'Selected' : 'Choose'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <PartnerProfileModal
        isOpen={Boolean(partner)}
        onClose={() => setPartner(null)}
        partner={partner}
      />
    </div>
  );
};

export default EquipmentDetailScreen;
