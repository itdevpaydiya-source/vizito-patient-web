/**
 * Pure formatting and sanitization helpers shared across patient equipment rental screens.
 */

export function formatInr(amount: number | string, decimals = 0): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Formats YYYY-MM-DD or ISO timestamps cleanly in Asia/Kolkata without inventing fallback dates. */
export function formatRentalDate(value?: string | null, withWeekday = false): string {
  if (!value) return '—';
  const raw = String(value).trim();
  const ymd = raw.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const parsed = ymd ? new Date(`${ymd}T12:00:00+05:30`) : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-IN', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/** Formats full event timestamps in readable Indian time (e.g., 03 Dec 2026, 4:18 pm). */
export function formatRentalTimestamp(value?: string | null): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Strips internal partner payout / platform commission sentences from backend order notes
 * so patients never see partner settlement percentages in tracking milestones.
 */
export function sanitizeMilestoneNote(note?: string): string {
  if (!note) return '';
  return note
    .replace(/\s*When collected:[^.]*platform fee[^.]*\./gi, '')
    .replace(/\s*\(\s*\d+%\s*platform fee[^)]*\)/gi, '')
    .trim();
}

/** Replaces embedded raw YYYY-MM-DD dates in backend banner copy with readable dates. */
export function sanitizeBannerDates(text?: string | null): string {
  if (!text) return '';
  return text.replace(/(\d{4}-\d{2}-\d{2})/g, (ymd) => formatRentalDate(ymd));
}

/** Enforces 10-digit Indian mobile numbers starting with 6-9, digits-only while typing. */
export function sanitizeMobileTyping(value: string): string {
  return value.replace(/\D/g, '').replace(/^[0-5]+/, '').slice(0, 10);
}

export function isValidIndianMobile(value: string): boolean {
  return /^[6-9]\d{9}$/.test(value);
}

/** Produces a deterministic React key for timeline items without bare index-only collisions. */
export function buildTimelineKey(
  step: { id?: string; status?: string; code?: string; title?: string; timestamp?: string | null },
  index: number
): string {
  if (step.id) return step.id;
  const tag = step.status || step.code || step.title || 'step';
  return `${tag}-${step.timestamp || 'pending'}-${index}`;
}
