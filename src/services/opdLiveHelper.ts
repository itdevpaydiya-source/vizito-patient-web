import apiClient from "./index";

// Patient's own live OPD queue status (Phase 4). GET /opd/patient/appointments/:id/live via the gateway.
export type DoctorSessionState = 'NOT_STARTED' | 'ACTIVE' | 'PAUSED' | 'BREAK' | 'CLOSED';
export interface PatientLiveQueue {
  appointment_id: string;
  in_clinic_queue: boolean;
  status: string;
  queue_state?: string;
  token?: string | null;
  position?: number | null;
  ahead?: number | null;
  eta_minutes?: number | null;
  eta_range?: { min: number; max: number } | null;
  now_serving_token?: string | null;
  called_at?: string | null;
  recall_count?: number;
  max_recalls?: number;
  doctor?: { name?: string | null; session_state: DoctorSessionState | string; delay_minutes?: number | null; break_until?: string | null; room?: string | null };
  version?: number;
  updated_at?: string;
}

export const getPatientLiveQueueApi = async (appointmentId: string): Promise<PatientLiveQueue> =>
{ const d = (await apiClient.get(`/opd/patient/appointments/${encodeURIComponent(appointmentId)}/live`)).data; return d?.appointment_id ? d : d?.data ?? d; };
