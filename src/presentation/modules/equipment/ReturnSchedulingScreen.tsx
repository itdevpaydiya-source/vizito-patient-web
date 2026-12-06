import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Home,
  Info,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import ThemedSelect from '../../components/forms/ThemedSelect';
import type { PatientRentalOrder } from './types';
import { equipmentService } from './equipmentService';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import { RentalStatusBadge, type BadgeTone } from './components/RentalStatusBadge';
import { formatRentalDate, pluralize } from './components/rentalUiUtils';

interface ReturnRequestItem {
  id: string;
  orderNumber: string;
  equipmentName: string;
  equipmentImage: string;
  mediaCategory?: string;
  requestedDate: string;
  pickupWindow?: string;
  status: 'request_pending' | 'pickup_scheduled' | 'return_inspection_pending' | 'completed';
}

interface PickupTimeSlot {
  id: string;
  label: string;
  timeRange: string;
  cutoffHour: number;
}

const PICKUP_TIME_SLOTS: PickupTimeSlot[] = [
  { id: 'morning', label: 'Morning Slot', timeRange: '10:00 AM – 01:00 PM', cutoffHour: 13 },
  { id: 'afternoon', label: 'Afternoon Slot', timeRange: '01:00 PM – 05:00 PM', cutoffHour: 17 },
  { id: 'evening', label: 'Evening Slot', timeRange: '05:00 PM – 08:00 PM', cutoffHour: 20 },
];

const ymdOffset = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};

function isReturnWindowOpen(endDate?: string): { open: boolean; opensLabel: string } {
  const ymd = String(endDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return { open: true, opensLabel: '' };
  const today = new Date(`${ymdOffset(0)}T00:00:00`);
  const end = new Date(`${ymd}T00:00:00`);
  const openDay = new Date(end);
  openDay.setDate(openDay.getDate() - 1);
  return {
    open: today.getTime() >= openDay.getTime(),
    opensLabel: openDay.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
  };
}

function requestBadge(status: ReturnRequestItem['status']): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'completed':
      return { label: 'Return completed', tone: 'emerald' };
    case 'return_inspection_pending':
      return { label: 'Collected — In inspection', tone: 'copper' };
    case 'request_pending':
      return { label: 'Request pending', tone: 'amber' };
    default:
      return { label: 'Pickup scheduled', tone: 'emerald' };
  }
}

/**
 * Equipment return pickup scheduling and return tracking screen.
 */
