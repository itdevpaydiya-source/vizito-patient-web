import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

/** Shared top header layout across Patient Portal screens (single H1 + optional subtitle & one action). */
export function PageHeader({ title, subtitle, breadcrumb, action, className = '' }: PageHeaderProps) {
  return (
    <header className={`vz-page-header ${className}`}>
      <div className="vz-page-header__lead">
        <div className="vz-page-header__titles">
          {breadcrumb && <div className="mb-1 text-xs text-slate-600 font-medium">{breadcrumb}</div>}
          <h1 className="vz-title">{title}</h1>
          {subtitle && <p className="vz-subtitle">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="vz-header-action">{action}</div>}
    </header>
  );
}

export interface BackHeaderProps extends PageHeaderProps {
  backTo?: string;
  backLabel?: string;
  onBack?: () => void;
}

/** Sub-screen header with a guaranteed 44px back target, semantic H1 title, and optional single right action. */
export function BackHeader({
  title,
  subtitle,
  breadcrumb,
  action,
  backTo,
  backLabel = 'Back',
  onBack,
  className = '',
}: BackHeaderProps) {
  const navigate = useNavigate();
  const handleBack = () => {
    if (onBack) return onBack();
    if (backTo) return navigate(backTo);
    navigate(-1);
  };

  return (
    <header className={`vz-back-header ${className}`}>
      <div className="vz-page-header__lead">
        <button
          type="button"
          onClick={handleBack}
          className="vz-back-btn"
          aria-label={backLabel}
          data-tooltip={backLabel}
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{backLabel}</span>
        </button>
        <div className="vz-page-header__titles">
          {breadcrumb && <div className="mb-1 text-xs text-slate-600 font-medium">{breadcrumb}</div>}
          <h1 className="vz-title">{title}</h1>
          {subtitle && <p className="vz-subtitle">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="vz-header-action">{action}</div>}
    </header>
  );
}

export interface StickyActionBarProps {
  price?: React.ReactNode;
  caption?: React.ReactNode;
  primaryLabel: string;
  onPrimary: () => void;
  disabled?: boolean;
  disabledReason?: string;
  loading?: boolean;
  secondaryAction?: React.ReactNode;
  className?: string;
}

/** Thumb-friendly sticky CTA bar with optional summary price, loading spinner, and accessible disabled reason. */
export function StickyActionBar({
  price,
  caption,
  primaryLabel,
  onPrimary,
  disabled,
  disabledReason,
  loading,
  secondaryAction,
  className = '',
}: StickyActionBarProps) {
  return (
    <div className={`vz-sticky-bar ${className}`} role="region" aria-label="Action summary">
      <div className="vz-sticky-bar__meta">
        {price && <div className="vz-sticky-bar__price">{price}</div>}
        {(disabled && disabledReason ? disabledReason : caption) && (
          <div className="vz-sticky-bar__caption">{disabled && disabledReason ? disabledReason : caption}</div>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {secondaryAction}
        <button
          type="button"
          onClick={onPrimary}
          disabled={disabled || loading}
          title={disabled && disabledReason ? disabledReason : undefined}
          className="vz-btn vz-btn--primary"
        >
          {loading && <span className="vz-btn__spinner" aria-hidden="true" />}
          <span>{primaryLabel}</span>
        </button>
      </div>
    </div>
  );
}
