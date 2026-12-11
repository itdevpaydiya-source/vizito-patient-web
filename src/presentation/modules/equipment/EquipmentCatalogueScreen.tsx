import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Box,
  ChevronRight,
  ClipboardList,
  Clock,
  Headphones,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Truck,
  X,
} from 'lucide-react';
import ThemedSelect from '../../components/forms/ThemedSelect';
import LocationBar from '../../components/location/LocationBar';
import VizitoPagination from '../../components/navigation/VizitoPagination';
import { useVizitoPagination } from '../../components/navigation/useVizitoPagination';
import { formatDistance, metresBetween, useSearchArea } from '../../../services/location';
import type { PatientEquipmentItem, PatientRentalOrder } from './types';
import { equipmentService } from './equipmentService';
import { PartnerProfileModal, type InitialPartnerInfo } from './PartnerProfileModal';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import { formatInr, formatRentalDate, pluralize } from './components/rentalUiUtils';
import {
  DEFAULT_RENTAL_DAYS,
  displayName,
  groupProducts,
  isInStock,
  offerTotal,
  rankOffers,
} from './components/productGroup';

type SortKey = 'recommended' | 'nearest' | 'price_asc' | 'price_desc';

const LABELS: Record<string, string> = {
  OXYGEN: 'Oxygen equipment',
  RESPIRATORY: 'Respiratory',
  BED: 'Hospital beds',
  HOSPITAL_BEDS: 'Hospital beds',
  MOBILITY: 'Mobility',
  MONITOR: 'Monitors',
  MONITORING: 'Monitors',
  OTHER: 'Other',
};

const keyOf = (x: PatientEquipmentItem) =>
  String(x.mediaCategory || x.category || 'OTHER').toUpperCase();

const labelOf = (k: string) =>
  LABELS[k] ||
  k
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

const visualCategoryOf = (x: PatientEquipmentItem): string => {
  const raw = keyOf(x);
  if (raw !== 'OTHER') return raw;
  const text = `${x.name || ''} ${x.shortDescription || ''}`.toLowerCase();
  if (/oxygen|concentrator|cpap|bipap|nebuliz|suction|ventilat/.test(text)) return 'OXYGEN';
  if (/bed|fowler|mattress|cot|recliner/.test(text)) return 'BED';
  if (/wheelchair|walker|crutch|commode|cane|stick|mobility|rollator/.test(text)) return 'MOBILITY';
  if (/monitor|oximeter|bp\b|ecg|thermometer|glucometer|infusion|pump/.test(text)) return 'MONITOR';
  return raw;
};

/**
 * Equipment rental catalogue screen with area-filtered browsing, filters, and active rental summary.
 */
