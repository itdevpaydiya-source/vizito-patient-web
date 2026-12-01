import { ENDPOINTS } from "./endpoints";
import apiClient from "./index";

export interface PatientRegisterPayload {
  full_name: string;
  // Mobile or email: at least one is required (the verified one is bound to registration_token).
  phone?: string;
  email?: string;
  password: string;
  // Backend-issued proof that the phone/email was OTP-verified (from registerVerifyOtpApi).
  registration_token: string;
  // YYYY-MM-DD. Age is derived from this on read — never sent/stored separately.
  date_of_birth?: string;
  gender?: string;
  address?: {
    street: string;
    city: string;
    state: string;
    pincode: string;
    latitude?: number;
    longitude?: number;
    is_default: boolean;
  };
  // The terms documents ticked at sign-up (id + version); the server records them with the account.
  accepted_terms?: { document_id: string; version: string }[];
}

// NEW-patient registration Step 1: request a registration OTP for a not-yet-registered phone/email.
export const registerSendOtpApi = async (identifier: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier } : { email: identifier };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.REGISTER_SEND_OTP, payload);
  return response.data;
};

// NEW-patient registration Step 2: verify the OTP; returns a short-lived registration_token.
export const registerVerifyOtpApi = async (identifier: string, otp: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier, otp } : { email: identifier, otp };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.REGISTER_VERIFY_OTP, payload);
  return response.data;
};

export interface PatientLoginPayload {
  email?: string;
  phone?: string;
  password: string;
}

// Registers a patient against the real backend. A backend failure throws the real error —
// there is intentionally NO fake/success fallback.
export const registerPatientApi = async (payload: PatientRegisterPayload) => {
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.REGISTER, payload);
  return response.data;
};

// Logs a patient in with email/phone + password. No fake fallback.
export const loginPatientApi = async (payload: PatientLoginPayload) => {
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.LOGIN, payload);
  return response.data;
};

// Google patient sign-in — points at the patient route (backend Google flow unchanged).
export const googlePatientApi = async (idToken: string) => {
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.GOOGLE, { idToken });
  return response.data;
};

// Requests a login OTP for an existing patient. No fake fallback.
export const sendOtpApi = async (identifier: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier } : { email: identifier };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.SEND_OTP, payload);
  return response.data;
};

// Verifies a login OTP and returns the real auth response (tokens). No fake fallback.
export const verifyOtpApi = async (identifier: string, otp: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier, otp } : { email: identifier, otp };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.VERIFY_OTP, payload);
  return response.data;
};

// Password reset (patient-scoped): request a reset code, check it without using it up, then set the new password.
export const forgotPasswordApi = async (identifier: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier } : { email: identifier };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.FORGOT_PASSWORD, payload);
  return response.data;
};

export const verifyForgotPasswordOtpApi = async (identifier: string, otp: string, type: 'mobile' | 'email') => {
  const payload = type === 'mobile' ? { phone: identifier, otp } : { email: identifier, otp };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.FORGOT_PASSWORD_VERIFY, payload);
  return response.data;
};

export const resetPasswordApi = async (
  identifier: string,
  otp: string,
  newPassword: string,
  type: 'mobile' | 'email',
) => {
  const payload =
    type === 'mobile' ? { phone: identifier, otp, newPassword } : { email: identifier, otp, newPassword };
  const response = await apiClient.post(ENDPOINTS.PATIENT_AUTH.RESET_PASSWORD, payload);
  return response.data;
};
