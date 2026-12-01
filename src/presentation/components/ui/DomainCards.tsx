import React from 'react';
import { Calendar, MapPin } from 'lucide-react';
import { StatusBadge, type StatusTone } from './StatusBadge';

export interface BookingCardProps {
  serviceTypeLabel: string; // e.g. "Video consult", "Lab test", "Medicine order"
  businessOrProviderName: string; // e.g. "Dr. Meera Rao · Rao Ortho Clinic"
  statusLabel: string;
  statusRaw?: string;
  statusTone?: StatusTone;
  live?: boolean;
  dateTime?: string | null;
  location?: string | null;
  amountText?: string | null;
  paymentBadge?: React.ReactNode;
  avatar?: React.ReactNode;
  metaChips?: React.ReactNode;
  actions?: React.ReactNode;
  onOpen?: () => void;
  className?: string;
}

/** Unified booking/order card clearly showing TYPE + BUSINESS, status, right-aligned ₹ amount & actions. */
export function BookingCard({
  serviceTypeLabel,
  businessOrProviderName,
  statusLabel,
  statusRaw,
  statusTone,
  live = false,
  dateTime,
  location,
  amountText,
  paymentBadge,
  avatar,
  metaChips,
  actions,
  onOpen,
  className = '',
}: BookingCardProps) {
  return (
    <article
      className={`vz-card vz-card--interactive grid gap-3 ${onOpen ? 'cursor-pointer' : ''} ${className}`}
      onClick={onOpen}
    >
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {avatar && <div className="shrink-0">{avatar}</div>}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-teal-800 uppercase tracking-wide">
              {serviceTypeLabel}
            </p>
            <h3 className="text-[17px] font-semibold text-slate-900 leading-snug mt-0.5 break-words">
              {businessOrProviderName}
            </h3>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <StatusBadge label={statusLabel} status={statusRaw || statusLabel} tone={statusTone} live={live} />
          {paymentBadge}
          {amountText && (
            <span className="text-[18px] font-semibold text-slate-900 tabular-nums">{amountText}</span>
          )}
        </div>
      </div>

      {(dateTime || location) && (
        <div className="grid gap-1.5 text-[14px] text-slate-600">
          {dateTime && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span>{dateTime}</span>
            </div>
          )}
          {location && (
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="min-w-0 break-words">{location}</span>
            </div>
          )}
        </div>
      )}

      {metaChips && <div className="flex flex-wrap gap-2">{metaChips}</div>}

      {actions && (
        <div
          className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      )}
    </article>
  );
}

export interface RecordCardProps {
  recordType: string;
  title: string;
  providerOrSubtitle?: string | null;
  dateLabel?: string | null;
  icon?: React.ReactNode;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/** Unified medical record card (Prescriptions, Lab reports, Documents, Vitals). */
export function RecordCard({
  recordType,
  title,
  providerOrSubtitle,
  dateLabel,
  icon,
  badges,
  actions,
  className = '',
}: RecordCardProps) {
  return (
    <article className={`vz-card vz-card--interactive flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}>
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        {icon && (
          <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-800 grid place-items-center shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="vz-badge vz-badge--info">{recordType}</span>
            {badges}
          </div>
          <h3 className="text-[16px] font-semibold text-slate-900 leading-snug break-words">{title}</h3>
          {(providerOrSubtitle || dateLabel) && (
            <p className="text-[14px] text-slate-600 mt-1">
              {[providerOrSubtitle, dateLabel].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </article>
  );
}