export const EquipmentCatalogueScreen: React.FC = () => {
  const navigate = useNavigate();
  const area = useSearchArea();
  const pin = /^\d{6}$/.test(area?.pincode || '') ? area!.pincode! : '';

  const [items, setItems] = useState<PatientEquipmentItem[]>([]);
  const [loading, setLoading] = useState(Boolean(pin));
  const [error, setError] = useState(false);

  const [rentals, setRentals] = useState<PatientRentalOrder[]>([]);
  const [search, setSearch] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [minRating, setMinRating] = useState<number | null>(null);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortOverride, setSortOverride] = useState<SortKey | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<InitialPartnerInfo | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const sort: SortKey = sortOverride ?? (area ? 'nearest' : 'recommended');

  const distance = useCallback(
    (x: PatientEquipmentItem) =>
      area && x.providerLatitude != null && x.providerLongitude != null
        ? metresBetween(area, { lat: x.providerLatitude, lng: x.providerLongitude })
        : null,
    [area]
  );

  useEffect(() => {
    let live = true;
    if (!pin) return () => { live = false; };
    Promise.resolve()
      .then(() => {
        if (live) {
          setLoading(true);
          setError(false);
        }
        return equipmentService.loadCatalogue(undefined, pin, area);
      })
      .then((x) => {
        if (live) {
          setItems(x.filter((i) => !i.approvalStatus || i.approvalStatus === 'approved'));
          setLoading(false);
        }
      })
      .catch(() => {
        if (live) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [pin, reloadTick]);

  useEffect(() => {
    let live = true;
    equipmentService
      .loadActiveRentalOrders()
      .then((x) => {
        if (live) setRentals(x);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const displayedItems = useMemo(() => (pin ? items : []), [pin, items]);

  const categoryOptions = useMemo(
    () =>
      Array.from(new Set(displayedItems.map(keyOf)))
        .map((key) => ({
          key,
          label: labelOf(key),
          count: displayedItems.filter((x) => keyOf(x) === key).length,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [displayedItems]
  );

  const priceBounds = useMemo(
    () =>
      displayedItems.length
        ? {
          min: Math.floor(Math.min(...displayedItems.map((x) => x.dailyRate))),
          max: Math.ceil(Math.max(...displayedItems.map((x) => x.dailyRate))),
        }
        : null,
    [displayedItems]
  );

  const hasRatings = displayedItems.some((x) => x.rating > 0 && x.reviewCount > 0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return displayedItems
      .filter(
        (x) =>
          (!q ||
            `${x.name} ${x.manufacturer || ''} ${x.shortDescription || ''} ${x.providerName || ''}`
              .toLowerCase()
              .includes(q)) &&
          (!categories.length || categories.includes(keyOf(x))) &&
          (maxPrice == null || x.dailyRate <= maxPrice) &&
          (!minRating || (x.rating > 0 && x.reviewCount > 0 && x.rating >= minRating)) &&
          (!onlyAvailable || isInStock(x))
      );
  }, [displayedItems, search, categories, maxPrice, minRating, onlyAvailable]);

  // One card per product: duplicate listings / other partners' offers fold into the card.
  const groups = useMemo(() => {
    const nearest = (g: ReturnType<typeof groupProducts>[number]) =>
      Math.min(...g.offers.map((o) => distance(o) ?? Infinity));
    return groupProducts(filtered)
      // Lead = best offer for the default rental length (lowest total, then nearest); branches stay hidden.
      .map((g) => ({ ...g, lead: rankOffers(g.offers, DEFAULT_RENTAL_DAYS, 1, distance)[0] }))
      .sort((a, b) =>
        sort === 'price_asc'
          ? a.minRate - b.minRate
          : sort === 'price_desc'
            ? b.minRate - a.minRate
            : sort === 'nearest'
              ? nearest(a) - nearest(b)
              : Number(b.inStock) - Number(a.inStock)
      );
  }, [filtered, sort, distance]);

  const pagination = useVizitoPagination(groups, 'equipment');
  const activeFilterCount =
    categories.length + (maxPrice != null ? 1 : 0) + (minRating ? 1 : 0) + (onlyAvailable ? 1 : 0);

  const clearAll = () => {
    setSearch('');
    setCategories([]);
    setMaxPrice(null);
    setMinRating(null);
    setOnlyAvailable(false);
    pagination.resetPage();
  };

  const toggleCategory = (k: string) => {
    setCategories((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
    pagination.resetPage();
  };

  const filtersContent = (
    <div className="space-y-4 text-xs text-slate-700">
      <div className="flex items-center justify-between gap-2 pb-1">
        <h2 className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <SlidersHorizontal className="h-4 w-4 text-[#9C4119]" aria-hidden="true" />
          <span>Filters</span>
        </h2>
        <button
          type="button"
          onClick={clearAll}
          disabled={!activeFilterCount && !search}
          className="inline-flex items-center min-h-[44px] px-2 -mr-2 font-bold text-[#9C4119] hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
        >
          Clear all
        </button>
      </div>

      {priceBounds && priceBounds.max > priceBounds.min && (
        <div className="space-y-2 border-t border-[#EFE6DD] pt-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="eq-price" className="font-bold text-slate-900">
              Rent per day
            </label>
            <span className="font-bold text-[#9C4119] tabular-nums">
              Up to {formatInr(maxPrice ?? priceBounds.max)}
            </span>
          </div>
          <input
            id="eq-price"
            type="range"
            min={priceBounds.min}
            max={priceBounds.max}
            value={maxPrice ?? priceBounds.max}
            onChange={(e) => {
              setMaxPrice(Number(e.target.value) >= priceBounds.max ? null : Number(e.target.value));
              pagination.resetPage();
            }}
            className="h-1.5 w-full cursor-pointer accent-[#B45F28]"
          />
          <div className="flex justify-between text-[11px] font-medium text-slate-500 tabular-nums">
            <span>{formatInr(priceBounds.min)}</span>
            <span>{formatInr(priceBounds.max)}</span>
          </div>
        </div>
      )}

      <div className="border-t border-[#EFE6DD] pt-4 space-y-1">
        <p className="font-bold text-slate-900">Availability</p>
        <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg px-2 -mx-2 hover:bg-[#FDF7F1]">
          <span className="font-medium text-slate-800">In stock only</span>
          <input
            type="checkbox"
            checked={onlyAvailable}
            onChange={(e) => {
              setOnlyAvailable(e.target.checked);
              pagination.resetPage();
            }}
            className="h-4 w-4 rounded accent-[#B45F28]"
          />
        </label>
      </div>

      {categoryOptions.length > 0 && (
        <div className="border-t border-[#EFE6DD] pt-4">
          <fieldset className="space-y-1">
            <legend className="mb-1.5 font-bold text-slate-900">Equipment Type</legend>
            {categoryOptions.map((c) => (
              <label
                key={c.key}
                className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg px-2 -mx-2 hover:bg-[#FDF7F1]"
              >
                <input
                  type="checkbox"
                  checked={categories.includes(c.key)}
                  onChange={() => toggleCategory(c.key)}
                  className="h-4 w-4 rounded accent-[#B45F28]"
                />
                <span className="flex-1 font-medium text-slate-800">{c.label}</span>
                <span className="text-[11px] font-medium text-slate-500 tabular-nums">{c.count}</span>
              </label>
            ))}
          </fieldset>
        </div>
      )}

      {hasRatings && (
        <div className="border-t border-[#EFE6DD] pt-4">
          <fieldset className="space-y-1">
            <legend className="mb-1 font-bold text-slate-900">Provider rating</legend>
            {[4, 3.5, 3].map((r) => (
              <label
                key={r}
                className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-2 -mx-2 hover:bg-[#FDF7F1]"
              >
                <input
                  type="radio"
                  name="rating"
                  checked={minRating === r}
                  onChange={() => {
                    setMinRating(minRating === r ? null : r);
                    pagination.resetPage();
                  }}
                  className="h-4 w-4 accent-[#B45F28]"
                />
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                <span className="font-medium text-slate-800">{r.toFixed(1)} &amp; above</span>
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );

  const showCatalogueSidebar = Boolean(pin) && (loading || (!error && displayedItems.length > 0));
  const statusText = !pin
    ? 'Choose your delivery area'
    : loading
      ? 'Loading equipment…'
      : error
        ? 'Could not load catalogue'
        : `${pluralize(groups.length, 'product')} delivering to ${pin}`;

  return (
    <div className="min-w-0 space-y-5 pb-12 max-w-7xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment' },
        ]}
        actions={
          <Link
            to="/equipment-rental/orders"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-white hover:bg-[#FDF7F1] text-slate-800 hover:text-[#9C4119] text-sm font-bold transition-colors"
          >
            <ClipboardList className="w-4 h-4 text-[#9C4119]" aria-hidden="true" />
            <span>My Rentals</span>
          </Link>
        }
      />

      {/* Warm Copper Hero with clinical equipment vignette + 3-col trust strip */}
      <section className="overflow-hidden rounded-2xl border border-[#F0DFCF] bg-white shadow-2xs">
        <div className="relative flex min-h-[132px] sm:min-h-[164px] items-stretch justify-between overflow-hidden bg-gradient-to-r from-[#FDF7F1] via-[#FAF3EC] to-[#EAF5F3]">
          <div className="relative z-10 flex flex-1 flex-col justify-center px-4 py-4 sm:px-7 sm:py-6 max-w-2xl">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#9C4119]">
              Home Medical Equipment
            </p>
            <h1 className="mt-1 text-[19px] sm:text-2xl lg:text-[30px] font-extrabold text-slate-900 leading-[1.16] tracking-tight">
              Medical equipment on rent for home care
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
              Sanitized clinical equipment from verified local providers
              {area?.label ? ` near ${area.label}` : ''}, delivered to your doorstep.
            </p>
          </div>
          <div
            className="relative w-[114px] sm:w-[240px] lg:w-[370px] shrink-0 overflow-hidden"
            aria-hidden="true"
            style={{
              WebkitMaskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 22%, black 40%)',
              maskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 22%, black 40%)',
            }}
          >
            <img
              src="/images/healthcare/services/equipment.webp"
              alt=""
              className="h-full w-full object-cover object-[22%_center] sm:object-center"
            />
          </div>
        </div>

        <ul className="grid grid-cols-3 divide-x divide-[#F0DFCF] border-t border-[#F0DFCF] bg-white">
          {[
            [Truck, 'Home delivery & setup', 'Home delivery', 'Direct doorstep delivery & demo'],
            [Clock, 'Flexible rental periods', 'Flexible rent', 'Daily support to monthly recovery'],
            [Headphones, 'Support from providers', 'Provider support', 'Safe operation & return help'],
          ].map(([IconComp, desktopTitle, mobileTitle, subtitleText]) => {
            const Icon = IconComp as typeof Truck;
            return (
              <li
                key={String(desktopTitle)}
                className="flex flex-col sm:flex-row items-center sm:items-center justify-center sm:justify-start gap-1.5 sm:gap-3 px-2 py-2.5 sm:px-5 sm:py-3.5 text-center sm:text-left"
              >
                <span className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF7F1] border border-[#F3DEC9] text-[#9C4119]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <strong className="block sm:hidden text-[11px] font-bold leading-tight text-slate-800">
                    {String(mobileTitle)}
                  </strong>
                  <strong className="hidden sm:block text-sm font-bold text-slate-900 leading-tight">
                    {String(desktopTitle)}
                  </strong>
                  <small className="hidden sm:block text-xs text-slate-600 leading-snug mt-0.5">
                    {String(subtitleText)}
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Location + Search Dock */}
      <section className="space-y-3 rounded-2xl border border-[#E7DDD3] bg-white p-3.5 sm:p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] md:items-start">
          <div className="min-w-0 [&_.sl-bar]:!border-0 [&_.sl-bar]:!bg-transparent [&_.sl-bar]:!p-0 [&_.sl-bar]:!rounded-none [&_.sl-bar]:!gap-2 [&_.sl-chip]:!min-h-[44px] [&_.sl-chip]:!w-full [&_.sl-chip]:!min-w-0 [&_.sl-chip]:!justify-between [&_.sl-chip]:!rounded-xl [&_.sl-chip]:!border [&_.sl-chip]:!border-[#E2D8CE] [&_.sl-chip]:!bg-[#FAF8F6] [&_.sl-chip]:!px-3.5 [&_.sl-chip]:!py-2 [&_.sl-chip]:!text-sm [&_.sl-chip]:!font-semibold [&_.sl-chip]:!text-slate-800 hover:[&_.sl-chip]:!border-[#B45F28] [&_.sl-chip>span]:min-w-0 [&_.sl-chip>span]:flex-1 [&_.sl-chip>span]:text-left [&_.sl-bar_small]:!w-full [&_.sl-bar_small]:!text-[11px] [&_.sl-bar_small]:!text-slate-500 [&_.sl-bar_small]:pl-0.5">
            <LocationBar compact purpose="find equipment providers near you" />
          </div>
          <label className="relative block w-full min-w-0">
            <span className="sr-only">Search equipment</span>
            <Search className="pointer-events-none absolute left-3.5 top-[22px] -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              aria-label="Search equipment"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                pagination.resetPage();
              }}
              placeholder="Search concentrators, wheelchairs, hospital beds…"
              className="h-11 w-full rounded-xl border border-[#E2D8CE] bg-[#FAF8F6] py-2 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#B45F28] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B45F28]/15 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  pagination.resetPage();
                }}
                className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </label>
        </div>

        {categoryOptions.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-0.5" role="group" aria-label="Equipment categories">
            {categoryOptions.map((c) => {
              const active = categories.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleCategory(c.key)}
                  className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm transition-colors cursor-pointer ${active
                    ? 'border-[#B45F28] bg-[#FDF7F1] text-[#93491D] font-bold'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium'
                    }`}
                >
                  <span>{c.label}</span>
                  <span className="text-xs text-slate-500">({c.count})</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Rentals Notice Strip */}
      {rentals.length > 0 && (
        <section className="rounded-2xl border border-[#F0DFCF] bg-[#FDF7F1] px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-[#F0DFCF] text-[#9C4119]">
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 text-xs sm:text-sm text-slate-800 leading-snug">
                <strong className="font-bold text-[#93491D]">
                  You have {pluralize(rentals.length, 'active or upcoming rental')}:
                </strong>{' '}
                <span className="text-slate-600">
                  {rentals
                    .slice(0, 2)
                    .map((r) => `${r.equipmentName} (ends ${formatRentalDate(r.endDate)})`)
                    .join(' · ')}
                </span>
              </div>
            </div>

            <div className="hidden sm:flex shrink-0 items-center gap-2">
              <Link
                to="/equipment-rental/active"
                className="inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-[#E7DDD3] text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                Active Leases
              </Link>
              <Link
                to="/equipment-rental/orders"
                className="inline-flex items-center min-h-[44px] px-3.5 py-2 rounded-xl bg-[#B45F28] text-white text-xs font-bold hover:bg-[#93491D] transition-colors"
              >
                View All Orders
              </Link>
            </div>

            <Link
              to="/equipment-rental/orders"
              aria-label="View rental orders"
              className="sm:hidden inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#9C4119] hover:bg-white/70 transition-colors"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {/* Catalogue Area: Context-aware 2-Column Sidebar + Main Grid */}
      <div
        className={
          showCatalogueSidebar
            ? 'grid items-start gap-5 lg:grid-cols-[248px_minmax(0,1fr)]'
            : 'space-y-4'
        }
      >
        {showCatalogueSidebar && (
          <aside className="sticky top-4 hidden rounded-2xl border border-[#E7DDD3] bg-white p-4 lg:block shadow-2xs">
            {filtersContent}
          </aside>
        )}

        <section className="min-w-0 space-y-4">
          {showCatalogueSidebar && (
            <>
              <header className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:rounded-2xl sm:border sm:border-[#E7DDD3] sm:bg-white sm:px-4 sm:py-2.5 sm:shadow-2xs">
                <p className="order-2 sm:order-1 text-sm font-bold text-slate-900">
                  {statusText}
                </p>
                <div className="order-1 sm:order-2 grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((v) => !v)}
                    aria-expanded={filtersOpen}
                    className={`inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[44px] w-full sm:w-auto rounded-xl border px-3.5 py-2 text-xs font-bold lg:hidden transition-colors cursor-pointer ${filtersOpen || activeFilterCount > 0
                      ? 'border-[#B45F28] bg-[#FDF7F1] text-[#93491D]'
                      : 'border-[#E7DDD3] bg-white text-slate-800 hover:bg-[#FDF7F1]'
                      }`}
                  >
                    <SlidersHorizontal className="h-4 w-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                    <span>Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}</span>
                  </button>

                  <ThemedSelect
                    variant="menu"
                    className="w-full sm:w-auto min-w-[148px] sm:min-w-[172px] !min-h-[44px]"
                    aria-label="Sort equipment"
                    value={sort}
                    onChange={(e) => {
                      setSortOverride(e.target.value as SortKey);
                      pagination.resetPage();
                    }}
                  >
                    <option value="recommended">Recommended</option>
                    <option value="nearest" disabled={!area}>
                      Nearest
                    </option>
                    <option value="price_asc">Price: low to high</option>
                    <option value="price_desc">Price: high to low</option>
                  </ThemedSelect>
                </div>
              </header>

              {filtersOpen && (
                <div className="rounded-2xl border border-[#E7DDD3] bg-white p-4 shadow-2xs lg:hidden space-y-4">
                  {filtersContent}
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(false)}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#B45F28] px-4 py-2 text-sm font-bold text-white hover:bg-[#93491D] transition-colors cursor-pointer"
                  >
                    Show {pluralize(groups.length, 'result')}
                  </button>
                </div>
              )}
            </>
          )}

          {!pin ? (
            <RentalStateCard
              icon={<MapPin className="w-6 h-6" />}
              title="Choose your delivery area"
              description={
                area
                  ? 'We could not detect a 6-digit PIN code for this location. Search your area or PIN code in the location bar above.'
                  : 'Set your location or 6-digit PIN code in the location bar above to browse equipment that delivers to you.'
              }
            />
          ) : loading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-80 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white p-4 space-y-3"
                >
                  <div className="h-36 rounded-xl bg-[#F5ECE3]" />
                  <div className="h-4 w-3/4 rounded bg-[#F5ECE3]" />
                  <div className="h-3 w-1/2 rounded bg-[#F5ECE3]" />
                  <div className="h-11 rounded-xl bg-[#F5ECE3]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <RentalStateCard
              tone="error"
              icon={<AlertCircle className="w-6 h-6" />}
              title="Unable to load equipment"
              description="Something went wrong while fetching equipment for your area."
              actionLabel="Retry"
              onAction={() => setReloadTick((t) => t + 1)}
            />
          ) : displayedItems.length === 0 ? (
            <RentalStateCard
              icon={<Box className="w-6 h-6" />}
              title={`No equipment delivers to ${pin} yet`}
              description="Providers list the service areas they cover. Try searching a nearby locality or PIN code."
              actionLabel="Refresh"
              onAction={() => setReloadTick((t) => t + 1)}
            />
          ) : filtered.length === 0 ? (
            <RentalStateCard
              icon={<Search className="w-6 h-6" />}
              title="No equipment matches these filters"
              description="Try clearing a category, lowering rating filter, or widening your daily price range."
              actionLabel="Clear all filters"
              onAction={clearAll}
            />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {pagination.visibleItems.map((group) => {
                  const item = group.lead;
                  const out = !group.inStock;
                  const multi = group.partnerCount > 1;
                  const dist = distance(item);
                  const place = item.providerLocation || item.providerAddress;
                  const estDays = Math.max(DEFAULT_RENTAL_DAYS, item.minDurationDays || 1);
                  const estTotal = offerTotal(item, estDays);
                  const providerSub =
                    !multi && dist != null
                      ? formatDistance(dist)
                      : place && place !== 'Address on file'
                        ? place
                        : null;

                  return (
                    <article
                      key={group.key}
                      className="flex min-w-0 h-full flex-col rounded-2xl border border-[#E7DDD3] bg-white p-3.5 sm:p-4 shadow-2xs hover:shadow-md hover:border-[#DFCBBB] transition-all"
                    >
                      <div className="relative">
                        <EquipmentMediaBox
                          src={item.imageUrl}
                          name={item.name}
                          category={visualCategoryOf(item)}
                          className="h-44 sm:h-40 w-full"
                        />
                        {out ? (
                          <span className="absolute left-2.5 top-2.5 rounded-full bg-rose-50/95 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 shadow-2xs">
                            Out of stock
                          </span>
                        ) : (
                          group.totalStock != null &&
                          group.totalStock > 0 && (
                            <span className="absolute left-2.5 top-2.5 rounded-full bg-[#ECFDF5]/95 border border-[#A7F3D0] px-2.5 py-0.5 text-[11px] font-bold text-[#047857] shadow-2xs">
                              {group.totalStock} available
                            </span>
                          )
                        )}
                        <span className="absolute right-2.5 top-2.5 rounded-full bg-white/95 border border-[#E7DDD3] px-2.5 py-0.5 text-[11px] font-bold text-slate-700 shadow-2xs">
                          Min {pluralize(item.minDurationDays, 'day')}
                        </span>
                      </div>

                      <div className="flex flex-1 flex-col pt-3">
                        <div className="min-h-[42px]">
                          <h2 className="text-[15px] sm:text-base font-extrabold text-slate-900 leading-snug line-clamp-1">
                            {displayName(item.name)}
                          </h2>
                          {item.manufacturer && (
                            <p className="mt-0.5 text-xs text-slate-500 truncate">
                              {item.manufacturer}
                              {item.modelNumber ? ` · ${item.modelNumber}` : ''}
                            </p>
                          )}
                        </div>

                        {hasRatings && (
                          <div className="mt-1.5 min-h-[20px]">
                            {item.rating > 0 && item.reviewCount > 0 && (
                              <p className="flex items-center gap-1 text-xs text-slate-700">
                                <Star
                                  className="h-3.5 w-3.5 fill-amber-400 text-amber-500 shrink-0"
                                  aria-hidden="true"
                                />
                                <strong>{item.rating.toFixed(1)}</strong>
                                <span>({pluralize(item.reviewCount, 'review')})</span>
                              </p>
                            )}
                          </div>
                        )}

                        <div className="mt-3 rounded-xl border border-[#EFE6DD] bg-[#FAF7F4] p-2.5 sm:p-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                            <div className="flex items-baseline gap-1">
                              {group.maxRate > group.minRate && (
                                <span className="text-[11px] font-medium text-slate-500">From</span>
                              )}
                              <strong className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums">
                                {formatInr(group.minRate)}
                              </strong>
                              <span className="text-xs font-medium text-slate-500">/ day</span>
                            </div>
                            {!out && (
                              <p className="text-xs text-slate-600 tabular-nums">
                                {estDays}d from{' '}
                                <strong className="font-bold text-slate-900">
                                  {formatInr(estTotal)}
                                </strong>
                              </p>
                            )}
                          </div>
                          <p className="mt-1.5 pt-1.5 border-t border-[#EFE6DD]/80 text-[11px] leading-snug text-slate-600">
                            Deposit{' '}
                            <strong className="font-bold text-slate-800 tabular-nums">
                              {formatInr(item.securityDeposit)}
                            </strong>{' '}
                            · Paid online, refunded after return
                          </p>
                        </div>

                        <div className="mt-auto pt-2.5 pb-2">
                          {multi ? (
                            <p className="flex min-h-[44px] items-center gap-1.5 text-xs text-slate-700">
                              <ShieldCheck className="h-3.5 w-3.5 text-[#C26532] shrink-0" aria-hidden="true" />
                              <strong className="font-bold">{group.partnerCount} rental partners</strong>
                              <span className="text-slate-500">· best price picked</span>
                            </p>
                          ) : item.providerName ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedPartner({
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
                                })
                              }
                              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2 -mx-2 text-left text-xs text-slate-700 hover:bg-[#FDF7F1] hover:text-[#93491D] transition-colors cursor-pointer"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5 text-[#C26532] shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  <strong className="font-bold text-slate-800">{item.providerName}</strong>
                                  {providerSub && (
                                    <span className="text-slate-500"> · {providerSub}</span>
                                  )}
                                </span>
                              </span>
                              {item.providerVerified && (
                                <ShieldCheck
                                  className="h-4 w-4 text-emerald-700 shrink-0"
                                  aria-label="Verified provider"
                                />
                              )}
                            </button>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          disabled={out}
                          title={out ? 'This item is currently out of stock' : undefined}
                          onClick={() => navigate(`/equipment-rental/item/${item.id}`)}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#C26532] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#93491D] disabled:bg-slate-200 disabled:text-slate-700 transition-colors cursor-pointer"
                        >
                          {out ? (
                            'Currently unavailable'
                          ) : (
                            <>
                              <span>View details</span>
                              <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </>
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="[&_.vizito-pagination]:!mt-0 [&_.vizito-pagination]:!rounded-2xl [&_.vizito-pagination]:!border-[#E7DDD3] [&_.vizito-pagination]:!shadow-2xs">
                <VizitoPagination
                  page={pagination.page}
                  pageSize={pagination.pageSize}
                  total={groups.length}
                  onPageChange={pagination.setPage}
                  onPageSizeChange={pagination.setPageSize}
                  label="equipment"
                />
              </div>
            </>
          )}
        </section>
      </div>

      <PartnerProfileModal
        isOpen={Boolean(selectedPartner)}
        onClose={() => setSelectedPartner(null)}
        partner={selectedPartner}
      />
    </div>
  );
};

export default EquipmentCatalogueScreen;
