import React from 'react';
import { RefreshCw } from 'lucide-react';

interface RentalStateCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  tone?: 'neutral' | 'error';
  role?: 'status' | 'alert';
}

/**
 * Shared empty, informational, and error-retry card with accessible >=44px action buttons.
 */
export const RentalStateCard: React.FC<RentalStateCardProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  tone = 'neutral',
  role,
}) => {
  const isError = tone === 'error';
  return (
    <section
      role={role || (isError ? 'alert' : 'status')}
      className={`rounded-2xl border p-8 sm:p-10 text-center space-y-3 shadow-2xs ${
        isError ? 'border-rose-200 bg-rose-50/50' : 'border-[#EADFD3] bg-white'
      }`}
    >
      <div
        className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
          isError ? 'bg-rose-100 text-rose-700' : 'bg-[#FDF7F1] text-[#9C4119] border border-[#F3DEC9]'
        }`}
        aria-hidden="true"
      >
        {icon}
      </div>
      <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
      <p className="mx-auto max-w-md text-sm text-slate-600 leading-relaxed">{description}</p>
      {(actionLabel || secondaryLabel) && (
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B45F28] hover:bg-[#93491D] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              {actionLabel === 'Retry' && <RefreshCw className="w-4 h-4" aria-hidden="true" />}
              <span>{actionLabel}</span>
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-bold transition-colors cursor-pointer"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
};
