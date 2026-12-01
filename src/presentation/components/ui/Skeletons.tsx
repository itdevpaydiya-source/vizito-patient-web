import React from 'react';

export function LineSkeleton({ width = '100%', height = 14, className = '' }: { width?: string; height?: number; className?: string }) {
  return <div className={`vz-skel ${className}`} style={{ width, height }} aria-hidden="true" />;
}

export function CardListSkeleton({ count = 4, columns = 'single' }: { count?: number; columns?: 'single' | 'grid' }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading items"
      className={columns === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4' : 'grid gap-3'}
    >
      <span className="sr-only" role="status">Loading…</span>
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="vz-card flex gap-4 items-start">
          <div className="vz-skel w-20 h-20 rounded-xl shrink-0" />
          <div className="flex-1 min-w-0 grid gap-2.5">
            <div className="vz-skel h-5 w-3/4" />
            <div className="vz-skel h-4 w-1/2" />
            <div className="vz-skel h-4 w-2/3" />
            <div className="flex gap-2 pt-1">
              <div className="vz-skel h-9 w-24 rounded-lg" />
              <div className="vz-skel h-9 w-28 rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function BookingRowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading bookings" className="grid gap-3">
      <span className="sr-only" role="status">Loading bookings…</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="vz-card grid gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="vz-skel w-12 h-12 rounded-full shrink-0" />
              <div className="grid gap-2 flex-1 max-w-sm">
                <div className="vz-skel h-4 w-48" />
                <div className="vz-skel h-3.5 w-36" />
              </div>
            </div>
            <div className="vz-skel h-6 w-20 rounded-full" />
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="vz-skel h-4 w-44" />
            <div className="vz-skel h-10 w-28 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading details" className="grid gap-4">
      <span className="sr-only" role="status">Loading details…</span>
      <div className="vz-card grid gap-3">
        <div className="vz-skel h-7 w-64" />
        <div className="vz-skel h-4 w-48" />
        <div className="vz-skel h-24 w-full mt-2" />
      </div>
      <div className="vz-card grid gap-3">
        <div className="vz-skel h-5 w-40" />
        <div className="vz-skel h-4 w-full" />
        <div className="vz-skel h-4 w-5/6" />
      </div>
    </div>
  );
}

export function SlotGridSkeleton({ slots = 6 }: { slots?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading available time slots" className="grid grid-cols-3 gap-2">
      <span className="sr-only" role="status">Loading available slots…</span>
      {Array.from({ length: slots }, (_, i) => (
        <div key={i} className="vz-skel h-11 rounded-lg" />
      ))}
    </div>
  );
}
