import React from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface StatusBadgeProps {
  label: React.ReactNode;
  tone?: StatusTone;
  status?: string;
  live?: boolean;
  icon?: React.ReactNode;
  className?: string;
}

/** Semantic tone mapper used uniformly across doctor, lab, pharmacy, homecare, rental & support states. */
export function mapStatusTone(status?: string): StatusTone {
  const s = String(status || '').toUpperCase();
  if (/CONFIRMED|COMPLETED|DELIVERED|COLLECTED|PAID|REPORTED|VERIFIED|ACTIVE_CALL|READY|APPROVED/.test(s)) {
    return 'success';
  }
  if (/PENDING|WAIT|PREPAR|PACK|DISPATCH|TRANSIT|PROCESS|QUOT|CHECKED_IN|IN_CONSULT|IN_PROGRESS|ONGOING/.test(s)) {
    return 'warning';
  }
  if (/CANCEL|FAIL|REJECT|NO_SHOW|EXPIRED|REFUND_FAILED|ERROR/.test(s)) {
    return 'danger';
  }
  if (/REFUND|RESCHED|BOOKED|NEW|SCHEDULED/.test(s)) {
    return 'info';
  }
  return 'neutral';
}

export function StatusBadge({
  label,
  tone,
  status,
  live = false,
  icon,
  className = '',
}: StatusBadgeProps) {
  const resolvedTone = tone || mapStatusTone(status);
  return (
    <span className={`vz-badge vz-badge--${resolvedTone} ${live ? 'is-live' : ''} ${className}`}>
      {live && <span className="vz-live-dot" aria-hidden="true" />}
      {!live && icon}
      <span>{label}</span>
    </span>
  );
}
