import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface RentalPageHeaderProps {
  breadcrumbs: BreadcrumbItem[];
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

/**
 * Shared accessible header + breadcrumb bar for patient medical equipment screens.
 */
export const RentalPageHeader: React.FC<RentalPageHeaderProps> = ({
  breadcrumbs,
  eyebrow,
  title,
  subtitle,
  actions,
}) => {
  const hasHeading = Boolean(eyebrow || title || subtitle);

  const breadcrumbNav = (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-slate-500 font-medium">
      {breadcrumbs.map((crumb, idx) => {
        const isLast = idx === breadcrumbs.length - 1;
        return (
          <React.Fragment key={`${crumb.label}-${idx}`}>
            {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />}
            {crumb.to && !isLast ? (
              <Link
                to={crumb.to}
                className="inline-flex items-center min-h-[44px] px-1.5 -mx-1 rounded-lg hover:text-[#9C4119] hover:bg-[#FDF7F1] transition-colors focus-visible:outline-2 focus-visible:outline-[#B45F28]"
              >
                {crumb.label}
              </Link>
            ) : (
              <span className={isLast ? 'font-bold text-[#9C4119] py-2' : 'py-2'}>
                {crumb.label}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );

  if (!hasHeading) {
    return (
      <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        {breadcrumbNav}
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </header>
    );
  }

  return (
    <header className="space-y-2.5">
      {breadcrumbNav}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          {eyebrow && (
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#9C4119]">
              {eyebrow}
            </p>
          )}
          {title && (
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 leading-tight">
              {title}
            </h1>
          )}
          {subtitle && <p className="text-sm text-slate-600 leading-relaxed">{subtitle}</p>}
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
    </header>
  );
};
