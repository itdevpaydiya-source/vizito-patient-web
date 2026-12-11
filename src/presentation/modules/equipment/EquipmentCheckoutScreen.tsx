import CancellationRefundPolicy from '../../components/CancellationRefundPolicy';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import type { PatientEquipmentItem, RentalQuote } from './types';
import { equipmentService } from './equipmentService';
import apiClient from '../../../services';
import { getPatientProfileApi } from '../../../services/patientHelper';
import { useSearchArea } from '../../../services/location';
import { WalletPayPanel, useWalletBalance, walletSplit } from '../../../components/wallet/WalletPayPanel';
import { onlinePaymentConfig, payOnline, PaymentCancelled, type PaidOnline } from '../../../services/razorpayCheckout';
import { RentalPageHeader } from './components/RentalPageHeader';
import { EquipmentMediaBox } from './components/EquipmentMediaBox';
import { RentalStateCard } from './components/RentalStateCard';
import {
  formatInr,
  isValidIndianMobile,
  pluralize,
  sanitizeMobileTyping,
} from './components/rentalUiUtils';

interface Provider {
  id: string;
  name: string;
  verified: boolean;
  location: string;
  distanceText: string;
  distanceKm?: number;
  rentalPrice: number;
  deposit: number;
  image: string;
}

interface FulfilmentQuote {
  ok: boolean;
  method: 'doorstep' | 'pickup';
  fee?: number;
  distance_km?: number | null;
  message?: string;
  store: { name: string; address: string; city: string; pincode: string; phone: string } | null;
  delivery_available: boolean;
}

interface CheckoutState {
  item?: PatientEquipmentItem;
  quote?: RentalQuote;
  provider?: Provider;
  quantity?: number;
}

const span = (a: string, b: string) =>
  Math.max(0, Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86400000));

const todayKey = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const addDaysKey = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Patient rental checkout screen with 2-column desktop layout, LocationBar PIN prefill, and strict address modal validation.
 */
