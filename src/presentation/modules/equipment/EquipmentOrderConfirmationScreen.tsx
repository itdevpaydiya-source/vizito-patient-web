import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import ViewWalletLink from '../../components/ViewWalletLink';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  FileText,
  MapPin,
  Package,
  RotateCcw,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import type { PatientRentalOrder, RentalOrderStatus, RentalPaymentStatus } from './types';
import { equipmentService, INFORMATIONAL_SECURITY_DEPOSIT_NOTICE } from './equipmentService';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import { RentalStatusBadge, type BadgeTone } from './components/RentalStatusBadge';
import {
  buildTimelineKey,
  formatInr,
  formatRentalDate,
  formatRentalTimestamp,
  pluralize,
} from './components/rentalUiUtils';

function orderBadgeMeta(status: RentalOrderStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'confirmed':
      return { label: 'Order Confirmed', tone: 'copper' };
    case 'awaiting_confirmation':
      return { label: 'Awaiting Confirmation', tone: 'amber' };
    case 'payment_pending':
      return { label: 'Payment Pending', tone: 'amber' };
    case 'out_for_delivery':
      return { label: 'Out for Delivery', tone: 'copper' };
    case 'active':
      return { label: 'Delivered & Active', tone: 'emerald' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'rose' };
    case 'rejected':
      return { label: 'Declined', tone: 'rose' };
    default:
      return { label: status.replaceAll('_', ' '), tone: 'slate' };
  }
}

function paymentBadgeMeta(status: RentalPaymentStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'successful':
      return { label: 'Payment Completed', tone: 'emerald' };
    case 'pending':
      return { label: 'Pay on delivery', tone: 'amber' };
    case 'failed':
      return { label: 'Payment Failed', tone: 'rose' };
    default:
      return { label: 'Not Charged', tone: 'slate' };
  }
}

function renderTimelineStepIcon(title: string, completed: boolean, isCancelled: boolean): React.ReactNode {
  if (completed) {
    return <Check className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.5} aria-hidden="true" />;
  }
  if (isCancelled) {
    return <X className="h-4 w-4" aria-hidden="true" />;
  }
  const lower = title.toLowerCase();
  if (/out\s+for\s+delivery|dispatch|way|transit/.test(lower)) {
    return <Truck className="h-4 w-4" aria-hidden="true" />;
  }
  if (/deliver|handover|arrived/.test(lower)) {
    return <Package className="h-4 w-4" aria-hidden="true" />;
  }
  if (/return|pickup/.test(lower)) {
    return <RotateCcw className="h-4 w-4" aria-hidden="true" />;
  }
  if (/complet|closed|refund/.test(lower)) {
    return <Check className="h-4 w-4" aria-hidden="true" />;
  }
  return <Clock className="h-4 w-4" aria-hidden="true" />;
}

interface ConfirmationProgressStep {
  id?: string;
  title: string;
  timestamp?: string;
  completed: boolean;
  current?: boolean;
}

function findStepTimestamp(
  timeline: PatientRentalOrder['deliveryTimeline'],
  pattern: RegExp,
  preferLast = false
): string | undefined {
  const matches = timeline.filter((step) => pattern.test(`${step.title} ${step.status ?? ''}`));
  const hit = preferLast ? matches[matches.length - 1] : matches[0];
  return hit?.timestamp;
}

function buildConfirmationTimelineSteps(order: PatientRentalOrder): ConfirmationProgressStep[] {
  const history = order.deliveryTimeline || [];
  if (order.status === 'cancelled' || order.status === 'rejected') {
    if (history.length > 0) {
      return history;
    }
    return [
      {
        id: 'placed',
        title: 'Rental Request Placed',
        timestamp: order.createdAt,
        completed: true,
      },
      {
        id: order.status,
        title: order.status === 'cancelled' ? 'Order Cancelled' : 'Order Declined',
        completed: false,
        current: true,
      },
    ];
  }

  const isPendingConfirm =
    order.status === 'awaiting_confirmation' || order.status === 'payment_pending';
  const stageRank: Record<RentalOrderStatus, number> = {
    awaiting_confirmation: 0,
    payment_pending: 0,
    confirmed: 0,
    out_for_delivery: 1,
    active: 2,
    return_requested: 3,
    return_scheduled: 3,
    return_inspection_pending: 3,
    completed: 4,
    cancelled: 0,
    rejected: 0,
  };
  const rank = stageRank[order.status] ?? 0;

  return [
    {
      id: 'stage-confirmed',
      title: isPendingConfirm ? 'Order Placed' : 'Order Placed & Confirmed',
      timestamp:
        findStepTimestamp(history, /confirm|accept|placed|new/i, true) || order.createdAt,
      completed: true,
      current: rank === 0 && isPendingConfirm,
    },
    {
      id: 'stage-out-for-delivery',
      title: 'Out for Delivery',
      timestamp: findStepTimestamp(history, /out[\s_]+for[\s_]+delivery|dispatch|way/i, true),
      completed: rank > 1,
      current: rank === 1,
    },
    {
      id: 'stage-delivered',
      title: 'Delivered',
      timestamp: findStepTimestamp(history, /^deliver(ed)?$|active/i, true),
      completed: rank >= 2,
      current: rank === 2,
    },
    {
      id: 'stage-return',
      title: 'Return & Pickup',
      timestamp: findStepTimestamp(history, /return|pickup|collect/i, true),
      completed: rank > 3,
      current: rank === 3,
    },
    {
      id: 'stage-completed',
      title: 'Completed',
      timestamp: findStepTimestamp(history, /complet|closed|refund/i, true),
      completed: rank === 4,
      current: false,
    },
  ];
}

