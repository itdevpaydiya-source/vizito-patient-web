import { exploreAssets } from '../assets/explore';

/**
 * Business image rule (owner 28 Nov), one place for every patient screen:
 *   branch photo  >  image the business uploaded (cover, then logo)  >  app fallback.
 * Uploaded files are stored as "/uploads/..." paths served by the API gateway, so a relative path
 * must be resolved against the API host (on the patient app's own origin it returns index.html).
 */
export type BusinessImageKind = 'doctor' | 'hospital' | 'lab' | 'homecare' | 'pharmacy' | 'equipment' | 'ambulance' | 'bloodbank' | 'other';

const API = () => String(import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');

/** A stored image link the browser can load: app assets and absolute links pass through. */
export const mediaUrl = (u?: string | null): string | null => {
  const s = typeof u === 'string' ? u.trim() : '';
  if (!s) return null;
  if (/^(https?:|blob:|data:|\/images\/|\/equipment\/|\/src\/|\/assets\/)/i.test(s)) return s;
  return `${API()}/${s.replace(/^\//, '')}`;
};

export interface BusinessImageInput { branch?: string | null; cover?: string | null; logo?: string | null }

/** First real image by the rule, resolved; null when the business uploaded nothing. */
export const pickBusinessImage = (i: BusinessImageInput): string | null =>
  mediaUrl(i.branch) || mediaUrl(i.cover) || mediaUrl(i.logo);

/** The app's own illustration for a business type (shown when nothing was uploaded). */
export const businessFallback = (kind: BusinessImageKind): string =>
  (exploreAssets.fallbacks as Record<string, string>)[kind] || exploreAssets.tiles.allProviders;
