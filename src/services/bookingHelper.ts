import { formatTime } from '../utils/dateFormat';
import { ENDPOINTS } from "./endpoints";
import apiClient from "./index";

// Online appointment booking â€” all data is real and backend-authoritative.
//   Doctor:   provider(doctor) -> date -> slots -> book
//   Hospital: provider(hospital) -> branches -> departments -> doctors -> date -> slots -> book
// Nothing here fabricates slots/fees/booking ids â€” the backend is the source of truth.

export interface DoctorDetail {
  full_name: string | null;
  specialization: string | null;
  super_specialization: string | null;
  qualification: string | null;
  experience_years: number | null;
  languages: string | null;
  in_clinic_fee: number | null;
  video_consultation_fee: number | null;
  about: string | null;
  medical_registration_number?: string | null;
  medical_council_name?: string | null;
  registration_verified?: boolean;
}

export interface ProviderDetail {
  display_type?: string | null;
  pause?: import('./types').ProviderPause | null;
  hospital?: import('./types').HospitalFacts | null;
  image_url?: string | null;
  id: string;
  business_name: string;
  partner_type: string;
  status: string;
  doctor: DoctorDetail | null;
  pharmacy?: { license_number?: string | null; address: string | null; phone: string | null; pin?: { lat: number; lng: number } | null } | null;
}

export interface Branch {
  /** Bug #7: set when this is a hospital branch where the doctor works (book it through the hospital flow). */
  hospital_partner_id?: string | null;
  hospital_name?: string | null;
  hours?: {day:string;open:string;close:string}[];
  facility_id: number;
  name: string;
  facility_type: string | null;
  address_line_1: string | null;
  area?: string | null;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  emergency_contact?: string | null;
  pincode: string | null;
  fee: number | null;
  photo_url?: string | null;
  pin?: { lat: number; lng: number } | null; // confirmed by the business on the map
}

export interface BranchDepartment {
  doctor_count: number;
  facility_department_id: number;
  department_id: number | null;
  name: string;
  code: string | null;
  online_fee: number | null;
  in_person_fee: number | null;
}

export interface BranchDoctor {
  facility_department_id: number;
  in_person_fee: number | null;
  registration_verified: boolean;
  qualification?: string | null;
  department?: string | null;
  doctor_partner_id: string;
  doctor_user_id: number;
  name: string;
  specialization: string | null;
  experience_years: number | null;
  gender?: string | null;
  photo_url?: string | null;
  sub_specialty?: string | null;
  expertise?: string[];
  designation?: string | null;
  next_available?: {date:string;time:string}|null;
  room_number: string | null;
  facility_id: number;
}

export interface AvailableSlot {
  time_slot_id: number;
  slot_date: string;
  start_time: string;   // HH:mm:ss
  end_time: string;
  facility_id: number | null;
  fee: number | null;
  /** What a video consultation in this slot costs (doctor or department video fee). */
  video_fee?: number | null;
  // Resolved from the facility's own catalogue record (same source as its pricing above) â€” a doctor
  // can hold slots at more than one clinic, so this is per-slot, not a single fixed "doctor's clinic".
  // No resolved city/state name exists anywhere in the backend today (catalogue only stores city_id/
  // state_id foreign keys, never joined to a name) â€” address is street-level only.
  facility_name: string | null;
  facility_type: string | null;   // e.g. "Clinic" / "Hospital" / "Sub Branch"
  facility_address: string | null;
  is_booked?: boolean;
}

export interface AvailabilityDay {
  date: string;
  status: 'AVAILABLE' | 'FULLY_BOOKED' | 'OFF' | 'UNAVAILABLE' | 'PAUSED';
  total_slots: number;
  available_slots: number;
  booked_slots: number;
}
export interface NextAvailableSlot {
  date: string;
  time_slot_id: number;
  start_time: string;
  end_time: string;
  facility_id: number;
  facility_name: string | null;
  fee: number | null;
  video_fee: number | null;
}
export interface ProviderAvailability {
  timezone: string;
  slot_minutes: number | null;
  next_available: NextAvailableSlot | null;
  days: AvailabilityDay[];
  paused?: import('./types').ProviderPause | null;
}
export const getProviderAvailabilityApi = async (
  doctorId: string, from: string, facilityId: number, hospitalId?: string, days=60, consultationType?: string,
): Promise<ProviderAvailability> => {
  const res = await apiClient.get(`/patients/providers/${doctorId}/availability`, {
    params: { from, days, facility_id: facilityId, ...(hospitalId ? { hospital_partner_id: hospitalId } : {}), ...(consultationType ? { consultation_type: consultationType } : {}) },
  });
  return unwrap<ProviderAvailability>(res);
};

export interface CreatedBooking {
  id: string;
  booking_number: string;
  booking_status: string;
  total_amount: string | number;
  booking_date: string;
  appointment?: any;
  payment_status?: string;
  // Only present when the booking was created via an online payment (see CreateBookingInput.payment) â€”
  // the simulated gateway's reference id for the charge that was made before this booking existed.
  payment_reference_id?: string;
  payment_method?: string;
}

