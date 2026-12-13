import apiClient from './index';
import { getProvidersApi } from './patientHelper';
import { PAYMENTS_SIMULATED } from '../config/payments';

// Scheduled ambulance trips (patient side). This is booked transport only.
export interface FeeTerms { dispatch_cancel_fee: number | null; no_show_fee: number | null; no_show_wait_minutes: number | null }
export interface OperatorType { vehicle_type: string; vehicle_type_label: string; base_fare: number; included_km: number; per_km: number; waiting_per_15_min: number; equipment: string[]; cancellation_terms?: FeeTerms | null; /** For the route distance passed as km (nearby search). */ estimated_fare?: number | null }
/** Plain-language cancellation terms shown before booking. */
export const termsText = (t?: FeeTerms | null) => !t || (!t.dispatch_cancel_fee && !t.no_show_fee)
  ? 'Free to cancel until the ambulance sets off. No cancellation or no-show fee applies.'
  : ['Free to cancel until the ambulance sets off.', t.dispatch_cancel_fee ? `Cancelling after it has set off may cost ${rupees(t.dispatch_cancel_fee)}.` : '',
    t.no_show_fee ? `If the crew waits ${t.no_show_wait_minutes} minutes at the pickup and cannot reach you, a no-show fee of ${rupees(t.no_show_fee)} may apply.` : '',
    'Vizito reviews every fee before it is charged and can waive it. No fee if the operator cancels.'].filter(Boolean).join(' ');
export interface AmbulanceOperator { partner_id: string; name: string; phone: string | null; vehicle_types: OperatorType[]; /** Straight-line km from the operator base to the pickup (null: base not set). */ distance_km?: number | null }
export interface MyTrip {
  confirmation?: { state: 'AWAITING' | 'CONFIRMED' | 'AT_RISK'; label: string; detail: string } | null;
  confirm_by?: string | null;
  tracking?: 'LIVE' | 'STARTS_WHEN_DRIVER_SETS_OFF' | 'ENDED' | null;
  my_rating?: number | null; my_review?: string | null; my_rating_tags?: string[] | null; rated_at?: string | null; can_rate?: boolean;
  /** 4 digits the patient reads out to the driver; null once the patient is on board. */
  pickup_code?: string | null;
  created_at?: string; transfer_type?: string | null; transfer_type_label?: string | null; patient_conditions?: {code:string;label:string}[];
  cancel_unavailable_reason?: string | null;
  crew?: {name:string;role:string;qualification:string|null}[];
  vehicle_model?: string|null;
  equipment?: string[];
  fare_breakdown?: {kind:'FINAL'|'ESTIMATE';base:number;included_km:number;distance_km:number;extra_km:number;per_km:number;distance_charge:number;waiting_minutes:number;waiting_charge:number;night_charge:number;total:number|null;note:string|null}|null;
  fare_cap?: { base_fare: number; included_km: number; per_km: number; waiting_per_15_min: number } | null;
  id: string; trip_number: string; status: string; status_label: string; status_reason: string | null; operator: { partner_id: string; name: string | null; phone: string | null; address?:string|null;latitude?:number|null;longitude?:number|null;image_url?:string|null;rating?:number|null;review_count?:number };
  patient_name: string | null; vehicle_type: string; vehicle_type_label: string; scheduled_at: string; pickup_address: string; drop_address: string;
  mobility: string; mobility_label: string; attendants: number; fare: { base_fare: number; included_km: number; per_km: number; waiting_per_15_min: number };
  estimated_fare: number | null; estimated_km: number | null; vehicle_registration: string | null; driver_name: string | null;
  is_urgent?: boolean; destination_hospital_name?: string | null;
  actual_km: number | null; waiting_minutes: number | null; final_fare: number | null; payment_status: string; can_cancel: boolean; has_receipt: boolean;
  estimated_minutes?: number | null; payment_path?: string | null; can_pay_online?: boolean;
  cancellation_terms?: { summary: string }; charge_kind?: string; fee_status?: string | null; fee_amount?: number | null; fee_review_note?: string | null;
  timeline?: { status: string | null; label: string; at: string }[];
  /** Prepaid (paid online at booking). */
  prepaid?: boolean; paid_amount?: number | null; wallet_paid?: number | null; patient_fee?: number | null; refund_to?: 'WALLET' | 'BANK' | null; cancel_charge?: number | null; cancel_reason?: string | null; refund_amount?: number | null; refund_status?: RefundStatus;
  refunded_at?: string | null; refund_reference?: string | null;
}
export interface TripReceipt {
  trip_number: string; operator: string | null; operator_phone?: string | null; patient_name?: string | null;
  vehicle_type: string; vehicle_registration: string | null; scheduled_at: string; completed_at?: string | null;
  pickup_address: string; drop_address: string; lines: { label: string; amount: number }[]; total: number;
  payment: string; paid_at: string; actual_km?: number | null; refunded?: boolean;
}
export const MOBILITY: { code: string; label: string }[] = [
  { code: 'WALKING', label: 'Can walk' }, { code: 'WHEELCHAIR', label: 'Needs a wheelchair' }, { code: 'STRETCHER', label: 'Needs a stretcher' }, { code: 'OXYGEN', label: 'On oxygen' },
];
export const newIdempotencyKey = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
export const ambulanceOperatorsApi = async (vehicleType?: string): Promise<AmbulanceOperator[]> => (await apiClient.get('/ambulance/operators', { params: { vehicle_type: vehicleType || undefined } })).data;
/** Operators near the pickup (nearest first, within 60 km), with each type's estimated fare for the route. */
export const nearbyOperatorsApi = async (q: { lat: number; lng: number; km?: number | null; vehicle_type?: string }): Promise<AmbulanceOperator[]> =>
  (await apiClient.get('/ambulance/operators', { params: { lat: q.lat, lng: q.lng, km: q.km ?? undefined, vehicle_type: q.vehicle_type || undefined } })).data;
