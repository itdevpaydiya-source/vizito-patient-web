import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Phone,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { PatientRentalOrder, RentalOrderStatus } from './types';
import { equipmentService, INFORMATIONAL_SECURITY_DEPOSIT_NOTICE } from './equipmentService';
import { RentalPageHeader } from './components/RentalPageHeader';
import { RentalStateCard } from './components/RentalStateCard';
import { RentalStatusBadge, type BadgeTone } from './components/RentalStatusBadge';
import {
  buildTimelineKey,
  formatRentalTimestamp,
  sanitizeMilestoneNote,
} from './components/rentalUiUtils';

function trackingStatusMeta(status: RentalOrderStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'out_for_delivery':
      return { label: 'Out for Delivery', tone: 'copper' };
    case 'active':
      return { label: 'Delivered & Active', tone: 'emerald' };
    case 'return_scheduled':
    case 'return_requested':
      return { label: 'Return Scheduled', tone: 'amber' };
    case 'return_inspection_pending':
      return { label: 'Inspection Pending', tone: 'amber' };
    case 'completed':
      return { label: 'Completed', tone: 'emerald' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'rose' };
    case 'rejected':
      return { label: 'Declined', tone: 'rose' };
    default:
      return { label: 'Confirmed — Preparing Dispatch', tone: 'amber' };
  }
}

function handoverChecklistForCategory(mediaCategory?: string): Array<{ title: string; body: string }> {
  const cat = String(mediaCategory || '').toUpperCase();
  const stepOne =
    cat === 'OXYGEN' || cat === 'RESPIRATORY'
      ? {
          title: '1. Setup & Airflow Check',
          body: 'Our technician will unpack the respiratory unit, check tubing connections, and verify output operation with you.',
        }
      : cat === 'BED' || cat === 'HOSPITAL_BEDS'
      ? {
          title: '1. Frame Assembly & Lock Check',
          body: 'Our technician will position the hospital bed, lock castors, and verify backrest/height adjustments in your room.',
        }
      : cat === 'MOBILITY'
      ? {
          title: '1. Frame, Brakes & Comfort Check',
          body: 'Our executive will verify frame stability, wheel locks, armrests, and folding mechanism with you at handover.',
        }
      : {
          title: '1. Unpacking & Operational Walkthrough',
          body: 'Our executive will unpack the equipment, inspect included accessories, and demonstrate safe usage at handover.',
        };

  const stepTwo =
    cat === 'OXYGEN' || cat === 'RESPIRATORY'
      ? {
          title: '2. Clinical Quality Verification',
          body: 'Oxygen and suction units undergo pre-delivery sanitization and flow verification sign-off before handover.',
        }
      : {
          title: '2. Sanitization & Condition Sign-Off',
          body: 'All medical equipment is sanitized prior to dispatch and photographed together at doorstep handover.',
        };

  return [
    stepOne,
    stepTwo,
    {
      title: '3. Handover OTP & Care Guide',
      body: 'Share your 6-digit handover OTP only once you have inspected the equipment and received usage guidance.',
    },
    {
      title: '4. Security Deposit Notice',
      body: INFORMATIONAL_SECURITY_DEPOSIT_NOTICE,
    },
  ];
}

interface TrackingLoadState {
  id: string;
  version: number;
  order: PatientRentalOrder | null;
  error: boolean;
  settled: boolean;
}

/**
 * Doorstep delivery & handover milestone tracker for a patient equipment rental order.
 */