const unwrap = <T>(res: any): T => (res?.data?.data ?? res?.data) as T;

export const getProviderDetailApi = async (partnerId: string): Promise<ProviderDetail | null> => {
  const res = await apiClient.get(ENDPOINTS.PATIENTS.PROVIDER_DETAIL(partnerId));
  const detail = unwrap<ProviderDetail>(res) ?? null;
  if (detail?.pharmacy?.address) detail.pharmacy.address = detail.pharmacy.address.replace(/\bNear\s+Near\b/gi, 'Near');
  return detail;
};

export const getBranchesApi = async (partnerId: string): Promise<Branch[]> => {
  const res = await apiClient.get(ENDPOINTS.PATIENTS.PROVIDER_BRANCHES(partnerId));
  const list = unwrap<Branch[]>(res);
  return Array.isArray(list) ? list : [];
};

export const getBranchDepartmentsApi = async (partnerId: string, facilityId: number): Promise<BranchDepartment[]> => {
  const res = await apiClient.get(ENDPOINTS.PATIENTS.BRANCH_DEPARTMENTS(partnerId, facilityId));
  const list = unwrap<BranchDepartment[]>(res);
  return Array.isArray(list) ? list : [];
};

export const getBranchDoctorsApi = async (facilityId: number, facilityDepartmentId?: number): Promise<BranchDoctor[]> => {
  const res = await apiClient.get(ENDPOINTS.PATIENTS.BRANCH_DOCTORS(facilityId), {
    params: facilityDepartmentId ? { facility_department_id: facilityDepartmentId } : {},
  });
  const list = unwrap<BranchDoctor[]>(res);
  return Array.isArray(list) ? list : [];
};

// Real, date-gated branch doctors â€” a doctor is only included if they have a genuine bookable slot
// at THIS branch on `date` (backend-enforced). Same BranchDoctor shape as getBranchDoctorsApi, so it
// can drop straight into the same `doctors` state; this is the date-aware replacement used once a
// date has been selected, not a parallel/competing source of truth.
export const getAvailableBranchDoctorsApi = async (
  facilityId: number,
  date: string,
  facilityDepartmentId?: number,
): Promise<BranchDoctor[]> => {
  const res = await apiClient.get('/patients/available-doctors', {
    params: {
      date,
      facility_id: facilityId,
      ...(facilityDepartmentId ? { facility_department_id: facilityDepartmentId } : {}),
    },
  });
  const list = unwrap<BranchDoctor[]>(res);
  return Array.isArray(list) ? list : [];
};

export const isSlotInPast = (slotDate: string, startTime: string): boolean => {
  if (!slotDate || !startTime) return false;
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const todayStr = `${year}-${month}-${day}`;

  const cleanDate = slotDate.split('T')[0];

  if (cleanDate < todayStr) return true;
  if (cleanDate > todayStr) return false;

  // Slot is today: compare start time (HH:mm) against current time
  const currentHours = String(now.getHours()).padStart(2, '0');
  const currentMinutes = String(now.getMinutes()).padStart(2, '0');
  const currentTimeStr = `${currentHours}:${currentMinutes}`;

  const parts = startTime.split(':');
  const slotTimeStr = `${(parts[0] || '0').padStart(2, '0')}:${(parts[1] || '00').padStart(2, '0')}`;

  return slotTimeStr < currentTimeStr;
};

// Same as getProviderSlotsApi, plus whether the doctor (or the hospital) has paused new bookings,
// so the screen can say so instead of a bare "no slots".
/** The doctor's hours on a day with the consultation modes offered in each (IN_PERSON / VIDEO / HOME_VISIT). */
export interface OfferedHours { clinic_id: number | null; start_time: string; end_time: string; modes: string[] }
export const getOfferedModesApi = async (doctorPartnerId: string, date: string): Promise<OfferedHours[]> => {
  const res = await apiClient.get('/doctor/availability/offered-modes', { params: { doctor: doctorPartnerId, date } });
  return Array.isArray(res?.data?.hours) ? res.data.hours : [];
};

/** Visit types the doctor offers over the next 30 days (IN_PERSON / VIDEO / HOME_VISIT), before a date is chosen. */
export const getUpcomingModesApi = async (doctorPartnerId: string): Promise<string[]> => {
  const res = await apiClient.get('/doctor/availability/offered-modes', { params: { doctor: doctorPartnerId } });
  return Array.isArray(res?.data?.modes) ? res.data.modes : [];
};