export const bookAmbulanceApi = async (body: Record<string, unknown>, key: string): Promise<MyTrip> => (await apiClient.post('/ambulance/trips', body, { headers: { 'Idempotency-Key': key } })).data;
export const rateTripApi = async (id: string, rating: number, review: string, tags?: string[]): Promise<void> => { await apiClient.post(`/ambulance/trips/mine/${encodeURIComponent(id)}/rate`, { rating, review, tags }); };
export const myTripsApi = async (): Promise<MyTrip[]> => (await apiClient.get('/ambulance/trips/mine')).data;
export const myTripsPageApi = async (params:{page:number;page_size:10|20;q?:string;status?:string;date_from?:string;date_to?:string}):Promise<{items:MyTrip[];page:number;page_size:10|20;total:number;total_pages:number}> => (await apiClient.get('/ambulance/trips/mine',{params})).data;
export const myTripApi = async (id: string): Promise<MyTrip> => (await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(id)}`)).data;
export const cancelTripApi = async (id: string, reason: string): Promise<MyTrip> => (await apiClient.post(`/ambulance/trips/mine/${encodeURIComponent(id)}/cancel`, { reason })).data;
export const tripReceiptApi = async (id: string): Promise<TripReceipt> => (await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(id)}/receipt`)).data;
export const payTripApi = async (id: string, payment: { payment_method?: string; use_wallet?: boolean; upi_id?: string; razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string }, key: string): Promise<MyTrip> =>
  (await apiClient.post(`/ambulance/trips/mine/${encodeURIComponent(id)}/pay`, { payment }, { headers: { 'Idempotency-Key': key } })).data;
/** Road route + driving time between two pins; { available: false, reason } when routing is unavailable. */
export interface RouteEstimate {
  available: boolean; reason?: string; km?: number; minutes?: number; estimated_fare?: number | null;
  /** Upper end of the traffic-adjusted time range ("about 18–25 min"). */
  minutes_high?: number;
  /** Polyline of [lat, lng] points, when the router returns one. */
  route?: [number, number][] | null; source?: string;
  /** True when the distance is a straight-line estimate (no road route available). */
  approx?: boolean;
}
export interface RouteQuery { pickup_lat: number; pickup_lng: number; drop_lat: number; drop_lng: number; operator_partner_id?: string; vehicle_type?: string; /** Pickup time (ISO): traffic depends on the hour. */ at?: string }
export const routeEstimateApi = async (q: RouteQuery): Promise<RouteEstimate> =>
  (await apiClient.get('/ambulance/route-estimate', { params: q })).data;
