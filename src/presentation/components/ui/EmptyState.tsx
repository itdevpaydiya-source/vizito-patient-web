import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import IllustratedEmpty from '../illustrations/IllustratedEmpty';

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  art?: string;
  action?: { label: string; onClick: () => void };
  secondaryAction?: React.ReactNode;
  className?: string;
}

/** Calm empty state reusing IllustratedEmpty artwork when art id is provided. */
export function EmptyState({
  title,
  description,
  icon,
  art,
  action,
  secondaryAction,
  className = '',
}: EmptyStateProps) {
  if (art) {
    return (
      <div className={className}>
        <IllustratedEmpty art={art} title={title} body={description} action={action} />
        {secondaryAction && <div className="mt-3 flex justify-center">{secondaryAction}</div>}
      </div>
    );
  }

  return (
    <section className={`vz-empty ${className}`} aria-live="polite">
      {icon && <div className="vz-empty__icon" aria-hidden="true">{icon}</div>}
      <h2 className="vz-empty__title">{title}</h2>
      <p className="vz-empty__desc">{description}</p>
      {(action || secondaryAction) && (
        <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
          {action && (
            <button type="button" onClick={action.onClick} className="vz-btn vz-btn--brand">
              {action.label}
            </button>
          )}
          {secondaryAction}
        </div>
      )}
    </section>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Unable to load this section',
  message,
  onRetry,
  retryLabel = 'Try again',
  className = '',
}: ErrorStateProps) {
  return (
    <section
      role="alert"
      className={`vz-card border-rose-200 bg-rose-50/70 text-center flex flex-col items-center gap-3 py-8 ${className}`}
    >
      <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-700 grid place-items-center">
        <AlertCircle className="w-6 h-6" aria-hidden="true" />
      </div>
      <h2 className="vz-section-title text-rose-950">{title}</h2>
      <p className="text-sm text-rose-800 max-w-md">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="vz-btn vz-btn--secondary mt-1">
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
      )}
    </section>
  );
}