export const getProviderSlotsWithPauseApi = async (
  doctorPartnerId: string, date: string, facilityId?: number, hospitalPartnerId?: string, consultationType?: string,
): Promise<{ slots: AvailableSlot[]; paused: (import('./types').ProviderPause & { by: 'doctor' | 'hospital' }) | null }> => {
  const params: Record<string, string> = { date };
  if (facilityId) params.facility_id = String(facilityId);
  if (hospitalPartnerId) params.hospital_partner_id = hospitalPartnerId;
  if (consultationType) params.consultation_type = consultationType;
  const res = await apiClient.get(ENDPOINTS.PATIENTS.PROVIDER_SLOTS(doctorPartnerId), { params });
  const paused = (res as any)?.data?.paused || null;
  const list = unwrap<AvailableSlot[]>(res);
  const rawList = Array.isArray(list) ? list : [];
  return { slots: rawList.filter((s) => !isSlotInPast(s.slot_date || date, s.start_time)), paused };
};

export const getProviderSlotsApi = async (
  doctorPartnerId: string,
  date: string,
  facilityId?: number,
  // Hospital flow: the hospital that credentialed this doctor at the branch.
  hospitalPartnerId?: string,
  consultationType?: string,
): Promise<AvailableSlot[]> => {
  const params: Record<string, string> = { date };
  if (facilityId) params.facility_id = String(facilityId);
  if (hospitalPartnerId) params.hospital_partner_id = hospitalPartnerId;
  if (consultationType) params.consultation_type = consultationType;
  const res = await apiClient.get(ENDPOINTS.PATIENTS.PROVIDER_SLOTS(doctorPartnerId), { params });
  const list = unwrap<AvailableSlot[]>(res);
  const rawList = Array.isArray(list) ? list : [];
  return rawList.filter((s) => !isSlotInPast(s.slot_date || date, s.start_time));
};

export interface CreateBookingInput {
  document_ids?: string[];
  partner_id: string;         // the DOCTOR partner uuid (bookable provider)
  service_type: string;       // 'In Person' | 'Video' | 'Home Visit'
  booking_date: string;       // YYYY-MM-DD
  time_slot_id: number;
  time_slot: string;          // HH:mm (start)
  family_member_id?: string;  // family member's users.id when booking for a dependent
  // For hospital/clinic bookings: the owning hospital's partner uuid. Stored on the booking so the
  // hospital's staff dashboard sees it (the doctor sees it via the doctor id). Omitted for doctor-direct.
  hospital_partner_id?: string;
  notes?: string;
  payment_mode?: string;
  // Present for every online payment mode â€” absent for CASH. When present, the backend charges
  // this BEFORE creating the booking or reserving the slot, so an abandoned/declined payment
  // attempt never leaves a real booking (or a held slot) behind (see BUGS.md #57).
  payment?: ProcessPaymentInput;
  // Wallet W3: spend the Vizito wallet first; `payment` then covers only the remainder (absent when the wallet pays all).
  use_wallet?: boolean;
}

export const createBookingApi = async (input: CreateBookingInput): Promise<CreatedBooking> => {
  const res = await apiClient.post(ENDPOINTS.PATIENTS.BOOKINGS, input);
  return (res?.data?.data ?? res?.data) as CreatedBooking;
};

// â”€â”€â”€ Payment (simulated â€” no real gateway wired in yet) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The payable amount is never sent from here â€” the backend resolves it from the booking's own
// stored total_amount and ignores anything the client sends (see vizito-booking's
// PaymentsService.initiate). This type intentionally has no `amount` field.
export type PaymentMethod = 'UPI' | 'CARD' | 'NET_BANKING' | 'WALLET' | 'CASH';

export interface ProcessPaymentInput {
  payment_method: PaymentMethod;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
  upi_id?: string;
  // Only the last 4 digits are ever sent â€” see ProcessPaymentDto on the backend for why.
  card_last4?: string;
  card_holder_name?: string;
  bank_name?: string;
  wallet_provider?: string;
}

export interface PaymentResult {
  success: boolean;
  reference_id: string;
  failure_reason?: string;
  payment_status: 'PENDING' | 'PARTIAL' | 'PAID' | 'FAILED' | 'REFUNDED';
  booking_status: string;
  amount: number;
  currency: string;
}

export const processPaymentApi = async (
  bookingId: string,
  input: ProcessPaymentInput,
): Promise<PaymentResult> => {
  const res = await apiClient.post(ENDPOINTS.BOOKINGS.PAYMENT(bookingId), input);
  return (res?.data?.data ?? res?.data) as PaymentResult;
};

export interface PaymentStatusResult {
  payment_status: 'PENDING' | 'PARTIAL' | 'PAID' | 'FAILED' | 'REFUNDED';
  booking_status: string;
  total_amount: number;
  currency: string;
}

export const getPaymentStatusApi = async (bookingId: string): Promise<PaymentStatusResult> => {
  const res = await apiClient.get(ENDPOINTS.BOOKINGS.PAYMENT(bookingId));
  return (res?.data?.data ?? res?.data) as PaymentStatusResult;
};

// Formats a HH:mm:ss backend time to a friendly 10:00 AM label.
// Walk-in slots are stored as "06:00 AM", online ones as "06:00:00" â€” both come out as "6:00 AM".
export const formatSlotTime = (t: string): string => formatTime(t);
