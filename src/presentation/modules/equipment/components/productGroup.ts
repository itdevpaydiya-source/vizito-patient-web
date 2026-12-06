import type { PatientEquipmentItem } from '../types';

const norm = (s?: string | null) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Same product = same brand + model (or name when no model) + category. */
export const productKey = (x: PatientEquipmentItem) =>
  [
    norm(x.manufacturer),
    norm(x.modelNumber) || norm(x.name),
    String(x.mediaCategory || x.category || 'OTHER').toUpperCase(),
  ].join('|');

export const isInStock = (x: PatientEquipmentItem) =>
  x.isAvailable !== false && (x.availableStock == null || x.availableStock > 0);

/** Display-only tidy-up for lowercase partner-entered names ("semi flower bed" -> "Semi flower bed"). */
export const displayName = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export interface ProductGroup {
  key: string;
  /** Cheapest in-stock offer (or cheapest overall) — drives card content. */
  lead: PatientEquipmentItem;
  offers: PatientEquipmentItem[];
  partnerCount: number;
  minRate: number;
  maxRate: number;
  /** Units across all offers; null when no provider reports stock. */
  totalStock: number | null;
  inStock: boolean;
}

export const groupProducts = (items: PatientEquipmentItem[]): ProductGroup[] => {
  const map = new Map<string, PatientEquipmentItem[]>();
  items.forEach((x) => {
    const k = productKey(x);
    map.set(k, [...(map.get(k) || []), x]);
  });
  return Array.from(map, ([key, offers]) => {
    const sorted = [...offers].sort(
      (a, b) => Number(isInStock(b)) - Number(isInStock(a)) || a.dailyRate - b.dailyRate
    );
    const rates = offers.map((o) => o.dailyRate);
    const stocked = offers.filter((o) => o.availableStock != null);
    return {
      key,
      lead: sorted[0],
      offers: sorted,
      partnerCount: new Set(offers.map((o) => o.providerId || o.providerName || o.id)).size,
      minRate: Math.min(...rates),
      maxRate: Math.max(...rates),
      totalStock: stocked.length
        ? stocked.reduce((n, o) => n + Math.max(0, o.availableStock || 0), 0)
        : null,
      inStock: offers.some(isInStock),
    };
  });
};

/** Default rental length used before the patient picks dates (matches the detail page default). */
export const DEFAULT_RENTAL_DAYS = 7;

/** Delivery charge exactly as the detail/checkout page computes it, so compared totals match checkout. */
export const offerDeliveryFee = (x: PatientEquipmentItem) => x.deliveryFee ?? 250;

/** Can this listing be rented for `days`? (respects the partner's min/max rental days) */
export const fitsDuration = (x: PatientEquipmentItem, days: number) =>
  days >= (x.minDurationDays || 1) && (!x.maxDurationDays || days <= x.maxDurationDays);

/** What the patient actually pays at checkout for this listing (deposit is separate, never included). */
export const offerTotal = (x: PatientEquipmentItem, days: number, qty = 1) =>
  x.dailyRate * days * qty + offerDeliveryFee(x);

/**
 * Rank listings of one product for the patient's dates: bookable first (in stock + duration fits),
 * then lowest total, then nearest. `distanceOf` returns any comparable distance or null.
 */
export const rankOffers = (
  offers: PatientEquipmentItem[],
  days: number,
  qty = 1,
  distanceOf: (x: PatientEquipmentItem) => number | null = () => null
) => {
  const ok = (x: PatientEquipmentItem) =>
    isInStock(x) && fitsDuration(x, days) && (x.availableStock == null || x.availableStock >= qty);
  return [...offers].sort(
    (a, b) =>
      Number(ok(b)) - Number(ok(a)) ||
      offerTotal(a, days, qty) - offerTotal(b, days, qty) ||
      (distanceOf(a) ?? Infinity) - (distanceOf(b) ?? Infinity)
  );
};

/** One row per partner: each partner's best branch for these dates (branches are never shown to patients). */
export const bestPerPartner = (
  offers: PatientEquipmentItem[],
  days: number,
  qty = 1,
  distanceOf?: (x: PatientEquipmentItem) => number | null
) => {
  const seen = new Set<string>();
  return rankOffers(offers, days, qty, distanceOf).filter((o) => {
    const k = o.providerId || o.providerName || o.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