export const ReturnSchedulingScreen: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const paramOrderId = searchParams.get('orderId');

  const todayStr = ymdOffset(0);
  const tomorrowStr = ymdOffset(1);

  const [activeRentals, setActiveRentals] = useState<PatientRentalOrder[]>([]);
  const [returnRequests, setReturnRequests] = useState<ReturnRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [preferredDate, setPreferredDate] = useState(todayStr);
  const [selectedPickupSlot, setSelectedPickupSlot] = useState(() => {
    const hr = new Date().getHours();
    return (
      PICKUP_TIME_SLOTS.find((slot) => hr < slot.cutoffHour)?.timeRange ||
      PICKUP_TIME_SLOTS[2].timeRange
    );
  });
  const [pickupAddress, setPickupAddress] = useState('Registered Patient Address');
  const [pickupNotes, setPickupNotes] = useState('');
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [submissionNotice, setSubmissionNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const applySelectedOrder = useCallback((order: PatientRentalOrder | undefined) => {
    if (!order) {
      setSelectedOrderId('');
      return;
    }
    setSelectedOrderId(order.orderNumber);
    const addr = order.deliveryAddress;
    const formatted = [addr?.addressLine, addr?.city, addr?.pincode].filter(Boolean).join(', ');
    setPickupAddress(formatted || 'Registered Patient Address');
  }, []);

  const processOrders = useCallback((orders: PatientRentalOrder[]) => {
    const eligibleToReturn = orders.filter(
      (o) => o.status === 'active' && !o.returnDetails
    );
    setActiveRentals(eligibleToReturn);

    const existingReturns: ReturnRequestItem[] = orders
      .filter(
        (o) =>
          o.status === 'return_scheduled' ||
          o.status === 'return_inspection_pending' ||
          o.status === 'completed' ||
          Boolean(o.returnDetails)
      )
      .map((o) => {
        let reqStatus: ReturnRequestItem['status'] = 'pickup_scheduled';
        if (o.status === 'completed' || o.returnDetails?.status === 'completed') {
          reqStatus = 'completed';
        } else if (
          o.status === 'return_inspection_pending' ||
          o.returnDetails?.status === 'equipment_received'
        ) {
          reqStatus = 'return_inspection_pending';
        }
        return {
          id: o.id,
          orderNumber: o.orderNumber,
          equipmentName: o.equipmentName,
          equipmentImage: o.equipmentImage,
          mediaCategory: o.mediaCategory,
          requestedDate: o.returnDetails?.requestedDate || o.endDate,
          pickupWindow: o.returnDetails?.scheduledPickupSlot,
          status: reqStatus,
        };
      });
    setReturnRequests(existingReturns);

    if (paramOrderId) {
      const matched = eligibleToReturn.find(
        (o) => o.orderNumber === paramOrderId || o.id === paramOrderId
      );
      if (matched) {
        applySelectedOrder(matched);
      } else {
        const alreadyScheduled = orders.find(
          (o) => (o.orderNumber === paramOrderId || o.id === paramOrderId) && o.returnDetails
        );
        if (alreadyScheduled) {
          setSubmissionNotice(
            `Order ${paramOrderId} already has a scheduled return request.`
          );
        }
        applySelectedOrder(eligibleToReturn[0]);
      }
    } else {
      applySelectedOrder(eligibleToReturn[0]);
    }
  }, [applySelectedOrder, paramOrderId]);

  useEffect(() => {
    let live = true;
    equipmentService
      .getMyOrdersStrict()
      .then((orders) => {
        if (live) {
          processOrders(orders);
          setLoadError(false);
          setLoading(false);
        }
      })
      .catch(() => {
        if (live) {
          setLoadError(true);
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [processOrders]);

  const handleRetry = () => {
    setLoading(true);
    setLoadError(false);
    equipmentService
      .getMyOrdersStrict()
      .then(processOrders)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  };

  const handleDateChange = (nextDate: string) => {
    const chosen = nextDate && nextDate >= todayStr ? nextDate : todayStr;
    setPreferredDate(chosen);
    if (chosen === todayStr) {
      const hr = new Date().getHours();
      const firstOpen = PICKUP_TIME_SLOTS.find((slot) => hr < slot.cutoffHour);
      const currentValid = PICKUP_TIME_SLOTS.some(
        (slot) => slot.timeRange === selectedPickupSlot && hr < slot.cutoffHour
      );
      if (!currentValid && firstOpen) {
        setSelectedPickupSlot(firstOpen.timeRange);
      }
    }
  };

  const selectedRental = activeRentals.find(
    (o) => o.orderNumber === selectedOrderId || o.id === selectedOrderId
  );

  let extraDaysKept = 0;
  if (selectedRental?.endDate) {
    const endD = new Date(`${selectedRental.endDate.slice(0, 10)}T00:00:00`);
    const todayD = new Date(`${todayStr}T00:00:00`);
    extraDaysKept = Math.max(0, Math.round((todayD.getTime() - endD.getTime()) / 86400000));
  }

  const windowCheck = isReturnWindowOpen(selectedRental?.endDate);

  const handleSubmitReturn = async () => {
    if (isSubmitting || !selectedRental) return;
    setIsSubmitting(true);
    setSubmissionNotice(null);

    try {
      const res = await equipmentService.requestReturn({
        orderId: selectedRental.orderNumber,
        requestedDate: preferredDate,
        pickupWindow: selectedPickupSlot,
        pickupAddress,
        conditionNotes: pickupNotes,
      });

      if (!res.success) {
        setSubmissionNotice(res.message);
      } else {
        setIsSuccessModalOpen(true);
        const orders = await equipmentService.getMyOrdersStrict();
        processOrders(orders);
      }
    } catch (err: unknown) {
      setSubmissionNotice(
        err instanceof Error ? err.message : 'Failed to submit return request.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pb-12 max-w-6xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: 'Scheduled Returns' },
        ]}
        title="Scheduled Returns"
        subtitle="Arrange doorstep pickup for an active rental and track collection status."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/equipment-rental/active')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
              <span>Active Leases</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/equipment-rental/orders')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <ClipboardList className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>My Orders</span>
            </button>
          </>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-busy="true">
          <div className="h-96 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
          <div className="h-72 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white" />
        </div>
      ) : loadError ? (
        <RentalStateCard
          tone="error"
          icon={<AlertCircle className="w-6 h-6" />}
          title="Unable to load return scheduling"
          description="We could not retrieve your active rentals or scheduled returns. Please try again."
          actionLabel="Retry"
          onAction={handleRetry}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* LEFT COLUMN: Schedule a Return Form or Clean Empty Card */}
          {activeRentals.length === 0 ? (
            <RentalStateCard
              icon={<RotateCcw className="w-6 h-6" />}
              title="No active rentals ready for return"
              description="Once an equipment order is delivered and in active use, you can arrange doorstep pickup here starting 1 day before the end date."
              actionLabel="View Active Leases"
              onAction={() => navigate('/equipment-rental/active')}
              secondaryLabel="View My Orders"
              onSecondaryAction={() => navigate('/equipment-rental/orders')}
            />
          ) : (
            <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="flex items-center gap-2 text-slate-900">
                <Calendar className="w-5 h-5 text-[#9C4119] shrink-0" aria-hidden="true" />
                <h2 className="text-base font-extrabold">Schedule a Return</h2>
              </div>

              <div>
                <label htmlFor="ret-order-select" className="block text-xs font-bold text-slate-800 mb-1.5">
                  Active Rental
                </label>
                <ThemedSelect
                  id="ret-order-select"
                  value={selectedOrderId}
                  onChange={(e) => {
                    const next = activeRentals.find((o) => o.orderNumber === e.target.value);
                    applySelectedOrder(next);
                  }}
                  className="w-full !min-h-[44px]"
                >
                  {activeRentals.map((order) => {
                    const win = isReturnWindowOpen(order.endDate);
                    return (
                      <option key={order.id} value={order.orderNumber}>
                        {order.equipmentName} · {order.orderNumber}
                        {win.open ? '' : ` (opens ${win.opensLabel})`}
                      </option>
                    );
                  })}
                </ThemedSelect>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-slate-800">Booking End Date</span>
                  {extraDaysKept > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {pluralize(extraDaysKept, 'extra day')} kept
                    </span>
                  ) : windowCheck.open ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Eligible for return
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      Opens {windowCheck.opensLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FDFCFB] border border-slate-200 rounded-xl text-xs text-slate-800 font-semibold">
                  <span className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                    <span>{selectedRental?.endDate ? formatRentalDate(selectedRental.endDate) : '—'}</span>
                  </span>
                  <span className="text-slate-500 font-normal">Scheduled end date</span>
                </div>

                {!windowCheck.open && (
                  <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                    Return pickup can be scheduled starting 1 day before the rental ends ({windowCheck.opensLabel}). To return sooner, open order details and choose Schedule return — you only pay for the days used.
                  </p>
                )}

                {extraDaysKept > 0 && (
                  <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
                    <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="leading-relaxed">
                      Your scheduled period ended on <strong>{formatRentalDate(selectedRental?.endDate)}</strong>. Schedule doorstep collection from today onwards; extra rental days apply until pickup.
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#F0DFCF] bg-[#FDF7F1] px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold text-[#93491D]">
                <Home className="w-4 h-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Pickup Method: Doorstep pickup at your registered address</span>
              </div>

              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-1 mb-1.5">
                  <label htmlFor="ret-pickup-date" className="text-xs font-bold text-slate-800">
                    Preferred Pickup Date
                  </label>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {formatRentalDate(todayStr)} onwards
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 mb-2">
                  <button
                    type="button"
                    aria-pressed={preferredDate === todayStr}
                    onClick={() => handleDateChange(todayStr)}
                    className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      preferredDate === todayStr
                        ? 'bg-[#FDF7F1] border-[#B45F28] text-[#93491D]'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    Today ({formatRentalDate(todayStr)})
                  </button>
                  <button
                    type="button"
                    aria-pressed={preferredDate === tomorrowStr}
                    onClick={() => handleDateChange(tomorrowStr)}
                    className={`min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      preferredDate === tomorrowStr
                        ? 'bg-[#FDF7F1] border-[#B45F28] text-[#93491D]'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    Tomorrow ({formatRentalDate(tomorrowStr)})
                  </button>
                </div>

                <input
                  id="ret-pickup-date"
                  type="date"
                  min={todayStr}
                  value={preferredDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-1.5 mb-1.5">
                  <span className="text-xs font-bold text-slate-800">Preferred Pickup Time Slot</span>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {preferredDate === todayStr ? 'Available slots remaining today' : 'All slots available'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {PICKUP_TIME_SLOTS.map((slot) => {
                    const isPassedToday =
                      preferredDate === todayStr && new Date().getHours() >= slot.cutoffHour;
                    const isSelected = selectedPickupSlot === slot.timeRange;

                    return (
                      <button
                        key={slot.id}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isPassedToday}
                        onClick={() => setSelectedPickupSlot(slot.timeRange)}
                        className={`min-h-[60px] p-3 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                          isPassedToday
                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                            : isSelected
                            ? 'border-[#B45F28] bg-[#FDF7F1] text-[#93491D] ring-1 ring-[#B45F28]'
                            : 'border-slate-300 bg-white hover:border-slate-400 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full gap-1">
                          <span className="text-xs font-bold">{slot.label}</span>
                          {isSelected && !isPassedToday && (
                            <Check className="w-3.5 h-3.5 text-[#9C4119] shrink-0" aria-hidden="true" />
                          )}
                        </div>
                        <span className="text-xs font-semibold mt-1">{slot.timeRange}</span>
                        {isPassedToday && (
                          <span className="text-[10px] text-slate-500 mt-1">Passed for today</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-800 mb-1.5">Pickup Address</span>
                <div className="flex items-start gap-2 px-3.5 py-2.5 bg-[#FDFCFB] border border-slate-200 rounded-xl text-xs text-slate-700 font-medium">
                  <MapPin className="w-4 h-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{pickupAddress}</span>
                </div>
              </div>

              <div>
                <label htmlFor="ret-pickup-notes" className="block text-xs font-bold text-slate-800 mb-1.5">
                  Pickup Notes <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <textarea
                  id="ret-pickup-notes"
                  rows={3}
                  value={pickupNotes}
                  onChange={(e) => setPickupNotes(e.target.value)}
                  placeholder="e.g. Device cleaned, all accessories packed..."
                  className="w-full p-3 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 resize-y"
                />
              </div>

              {submissionNotice && (
                <div role="alert" className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 text-xs space-y-1">
                  <strong className="block">Notice</strong>
                  <p className="leading-relaxed">{submissionNotice}</p>
                </div>
              )}

              <button
                type="button"
                disabled={isSubmitting || !selectedRental || !windowCheck.open}
                onClick={handleSubmitReturn}
                className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[#B45F28] hover:bg-[#93491D] disabled:bg-slate-200 disabled:text-slate-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>
                  {isSubmitting
                    ? 'Submitting…'
                    : !windowCheck.open
                    ? `Available from ${windowCheck.opensLabel}`
                    : 'Submit Return Request'}
                </span>
              </button>
            </section>
          )}

          {/* RIGHT COLUMN: Your Return Requests */}
          <section className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <FileText className="w-5 h-5 text-[#9C4119] shrink-0" aria-hidden="true" />
              <h2 className="text-base font-extrabold">Your Return Requests</h2>
            </div>

            <div className="space-y-3">
              {returnRequests.length === 0 ? (
                <div className="p-8 text-center bg-[#FDFCFB] rounded-xl border border-dashed border-[#E7DDD3] text-slate-600">
                  <p className="text-sm font-semibold">No equipment returns scheduled yet.</p>
                </div>
              ) : (
                returnRequests.map((req) => {
                  const statusMeta = requestBadge(req.status);
                  return (
                    <article
                      key={req.id}
                      className="border border-[#E7DDD3] rounded-xl p-4 space-y-3 hover:shadow-xs transition-shadow"
                    >
                      <div className="flex items-start gap-3.5">
                        <EquipmentMediaBox
                          src={req.equipmentImage}
                          name={req.equipmentName}
                          category={req.mediaCategory}
                          className="w-16 h-16"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="font-extrabold text-slate-900 text-sm leading-snug">
                              {req.equipmentName}
                            </h3>
                            <RentalStatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                          </div>
                          <p className="font-mono text-xs text-slate-600">{req.orderNumber}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        <p className="flex items-center gap-1.5 text-xs text-slate-700">
                          <Calendar className="w-3.5 h-3.5 text-[#9C4119] shrink-0" aria-hidden="true" />
                          <span>
                            Pickup: <strong className="whitespace-nowrap">{formatRentalDate(req.requestedDate)}</strong>
                            {req.pickupWindow ? ` · ${req.pickupWindow}` : ''}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/equipment-rental/orders/${encodeURIComponent(req.orderNumber)}`)
                          }
                          className="inline-flex items-center gap-1 min-h-[44px] px-3 -mr-2 rounded-xl text-xs font-bold text-[#9C4119] hover:bg-[#FDF7F1] cursor-pointer"
                        >
                          <span>View details</span>
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            <div className="bg-[#FDF7F1] border border-[#F0DFCF] rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-slate-700">
              <Info className="w-4 h-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                After collection, the rental provider inspects the equipment before settling your refundable security deposit.
              </p>
            </div>
          </section>
        </div>
      )}

      {isSuccessModalOpen && (
        <VizitoDialog
          title="Return Request Submitted"
          onClose={() => setIsSuccessModalOpen(false)}
          className="[&_.vizito-dialog-close]:!w-11 [&_.vizito-dialog-close]:!h-11"
          footer={
            <div className="w-full sm:flex sm:justify-end">
              <button
                type="button"
                onClick={() => setIsSuccessModalOpen(false)}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-[#B45F28] hover:bg-[#93491D] text-white rounded-xl text-sm font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="text-center space-y-3 py-2">
            <div className="w-12 h-12 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              Your doorstep pickup request has been scheduled for{' '}
              <strong className="text-slate-900">{formatRentalDate(preferredDate)}</strong> during{' '}
              <strong className="text-slate-900">{selectedPickupSlot}</strong>.
            </p>
          </div>
        </VizitoDialog>
      )}
    </div>
  );
};

export default ReturnSchedulingScreen;