export const ambulanceError = (e: unknown, fallback: string) => { const m = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message; return Array.isArray(m) ? m.join(' ') : m || fallback; };
export const rupees = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
/** Same formula as the server: base covers the included km; whole km beyond; waiting per started 15 min. */
export const estimate = (t: { base_fare: number; included_km: number; per_km: number; waiting_per_15_min: number }, km: number, waitMin = 0) =>
  Math.round((t.base_fare + Math.max(0, Math.ceil(km) - t.included_km) * t.per_km + Math.ceil(waitMin / 15) * t.waiting_per_15_min) * 100) / 100;

// ── D3: urgent requests ──
export interface UrgentRequest {
  id: string; request_number: string; status: 'OPEN' | 'ACCEPTED' | 'CANCELLED' | 'UNANSWERED'; status_label: string; pickup_address: string; location_shared: boolean;
  operators_notified: number; dispatch_mode?: 'OPERATOR' | 'DRIVER'; expires_at: string; destination_hospital_name: string | null; trip_id: string | null; trip: MyTrip | null; can_cancel: boolean;
  /** What to show now, from the linked trip's current state (the stored status keeps the audit meaning). */
  outcome: 'SEARCHING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'UNANSWERED'; status_reason?: string | null;
  paid_amount?: number | null; wallet_paid?: number | null; patient_fee?: number | null; refund_to?: 'WALLET' | 'BANK' | null; quoted_km?: number | null; drop_address?: string | null; refund_status?: RefundStatus; refund_amount?: number | null; cancel_charge?: number | null;
}
export const urgentRequestApi = async (body: Record<string, unknown>, key: string): Promise<UrgentRequest> => (await apiClient.post('/ambulance/urgent', body, { headers: { 'Idempotency-Key': key } })).data;
export const myUrgentApi = async (id: string): Promise<UrgentRequest> => (await apiClient.get(`/ambulance/urgent/mine/${encodeURIComponent(id)}`)).data;
export const cancelUrgentApi = async (id: string): Promise<UrgentRequest> => (await apiClient.post(`/ambulance/urgent/mine/${encodeURIComponent(id)}/cancel`)).data;
/** Patient marketplace hospital results; IDs are real partner IDs and the pin is the branch the hospital confirmed. */
export const searchHospitalsApi = async (q: string): Promise<{ id: string; name: string; address?: string | null; logo?: string | null; lat?: number | null; lng?: number | null }[]> =>
  (await getProvidersApi('hospital', q)).map(p => {
    const pin = p.storePin || p.org?.locations?.find(location => location.pin)?.pin || null;
    return { id: p.id, name: p.name, address: p.address || null, logo: p.logo, lat: pin?.lat ?? null, lng: pin?.lng ?? null };
  }).slice(0, 8);

// ── Transfer note (AOD-11): the only way medical details reach the crew ──
export interface TransferNote { id: string; text: string | null; has_file: boolean; file_name: string | null; added_by: string; created_at: string }
export const myNoteApi = async (tripId: string): Promise<TransferNote | null> => (await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(tripId)}/note`)).data || null;
export const shareNoteApi = async (tripId: string, text: string, file: File | null): Promise<TransferNote> => {
  const form = new FormData();
  form.append('text', text); form.append('consent', 'true'); if (file) form.append('file', file);
  return (await apiClient.put(`/ambulance/trips/mine/${encodeURIComponent(tripId)}/note`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 })).data;
};
export const removeNoteApi = async (tripId: string) => (await apiClient.delete(`/ambulance/trips/mine/${encodeURIComponent(tripId)}/note`)).data;
export const openNoteFile = async (tripId: string) => {
  const r = await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(tripId)}/documents/note/file`, { responseType: 'blob' });
  const url = URL.createObjectURL(r.data); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000);
};
export const urgentContactApi = async (familyMemberId?: string): Promise<{ phone: string | null; for_name: string | null; family: boolean }> => (await apiClient.get('/ambulance/urgent/contact', { params: { family_member_id: familyMemberId || undefined } })).data;
export const urgentAvailableApi = async (): Promise<{ enabled: boolean; driver_dispatch?: boolean }> => (await apiClient.get('/ambulance/urgent/available')).data;