export const EquipmentCheckoutScreen: React.FC = () => {
  const navigate = useNavigate();
  const searchArea = useSearchArea();
  const state = useLocation().state as CheckoutState | undefined;
  const item = state?.item;
  const provider = state?.provider;

  const [start, setStart] = useState(state?.quote?.startDate || '');
  const [end, setEnd] = useState(state?.quote?.endDate || '');
  const [quantity, setQuantity] = useState(Math.max(1, state?.quantity || 1));

  const [address, setAddress] = useState({
    recipientName: '',
    phone: '',
    line: '',
    city: searchArea?.city || '',
    pincode: /^\d{6}$/.test(searchArea?.pincode || '') ? searchArea!.pincode! : '',
    latitude: null as number | string | null,
    longitude: null as number | string | null,
  });
  const [draft, setDraft] = useState(address);
  const [addressOpen, setAddressOpen] = useState(false);
  const [profileState, setProfileState] = useState<'loading' | 'ready' | 'error'>('loading');

  const [online, setOnline] = useState<boolean | null>(null);
  // true when the payments service could not be reached (e.g. backend restarting) — not "not set up".
  const [payCheckFailed, setPayCheckFailed] = useState(false);
  const [payCheckTick, setPayCheckTick] = useState(0);

  // Ask which online payment is live; retry a few times so a brief backend restart doesn't
  // leave checkout stuck on "Unavailable".
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setPayCheckFailed(false);
    setOnline(null);
    const attempt = (left: number) => {
      onlinePaymentConfig()
        .then((x) => {
          if (live) setOnline(x.provider === 'razorpay');
        })
        .catch(() => {
          if (!live) return;
          if (left > 0) timer = setTimeout(() => attempt(left - 1), 3000);
          else {
            setOnline(false);
            setPayCheckFailed(true);
          }
        });
    };
    attempt(3);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [payCheckTick]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');

  // R14 (9 Dec 2026): every item can be collected at the store; doorstep delivery only where the store has an agent.
  // R2: the delivery fee comes from the server (distance slabs), the same number the order will charge.
  const [method, setMethod] = useState<'doorstep' | 'pickup'>('doorstep');
  const [fq, setFq] = useState<FulfilmentQuote | null>(null);
  const [fqLoading, setFqLoading] = useState(false);
  useEffect(() => {
    if (!item) return;
    let live = true;
    setFqLoading(true);
    const t = setTimeout(() => {
      equipmentService
        .deliveryQuote({ productId: item.id, method, pincode: address.pincode, latitude: address.latitude, longitude: address.longitude, addressLine: address.line })
        .then((q) => { if (live) setFq(q); })
        .catch(() => { if (live) setFq({ ok: false, method, message: 'Could not work out the delivery fee. Try again.', store: null, delivery_available: false }); })
        .finally(() => { if (live) setFqLoading(false); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [item, method, address.pincode, address.latitude, address.longitude, address.line]);
  // No agent at this store: pickup is the only option.
  useEffect(() => {
    if (method === 'doorstep' && fq && !fq.ok && fq.delivery_available === false && /no delivery agent/i.test(fq.message || '')) setMethod('pickup');
  }, [fq, method]);

  useEffect(() => {
    let live = true;
    getPatientProfileApi()
      .then((p) => {
        if (!live) return;
        if (!p) {
          setProfileState('error');
          return;
        }
        const a = p.addresses?.find((x) => x.isDefault || (x as { is_default?: boolean }).is_default) || p.addresses?.[0];
        const fallbackPin = /^\d{6}$/.test(searchArea?.pincode || '') ? searchArea!.pincode! : '';
        const addrLine = a
          ? [a.addressLine1, a.addressLine2, (a as { landmark?: string }).landmark].filter(Boolean).join(', ')
          : '';
        const next = {
          recipientName: p.fullName || '',
          phone: sanitizeMobileTyping(String(p.phone || '')),
          line: addrLine,
          city: a?.city || cityFromLine(addrLine) || searchArea?.city || '',
          pincode: a?.pincode || fallbackPin,
          latitude: a?.latitude ?? null,
          longitude: a?.longitude ?? null,
        };
        setAddress(next);
        setDraft(next);
        setEmail(p.email || '');
        setProfileState('ready');
      })
      .catch(() => {
        if (live) setProfileState('error');
      });

    return () => {
      live = false;
    };
  }, [searchArea]);

  const [feeQuote, setFeeQuote] = useState<{ platform_fee: number; standard_fee: number; waived: boolean } | null>(null);
  const [feeError, setFeeError] = useState(false);
  useEffect(() => {
    let live = true;
    apiClient.get('/rental/patient/orders/payment/fee').then((r) => { if (live) setFeeQuote(r.data); }).catch(() => { if (live) setFeeError(true); });
    return () => { live = false; };
  }, []);

  if (!item || !provider || !state?.quote?.startDate || !state?.quote?.endDate) {
    return (
      <div className="max-w-lg mx-auto py-10">
        <RentalStateCard
          icon={<Truck className="w-6 h-6" />}
          title="No equipment selected"
          description="Choose an item and rental period before proceeding to checkout."
          actionLabel="Browse equipment"
          onAction={() => navigate('/equipment-rental')}
        />
      </div>
    );
  }

  // Rental is online-only (pay on delivery removed, Ravi 2026-12-03).
  const payChoice = 'online' as 'online' | 'delivery';

  const today = todayKey();
  const duration = span(start, end);
  const stock = item.availableStock ?? item.totalStock ?? 1;
  const rentalFee = provider.rentalPrice * duration * quantity;
  // Must equal the server fee or online payment is refused: always the server quote.
  const isPickup = method === 'pickup';
  const quoteOk = Boolean(fq?.ok) && fq?.method === method && !fqLoading;
  const deliveryFee = isPickup ? 0 : quoteOk ? Number(fq!.fee || 0) : 0;
  const store = fq?.store || null;
  const total = rentalFee + deliveryFee;
  const deposit = provider.deposit * quantity;
  // Policy 8 Dec: ₹10 Vizito platform fee (0 with a free rebook). The server charges the same; pay waits until it loads.
  const platformFee = Number(feeQuote?.platform_fee ?? 0);
  // Online only: one payment for rent + delivery + the refundable deposit + Vizito fee. Server checks the same sum.
  const payNow = total + deposit + platformFee;
  // Vizito wallet pays first, Razorpay the rest (same rule as every booking).
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  const split = walletSplit(payNow, walletBal, useWallet);
  const onlineNow = split.online ?? payNow;

  const validContact = Boolean(address.recipientName.trim()) && isValidIndianMobile(address.phone);
  const validAddress = isPickup
    ? validContact
    : validContact &&
      Boolean(address.line.trim()) &&
      Boolean(address.city.trim()) &&
      /^\d{6}$/.test(address.pincode);

  const notServed =
    !isPickup &&
    validAddress &&
    Boolean(item.servicePincodes?.length) &&
    !item.servicePincodes!.includes(address.pincode);

  const invalid =
    duration < 1 ||
    duration < item.minDurationDays ||
    duration > item.maxDurationDays ||
    quantity > stock ||
    item.isAvailable === false;

  const draftPhoneOk = isValidIndianMobile(draft.phone);
  const draftPinOk = /^\d{6}$/.test(draft.pincode);
  const draftValid =
    Boolean(draft.recipientName.trim()) &&
    draftPhoneOk &&
    Boolean(draft.line.trim()) &&
    Boolean(draft.city.trim()) &&
    draftPinOk;

  const quote: RentalQuote = {
    equipmentId: item.id,
    startDate: start,
    endDate: end,
    durationDays: duration,
    dailyRate: provider.rentalPrice,
    securityDeposit: deposit,
    rentalFee,
    deliveryFee,
    totalOrderValue: total,
    depositNotice: 'Refundable deposit is paid online with this order and refunded after the return inspection.',
  };

  const submit = async () => {
    if (busy || invalid || !validAddress || notServed || !quoteOk) return;
    setBusy(true);
    setError('');
    try {
      const deliveryAddress = {
        recipientName: address.recipientName,
        phone: address.phone,
        addressLine: address.line,
        city: address.city,
        pincode: address.pincode,
        ...(address.latitude != null && address.latitude !== '' ? { latitude: Number(address.latitude) } : {}),
        ...(address.longitude != null && address.longitude !== '' ? { longitude: Number(address.longitude) } : {}),
      };
      // Check every booking rule (dates, stock, branch, pincode) BEFORE taking money.
      const check = await equipmentService.createOrder({ item, quote, quantity, deliveryAddress, deliveryMethod: method, paymentMethod: 'ONLINE', validateOnly: true });
      if (!check.success) {
        setError(check.message);
        return;
      }
      let payment: PaidOnline | undefined;
      if (payChoice === 'online' && onlineNow > 0) {
        try {
          payment = await payOnline({
            amount: onlineNow,
            purpose: 'equipment_rental',
            description: `${item.name} rental, ${pluralize(duration, 'day')}`,
            prefill: {
              name: address.recipientName,
              contact: address.phone,
              email: email || undefined,
            },
          });
        } catch (e) {
          setError(
            e instanceof PaymentCancelled
              ? e.message
              : 'Payment failed. Try again.'
          );
          return;
        }
      }
      const result = await equipmentService.createOrder({
        payment,
        item,
        quote,
        quantity,
        deliveryAddress,
        deliveryMethod: method,
        paymentMethod: payChoice === 'online' ? 'ONLINE' : 'PAY_ON_DELIVERY',
        useWallet: split.wallet > 0,
      });
      if (!result.success || !result.data) throw new Error(result.message);
      navigate(`/equipment-rental/orders/${encodeURIComponent(result.data.id)}/confirmation`, {
        state: { order: result.data },
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not place this rental order.');
    } finally {
      setBusy(false);
    }
  };

  const openAddressModal = () => {
    setDraft(address);
    setAddressOpen(true);
  };

  const addressFooter = (
    <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 w-full">
      <button
        type="button"
        onClick={() => setAddressOpen(false)}
        className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="button"
        disabled={!draftValid}
        onClick={() => {
          setAddress(draft);
          setAddressOpen(false);
        }}
        className="min-h-[44px] px-5 py-2 rounded-xl bg-[#B45F28] hover:bg-[#93491D] disabled:bg-slate-200 disabled:text-slate-600 text-white text-sm font-bold transition-colors cursor-pointer"
      >
        Use this address
      </button>
    </div>
  );

  return (
    <div className="min-w-0 space-y-5 pb-12 max-w-7xl mx-auto">
      <RentalPageHeader
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'Medical Equipment', to: '/equipment-rental' },
          { label: item.name, to: `/equipment-rental/item/${item.id}` },
          { label: 'Checkout' },
        ]}
        title="Review rental"
        subtitle="Confirm your dates, delivery address, and payment option before placing your order."
        actions={
          <button
            type="button"
            onClick={() => navigate(`/equipment-rental/item/${item.id}`)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-white hover:bg-[#FDF7F1] text-sm font-bold text-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#9C4119]" aria-hidden="true" />
            <span>Back to item</span>
          </button>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_400px]">
        {/* Left Form Column */}
        <div className="min-w-0 space-y-4">
          {/* 1. Item & Rental Dates */}
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-slate-900">1. Item &amp; rental dates</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF7F4] border border-[#EFE6DD] px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                Min {pluralize(item.minDurationDays, 'day')}
                {item.maxDurationDays ? ` · Max ${pluralize(item.maxDurationDays, 'day')}` : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <EquipmentMediaBox
                src={item.imageUrl}
                name={item.name}
                category={item.mediaCategory}
                fit="cover"
                className="h-20 w-24"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold text-slate-900 leading-snug">{item.name}</h3>
                {(item.manufacturer || item.modelNumber) && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    {[item.manufacturer, item.modelNumber].filter(Boolean).join(' · ')}
                  </p>
                )}
                <p className="text-sm font-extrabold text-slate-900 mt-1.5 tabular-nums">
                  {formatInr(provider.rentalPrice)}{' '}
                  <span className="text-xs font-medium text-slate-500">/ day</span>
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="text-xs font-bold text-slate-800 block">
                  <span>Start date</span>
                  <input
                    type="date"
                    min={today}
                    value={start}
                    onChange={(e) => {
                      // Typing/clearing a date gives '' mid-edit; keep the last full date instead of blanking the page.
                      const nextStart = e.target.value;
                      if (!nextStart) return;
                      setStart(nextStart);
                      if (nextStart && span(nextStart, end) < item.minDurationDays) {
                        setEnd(addDaysKey(nextStart, item.minDurationDays));
                      }
                    }}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </label>

                <label className="text-xs font-bold text-slate-800 block">
                  <span>Return date</span>
                  <input
                    type="date"
                    min={addDaysKey(start || today, item.minDurationDays)}
                    value={end}
                    onChange={(e) => e.target.value && setEnd(e.target.value)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </label>

                <div>
                  <span className="block text-xs font-bold text-slate-800 mb-1">Quantity</span>
                  <div className="inline-flex w-full sm:w-auto items-center justify-between rounded-xl border border-slate-300 overflow-hidden bg-white">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={quantity <= 1}
                      onClick={() => setQuantity((q) => q - 1)}
                      className="inline-flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="px-4 text-sm font-extrabold text-slate-900 tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      disabled={quantity >= stock}
                      onClick={() => setQuantity((q) => q + 1)}
                      className="inline-flex h-11 w-11 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EFE6DD] bg-[#FAF7F4] px-3.5 py-2 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Calendar className="h-3.5 w-3.5 text-[#9C4119]" aria-hidden="true" />
                  <span>Selected duration</span>
                </span>
                <strong className="font-bold text-slate-900 tabular-nums">
                  {pluralize(duration, 'day')} rental
                </strong>
              </div>
            </div>
          </section>

          {/* 2. Delivery or store pickup (R14) */}
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-3">
            <h2 className="text-base font-extrabold text-slate-900">2. How do you want it?</h2>
            <div role="radiogroup" aria-label="Delivery or store pickup" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                ['doorstep', 'Doorstep delivery', Truck],
                ['pickup', 'Store pickup', Store],
              ] as const).map(([value, label, Icon]) => {
                const noDelivery = value === 'doorstep' && fq != null && fq.delivery_available === false && /no delivery agent/i.test(fq.message || '');
                const sel = method === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={sel}
                    disabled={busy || noDelivery}
                    onClick={() => { setMethod(value); setError(''); }}
                    className={`text-left rounded-xl border-2 p-3.5 min-h-[64px] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${sel ? 'border-[#B45F28] bg-[#FDF7F1]' : 'border-[#E7DDD3] bg-white hover:bg-[#FDFCFB]'}`}
                  >
                    <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Icon className="h-4 w-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                      {label}
                    </span>
                    <span className="mt-1 block pl-6 text-xs text-slate-600">
                      {value === 'pickup'
                        ? 'Free · collect and return at the store'
                        : noDelivery
                        ? 'Not available from this store right now'
                        : method === 'doorstep' && quoteOk
                        ? `${formatInr(deliveryFee)}${fq?.distance_km != null ? ` · about ${fq.distance_km} km` : ''}`
                        : 'Fee depends on distance from the store'}
                    </span>
                  </button>
                );
              })}
            </div>
            {method === 'doorstep' && fqLoading && <p className="text-xs text-slate-500" aria-live="polite">Working out the delivery fee…</p>}
            {method === 'doorstep' && !fqLoading && fq && !fq.ok && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {fq.message}{' '}
                <button type="button" onClick={() => setMethod('pickup')} className="underline font-bold cursor-pointer">Choose store pickup</button>
              </p>
            )}
          </section>

          {/* 3. Contact + address (or the store, for pickup) */}
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-3">
            {isPickup && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm space-y-1">
                <p className="flex items-center gap-2 font-bold text-emerald-950">
                  <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Collect from {store?.name || item.providerName || 'the store'}
                </p>
                {store && (
                  <p className="pl-6 text-xs text-emerald-900 leading-relaxed">
                    {[store.address, store.city, store.pincode].filter(Boolean).join(', ')}
                    {store.phone ? <> · <a className="underline font-semibold" href={`tel:${store.phone}`}>{store.phone}</a></> : null}
                  </p>
                )}
                <p className="pl-6 text-xs text-emerald-900">The store tells you when it is ready. Show the code from My Rentals at the counter.</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#9C4119]" aria-hidden="true" />
                <span>{isPickup ? '3. Your contact details' : '3. Delivery address'}</span>
              </h2>
              <button
                type="button"
                onClick={openAddressModal}
                className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-[#E7DDD3] bg-[#FDFCFB] hover:bg-[#FDF7F1] text-xs font-bold text-[#9C4119] cursor-pointer"
              >
                {validAddress ? 'Change' : 'Add address'}
              </button>
            </div>

            {profileState === 'loading' ? (
              <p className="text-sm text-slate-500">Loading your saved address…</p>
            ) : profileState === 'error' && !validAddress ? (
              <p className="text-sm font-medium text-rose-700">
                Could not load your saved address. Click Add address above to continue.
              </p>
            ) : (
              <div className="rounded-xl bg-[#FAF7F4] border border-[#EFE6DD] p-3.5 text-sm space-y-1">
                <p className="font-bold text-slate-900">
                  {address.recipientName.trim() || (
                    <span className="text-rose-700">Recipient name missing</span>
                  )}{' '}
                  ·{' '}
                  {isValidIndianMobile(address.phone) ? (
                    <span className="tabular-nums">{address.phone}</span>
                  ) : (
                    <span className="text-rose-700">
                      {address.phone ? 'Enter 10-digit mobile starting 6–9' : 'Mobile number missing'}
                    </span>
                  )}
                </p>
                {!isPickup && <p className="text-slate-600 text-xs sm:text-sm leading-relaxed">
                  {address.line.trim() ? (
                    formatCheckoutAddress(address.line, address.city, address.pincode)
                  ) : (
                    <span className="text-rose-700 font-medium">
                      Street / flat address missing
                      {address.city || address.pincode
                        ? ` (${[address.city, address.pincode].filter(Boolean).join(' ')})`
                        : ''}
                    </span>
                  )}
                </p>}
              </div>
            )}

            {!isPickup && (
              <p className="flex items-center gap-2 text-xs text-slate-600 pt-0.5">
                <Truck className="h-4 w-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                <span>Doorstep delivery &amp; setup arranged by the provider · Provider will confirm timing after booking.</span>
              </p>
            )}
          </section>

          {/* 4. Payment Option (full width, zero empty right grid slot) */}
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-3">
            <h2 className="text-base font-extrabold text-slate-900">4. Payment</h2>
            <button
              type="button"
              aria-pressed={payChoice === 'online'}
              disabled={!online}
              className="w-full text-left rounded-xl border-2 border-[#B45F28] bg-[#FDF7F1] p-4 flex flex-wrap items-center justify-between gap-3 transition-colors disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-500"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                  <CreditCard className="h-4 w-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                  <span>Pay online now</span>
                </div>
                <p className="mt-1 pl-6 text-xs text-slate-600">
                  {payCheckFailed
                    ? "Couldn't reach the payment service."
                    : online === null
                    ? 'Checking online payment…'
                    : online === false
                    ? 'Online checkout is unavailable for this account.'
                    : 'UPI, card or net banking · Secured by Razorpay'}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E7DDD3] px-3 py-1 text-xs font-bold text-[#9C4119] shrink-0">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>{online === false ? 'Unavailable' : 'Instant confirmation'}</span>
              </span>
            </button>
            {payCheckFailed && (
              <button
                type="button"
                onClick={() => setPayCheckTick((t) => t + 1)}
                className="inline-flex min-h-[44px] items-center text-xs font-bold text-[#9C4119] hover:underline cursor-pointer"
              >
                Retry
              </button>
            )}
          </section>
        </div>

        {/* Right Sticky Order Summary & Assurances */}
        <aside className="space-y-4 lg:sticky lg:top-4">
          <section className="rounded-2xl border border-[#E7DDD3] bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">Price details</h2>

            <div className="space-y-2.5 text-sm">
              <p className="flex justify-between gap-3 text-slate-700">
                <span>
                  Rental charge ({formatInr(provider.rentalPrice)} × {pluralize(duration, 'day')} ×{' '}
                  {quantity})
                </span>
                <strong className="text-slate-900 tabular-nums shrink-0">{formatInr(rentalFee)}</strong>
              </p>
              <p className="flex justify-between gap-3 text-slate-700">
                <span>
                  {isPickup ? 'Store pickup' : 'Delivery fee (one time)'}
                  {!isPickup && quoteOk && fq?.distance_km != null && (
                    <span className="block text-xs text-slate-500">About {fq.distance_km} km from the store</span>
                  )}
                </span>
                <strong className="text-slate-900 tabular-nums shrink-0">
                  {isPickup ? 'Free' : quoteOk ? formatInr(deliveryFee) : fqLoading ? '…' : '—'}
                </strong>
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start justify-between gap-3 text-xs">
              <div className="flex items-start gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <strong className="block font-bold text-amber-950">Refundable deposit</strong>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    Paid with this order and refunded to your Vizito wallet after the return inspection.
                  </p>
                </div>
              </div>
              <strong className="text-sm font-extrabold text-amber-950 tabular-nums shrink-0">
                {formatInr(deposit)}
              </strong>
            </div>

            <p className="flex justify-between gap-3 text-sm text-slate-700 px-0.5">
              <span>
                Vizito platform fee
                <span className="block text-xs text-slate-500">
                  {feeQuote?.waived ? 'Free rebook (waived)' : 'Not refunded if you cancel'}
                </span>
              </span>
              <strong className="text-slate-900 tabular-nums shrink-0">
                {feeQuote?.waived && <s className="mr-1.5 font-normal text-slate-400">{formatInr(feeQuote.standard_fee)}</s>}
                {feeQuote ? formatInr(platformFee) : feeError ? 'Unavailable' : '…'}
              </strong>
            </p>
            {feeError && <p role="alert" className="text-xs font-semibold text-rose-800">Could not load the Vizito fee. Refresh the page to try again; nothing has been charged.</p>}
            <CancellationRefundPolicy service="rental" compact />
            <p className="flex justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-base font-extrabold text-slate-900">
              <span>
                Total to pay now
                <span className="block text-xs font-medium text-slate-500">
                  Rent {formatInr(rentalFee)} + {isPickup ? 'pickup free' : `delivery ${formatInr(deliveryFee)}`} + deposit {formatInr(deposit)} + Vizito fee {formatInr(platformFee)}
                </span>
              </span>
              <span className="tabular-nums shrink-0">{formatInr(payNow)}</span>
            </p>
            <WalletPayPanel balance={walletBal} total={payNow} on={useWallet} onChange={setUseWallet} disabled={busy} />

            {invalid && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                Choose between {item.minDurationDays} and {item.maxDurationDays} rental days and available quantity.
              </p>
            )}

            {!validAddress && profileState !== 'loading' && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-1.5">
                <p className="font-semibold">
                  {isPickup
                    ? 'Add your name and a valid 10-digit mobile (starting 6–9) to place your order.'
                    : 'Complete your name, valid 10-digit mobile (starting 6–9), street address, city, and 6-digit PIN code to place your order.'}
                </p>
                <button
                  type="button"
                  onClick={openAddressModal}
                  className="inline-flex items-center min-h-[44px] font-bold underline text-rose-900 cursor-pointer"
                >
                  Update delivery details
                </button>
              </div>
            )}

            {notServed && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {item.providerName || 'This provider'} does not deliver to PIN code {address.pincode}. Change your address or pick equipment serving that PIN.
              </p>
            )}

            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={busy || invalid || !validAddress || notServed || !quoteOk || !feeQuote || (payChoice === 'online' && !online)}
              onClick={submit}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#B45F28] px-4 py-3 text-base font-bold text-white hover:bg-[#93491D] disabled:bg-slate-200 disabled:text-slate-600 transition-colors cursor-pointer"
            >
              {busy
                ? 'Placing rental order…'
                : payChoice === 'online'
                ? (onlineNow === 0 ? 'Pay from wallet and place order' : `Pay ${formatInr(onlineNow)} and place order`)
                : `Place rental order · ${formatInr(payNow)}`}
            </button>
          </section>

          <section className="rounded-2xl border border-[#E7DDD3] bg-[#FDFCFB] p-4 shadow-2xs space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              Booking assurances
            </h2>
            <ul className="space-y-2 text-xs text-slate-600">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Equipment is sanitized and safety-checked prior to dispatch.</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{isPickup ? 'Cancel anytime before you collect it' : 'Cancel anytime before the order leaves for delivery'}: rent, delivery and deposit back to your Vizito wallet (the ₹10 Vizito fee is kept).</span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                <span>Deposit refund status is tracked transparently under My Rentals.</span>
              </li>
            </ul>
          </section>
        </aside>
      </div>

      {addressOpen && (
        <VizitoDialog
          title="Update delivery address"
          onClose={() => setAddressOpen(false)}
          footer={addressFooter}
          className="[&_.vizito-dialog-close]:!w-11 [&_.vizito-dialog-close]:!h-11"
        >
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="text-xs font-bold text-slate-800 block">
              <span>Recipient name *</span>
              <input
                value={draft.recipientName}
                onChange={(e) => setDraft({ ...draft, recipientName: e.target.value })}
                placeholder="Full name"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="text-xs font-bold text-slate-800 block">
              <span>Phone (10 digits, starts 6–9) *</span>
              <input
                type="tel"
                inputMode="numeric"
                value={draft.phone}
                onChange={(e) =>
                  setDraft({ ...draft, phone: sanitizeMobileTyping(e.target.value) })
                }
                placeholder="e.g. 9876543210"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              {draft.phone && !draftPhoneOk && (
                <small className="mt-1 block text-xs font-medium text-rose-700">
                  Must be 10 digits starting with 6–9
                </small>
              )}
            </label>

            <label className="text-xs font-bold text-slate-800 sm:col-span-2 block">
              <span>Street / House / Apartment *</span>
              <input
                value={draft.line}
                onChange={(e) => setDraft({ ...draft, line: e.target.value })}
                placeholder="Flat no., building, street, landmark"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="text-xs font-bold text-slate-800 block">
              <span>City *</span>
              <input
                value={draft.city}
                onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                placeholder="City"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="text-xs font-bold text-slate-800 block">
              <span>6-digit PIN code *</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={draft.pincode}
                onChange={(e) =>
                  setDraft({ ...draft, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })
                }
                placeholder="500072"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              {draft.pincode && !draftPinOk && (
                <small className="mt-1 block text-xs font-medium text-rose-700">
                  Enter a 6-digit PIN code
                </small>
              )}
            </label>
          </div>
        </VizitoDialog>
      )}
    </div>
  );
};


function formatCheckoutAddress(line: string, city: string, pincode: string): string {
  const trimmed = line.trim();
  const low = trimmed.toLowerCase();
  const parts = [trimmed];
  if (city.trim() && !low.includes(city.trim().toLowerCase())) {
    parts.push(city.trim());
  }
  if (pincode.trim() && !low.includes(pincode.trim())) {
    parts.push(pincode.trim());
  }
  return parts.filter(Boolean).join(', ');
}

const IN_STATES = /^(andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|jammu and kashmir|ladakh|puducherry|chandigarh)$/i;
/** City = the part just before the state name in a free-text address line (e.g. '..., Hyderabad, Telangana'). */
function cityFromLine(line: string): string {
  const parts = line.split(',').map((p) => p.replace(/\b\d{6}\b/g, '').trim()).filter(Boolean);
  const i = parts.findIndex((p) => IN_STATES.test(p));
  return i > 0 ? parts[i - 1] : '';
}

export default EquipmentCheckoutScreen;
