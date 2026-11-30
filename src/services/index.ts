import axios, { AxiosError, type AxiosInstance, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

// Get API base URL from Vite environment variables or default to localhost API Gateway
const API_URL = (import.meta.env.VITE_API_URL as string) || 'http://localhost:3000';

const apiClient: AxiosInstance = axios.create({
  baseURL: API_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Unauthenticated patient auth calls (login, register, OTP, Google, password reset) must never
// send stale bearer tokens or force-reload /auth/login when a 401 comes back.
const PUBLIC_PATIENT_AUTH_RE =
  /\/patient\/auth\/(login|register(\/send-otp|\/verify-otp)?|send-otp|verify-otp|google|forgot-password(\/verify)?|reset-password|refresh-token)\/?$/;

// The phone model for "Logged-in devices". Chrome no longer puts it in the user-agent, but
// it gives it to the page through User-Agent Client Hints (Android Chrome/Edge only; others: none).
let deviceModel = '';
try {
  const uad = (navigator as Navigator & { userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string }> } }).userAgentData;
  void uad?.getHighEntropyValues?.(['model']).then((v) => {
    const m = String(v?.model || '').trim();
    if (/^[\w .()+-]{1,40}$/.test(m)) deviceModel = m;
  }).catch(() => undefined);
} catch { /* not supported */ }

// Request Interceptor: Attach bearer token if it exists in localStorage
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (deviceModel) config.headers.set('x-device-model', deviceModel);
    try {
      if (PUBLIC_PATIENT_AUTH_RE.test(config.url || '')) {
        return config;
      }

      // Check for user object in localStorage
      const userString = localStorage.getItem('vizito_user');
      let token: string | null = null;

      if (userString) {
        const user = JSON.parse(userString);
        token = user?.token || null;
      }

      // Fallback to standalone vizito_token if vizito_user doesn't have it or isn't set
      if (!token) {
        token = localStorage.getItem('vizito_token');
      }

      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (error) {
      console.error('Error reading auth token from localStorage:', error);
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

// Response Interceptor: Handle global errors like 401 Unauthorized
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    return response;
  },
  (error: AxiosError) => {
    if (error.response) {
      const { status } = error.response;
      // Rate limit: never show the server's internal "ThrottlerException" text to a person.
      if (status === 429 && error.response.data && typeof error.response.data === 'object') {
        (error.response.data as any).message = 'Too many attempts. Please wait a minute and try again.';
      }

      // Only force-logout on a 401 that came back from an authenticated request
      // (one that actually carried a bearer token) — that's a real session expiry.
      // A 401 on an unauthenticated auth call (login, register, forgot-password,
      // OTP verify) is a normal "wrong credentials" response and must be left alone
      // so the calling component's own catch block can show its error message,
      // instead of the page silently reloading out from under it.
      if (status === 401) {
        const hadAuthHeader = Boolean(error.config?.headers?.Authorization);
        const isPublicAuthCall = PUBLIC_PATIENT_AUTH_RE.test(error.config?.url || '');
        if (hadAuthHeader && !isPublicAuthCall) {
          // Clear auth details on unauthorized response
          localStorage.removeItem('vizito_user');
          localStorage.removeItem('vizito_token');

          // Redirect to login screen if window object exists
          if (typeof window !== 'undefined') {
            window.location.href = '/auth/login';
          }
        }
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