// Scheduled booking through driver dispatch (no operator choice). The quote is maximum rates, not a fixed total.
export interface Rates { base_fare: number; included_km: number; per_km: number; waiting_per_15_min: number }
export interface ScheduledAvailability { enabled: boolean; search_lead_minutes: number; deadline_minutes: number; min_lead_minutes: number; terms: string[] }
export interface ScheduledQuote { vehicle_type: string; available: boolean; reason?: string; quote?: Rates; cancellation_terms?: FeeTerms | null; estimate?: { km: number; minutes: number } | null; terms?: string[] }
export interface ScheduledBooking {
  transfer_type?: string | null; transfer_type_label?: string | null; trip?: MyTrip | null;
  id: string; request_number: string; status: 'OPEN' | 'ACCEPTED' | 'CANCELLED' | 'UNANSWERED'; status_label: string; confirmed: boolean; searching: boolean;
  search_starts_at: string | null; search_deadline: string | null; scheduled_at: string; pickup_address: string; drop_address: string | null;
  vehicle_type_label: string | null; mobility_label: string; quote: Rates | null; quote_terms: string[]; cancellation_terms: FeeTerms;
  estimate: { km: number; minutes: number | null } | null; trip_id: string | null; can_cancel: boolean;
}
export const ratesText = (r: Rates) => `${rupees(r.base_fare)} for the first ${r.included_km} km, then ${rupees(r.per_km)}/km${r.waiting_per_15_min ? `; waiting ${rupees(r.waiting_per_15_min)} per 15 min` : ''}`;
export const scheduledAvailableApi = async (): Promise<ScheduledAvailability> => (await apiClient.get('/ambulance/scheduled/available')).data;
export const scheduledQuoteApi = async (q: { vehicle_type: string; pickup?: string; drop?: string }): Promise<ScheduledQuote> => (await apiClient.get('/ambulance/scheduled/quote', { params: q })).data;
export const bookScheduledApi = async (body: Record<string, unknown>, key: string): Promise<ScheduledBooking> => (await apiClient.post('/ambulance/scheduled', body, { headers: { 'Idempotency-Key': key } })).data;
export const myScheduledApi = async (): Promise<ScheduledBooking[]> => (await apiClient.get('/ambulance/scheduled/mine')).data;
export const myScheduledPageApi = async (params:{page:number;page_size:10|20;q?:string;status?:string;date_from?:string;date_to?:string}):Promise<{items:ScheduledBooking[];page:number;page_size:10|20;total:number;total_pages:number}> => (await apiClient.get('/ambulance/scheduled/mine',{params})).data;
export const cancelScheduledApi = async (id: string): Promise<ScheduledBooking> => (await apiClient.post(`/ambulance/scheduled/mine/${encodeURIComponent(id)}/cancel`)).data;

