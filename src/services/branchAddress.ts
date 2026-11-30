/**
 * Short patient-facing address for a branch/clinic: area (or the last part of the street line),
 * then city (or PIN when no city). Uses whatever the business filled, so cards never go blank.
 */
export const branchAddress = (l?: { area?: string | null; address?: string | null; city?: string | null; pincode?: string | null } | null): string => {
  if (!l) return '';
  const street = (l.address || '').split(',').map((x) => x.trim()).filter(Boolean);
  const parts = [l.area || street[street.length - 1], l.city || l.pincode].filter(Boolean) as string[];
  return Array.from(new Set(parts)).join(', ');
};