interface OrderFetchState {
  id: string;
  version: number;
  order: PatientRentalOrder | null;
  error: boolean;
  settled: boolean;
}

/**
 * Equipment rental post-checkout confirmation view inside the shared MainLayout shell.
 */
export const EquipmentOrderConfirmationScreen: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeOrder = (location.state as { order?: PatientRentalOrder } | null)?.order;
  const initialOrder =
    routeOrder && (routeOrder.id === id || routeOrder.orderNumber === id) ? routeOrder : null;

  const [fetchState, setFetchState] = useState<OrderFetchState | null>(null);
  const [overrideOrder, setOverrideOrder] = useState<PatientRentalOrder | null>(null);
  const [version, setVersion] = useState(0);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!id || initialOrder) return;
    let live = true;
    equipmentService
      .getOrderByIdStrict(id)
      .then((res) => {
        if (live) setFetchState({ id, version, order: res, error: false, settled: true });
      })
      .catch(() => {
        if (live) setFetchState({ id, version, order: null, error: true, settled: true });
      });
    return () => {
      live = false;
    };
  }, [id, initialOrder, version]);

  const order =
    overrideOrder && (overrideOrder.id === id || overrideOrder.orderNumber === id)
      ? overrideOrder
      : initialOrder || (fetchState?.id === id && fetchState.version === version ? fetchState.order : null);

  const loading =
    !order && Boolean(id) && (!fetchState || fetchState.id !== id || fetchState.version !== version || !fetchState.settled);
  const loadError = !order && Boolean(fetchState?.id === id && fetchState.version === version && fetchState.error);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto py-8 space-y-4" aria-busy="true" aria-label="Loading rental confirmation">
        <div className="h-6 w-56 animate-pulse rounded bg-[#F5ECE3]" />
        <div className="h-52 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
          <div className="h-64 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
        </div>
      </div>
    );
  }

  if (loadError || !order) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <RentalStateCard
          tone="error"
          icon={<AlertCircle className="w-6 h-6" />}
          title="Unable to load rental confirmation"
          description="We could not load this rental order right now. Please retry or check My Rentals."
          actionLabel="Retry"
          onAction={() => setVersion((v) => v + 1)}
          secondaryLabel="My Rentals"
          onSecondaryAction={() => navigate('/equipment-rental/orders')}
        />
      </div>
    );
  }

  const statusMeta = orderBadgeMeta(order.status);
  const payMeta = paymentBadgeMeta(order.paymentStatus);
  const canCancel = ['awaiting_confirmation', 'payment_pending', 'confirmed'].includes(order.status);
  const qty = order.quantity || 1;
  const progressSteps = buildConfirmationTimelineSteps(order);

  const handleCancel = async () => {
    if (cancelBusy) return;
    setCancelBusy(true);
    setNotice('');
    const result = await equipmentService.cancelOrder(
      order.id,
      cancelReason.trim() || 'Patient cancelled before dispatch'
    );
    if (result.success) {
      setNotice(result.message);
      setCancelOpen(false);
      const latest = await equipmentService.getOrderByIdStrict(order.id).catch(() => null);
      if (latest) setOverrideOrder(latest);
    } else {
      setNotice(result.message);
    }
    setCancelBusy(false);
  };

  const cancelFooter = (
    <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 w-full">
      <button
        type="button"
        onClick={() => setCancelOpen(false)}
        className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-bold text-slate-800 cursor-pointer"
      >
        Keep rental
      </button>
      <button
        type="button"
        disabled={cancelBusy}
        onClick={handleCancel}
        className="min-h-[44px] px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
      >
        {cancelBusy ? 'Cancelling…' : 'Cancel rental'}
      </button>
    </div>
  );

  return (
    <div className="min-w-0 space-y-5 pb-12 max-w-5xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: 'My Rentals', to: '/equipment-rental/orders' },
          { label: `Confirmation (${order.orderNumber})` },
        ]}
      />

      {/* Hero Confirmation Banner */}
      <section
        className={`relative flex items-stretch justify-between overflow-hidden rounded-2xl border shadow-2xs ${
          order.status === 'cancelled' || order.status === 'rejected'
            ? 'border-rose-200 bg-gradient-to-r from-[#FDFCFB] via-white to-[#FFF1F2]'
            : 'border-[#E7DDD3] bg-gradient-to-r from-[#FDFCFB] via-white to-[#E6F6F2]'
        }`}
      >
        <div className="relative z-10 flex flex-1 min-w-0 items-start sm:items-center gap-3.5 sm:gap-5 px-4 py-5 sm:px-8 sm:py-7">
          <div
            className={`flex h-12 w-12 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-full border ring-4 ${
              order.status === 'cancelled' || order.status === 'rejected'
                ? 'border-rose-200 bg-rose-50 text-rose-700 ring-rose-50/80'
                : 'border-[#BBF7D0] bg-[#E8F8F0] text-[#16A34A] ring-[#F2FBF6]'
            }`}
          >
            {order.status === 'cancelled' || order.status === 'rejected' ? (
              <X className="h-6 w-6 sm:h-8 sm:w-8" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-6 w-6 sm:h-8 sm:w-8" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 space-y-1.5">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.12em] ${
                order.status === 'cancelled' || order.status === 'rejected'
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-[#BBF7D0] bg-[#ECFDF5] text-[#047857]'
              }`}
            >
              Equipment Rental
            </span>
            <h1 className="text-xl sm:text-[30px] font-extrabold text-slate-900 tracking-tight leading-tight">
              {order.status === 'cancelled' ? 'Rental cancelled' : 'Rental confirmed'}
            </h1>
            <p className="text-sm font-bold text-slate-900 break-words">
              Order ID: {order.orderNumber}
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>Placed on {formatRentalDate(order.createdAt)}</span>
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <RentalStatusBadge label={statusMeta.label} tone={statusMeta.tone} />
              <RentalStatusBadge label={payMeta.label} tone={payMeta.tone} />
            </div>
          </div>
        </div>

        <div
          className={`hidden sm:block relative w-[180px] md:w-[240px] lg:w-[290px] shrink-0 overflow-hidden ${
            order.status === 'cancelled' || order.status === 'rejected' ? 'opacity-70 grayscale-[35%]' : ''
          }`}
          aria-hidden="true"
          style={{
            WebkitMaskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 24%, black 42%)',
            maskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 24%, black 42%)',
          }}
        >
          <img
            src="/images/healthcare/services/equipment.webp"
            alt=""
            className="h-full w-full object-cover object-center"
          />
        </div>
      </section>

      {notice && (
        <p
          role="status"
          className={`rounded-xl border p-3.5 text-sm font-bold ${
            /refund|cancelled/i.test(notice)
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {notice}
        </p>
      )}

      {/* Timeline + Action Row */}
      <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex items-center gap-2.5">
          <Truck className="h-5 w-5 text-slate-800 shrink-0" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
            Order progress &amp; next actions
          </h2>
        </div>

        <ol className="flex flex-col sm:flex-row sm:items-start">
          {progressSteps.map((step, index) => {
            const first = index === 0;
            const last = index === progressSteps.length - 1;
            const isOrderCancelled = order.status === 'cancelled' || order.status === 'rejected';
            const leftActive = step.completed || step.current;
            const rightActive = step.completed;

            return (
              <li
                key={buildTimelineKey(step, index)}
                className="relative flex flex-row sm:flex-col sm:flex-1 items-stretch sm:items-center gap-3.5 sm:gap-2.5 min-w-0"
              >
                <div className="flex flex-col sm:flex-row items-center sm:w-full shrink-0">
                  <span
                    aria-hidden="true"
                    className={`hidden sm:block h-0.5 flex-1 transition-colors ${
                      first
                        ? 'bg-transparent'
                        : leftActive
                        ? isOrderCancelled && step.current
                          ? 'bg-rose-400'
                          : 'bg-[#16A34A]'
                        : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`relative z-10 flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      step.completed
                        ? 'border-[#16A34A] bg-[#16A34A] text-white ring-4 ring-[#DCFCE7]'
                        : step.current
                        ? isOrderCancelled
                          ? 'border-rose-300 bg-rose-50 text-rose-700 ring-4 ring-rose-50'
                          : 'border-[#B45F28] bg-[#FDF7F1] text-[#9C4119] ring-4 ring-[#FDF4EC]'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    {renderTimelineStepIcon(step.title, step.completed, isOrderCancelled && !step.completed)}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`hidden sm:block h-0.5 flex-1 transition-colors ${
                      last
                        ? 'bg-transparent'
                        : rightActive
                        ? 'bg-[#16A34A]'
                        : 'bg-slate-200'
                    }`}
                  />
                  {!last && (
                    <span
                      aria-hidden="true"
                      className={`sm:hidden w-0.5 flex-1 min-h-[20px] my-1 ${
                        rightActive ? 'bg-[#16A34A]' : 'bg-slate-200'
                      }`}
                    />
                  )}
                </div>

                <div
                  className={`min-w-0 flex-1 sm:flex-initial sm:w-full sm:px-1.5 sm:text-center pt-1.5 sm:pt-0 ${
                    !last ? 'pb-5 sm:pb-0' : ''
                  }`}
                >
                  <strong
                    className={`block text-xs font-bold leading-snug ${
                      step.completed
                        ? 'text-[#15803D]'
                        : step.current
                        ? isOrderCancelled
                          ? 'text-rose-800'
                          : 'text-[#9C4119]'
                        : 'text-slate-700'
                    }`}
                  >
                    {step.title}
                  </strong>
                  {step.timestamp && (
                    <small className="mt-0.5 block text-[11px] font-medium text-slate-500 leading-snug">
                      {formatRentalTimestamp(step.timestamp)}
                    </small>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {order.status === 'out_for_delivery' && order.deliveryCode && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong className="block text-sm font-bold text-emerald-950">
                Delivery handover code
              </strong>
              <span className="text-xs text-emerald-800">
                Share this code only when the equipment arrives at your doorstep.
              </span>
            </div>
            <strong className="text-2xl font-extrabold tracking-[0.2em] text-emerald-800 tabular-nums">
              {order.deliveryCode}
            </strong>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => navigate(`/equipment-rental/orders/${order.id}/track`)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#B45F28] hover:bg-[#93491D] text-white text-sm font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Track delivery</span>
          </button>
          <Link
            to={`/equipment-rental/orders/${encodeURIComponent(order.orderNumber || order.id)}`}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-white hover:bg-[#FDF7F1] text-slate-800 text-sm font-bold transition-colors"
          >
            <FileText className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
            <span>View rental details</span>
          </Link>
          <Link
            to="/equipment-rental/orders"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-white hover:bg-[#FDF7F1] text-slate-800 text-sm font-bold transition-colors"
          >
            <ClipboardList className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
            <span>My orders</span>
          </Link>
          {canCancel && (
            <button
              type="button"
              onClick={() => setCancelOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-sm font-bold transition-colors sm:ml-auto cursor-pointer"
            >
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Cancel order</span>
            </button>
          )}
        </div>
      </section>

      {/* 2-Column Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-5 flex flex-col">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Package className="h-5 w-5 text-slate-800 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-slate-900">
              Equipment &amp; rental period
            </h2>
          </div>

          <div className="flex items-center gap-4">
            <EquipmentMediaBox
              src={order.equipmentImage}
              name={order.equipmentName}
              category={order.mediaCategory}
              className="w-24 h-20 sm:w-28 sm:h-20"
            />
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 leading-snug break-words">
                {order.equipmentName}
              </h3>
              <p className="text-xs text-slate-600 font-medium">
                Quantity: {pluralize(qty, 'unit')}
              </p>
              <span className="inline-flex items-center rounded-full border border-[#F3DEC9] bg-[#FDF7F1] px-2.5 py-0.5 text-xs font-extrabold text-[#93491D] tabular-nums">
                {formatInr(order.dailyRate)} / day
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[#F3DEC9] bg-[#FDF7F1]/75 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1 min-w-0">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Calendar className="w-3.5 h-3.5 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Start Date</span>
              </span>
              <span className="block font-extrabold text-slate-900">
                {formatRentalDate(order.startDate, true)}
              </span>
            </div>
            <div className="space-y-1 min-w-0 sm:border-l sm:border-[#EFE2D5] sm:pl-3">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Return Date</span>
              </span>
              <span className="block font-extrabold text-slate-900">
                {formatRentalDate(order.endDate, true)}
              </span>
            </div>
            <div className="space-y-1 min-w-0 sm:border-l sm:border-[#EFE2D5] sm:pl-3">
              <span className="text-slate-600 flex items-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Rental Duration</span>
              </span>
              <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-[#F3DEC9] bg-[#FCEBD9] px-2.5 py-0.5 font-extrabold text-[#93491D] tabular-nums">
                {pluralize(order.durationDays, 'day')}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#9C4119] shrink-0" aria-hidden="true" />
              <span>Delivery Address</span>
            </span>
            {(order.deliveryAddress.recipientName || order.deliveryAddress.phone) && (
              <p className="text-sm font-extrabold text-slate-900 break-words">
                {[
                  order.deliveryAddress.recipientName,
                  order.deliveryAddress.phone ? `(${order.deliveryAddress.phone})` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
            )}
            <p className="text-xs text-slate-600 leading-relaxed break-words">
              {[
                order.deliveryAddress.addressLine,
                order.deliveryAddress.city,
                order.deliveryAddress.pincode,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-4 flex flex-col">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <CreditCard className="h-5 w-5 text-slate-800 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-slate-900">
              Payment &amp; price breakdown
            </h2>
          </div>

          <div className="space-y-3 text-sm text-slate-700">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-600 min-w-0">
                <ClipboardList className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  Rental fee ({pluralize(order.durationDays, 'day')} × {formatInr(order.dailyRate)}
                  {qty > 1 ? ` × ${qty}` : ''})
                </span>
              </span>
              <strong className="text-slate-900 tabular-nums shrink-0">{formatInr(order.rentalFee)}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-600">
                <Truck className="w-4 h-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Delivery fee</span>
              </span>
              <strong className="text-slate-900 tabular-nums shrink-0">{formatInr(order.deliveryFee)}</strong>
            </div>
          </div>

          <div className="rounded-xl border border-[#F5DCC6] bg-gradient-to-r from-[#FDF4EC] to-[#FFF9F4] px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="font-extrabold text-sm text-slate-900 block">
                {order.onlinePayment ? 'Paid online' : 'Amount payable on delivery'}
              </span>
              <span className="text-xs text-slate-600">Excludes security deposit</span>
            </div>
            <span className="text-xl font-extrabold text-[#93491D] tabular-nums shrink-0">
              {formatInr(order.totalOrderValue)}
            </span>
          </div>

          {order.onlinePayment ? (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <p className="font-bold">
                  {order.onlinePayment.refund?.status === 'REFUNDED_TO_WALLET'
                    ? `${formatInr(order.onlinePayment.refund.amount)} refunded to your Vizito wallet. Use it on your next booking.`
                    : order.onlinePayment.refund?.status === 'REFUND_STARTED'
                    ? `Refund of ${formatInr(order.onlinePayment.refund.amount)} started — reaches your account in 5–7 working days.`
                    : order.onlinePayment.refund?.status === 'REFUND_FAILED'
                    ? `Your refund of ${formatInr(order.onlinePayment.refund.amount)} is being processed; we retry automatically.`
                    : `Paid by ${String(order.onlinePayment.method).replace('_', ' ').toLowerCase()} on ${formatRentalTimestamp(order.onlinePayment.paidAt)}.`}
                  {order.onlinePayment.refund?.status === 'REFUNDED_TO_WALLET' && <> <ViewWalletLink /></>}
                </p>
                <p className="text-emerald-800 break-all">
                  {String(order.onlinePayment.reference).startsWith('wallet:') ? 'Paid from your Vizito wallet.' : `Payment ID: ${order.onlinePayment.reference}.`} Full refund to your Vizito wallet if cancelled before dispatch.
                </p>
              </div>
            </div>
          ) : order.paymentStatus === 'successful' ? (
            <p className="text-xs font-bold text-slate-700">Paid on delivery.</p>
          ) : (
            <p className="text-xs font-bold text-slate-700">Nothing charged online.</p>
          )}

          <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-amber-950 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <strong className="block font-bold">Security Deposit Notice</strong>
              <p className="text-amber-900 leading-relaxed">{INFORMATIONAL_SECURITY_DEPOSIT_NOTICE}</p>
            </div>
          </div>
        </section>
      </div>

      {cancelOpen && (
        <VizitoDialog
          title="Cancel rental order"
          onClose={() => setCancelOpen(false)}
          footer={cancelFooter}
        >
          <p className="text-sm text-slate-600">
            Online payments are refunded automatically when cancellation succeeds before dispatch.
          </p>
          <label className="mt-3 block text-sm font-bold text-slate-900">
            <span>Reason (optional)</span>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value.slice(0, 300))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900"
              rows={3}
              placeholder="Optional reason for cancelling..."
            />
          </label>
        </VizitoDialog>
      )}
    </div>
  );
};

export default EquipmentOrderConfirmationScreen;