// Patient live tracking (only the patient's own trip). The server returns coordinates only when the position is fresh (LIVE).
export interface DriverLocation {
  route?: { available: boolean; reason?: string; target?: string; coordinates?: [number,number][]; distance_km?: number; eta_minutes?: number; estimated_at?: string; source?: string };
  available: boolean; state: 'LIVE' | 'STALE' | 'UNAVAILABLE' | 'SEARCHING' | 'ENDED' | 'NOT_TRACKED' | 'NOT_STARTED'; reason?: string; status: string; status_label?: string;
  poll_seconds: number | null; pickup: { latitude: number; longitude: number } | null;
  latitude?: number; longitude?: number; accuracy_m?: number | null; at?: string; age_seconds?: number; last_update?: string | null;
}
export const driverLocationApi = async (tripId: string): Promise<DriverLocation> => (await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(tripId)}/driver-location`, { timeout: 8000 })).data;

export const scheduledNoteApi = async (id: string): Promise<TransferNote | null> => (await apiClient.get(`/ambulance/scheduled/mine/${encodeURIComponent(id)}/note`)).data || null;
export const shareScheduledNoteApi = async (id: string, text: string, file: File | null): Promise<TransferNote> => {
  const form = new FormData(); form.append('text', text); form.append('consent', 'true'); if (file) form.append('file', file);
  return (await apiClient.put(`/ambulance/scheduled/mine/${encodeURIComponent(id)}/note`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 })).data;
};
export const VEHICLE_CHOICES = [['PTA','Patient transport'],['BLS','Basic life support (BLS)'],['ALS','Advanced life support (ALS)']] as const;
export const TRANSFER_CHOICES = [['DISCHARGE','Hospital discharge'],['HOSPITAL_TO_HOSPITAL','Hospital to hospital'],['DIALYSIS_REGULAR','Dialysis / regular appointments'],['LONG_DISTANCE','Long distance / outstation']] as const;
export const CONDITION_CHOICES = [['CONSCIOUS','Conscious'],['BREATHING_DIFFICULTY','Breathing difficulty'],['BLEEDING','Bleeding'],['ACCIDENT','Accident / injury'],['CHEST_PAIN','Chest pain'],['UNCONSCIOUS','Unconscious'],['OTHER','Other']] as const;
export const validateAmbulanceFile = (file: File | null) => file && (!['application/pdf','image/jpeg','image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) ? 'Choose a PDF, JPG or PNG up to 10 MB.' : null;

// ── Prepaid bookings (2026-11-23): fixed fare paid online before dispatch ──
export type RefundStatus = null | 'PENDING' | 'REFUNDED' | 'NONE' | 'NEEDS_SUPPORT';
export interface AmbulancePolicy { version: string; title: string; payment: string; rules: { when: string; charge: string; refund: string }[]; platform_fee?: string; refunds: string; never_more: string }
export interface PrepaidQuote { km: number; minutes: number | null; minutes_high?: number | null; approx?: boolean; fare: Rates; fare_amount?: number; patient_fee?: number; standard_fee?: number; fee_waived?: boolean; amount: number; policy_version: string; online_enabled?: boolean;
  /** false: nobody can take this trip now (not asked to pay). Missing = available. */
  available?: boolean; unavailable_reason?: string | null }
export interface CancelPreview { charge: number; refund: number; paid: number; fee_kept?: number; reason: string; rule: string }
export const ambulancePolicyApi = async (): Promise<AmbulancePolicy> => (await apiClient.get('/ambulance/policy')).data;
export const prepaidQuoteApi = async (q: { vehicle_type: string; pickup_lat: number; pickup_lng: number; drop_lat: number; drop_lng: number; at?: string; kind?: 'URGENT' | 'SCHEDULED' }): Promise<PrepaidQuote> =>
  (await apiClient.get('/ambulance/quote', { params: q })).data;
export const cancelPreviewApi = async (id: string): Promise<CancelPreview> => (await apiClient.get(`/ambulance/trips/mine/${encodeURIComponent(id)}/cancel-preview`)).data;
/** One wording everywhere for a wallet refund that has not landed yet. */
export const REFUND_TIME = 'usually within a few minutes';
export const refundOnWay = (amount?: number | null) => `${amount != null ? `${rupees(amount)} refund` : 'Your refund'} to your Vizito wallet is on its way, ${REFUND_TIME}.`;
/** Booking refused because nobody can take it (POST 409 { code: 'NO_AMBULANCE' }). */
export const isNoAmbulance = (e: unknown) => { const r = (e as { response?: { status?: number; data?: { code?: string; message?: unknown } } })?.response; return r?.data?.code === 'NO_AMBULANCE' || (r?.status === 409 && JSON.stringify(r?.data || '').includes('NO_AMBULANCE')); };
/** Plain refund line after a cancellation; null when there is nothing to say. */
export const refundText = (x: { refund_status?: RefundStatus; refund_amount?: number | null; cancel_charge?: number | null; refund_to?: 'WALLET' | 'BANK' | null }) =>
  x.refund_status === 'REFUNDED' ? (x.refund_to === 'WALLET' ? `${rupees(x.refund_amount)} refunded to your Vizito wallet. Use it on your next booking.` : `${rupees(x.refund_amount)} refunded to your original payment method${PAYMENTS_SIMULATED ? ' (test payment)' : ''}.`)
    : x.refund_status === 'PENDING' ? x.refund_to === 'BANK' ? `${rupees(x.refund_amount)} refund started, back in 5–7 working days.` : refundOnWay(x.refund_amount)
      : x.refund_status === 'NONE' ? `No refund (cancellation charge ${rupees(x.cancel_charge)}).`
        : x.refund_status === 'NEEDS_SUPPORT' ? 'Vizito support is completing your refund.' : null;

/**
 * Where the money stands on a cancelled trip. A prepaid trip cancelled moments ago has no refund_status yet (the
 * refund worker settles it shortly): that reads as a refund started for paid minus the cancellation charge.
 */
export type RefundState = 'REFUNDED' | 'PENDING' | 'NEEDS_SUPPORT' | 'NONE' | 'NOT_CHARGED';
export interface RefundInfo { state: RefundState; paid: number; /** Everything kept: cancellation charge + Vizito fee. */ charge: number; cancelCharge: number; fee: number; amount: number; toWallet: boolean }
export const refundInfo = (t: Pick<MyTrip, 'prepaid' | 'paid_amount' | 'cancel_charge' | 'refund_amount' | 'refund_status' | 'refund_to'> & { patient_fee?: number | null }): RefundInfo => {
  const paid = Number(t.paid_amount || 0);
  // A patient cancel (cancel_charge set) also keeps the ₹10 Vizito fee (policy 8 Dec).
  const fee = t.cancel_charge !== null && t.cancel_charge !== undefined ? Math.max(0, Number(t.patient_fee || 0)) : 0;
  const charge = Math.min(paid, Math.max(0, Number(t.cancel_charge || 0)) + fee);
  const amount = t.refund_amount !== null && t.refund_amount !== undefined ? Number(t.refund_amount) : Math.max(0, paid - charge);
  if (!t.prepaid || paid <= 0) return { state: 'NOT_CHARGED', paid: 0, charge: 0, cancelCharge: 0, fee: 0, amount: 0, toWallet: false };
  // New refunds go to the Vizito wallet; only older ones (refund_to BANK) went back to the bank.
  const toWallet = t.refund_to ? t.refund_to === 'WALLET' : true;
  const state: RefundState = t.refund_status === 'REFUNDED' || t.refund_status === 'NEEDS_SUPPORT' || t.refund_status === 'NONE' ? t.refund_status
    : amount <= 0 ? 'NONE' : 'PENDING';
  return { state, paid, charge, cancelCharge: Math.max(0, charge - fee), fee: Math.min(fee, charge), amount, toWallet };
};
/** How a prepaid trip was paid: online, from the wallet, or both. */
export const paidHowText = (t: { paid_amount?: number | null; wallet_paid?: number | null }) => {
  const paid = Number(t.paid_amount || 0), w = Number(t.wallet_paid || 0);
  return w <= 0 ? `Paid ${rupees(paid)} online` : w >= paid ? `Paid ${rupees(paid)} from your Vizito wallet` : `Paid ${rupees(paid)} (Vizito wallet ${rupees(w)} + online ${rupees(paid - w)})`;
};
/** Short chip for a cancelled trip in the list. */
export const refundChip = (i: RefundInfo) =>
  i.state === 'REFUNDED' ? `Refunded ${rupees(i.amount)}` : i.state === 'PENDING' ? 'Refund in progress'
    : i.state === 'NEEDS_SUPPORT' ? 'Refund with support' : i.state === 'NONE' ? 'Charge kept' : 'Not charged';
