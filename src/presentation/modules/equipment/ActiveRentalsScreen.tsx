import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Box,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  MapPin,
  Package,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { PatientRentalOrder } from './types';
import { equipmentService } from './equipmentService';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import { RentalStatusBadge } from './components/RentalStatusBadge';
import { formatInr, formatRentalDate, pluralize } from './components/rentalUiUtils';

function getRemainingInfo(endDateStr: string): { label: string; isDueSoon: boolean; openDateLabel: string } {
  const ymd = String(endDateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return { label: 'End date unavailable', isDueSoon: false, openDateLabel: '' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(`${ymd}T00:00:00`);
  const diffDays = Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const openD = new Date(end);
  openD.setDate(openD.getDate() - 1);
  const openDateLabel = openD.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  if (diffDays < 0) return { label: `${pluralize(Math.abs(diffDays), 'day')} overdue`, isDueSoon: true, openDateLabel };
  if (diffDays === 0) return { label: 'Ends today', isDueSoon: true, openDateLabel };
  return {
    label: `${pluralize(diffDays, 'day')} remaining`,
    isDueSoon: diffDays <= 1,
    openDateLabel,
  };
}

interface ActiveLoadState {
  version: number;
  orders: PatientRentalOrder[];
  error: boolean;
  settled: boolean;
}

/**
 * Displays strictly delivered, actively in-use patient equipment leases.
 */
export const ActiveRentalsScreen: React.FC = () => {
  const navigate = useNavigate();
  const [loadState, setLoadState] = useState<ActiveLoadState>({
    version: -1,
    orders: [],
    error: false,
    settled: false,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    equipmentService
      .getActiveRentals()
      .then((data) => {
        if (live) setLoadState({ version, orders: data, error: false, settled: true });
      })
      .catch(() => {
        if (live) setLoadState({ version, orders: [], error: true, settled: true });
      });
    return () => {
      live = false;
    };
  }, [version]);

  const loading = loadState.version !== version || !loadState.settled;
  const loadError = loadState.version === version && loadState.error;
  const orders = loadState.orders;

  return (
    <div className="space-y-5 pb-12 max-w-6xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: 'Active Leases' },
        ]}
        title="Active Equipment Leases"
        subtitle="Equipment currently delivered and in use at your address."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/equipment-rental/returns')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#FDF7F1] border border-[#F0DFCF] text-[#9C4119] hover:bg-[#FAF0E5] rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Scheduled Returns</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/equipment-rental/orders')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <ClipboardList className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>All Rental Orders</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/equipment-rental')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#B45F28] hover:bg-[#93491D] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Rent Equipment</span>
            </button>
          </>
        }
      />

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[1, 2].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-2xl border border-[#E7DDD3] bg-white p-6" />
          ))}
        </div>
      ) : loadError ? (
        <RentalStateCard
          tone="error"
          icon={<AlertCircle className="w-6 h-6" />}
          title="Unable to load active leases"
          description="We could not retrieve your active equipment leases right now."
          actionLabel="Retry"
          onAction={() => setVersion((v) => v + 1)}
          secondaryLabel="All Rental Orders"
          onSecondaryAction={() => navigate('/equipment-rental/orders')}
        />
      ) : orders.length === 0 ? (
        <RentalStateCard
          icon={<Package className="w-6 h-6" />}
          title="No active leases"
          description="Once an equipment delivery is completed and verified with your handover code, your active lease will appear here."
          actionLabel="Browse Catalogue"
          onAction={() => navigate('/equipment-rental')}
          secondaryLabel="View All Orders"
          onSecondaryAction={() => navigate('/equipment-rental/orders')}
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const rem = getRemainingInfo(order.endDate);
            const qty = order.quantity || 1;
            const addr = order.deliveryAddress?.addressLine
              ? `${order.deliveryAddress.addressLine}${order.deliveryAddress.city ? `, ${order.deliveryAddress.city}` : ''}`
              : 'Address on file';
            return (
              <article
                key={order.id}
                className="bg-white rounded-2xl border border-[#E7DDD3] p-5 sm:p-6 shadow-2xs space-y-5"
              >
                <div className="flex items-start gap-4 sm:gap-5">
                  <EquipmentMediaBox
                    src={order.equipmentImage}
                    name={order.equipmentName}
                    category={order.mediaCategory}
                    className="w-20 h-20 sm:w-24 sm:h-24"
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">
                        {order.orderNumber}
                      </span>
                      <RentalStatusBadge label="Active Lease" tone="emerald" />
                    </div>

                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                      {order.equipmentName}
                    </h2>

                    <p className="text-sm font-bold text-[#93491D] tabular-nums">
                      {formatInr(order.dailyRate)} <span className="font-medium text-slate-600">/ day</span>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5 pt-2 border-t border-slate-100">
                  <div className="flex items-start gap-2">
                    <Calendar className="w-4 h-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Start Date</span>
                      <strong className="text-xs font-bold text-slate-900">
                        {formatRentalDate(order.startDate)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <Calendar className="w-4 h-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Return Date</span>
                      <strong className="text-xs font-bold text-slate-900">
                        {formatRentalDate(order.endDate)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span className="inline-block px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 border border-emerald-200 text-emerald-800">
                      {rem.label}
                    </span>
                  </div>

                  <div className="flex items-start gap-2">
                    <Box className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Quantity</span>
                      <strong className="text-xs font-bold text-slate-900">
                        {pluralize(qty, 'unit')}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Handover Status</span>
                      <strong className="text-xs font-bold text-slate-900">Delivered</strong>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-1.5 text-xs text-slate-600">
                    <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong className="text-slate-900 font-semibold">Delivery Address:</strong> {addr}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 self-stretch sm:self-auto shrink-0">
                    {rem.isDueSoon ? (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/equipment-rental/returns?orderId=${encodeURIComponent(order.orderNumber)}`)
                        }
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 bg-white border border-[#B45F28] hover:bg-[#FDF7F1] text-[#9C4119] rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Schedule Return</span>
                      </button>
                    ) : (
                      <span className="w-full sm:w-auto inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-xl font-medium whitespace-nowrap">
                        {rem.openDateLabel
                          ? `Return opens ${rem.openDateLabel}`
                          : 'Return opens 1 day prior'}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/equipment-rental/orders/${encodeURIComponent(order.orderNumber || order.id)}`)
                      }
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1 min-h-[44px] px-4 py-2 bg-[#B45F28] hover:bg-[#93491D] text-white rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <span>View Rental Details</span>
                      <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ActiveRentalsScreen;