export const DeliveryTrackingScreen: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loadState, setLoadState] = useState<TrackingLoadState | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!id) return;
    let live = true;
    equipmentService
      .getOrderByIdStrict(id)
      .then((order) => {
        if (live) setLoadState({ id, version, order, error: false, settled: true });
      })
      .catch(() => {
        if (live) setLoadState({ id, version, order: null, error: true, settled: true });
      });
    return () => {
      live = false;
    };
  }, [id, version]);

  const current = loadState?.id === id && loadState.version === version ? loadState : null;
  const loading = Boolean(id) && (!current || !current.settled);
  const loadError = Boolean(current?.error);
  const order = current?.order ?? null;

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-8 space-y-4" aria-busy="true" aria-label="Loading delivery tracking">
        <div className="h-6 w-56 animate-pulse rounded bg-[#F5ECE3]" />
        <div className="h-28 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <RentalStateCard
          tone="error"
          icon={<AlertCircle className="w-6 h-6" />}
          title="Unable to load delivery tracking"
          description="We could not retrieve live tracking milestones right now. Please retry."
          actionLabel="Retry"
          onAction={() => setVersion((v) => v + 1)}
          secondaryLabel="Back to Orders"
          onSecondaryAction={() => navigate('/equipment-rental/orders')}
        />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <RentalStateCard
          icon={<AlertCircle className="w-6 h-6" />}
          title="Tracking info not found"
          description={`No delivery shipment records were found for order "${id}".`}
          actionLabel="Back to Orders"
          onAction={() => navigate('/equipment-rental/orders')}
        />
      </div>
    );
  }

  const badge = trackingStatusMeta(order.status);
  const checklist = handoverChecklistForCategory(order.mediaCategory);
  const showDeliveryCode = Boolean(order.deliveryCode);

  return (
    <div className="min-w-0 space-y-5 pb-12 max-w-4xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: 'My Rentals', to: '/equipment-rental/orders' },
          { label: `Tracking (${order.orderNumber})` },
        ]}
        actions={
          <button
            type="button"
            onClick={() => navigate(`/equipment-rental/orders/${encodeURIComponent(order.orderNumber || order.id)}`)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-white hover:bg-[#FDF7F1] text-sm font-bold text-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#9C4119]" aria-hidden="true" />
            <span>Back to Order Details</span>
          </button>
        }
      />

      {/* Handover code first — the agent is at the door; the backend only sends it while relevant */}
      {showDeliveryCode && (
        <section
          aria-label="Delivery verification code"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-extrabold text-emerald-950">Delivery verification code</h2>
              <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                Share this code with the delivery executive only after you receive and inspect the equipment.
              </p>
            </div>
          </div>
          <strong className="text-3xl font-extrabold tracking-[0.22em] text-emerald-800 tabular-nums shrink-0">
            {order.deliveryCode}
          </strong>
        </section>
      )}

      {/* Order Summary Card */}
      <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#FDF7F1] border border-[#F3DEC9] flex items-center justify-center text-[#9C4119] shrink-0">
            <Truck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-extrabold text-[#9C4119] uppercase tracking-wider block">
              Doorstep Delivery &amp; Handover
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 truncate">
              {order.equipmentName}
            </h1>
            <p className="text-xs text-slate-600 font-medium mt-0.5">
              Reference: <span className="font-mono text-slate-900 font-bold">{order.orderNumber}</span>
            </p>
          </div>
        </div>
        <RentalStatusBadge label={badge.label} tone={badge.tone} icon="truck" />
      </section>

      {/* Handover Milestones */}
      <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-5">
        <h2 className="text-base font-extrabold text-slate-900 pb-3 border-b border-slate-100">
          Handover Milestones
        </h2>

        <div className="relative pl-6 sm:pl-8 space-y-6 before:absolute before:left-3 sm:before:left-4 before:top-2 before:bottom-2 before:w-0.5 before:bg-[#E7DDD3]">
          {order.deliveryTimeline.map((step, idx) => {
            const safeDescription = sanitizeMilestoneNote(step.description);
            const friendlyTime = formatRentalTimestamp(step.timestamp);
            return (
              <div key={buildTimelineKey(step, idx)} className="relative">
                <div
                  className={`absolute -left-6 sm:-left-8 top-0.5 w-6 h-6 rounded-full flex items-center justify-center ${
                    step.completed
                      ? 'bg-emerald-600 text-white'
                      : step.current
                      ? 'bg-[#B45F28] text-white ring-4 ring-[#FDF7F1]'
                      : 'bg-white border-2 border-slate-300 text-slate-300'
                  }`}
                >
                  {step.completed ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-current" />
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-sm font-bold ${
                        step.completed || step.current ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {step.title}
                    </h3>
                    {friendlyTime && (
                      <span className="text-[11px] font-semibold text-[#93491D] bg-[#FDF7F1] border border-[#F3DEC9] px-2 py-0.5 rounded-md whitespace-nowrap">
                        {friendlyTime}
                      </span>
                    )}
                  </div>
                  {safeDescription && (
                    <p className="text-xs text-slate-600 leading-relaxed">{safeDescription}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Handover Checklist tailored cleanly to equipment category */}
      <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
          <ShieldCheck className="w-4 h-4 text-[#9C4119]" aria-hidden="true" />
          <span>What to Expect During Handover</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {checklist.map((item) => (
            <div
              key={item.title}
              className="p-3.5 bg-[#FDFCFB] rounded-xl border border-[#E7DDD3] space-y-1"
            >
              <strong className="text-xs font-bold text-slate-900 block">{item.title}</strong>
              <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Destination + Help */}
      <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
            Delivery Destination
          </span>
          <p className="text-sm font-bold text-slate-900">
            {order.deliveryAddress.recipientName} ({order.deliveryAddress.phone})
          </p>
          <p className="text-xs text-slate-600">
            {[
              order.deliveryAddress.addressLine,
              order.deliveryAddress.city,
              order.deliveryAddress.pincode,
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          {order.provider?.phone && (
            <a
              href={`tel:${order.provider.phone}`}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-white border border-[#E7DDD3] hover:bg-[#FDF7F1] text-[#9C4119] rounded-xl text-xs font-bold transition-colors"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
              <span>Call Provider</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => navigate('/help')}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 bg-[#F8F5F1] hover:bg-[#EFE8DF] text-slate-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Need Help with Delivery?
          </button>
        </div>
      </section>
    </div>
  );
};

export default DeliveryTrackingScreen;
