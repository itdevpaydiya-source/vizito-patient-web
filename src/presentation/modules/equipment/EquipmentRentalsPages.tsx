import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { WalletPayPanel, useWalletBalance, walletSplit } from '../../../components/wallet/WalletPayPanel';
import { payOnline, PaymentCancelled } from '../../../services/razorpayCheckout';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import ViewWalletLink from '../../components/ViewWalletLink';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  Download,
  Filter,
  Home,
  Info,
  MapPin,
  MoreVertical,
  Package,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Search,
  Star,
  X,
} from 'lucide-react';
import ThemedSelect from '../../components/forms/ThemedSelect';
import ProviderImage from '../bookings/ProviderImage';
import Panel from '../bookings/BookingPanel';
import BookingDialog from '../bookings/BookingDialog';
import BookingGroupHeading from '../bookings/BookingGroupHeading';
import { StateArt, StateEmpty, StateError, StateFilteredEmpty, StateLoading } from '../bookings/BookingStates';
import { paymentMethodLabel } from '../../../utils/paymentLabels';
import { getProviderReviewsApi, type ProviderReviewSummary } from '../../../services/reviewHelper';
import { getProvidersApi } from '../../../services/patientHelper';
import { createTicketApi } from '../../../services/supportHelper';
import { rentalOrdersApi, deliveryFeeLabel, type EarlyReturnQuote, type ExtensionPreview, type RentalOrder, type RentalProfile } from './rentalOrdersApi';
import {
  categoryLabels,
  dueSoon,
  isDeliveredRental,
  istToday,
  paidAmount,
  rentalAddress,
  rentalDate,
  rentalGroup,
  rentalMoney as money,
  rentalPaymentLabel,
  rentalProgress,
  rentalStamp,
  rentalStatus,
  rentalTimeline,
  safetyText,
} from './rentalPresentation';
import { pluralize, sanitizeBannerDates } from './components/rentalUiUtils';
import { RentalPageHeader } from './components/RentalPageHeader';
import VizitoPagination from '../../components/navigation/VizitoPagination';
import '../bookings/BookingsReference.css';
import '../labs/LabBookingsReference.css';
import '../pharmacy/PharmacyOrderPages.css';
import './EquipmentRentalsPages.css';

const errorText = (e: unknown) => {
  const v = e as { response?: { data?: { message?: string | string[] } }; message?: string };
  const m = v.response?.data?.message || v.message || 'Please try again.';
  return Array.isArray(m) ? m.join(' ') : m;
};

type ProviderData = {
  profile: RentalProfile;
  reviews: ProviderReviewSummary;
  pin: { lat: number; lng: number } | null;
};

type Data = {
  orders: RentalOrder[];
  providers: Record<string, ProviderData>;
};

type Action = {
  kind: 'extend' | 'return' | 'cancel' | 'problem' | 'rate';
  order: RentalOrder;
};

async function enrich(orders: RentalOrder[]): Promise<Data> {
  const directory = await getProvidersApi();
  const providers = Object.fromEntries(
    await Promise.all(
      [...new Set(orders.map((o) => o.provider_id))].map(async (id) => {
        const [profile, reviews] = await Promise.all([
          rentalOrdersApi.profile(id),
          getProviderReviewsApi(id),
        ]);
        return [
          id,
          { profile, reviews, pin: directory.find((p) => p.id === id)?.storePin || null },
        ] as const;
      })
    )
  );
  return { orders, providers };
}

function Progress({ order }: { order: RentalOrder }) {
  const delivered = isDeliveredRental(order);
  const statusText = rentalStatus(order);
  if (!delivered) {
    return (
      <div className="er-period-sub">
        <span>
          {pluralize(order.duration_days, 'day')} · Starts {rentalDate(order.start_date)}
        </span>
      </div>
    );
  }
  const p = rentalProgress(order);
  return (
    <div className="er-progress">
      <div className="er-progress-top">
        <span>
          {statusText === 'Return scheduled' || order.status === 'COMPLETED'
            ? `${pluralize(p.total, 'day')} period`
            : `Day ${p.day} of ${p.total}`}
        </span>
        <small>{p.percent}% elapsed</small>
      </div>
      <progress aria-label="Rental period elapsed" value={p.day} max={p.total} />
    </div>
  );
}

function Status({ order }: { order: RentalOrder }) {
  const grp = rentalGroup(order);
  return (
    <span className={`er-pill er-status-${grp}`}>
      {grp === 'active' && <ShieldCheck aria-hidden="true" />}
      {rentalStatus(order)}
    </span>
  );
}

function PaymentChip({ order }: { order: RentalOrder }) {
  const paid = paidAmount(order) > 0;
  return (
    <span className={`er-pill er-payment-${paid ? 'paid' : 'pending'}`}>
      {paid && <CheckCircle2 aria-hidden="true" />}
      {rentalPaymentLabel(order)}
    </span>
  );
}

function Rating({ data }: { data: ProviderData }) {
  return data.reviews.totalReviews > 0 ? (
    <p className="er-rating">
      <Star aria-hidden="true" />
      {data.reviews.averageRating.toFixed(1)} (
      {pluralize(Number(data.reviews.totalReviews), 'review')})
    </p>
  ) : null;
}

function Call({ order }: { order: RentalOrder }) {
  return order.provider.phone ? (
    <a className="booking-button" href={`tel:${order.provider.phone}`}>
      <Phone aria-hidden="true" />
      Call provider
    </a>
  ) : (
    <button type="button" className="booking-button" disabled title="Provider phone not available">
      <Phone aria-hidden="true" />
      Call provider
    </button>
  );
}

function Invoice({ order, onError }: { order: RentalOrder; onError: (e: string) => void }) {
  return order.invoice_number ? (
    <button
      type="button"
      className="booking-button er-invoice-btn"
      onClick={(e) => {
        e.currentTarget.closest('details')?.removeAttribute('open');
        try {
          printRentalInvoice(order);
        } catch (err) {
          onError(errorText(err));
        }
      }}
    >
      <Download aria-hidden="true" />
      <span className="er-invoice-copy">
        <strong>Download invoice</strong>
        <small>{order.invoice_number}</small>
      </span>
    </button>
  ) : null;
}

/** Printable invoice pop-up; every amount and identifier comes strictly from the owned record. */
function printRentalInvoice(o: RentalOrder) {
  if (!o.invoice_number) throw new Error('No invoice has been issued for this order.');
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('Allow pop-ups to open your invoice.');
  const d = popup.document;
  d.title = `Rental invoice ${o.invoice_number}`;

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls?: string,
    text?: string | number | null
  ): HTMLElementTagNameMap[K] => {
    const node = d.createElement(tag);
    if (cls) node.className = cls;
    if (text != null && text !== '') node.textContent = String(text);
    return node;
  };

  const style = el(
    'style',
    '',
    `
    *{box-sizing:border-box}
    body{margin:0;padding:32px 20px;background:#f4f7fb;color:#0f172a;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
    .inv-sheet{max-width:780px;margin:0 auto;background:#fff;border:1px solid #e7ddd3;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.06);overflow:hidden}
    .inv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;flex-wrap:wrap;padding:24px 28px;background:linear-gradient(135deg,#fffdf9 0%,#fff 58%,#eefaf6 100%);border-bottom:1px solid #e7ddd3}
    .inv-brand{display:inline-flex;align-items:center;gap:8px;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#024d50;margin-bottom:8px}
    .inv-brand-dot{width:8px;height:8px;border-radius:999px;background:#c26532;display:inline-block}
    .inv-head h1{margin:0;font-size:24px;line-height:1.2;font-weight:800;letter-spacing:-.02em;color:#0f172a}
    .inv-sub{margin:6px 0 0;font-size:13px;color:#475569}
    .inv-head-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .inv-badge{display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:700}
    .inv-badge.is-paid{background:#dcfce7;color:#166534;border:1px solid #bbf7d0}
    .inv-badge.is-pending{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa}
    .inv-print-btn{min-height:42px;padding:9px 18px;border:0;border-radius:10px;background:#c26532;color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 1px 2px rgba(194,101,50,.25)}
    .inv-print-btn:hover{background:#93491d}
    .inv-body{padding:24px 28px;display:grid;gap:22px}
    .inv-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .inv-card{border:1px solid #efe6dd;background:#faf7f4;border-radius:12px;padding:14px 16px}
    .inv-card h2{margin:0 0 8px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#9c4119}
    .inv-card strong{display:block;font-size:15px;font-weight:750;color:#0f172a;margin-bottom:4px}
    .inv-card p{margin:3px 0;font-size:12.5px;color:#475569}
    .inv-table-wrap{border:1px solid #e7ddd3;border-radius:12px;overflow:hidden}
    table{width:100%;border-collapse:collapse;font-size:13.5px}
    th{background:#fdf9f5;color:#64748b;font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;text-align:left;padding:11px 16px;border-bottom:1px solid #e7ddd3}
    th:last-child,td:last-child{text-align:right}
    td{padding:11px 16px;border-bottom:1px solid #f1eae2;color:#1e293b;vertical-align:top}
    td.num{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
    .inv-total-row td{background:#fdf4ec;color:#9c4119;font-weight:800;font-size:15px;border-bottom:1px solid #f5dcc6}
    .inv-summary-row td{background:#fff;font-weight:700}
    tr:last-child td{border-bottom:0}
    .inv-deposit{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;border:1px solid #cce3ec;background:#f2f9fc;border-radius:12px;padding:14px 16px}
    .inv-deposit h3{margin:0 0 3px;font-size:13.5px;font-weight:750;color:#0f172a}
    .inv-deposit p{margin:2px 0;font-size:12px;color:#475569}
    .inv-deposit-amt{text-align:right}
    .inv-deposit-amt strong{display:block;font-size:18px;font-weight:800;color:#0f172a;font-variant-numeric:tabular-nums}
    .inv-deposit-pill{display:inline-block;margin-top:4px;padding:2px 9px;border-radius:999px;background:#e0f2fe;color:#075985;font-size:11px;font-weight:700;text-transform:capitalize}
    .inv-tx-title{margin:0 0 10px;font-size:13px;font-weight:800;color:#0f172a}
    .inv-tx-list{display:grid;gap:8px}
    .inv-tx-item{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding:10px 14px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;font-size:12.5px}
    .inv-tx-item strong{display:block;color:#0f172a;font-weight:700}
    .inv-tx-item small{display:block;color:#64748b;margin-top:2px}
    .inv-tx-right{text-align:right;font-variant-numeric:tabular-nums}
    .inv-foot{padding:14px 28px;border-top:1px solid #f1eae2;background:#fcfbfa;color:#64748b;font-size:12px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
    @media(max-width:600px){body{padding:12px}.inv-head,.inv-body,.inv-foot{padding:18px}.inv-meta{grid-template-columns:1fr}th,td{padding:10px 12px}}
    @media print{body{padding:0;background:#fff}.inv-sheet{border:0;border-radius:0;box-shadow:none;max-width:100%}.inv-print-btn{display:none!important}}
  `
  );
  d.head.append(style);

  const sheet = el('main', 'inv-sheet');

  // Top Header
  const head = el('header', 'inv-head');
  const headLeft = el('div');
  const brand = el('div', 'inv-brand');
  brand.append(el('span', 'inv-brand-dot'), el('span', '', 'Vizito Medical Equipment Rental'));
  const title = el('h1', '', `Invoice ${o.invoice_number}`);
  const sub = el('p', 'inv-sub', `Order ${o.order_number} · Ordered on ${rentalDate(o.created_at)}`);
  headLeft.append(brand, title, sub);

  const headActions = el('div', 'inv-head-actions');
  const paid = paidAmount(o) > 0;
  headActions.append(el('span', `inv-badge ${paid ? 'is-paid' : 'is-pending'}`, rentalPaymentLabel(o)));
  const button = el('button', 'inv-print-btn', 'Print / Save invoice');
  button.type = 'button';
  button.onclick = () => popup.print();
  headActions.append(button);
  head.append(headLeft, headActions);

  // Body
  const body = el('div', 'inv-body');

  // 2-column Equipment & Provider summary cards
  const meta = el('section', 'inv-meta');
  const eqCard = el('div', 'inv-card');
  eqCard.append(
    el('h2', '', 'Equipment & Rental Period'),
    el('strong', '', o.product.name),
    el(
      'p',
      '',
      [o.product.brand, o.product.model_number, `Qty: ${o.quantity}`].filter(Boolean).join(' · ')
    ),
    el('p', '', `${rentalDate(o.start_date)} → ${rentalDate(o.end_date)} (${pluralize(o.duration_days, 'day')})`)
  );

  const cleanProv = el('div', 'inv-card');
  cleanProv.append(el('h2', '', 'Provider Details'), el('strong', '', o.provider.name));
  if (o.provider.address) cleanProv.append(el('p', '', o.provider.address));
  cleanProv.append(el('p', '', `Order ID: ${o.order_number}`));
  meta.append(eqCard, cleanProv);

  // Fee Table
  const tableWrap = el('div', 'inv-table-wrap');
  const table = el('table');
  const thead = el('thead');
  const hr = el('tr');
  hr.append(el('th', '', 'Description'), el('th', '', 'Period / Qty'), el('th', '', 'Amount'));
  thead.append(hr);

  const tbody = el('tbody');
  const addRow = (desc: string, qtyText: string, amountText: string, cls?: string) => {
    const tr = el('tr', cls);
    tr.append(el('td', '', desc), el('td', '', qtyText), el('td', 'num', amountText));
    tbody.append(tr);
  };
  addRow(
    `Equipment rental — ${o.product.name}`,
    `${pluralize(o.duration_days, 'day')} × ${money(o.daily_rental_price)} × ${o.quantity}`,
    money(o.bill.rental_fee)
  );
  addRow(deliveryFeeLabel(o.delivery_address.fulfilment).replace('Delivery fee', 'Delivery & handover fee'), 'One-time', money(o.bill.delivery_fee));
  addRow('Discount', '—', money(o.bill.discount_amount));
  addRow('Rental total', '', money(o.bill.total_amount), 'inv-total-row');
  addRow('Total paid', '', money(paidAmount(o)), 'inv-summary-row');
  if (o.bill.amount_due > 0) {
    addRow('Amount due', '', money(o.bill.amount_due), 'inv-summary-row');
  }
  table.append(thead, tbody);
  tableWrap.append(table);

  // Deposit Box
  const depLabels: Record<string, string> = {
    NOT_COLLECTED: 'Not collected',
    HELD: 'Held',
    REFUNDED: 'Refunded',
    UNDER_REVIEW: 'Under review',
    PARTIALLY_REFUNDED: 'Partly refunded',
    RETAINED: 'Kept for damage',
  };
  const dep = el('section', 'inv-deposit');
  const depLeft = el('div');
  depLeft.append(
    el('h3', '', 'Refundable Security Deposit (Separate)'),
    el('p', '', 'Collected and refunded separately after return inspection; excluded from Rental total.')
  );
  if (o.deposit.collected_at) depLeft.append(el('p', '', `Collected on ${rentalStamp(o.deposit.collected_at)}`));
  if (o.deposit.refunded_at && o.deposit.refund_amount != null) {
    depLeft.append(el('p', '', `Refunded ${money(o.deposit.refund_amount)} on ${rentalStamp(o.deposit.refunded_at)}`));
  }
  const depRight = el('div', 'inv-deposit-amt');
  depRight.append(
    el('strong', '', money(o.deposit.amount)),
    el('span', 'inv-deposit-pill', depLabels[o.deposit.status] || o.deposit.status.replaceAll('_', ' ').toLowerCase())
  );
  dep.append(depLeft, depRight);

  body.append(meta, tableWrap, dep);

  // Payments Section
  if (o.payments.length > 0) {
    const txSec = el('section');
    txSec.append(el('h2', 'inv-tx-title', 'Payment Transactions'));
    const txList = el('div', 'inv-tx-list');
    for (const p of o.payments) {
      const card = el('div', 'inv-tx-item');
      const left = el('div');
      left.append(el('strong', '', p.for));
      const details = [
        paymentMethodLabel(p.method),
        p.paid_at ? rentalStamp(p.paid_at) : null,
        p.transaction_number && !/^VZT-SIM-/i.test(p.transaction_number) ? `TXN: ${p.transaction_number}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      if (details) left.append(el('small', '', details));
      if (p.refund) {
        left.append(el('small', '', `Refund ${money(p.refund.amount)} (${p.refund.status.replaceAll('_', ' ').toLowerCase()})`));
      }
      const right = el('div', 'inv-tx-right');
      right.append(el('strong', '', money(p.amount)), el('small', '', p.status));
      card.append(left, right);
      txList.append(card);
    }
    txSec.append(txList);
    body.append(txSec);
  }

  const foot = el('footer', 'inv-foot');
  foot.append(
    el('span', '', `Electronic rental invoice · ${o.invoice_number}`),
    el('span', '', 'Vizito Health Services')
  );

  sheet.append(head, body, foot);
  d.body.append(sheet);
  popup.focus();
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return children == null || children === '' ? null : (
    <div className="er-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Shows Delivery code strictly while Out for Delivery, Return code strictly while Return Scheduled. */
function Handover({ order, compact = false }: { order: RentalOrder; compact?: boolean }) {
  const who = order.agent?.name
    ? `${order.agent.name}${order.agent.phone ? ` (${order.agent.phone})` : ''}`
    : 'the delivery person';
  const statusLabel = rentalStatus(order);
  const showDelivery = Boolean(order.delivery_code && statusLabel === 'Out for delivery');
  const showReturn = Boolean(order.return_code && statusLabel === 'Return scheduled');
  if (!showDelivery && !showReturn) return null;

  if (compact) {
    return (
      <>
        {showDelivery && (
          <div className="er-code-compact" aria-label="Delivery code">
            <div className="er-code-compact-title">
              <strong>Delivery code</strong>
              <span>Share with {who} at delivery</span>
            </div>
            <strong className="er-code-compact-pin">{order.delivery_code}</strong>
          </div>
        )}
        {showReturn && (
          <div className="er-code-compact" aria-label="Return code">
            <div className="er-code-compact-title">
              <strong>Return code</strong>
              <span>Share with {who} at pickup</span>
            </div>
            <strong className="er-code-compact-pin">{order.return_code}</strong>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {showDelivery && (
        <div className="er-code" aria-label="Delivery code">
          <h2>Delivery code</h2>
          <strong>{order.delivery_code}</strong>
          <p>Give this code to {who} only after you receive the equipment. We also emailed it to you.</p>
        </div>
      )}
      {showReturn && (
        <div className="er-code" aria-label="Return code">
          <h2>Return code</h2>
          <strong>{order.return_code}</strong>
          <p>Give this code to {who} only when they collect the equipment. We also emailed it to you.</p>
        </div>
      )}
    </>
  );
}

function ActionDialog({
  action,
  onClose,
  onSaved,
}: {
  action: Action;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const o = action.order;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [end, setEnd] = useState('');
  const [preview, setPreview] = useState<ExtensionPreview | null>(null);
  // No pay later (owner, 8 Dec 2026): on a prepaid order the extension is paid when confirmed (wallet first, Razorpay the rest).
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  // R10 (9 Dec 2026): ask first; pay only after the provider approves.
  const xr = o.extension_request || null;
  const extStage: 'ask' | 'waiting' | 'pay' = xr?.status === 'PENDING' ? 'waiting' : o.can_pay_extension ? 'pay' : 'ask';
  const extCharge = extStage === 'pay' ? Number(xr?.amount || 0) : 0;
  const extSplit = walletSplit(extCharge > 0 ? extCharge : null, walletBal, useWallet);
  const [date, setDate] = useState('');
  // R14: a store-pickup order is returned at the same counter (no agent visit).
  const atStore = o.delivery_method === 'pickup' || o.delivery_address.fulfilment?.method === 'pickup';
  const storeInfo = o.delivery_address.fulfilment?.store || null;
  const storeLine = [storeInfo?.name || o.provider.name, storeInfo?.address || o.provider.address, storeInfo?.city, storeInfo?.pincode].filter(Boolean).join(', ');
  const [address, setAddress] = useState(atStore ? storeLine : rentalAddress(o));
  const [windowVal, setWindowVal] = useState('');
  const [notes, setNotes] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const [early, setEarly] = useState<EarlyReturnQuote | null>(null);
  const [earlyChecked, setEarlyChecked] = useState('');
  const [reason, setReason] = useState('');
  const [reasonNote, setReasonNote] = useState('');
  const fullReason = reason === 'Other' ? reasonNote.trim() ? `Other: ${reasonNote.trim()}` : '' : reason;

  useEffect(() => {
    if (action.kind !== 'return' || !date) return;
    let alive = true;
    Promise.resolve()
      .then(() => {
        if (!alive) return null;
        setEarly(null);
        setEarlyChecked('');
        return rentalOrdersApi.returnPreview(o.id, date);
      })
      .then((r) => { if (alive && r) { setEarly(r.early_return); setEarlyChecked(date); } })
      .catch((e) => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [action.kind, date, o.id]);
  const [rating, setRating] = useState(0);

  const title =
    action.kind === 'extend'
      ? 'Extend rental'
      : action.kind === 'return'
      ? 'Schedule return'
      : action.kind === 'cancel'
      ? 'Cancel rental order?'
      : action.kind === 'rate'
      ? 'Rate this rental'
      : 'Report a problem';

  const canConfirm =
    action.kind === 'extend'
      ? extStage === 'waiting' || extStage === 'pay' || (o.can_extend && Boolean(preview) && preview?.new_end_date === end)
      : action.kind === 'return'
      ? o.can_schedule_return && Boolean(date) && Boolean(address.trim()) && earlyChecked === date && (!early || Boolean(fullReason))
      : action.kind === 'cancel'
      ? o.can_cancel
      : action.kind === 'rate'
      ? rating >= 1
      : Boolean(notes.trim());

  const confirm = async () => {
    if (!canConfirm || busy) return;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'extend' && extStage === 'ask') await rentalOrdersApi.requestExtension(o.id, end);
      else if (action.kind === 'extend' && extStage === 'waiting') await rentalOrdersApi.cancelExtensionRequest(o.id);
      else if (action.kind === 'extend') {
        const online = extCharge > 0 ? (extSplit.online ?? extCharge) : 0;
        let payment: unknown;
        try { payment = online > 0 ? await payOnline({ amount: online, purpose: 'equipment_rental', description: `Rental extension ${o.order_number}` }) : undefined; }
        catch (e) { throw new Error(e instanceof PaymentCancelled ? e.message : 'Payment failed. Try again.'); }
        await rentalOrdersApi.extend(o.id, xr!.to_end, { payment, use_wallet: extCharge > 0 && extSplit.wallet > 0 ? true : undefined });
      }
      else if (action.kind === 'return')
        await rentalOrdersApi.scheduleReturn(o.id, {
          requested_date: date,
          pickup_address: address.trim(),
          ...(windowVal.trim() ? { pickup_window: windowVal.trim() } : {}),
          ...(notes.trim() ? { condition_notes: notes.trim() } : {}),
          ...(early ? { early_return_reason: fullReason } : {}),
        });
      else if (action.kind === 'cancel') await rentalOrdersApi.cancel(o.id, notes.trim());
      else if (action.kind === 'rate')
        await rentalOrdersApi.rate(o.id, { rating, ...(notes.trim() ? { review: notes.trim() } : {}) });
      else {
        const result = await createTicketApi({
          kind: 'ISSUE',
          category: 'Other',
          subject: `Equipment rental ${o.order_number}`,
          description: notes.trim(),
          booking_reference: o.order_number,
        });
        setTicket(result.ticket_number);
        return;
      }
      await onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BookingDialog
      label={title}
      className="lab-action-dialog po-page er-dialog"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <header className="er-dialog-title">
        <h2>{title}</h2>
        <button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}>
          <X />
        </button>
      </header>
      <p>
        {o.product.name} · {o.order_number}
      </p>
      {ticket ? (
        <div className="er-dialog-fields">
          <p role="status">Your problem was reported. Ticket {ticket}.</p>
          <div className="booking-state-actions">
            <button type="button" className="booking-button primary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="er-dialog-fields">
          {action.kind === 'extend' && extStage !== 'ask' && xr && (
            <div className="er-dialog-section">
              <section className="er-extension-preview" aria-label="Extension request">
                <p><strong>{extStage === 'waiting' ? 'Waiting for the provider' : 'Approved by the provider'}</strong></p>
                <dl>
                  <Row label="Current end date">{rentalDate(xr.from_end)}</Row>
                  <Row label="New end date">{rentalDate(xr.to_end)}</Row>
                  <Row label="Extra days">{xr.extra_days}</Row>
                  <Row label="Extension cost"><strong>{money(xr.amount)}</strong></Row>
                </dl>
                <p>{extStage === 'waiting'
                  ? 'You pay only after the provider approves. We will email you when they answer. You can withdraw the request until then.'
                  : 'Pay now to confirm the new end date.'}</p>
                {extStage === 'pay' && extCharge > 0 && <WalletPayPanel balance={walletBal} total={extCharge} on={useWallet} onChange={setUseWallet} disabled={busy} />}
              </section>
            </div>
          )}
          {action.kind === 'extend' && extStage === 'ask' && (
            <div className="er-dialog-section">
              {xr?.status === 'REJECTED' && (
                <p role="status" className="er-unavailable">Your last request (to {rentalDate(xr.to_end)}) was declined{xr.reason ? `: ${xr.reason}` : '.'}</p>
              )}
              <p>Current end date: {rentalDate(o.end_date)}</p>
              {o.max_rental_days != null && (
                <p>Maximum rental period: {pluralize(o.max_rental_days, 'day')}.</p>
              )}
              <label>
                New end date
                <input
                  type="date"
                  required
                  disabled={busy}
                  min={o.end_date.slice(0, 10)}
                  value={end}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setPreview(null);
                    setError('');
                  }}
                />
              </label>
              <button
                type="button"
                className="booking-button"
                disabled={busy || !end}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  setPreview(null);
                  try {
                    setPreview(await rentalOrdersApi.preview(o.id, end));
                  } catch (e) {
                    setError(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Loading…' : 'Preview cost'}
              </button>
              {preview && (
                <section className="er-extension-preview" aria-label="Extension cost preview">
                  <dl>
                    <Row label="New end date">{rentalDate(preview.new_end_date)}</Row>
                    <Row label="Extra days">{preview.extra_days}</Row>
                    <Row label="Total rental days">{preview.total_days}</Row>
                    <Row label="Daily rate">{money(preview.daily_rate)}</Row>
                    <Row label="Quantity">{preview.quantity}</Row>
                    <Row label="Extra rental fee">{money(preview.additional_rental_fee)}</Row>
                    <Row label="Delivery fee">{money(preview.additional_delivery_fee)}</Row>
                    <Row label="Additional deposit">{money(preview.additional_deposit)}</Row>
                    <Row label="Discount">{money(preview.discount_amount)}</Row>
                    <Row label="Additional total">
                      <strong>{money(preview.additional_total)}</strong>
                    </Row>
                  </dl>
                  <p>The provider approves the request first; then you pay {money(preview.additional_total)} to confirm it.</p>
                </section>
              )}
            </div>
          )}

          {action.kind === 'return' && (
            <div className="er-dialog-section">
              <label>
                {atStore ? 'Date you will bring it back' : 'Preferred pickup date'}
                <input
                  type="date"
                  required
                  disabled={busy}
                  min={istToday()}
                  max={o.end_date.slice(0, 10)}
                  value={date}
                  onChange={(e) => { setDate(e.target.value); setError(''); }}
                />
              </label>
              {early && (
                <section className="er-extension-preview" aria-label="Early return bill">
                  <p><strong>Early return</strong> — your rental ends on {rentalDate(early.new_end_date)} instead of {rentalDate(early.original_end_date)}.</p>
                  <label>
                    Reason for returning early
                    <select required disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)}>
                      <option value="">Choose a reason</option>
                      <option>Patient recovered</option>
                      <option>Patient hospitalised</option>
                      <option>Equipment not suitable</option>
                      <option>Other</option>
                    </select>
                  </label>
                  {reason === 'Other' && (
                    <label>
                      Tell us more
                      <input required disabled={busy} value={reasonNote} onChange={(e) => setReasonNote(e.target.value)} />
                    </label>
                  )}
                  <dl>
                    <Row label="Days used">{early.used_days}</Row>
                    <Row label="Days charged">
                      {early.billed_days}
                      {early.minimum_applied ? ` (minimum rental period ${pluralize(early.min_rental_days, 'day')})` : ''}
                    </Row>
                    <Row label="Daily rate">{money(early.daily_rate)}</Row>
                    <Row label="New rental fee">{money(early.new_rental_fee)}</Row>
                    <Row label="Unused rent back">
                      <strong>{money(early.reduction)}</strong>
                    </Row>
                  </dl>
                  <p>{early.refund_note} No extra charges. Delivery fee and deposit are unchanged.</p>
                </section>
              )}
              {atStore ? (
                <section className="er-extension-preview" aria-label="Return at the store">
                  <p><strong>Return at the store</strong></p>
                  <p>{storeLine || 'The store you collected it from'}{storeInfo?.phone ? ` · ${storeInfo.phone}` : o.provider.phone ? ` · ${o.provider.phone}` : ''}</p>
                  <p>Bring the equipment during store hours and show the return code from this page at the counter.</p>
                </section>
              ) : (
                <>
                  <label>
                    Pickup address
                    <textarea disabled={busy} required value={address} onChange={(e) => setAddress(e.target.value)} />
                  </label>
                  <label>
                    Preferred time window (optional)
                    <input disabled={busy} value={windowVal} onChange={(e) => setWindowVal(e.target.value)} />
                  </label>
                </>
              )}
              <label>
                {atStore ? 'Condition notes (optional)' : 'Condition or pickup notes (optional)'}
                <textarea disabled={busy} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
          )}

          {action.kind === 'cancel' && (
            <div className="er-dialog-section">
              {o.cancel_refund_note && <p>{o.cancel_refund_note}</p>}
              <label>
                Reason (optional)
                <textarea disabled={busy} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
          )}

          {action.kind === 'rate' && (
            <div className="er-dialog-section">
              <fieldset className="er-rate">
                <legend>How was the equipment and service?</legend>
                <div role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={rating === n}
                      aria-label={`${n} star${n > 1 ? 's' : ''}`}
                      disabled={busy}
                      className={n <= rating ? 'on' : ''}
                      onClick={() => setRating(n)}
                    >
                      <Star aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <p aria-live="polite">
                  {['Tap a star to rate', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'][rating]}
                </p>
              </fieldset>
              <label>
                Your review (optional)
                <textarea
                  disabled={busy}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Condition of the equipment, delivery, pickup…"
                />
              </label>
            </div>
          )}

          {action.kind === 'problem' && (
            <label>
              Describe the problem
              <textarea disabled={busy} required maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          )}

          {error && (
            <p role="alert" className="er-error">
              {error}
            </p>
          )}

          <div className="booking-state-actions">
            <button type="button" className="booking-button" disabled={busy} onClick={onClose}>
              {action.kind === 'cancel' ? 'Keep rental' : 'Back'}
            </button>
            <button
              type="button"
              className={`booking-button ${action.kind === 'cancel' ? 'danger' : 'primary'}`}
              disabled={busy || !canConfirm}
              onClick={() => void confirm()}
            >
              {busy
                ? 'Saving…'
                : action.kind === 'extend'
                ? extStage === 'ask'
                  ? 'Send request'
                  : extStage === 'waiting'
                  ? 'Withdraw request'
                  : (extCharge > 0 ? (extSplit.online === 0 ? 'Pay from wallet & extend' : `Pay ${money(extSplit.online ?? extCharge)} & extend`) : 'Confirm extension')
                : action.kind === 'return'
                ? 'Confirm return'
                : action.kind === 'cancel'
                ? 'Cancel rental'
                : action.kind === 'rate'
                ? 'Submit rating'
                : 'Send report'}
            </button>
          </div>
        </div>
      )}
    </BookingDialog>
  );
}

function RentalActions({
  order,
  onAction,
  onError,
  details = false,
}: {
  order: RentalOrder;
  onAction: (a: Action) => void;
  onError: (e: string) => void;
  details?: boolean;
}) {
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeIfOutside = (e: PointerEvent) => {
      const el = menuRef.current;
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) {
        el.open = false;
      }
    };
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuRef.current?.open) {
        menuRef.current.open = false;
      }
    };
    document.addEventListener('pointerdown', closeIfOutside, true);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside, true);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  const closeMenu = (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.closest('details')?.removeAttribute('open');
  };

  const xrStatus = order.extension_request?.status;
  const canExtend = Boolean((order.can_extend || xrStatus === 'PENDING' || order.can_pay_extension) && rentalGroup(order) === 'active');
  const extendLabel = order.can_pay_extension ? 'Pay for extension' : xrStatus === 'PENDING' ? 'Extension requested' : 'Extend rental';
  const onlyOneOverflowItem = !order.can_cancel && !order.invoice_number;

  return (
    <div className="er-actions">
      {['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(order.status).toUpperCase()) && (
        <Link className="booking-button primary" to={`/equipment-rental/item/${order.product_id}`}>
          Rent again
        </Link>
      )}
      {String(order.status).toUpperCase() === 'COMPLETED' &&
        (order.delivery_address.feedback?.rating ? (
          <span
            className="er-rated"
            aria-label={`You rated this rental ${order.delivery_address.feedback.rating} out of 5`}
          >
            <Star aria-hidden="true" />
            You rated {order.delivery_address.feedback.rating}/5
          </span>
        ) : (
          <button type="button" className="booking-button" onClick={() => onAction({ kind: 'rate', order })}>
            <Star aria-hidden="true" />
            Rate this rental
          </button>
        ))}
      {!details && (
        <Link className="booking-button" to={`/equipment-rental/orders/${encodeURIComponent(order.order_number)}`}>
          View details
        </Link>
      )}
      {canExtend && (
        <button
          type="button"
          className={`booking-button ${details ? 'primary' : ''}`}
          onClick={() => onAction({ kind: 'extend', order })}
        >
          {extendLabel}
        </button>
      )}
      {order.can_schedule_return && (
        <button
          type="button"
          className={`booking-button ${dueSoon(order) ? 'primary' : ''}`}
          onClick={() => onAction({ kind: 'return', order })}
        >
          Schedule return
        </button>
      )}
      {!details && <Call order={order} />}
      {onlyOneOverflowItem ? (
        <button
          type="button"
          className="booking-button"
          onClick={() => onAction({ kind: 'problem', order })}
        >
          Report a problem
        </button>
      ) : (
        <details ref={menuRef} className="po-menu">
          <summary aria-label={`More actions for ${order.order_number}`}>
            <MoreVertical aria-hidden="true" />
          </summary>
          <div>
            <Invoice order={order} onError={onError} />
            <button
              type="button"
              className="booking-button"
              onClick={(e) => {
                closeMenu(e);
                onAction({ kind: 'problem', order });
              }}
            >
              <AlertCircle aria-hidden="true" />
              <span>Report a problem</span>
            </button>
            {order.can_cancel && (
              <button
                type="button"
                className="booking-button danger"
                onClick={(e) => {
                  closeMenu(e);
                  onAction({ kind: 'cancel', order });
                }}
              >
                <X aria-hidden="true" />
                <span>Cancel rental</span>
              </button>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

type Filters = { category: string; from: string; to: string };
const noFilters: Filters = { category: 'all', from: '', to: '' };
const groupTitles = {
  active: 'Active rentals',
  upcoming: 'Upcoming deliveries',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Patient Equipment Rentals list view with grouped statuses, filters, and bottom pagination. */
export function EquipmentRentalsList() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('rentalsPage')) || 1);
  const pageSize = params.get('rentalsPageSize') === '20' ? (20 as const) : (10 as const);

  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [filters, setFilters] = useState(noFilters);
  const [draft, setDraft] = useState(noFilters);
  const [filterOpen, setFilterOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    active: true,
    upcoming: true,
    completed: true,
    cancelled: true,
  });
  const [action, setAction] = useState<Action | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({
    all: 0,
    active: 0,
    upcoming: 0,
    completed: 0,
    cancelled: 0,
  });
  const [reloadNonce, setReloadNonce] = useState(0);

  const fetchOrdersPage = useCallback(async () => {
    const groups = ['all', 'active', 'upcoming', 'completed', 'cancelled'];
    const shared = {
      q: query || undefined,
      category: filters.category === 'all' ? undefined : filters.category,
      date_from: filters.from || undefined,
      date_to: filters.to || undefined,
    };
    const [current, ...totals] = await Promise.all([
      rentalOrdersApi.page({ page, page_size: pageSize, ...shared, group: tab }),
      ...groups.map((group) =>
        rentalOrdersApi.page({ page: 1, page_size: 10, ...shared, group })
      ),
    ]);
    const d = await enrich(current.items);
    return {
      d,
      nextTotal: current.total,
      nextCounts: Object.fromEntries(groups.map((group, index) => [group, totals[index].total])),
    };
  }, [page, pageSize, query, tab, filters]);

  useEffect(() => {
    let live = true;
    fetchOrdersPage()
      .then(({ d, nextTotal, nextCounts }) => {
        if (!live) return;
        setData(d);
        setTotal(nextTotal);
        setCounts(nextCounts);
        setError('');
        setLoading(false);
      })
      .catch((e) => {
        if (!live) return;
        setError(errorText(e));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [fetchOrdersPage, reloadNonce]);

  const reload = async () => {
    setLoading(true);
    setError('');
    setReloadNonce((n) => n + 1);
  };

  const setPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value === 1) next.delete('rentalsPage');
      else next.set('rentalsPage', String(value));
      return next;
    });

  const setPageSize = (value: 10 | 20) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('rentalsPageSize', String(value));
      next.delete('rentalsPage');
      return next;
    });

  const clear = () => {
    setQuery('');
    setFilters(noFilters);
    setDraft(noFilters);
    setTab('all');
    if (page !== 1) setPage(1);
    setExpanded({ active: true, upcoming: true, completed: true, cancelled: true });
  };

  const filtered = data?.orders || [];

  return (
    <div className="po-page er-page er-list-page">
      <div className="er-list-breadcrumb">
        <RentalPageHeader
          breadcrumbs={[
            { label: 'Home', to: '/dashboard' },
            { label: 'Medical Equipment', to: '/equipment-rental' },
            { label: 'My Rentals' },
          ]}
        />
      </div>

      <header className="er-page-heading er-list-hero">
        <div className="er-hero-copy">
          <p className="er-eyebrow-pill">
            <Package aria-hidden="true" />
            <span>Home Medical Equipment</span>
          </p>
          <h1>Equipment rentals</h1>
          <p>Rent reliable medical equipment for home use from verified providers in your area.</p>
          <div className="er-heading-actions">
            <Link className="booking-button" to="/equipment-rental/active">
              <Clock aria-hidden="true" />
              Active Leases
            </Link>
            <Link className="booking-button" to="/equipment-rental/returns">
              <RotateCcw aria-hidden="true" />
              Returns
            </Link>
            <Link className="booking-button primary" to="/equipment-rental">
              <Plus aria-hidden="true" />
              Rent equipment
            </Link>
          </div>
        </div>
        <div className="er-hero-media" aria-hidden="true">
          <img src="/images/healthcare/services/equipment.webp" alt="" />
        </div>
      </header>

      <section className="er-controls-panel" aria-label="Filter and search equipment rentals">
        <div className="er-tabs-wrap">
          <nav className="er-tabs" aria-label="Rental categories">
            {(['all', 'active', 'upcoming', 'completed', 'cancelled'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => {
                  setTab(t);
                  if (page !== 1) setPage(1);
                  if (t !== 'all') setExpanded((s) => ({ ...s, [t]: true }));
                }}
              >
                {t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}
                {data && !loading && !error ? ` (${counts[t]})` : ''}
              </button>
            ))}
          </nav>
        </div>

        <div className="er-toolbar">
          <label className="po-search">
            <Search className="er-search-icon" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search equipment rentals"
              placeholder="Search equipment, provider, order ID…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (page !== 1) setPage(1);
                setExpanded({ active: true, upcoming: true, completed: true, cancelled: true });
              }}
            />
          </label>
          <label className={`er-category${filters.category !== 'all' ? ' is-filtered' : ''}`}>
            <span className="sr-only">Category</span>
            <ThemedSelect
              aria-label="Category"
              value={filters.category}
              onChange={(e) => {
                setFilters((s) => ({ ...s, category: e.target.value }));
                if (page !== 1) setPage(1);
                setExpanded({ active: true, upcoming: true, completed: true, cancelled: true });
              }}
            >
              <option value="all">Category</option>
              {Object.entries(categoryLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </ThemedSelect>
          </label>
          <button
            type="button"
            className={`booking-button er-dates${filters.from || filters.to ? ' is-filtered' : ''}`}
            onClick={() => {
              setDraft(filters);
              setFilterOpen(true);
            }}
          >
            <CalendarDays aria-hidden="true" />
            {filters.from || filters.to ? `${filters.from || 'From'} – ${filters.to || 'To'}` : 'Select date range'}
          </button>
          <button
            type="button"
            className={`booking-button er-mobile-filter${
              filters.category !== 'all' || filters.from || filters.to ? ' is-filtered' : ''
            }`}
            aria-label="Filter rentals"
            onClick={() => {
              setDraft(filters);
              setFilterOpen(true);
            }}
          >
            <Filter aria-hidden="true" />
          </button>
        </div>
      </section>

      {actionError && (
        <p role="alert" className="er-error">
          {actionError}
        </p>
      )}

      {loading ? (
        <StateLoading layout="rows" />
      ) : error ? (
        <StateError
          art="pharmacy-error"
          title="Something went wrong"
          description="We’re unable to load your equipment rentals. Please try again."
          retry={() => void reload()}
        />
      ) : !data?.orders.length && counts.all === 0 ? (
        <StateEmpty
          art="equipment"
          title="No equipment rentals yet"
          description="You haven’t rented any medical equipment. Explore our equipment options to find what you need."
        >
          <div className="booking-state-actions">
            <Link className="booking-button primary" to="/equipment-rental">
              Rent equipment
            </Link>
            <Link className="booking-button" to="/healthcare-services">
              Explore services
            </Link>
          </div>
        </StateEmpty>
      ) : !filtered.length ? (
        <StateFilteredEmpty
          title="No rentals found"
          description="Try changing your filters or search terms."
          clear={clear}
        />
      ) : (
        <>
          <div className="er-groups">
            {(Object.keys(groupTitles) as (keyof typeof groupTitles)[])
              .filter((g) => tab === 'all' || tab === g)
              .map((g) => {
                const rows = filtered.filter((o) => rentalGroup(o) === g);
                if (tab === 'all' && rows.length === 0) return null;
                return (
                  <section key={g} className={`er-group er-group-${g}`}>
                    <BookingGroupHeading
                      label={groupTitles[g]}
                      count={rows.length}
                      expanded={Boolean(expanded[g])}
                      onClick={() => setExpanded((s) => ({ ...s, [g]: !s[g] }))}
                    />
                    {expanded[g] && (
                      <div className="er-list" data-motion-list>
                        {rows.map((o) => {
                          const providerInfo = data?.providers[o.provider_id];
                          const depositLabel =
                            o.deposit.status === 'HELD'
                              ? 'held'
                              : o.deposit.status === 'REFUNDED'
                              ? 'refunded'
                              : o.deposit.status === 'UNDER_REVIEW'
                              ? 'under review'
                              : o.deposit.status === 'PARTIALLY_REFUNDED'
                              ? 'partly refunded'
                              : o.deposit.status === 'RETAINED'
                              ? 'kept for damage'
                              : 'not collected';
                          return (
                          <article className="er-card" key={o.id} aria-label={`Rental ${o.order_number}`}>
                            <div className="er-card-head">
                              <div className="er-card-head-meta">
                                <span className="er-order-id">Order {o.order_number}</span>
                                <span className="er-rent">Rent</span>
                                <span className="er-qty-tag">Qty: {o.quantity}</span>
                              </div>
                              <div className="er-card-head-status">
                                <Status order={o} />
                                <PaymentChip order={o} />
                                {o.bill.amount_due > 0 && paidAmount(o) > 0 && (
                                  <span className="er-due">{money(o.bill.amount_due)} due</span>
                                )}
                              </div>
                            </div>

                            <div className="er-card-body">
                              <ProviderImage
                                type="equipment"
                                size="large"
                                name={o.product.name}
                                category={o.category}
                                url={o.product.primary_image_url}
                              />
                              <div className="er-card-info">
                                <div className="er-card-title">
                                  <h2>{o.product.name}</h2>
                                </div>
                                {o.product.brand && <p className="er-brand">{o.product.brand}</p>}
                                <div className="er-card-provider">
                                  <ProviderImage
                                    type="equipment"
                                    name={o.provider.name}
                                    url={providerInfo?.profile.logo}
                                    size="small"
                                  />
                                  <div>
                                    <div className="er-card-provider-row">
                                      <h3>{o.provider.name}</h3>
                                      {providerInfo && <Rating data={providerInfo} />}
                                    </div>
                                    {o.provider.address && <p title={o.provider.address}>{o.provider.address}</p>}
                                  </div>
                                </div>
                              </div>

                              <div className="er-card-prices">
                                <div className="er-price-top">
                                  <strong>
                                    {money(o.daily_rental_price)}
                                    <span> / day</span>
                                  </strong>
                                  <span className="er-deposit-note">
                                    Deposit {money(o.deposit.amount)} · {depositLabel}
                                  </span>
                                </div>
                                <div className="er-card-period">
                                  <strong className="er-period-dates">
                                    <CalendarDays aria-hidden="true" />
                                    <span>
                                      {rentalDate(o.start_date)} – {rentalDate(o.end_date)}
                                    </span>
                                  </strong>
                                  <Progress order={o} />
                                </div>
                              </div>
                            </div>

                            <Handover order={o} compact />
                            <RentalActions order={o} onAction={setAction} onError={setActionError} />

                            {dueSoon(o) && !o.delivery_address.return_schedule && (
                              <p className="er-return-warning">
                                <AlertCircle aria-hidden="true" />
                                <span>
                                  <strong>Return due soon</strong> This rental ends on {rentalDate(o.end_date)}.{' '}
                                  {o.return_unavailable_reason
                                    ? sanitizeBannerDates(o.return_unavailable_reason)
                                    : 'Please schedule the return when it becomes available.'}
                                </span>
                              </p>
                            )}
                          </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
          </div>

          {total > 0 && (
            <div className="er-pagination-wrap">
              <VizitoPagination
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                label="equipment rentals"
              />
            </div>
          )}
        </>
      )}

      {filterOpen && (
        <BookingDialog
          label="Filter equipment rentals"
          className="lab-action-dialog po-page er-dialog"
          onClose={() => setFilterOpen(false)}
        >
          <header className="er-dialog-title">
            <h2>Filter equipment rentals</h2>
            <button type="button" aria-label="Close filters" onClick={() => setFilterOpen(false)}>
              <X />
            </button>
          </header>
          <label>
            Category
            <ThemedSelect
              aria-label="Category"
              value={draft.category}
              onChange={(e) => setDraft((s) => ({ ...s, category: e.target.value }))}
            >
              <option value="all">All categories</option>
              {Object.entries(categoryLabels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </ThemedSelect>
          </label>
          <label>
            From date
            <input
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((s) => ({ ...s, from: e.target.value }))}
            />
          </label>
          <label>
            To date
            <input
              type="date"
              min={draft.from}
              value={draft.to}
              onChange={(e) => setDraft((s) => ({ ...s, to: e.target.value }))}
            />
          </label>
          {draft.from && draft.to && draft.from > draft.to && (
            <p role="alert" className="er-error">
              Choose an end date on or after the start date.
            </p>
          )}
          <div className="booking-state-actions">
            <button
              type="button"
              className="booking-button"
              onClick={() => {
                setDraft(noFilters);
                setFilters(noFilters);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="booking-button primary"
              disabled={Boolean(draft.from && draft.to && draft.from > draft.to)}
              onClick={() => {
                setFilters(draft);
                if (page !== 1) setPage(1);
                setExpanded({ active: true, upcoming: true, completed: true, cancelled: true });
                setFilterOpen(false);
              }}
            >
              Apply
            </button>
          </div>
        </BookingDialog>
      )}

      {action && <ActionDialog action={action} onClose={() => setAction(null)} onSaved={reload} />}
    </div>
  );
}

const compactTimelineStamp = (s: string) =>
  new Date(s).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/** R4: refund breakdown in plain words. Deposit back = deposit − deductions; early return gives back the unused days. */
function RefundSummary({ order: o }: { order: RentalOrder }) {
  const er = o.delivery_address.early_return;
  const deducted = o.deposit.deductions.reduce((s, d) => s + Number(d.amount || 0), 0);
  const settled = ['REFUNDED', 'PARTIALLY_REFUNDED', 'RETAINED'].includes(o.deposit.status);
  const back = o.deposit.refund_amount != null ? Number(o.deposit.refund_amount) : Math.max(0, o.deposit.amount - deducted);
  const status =
    o.deposit.status === 'NOT_COLLECTED'
      ? 'No deposit collected'
      : o.deposit.status === 'HELD'
      ? 'Held until the equipment is returned and checked'
      : o.deposit.status === 'UNDER_REVIEW'
      ? 'The store is checking the returned equipment'
      : o.deposit.status === 'RETAINED'
      ? 'Kept in full for damage'
      : `Refunded to your Vizito wallet${o.deposit.refunded_at ? ` on ${rentalStamp(o.deposit.refunded_at)}` : ''}`;
  return (
    <dl>
      <Row label="Rent paid">{money(er ? Number(er.new_rental_fee) + Number(er.reduction) : o.bill.rental_fee)}</Row>
      {er ? (
        <Row label="Days used">
          {er.used_days} of {er.original_days} (billed {er.billed_days}{er.minimum_applied ? ', minimum period' : ''}) · {money(er.reduction)} rent back to your wallet
        </Row>
      ) : (
        <Row label="Rental days">{o.duration_days}</Row>
      )}
      <Row label="Deposit paid">{money(o.deposit.amount)}</Row>
      <Row label="Deductions">
        {o.deposit.deductions.length === 0
          ? settled ? 'None' : 'None so far'
          : o.deposit.deductions.map((d, i) => (
              <span key={`${d.reason}-${i}`} style={{ display: 'block' }}>− {money(d.amount)} · {d.reason}</span>
            ))}
      </Row>
      {/* R17: the damage photos the provider took at return inspection */}
      {!!o.delivery_address.maintenance?.photos?.length && (
        <Row label="Damage photos">
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {o.delivery_address.maintenance.photos.map((u, i) => (
              <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={`Damage photo ${i + 1}`}>
                <img src={u} alt={`Damage photo ${i + 1}`} style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2e8f0' }} />
              </a>
            ))}
          </span>
        </Row>
      )}
      {/* R19: the Vizito fee is for the booking itself, so it is kept once the rental has run. */}
      {(Number(o.bill.platform_fee || 0) > 0 || o.bill.fee_waived) && (
        <Row label="Vizito fee">{o.bill.fee_waived ? 'Waived (free rebook)' : `${money(o.bill.platform_fee || 0)} · kept, not refunded`}</Row>
      )}
      <div className="er-fact er-bill-highlight">
        <dt>{settled ? 'Deposit refunded' : 'Deposit to come back'}</dt>
        <dd>{money(back)}</dd>
      </div>
      <div className="er-fact er-bill-highlight">
        <dt>{settled ? 'Total back to your wallet' : 'Total to come back'}</dt>
        <dd>{money(back + Number(er?.reduction || 0))}</dd>
      </div>
      <Row label="Status">{status}{settled && back > 0 ? <> · <ViewWalletLink /></> : null}</Row>
    </dl>
  );
}

/** Adaptive rental lifecycle timeline: horizontal on desktop, highlighted vertical stepper on mobile. */
function RentalResponsiveTimeline({ order }: { order: RentalOrder }) {
  const entries = rentalTimeline(order);
  return (
    <ol
      className="er-rt"
      style={{ ['--er-steps' as string]: Math.max(2, entries.length) } as React.CSSProperties}
      aria-label="Status timeline"
    >
      {entries.map((step, i) => {
        const prevDone = i > 0 && entries[i - 1].state === 'completed';
        const nextActive =
          i < entries.length - 1 && (entries[i + 1].state === 'completed' || entries[i + 1].state === 'current');
        const leftDone = i > 0 && (step.state === 'completed' || (step.state === 'current' && prevDone));
        const rightDone = i < entries.length - 1 && step.state === 'completed' && nextActive;

        return (
          <li
            key={step.code}
            className={`er-rt-item step-${step.state}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            {i > 0 && <span className={`er-rt-line is-left ${leftDone ? 'is-done' : ''}`} aria-hidden="true" />}
            {i < entries.length - 1 && (
              <span className={`er-rt-line is-right ${rightDone ? 'is-done' : ''}`} aria-hidden="true" />
            )}
            <span className="er-rt-dot" aria-hidden="true">
              {step.state === 'completed' ? (
                <Check aria-hidden="true" />
              ) : step.state === 'current' ? (
                <Package aria-hidden="true" />
              ) : (
                <i />
              )}
            </span>
            <div className="er-rt-copy">
              <strong className="er-rt-label">{step.label}</strong>
              <p className="er-rt-time">
                {step.occurred_at ? (
                  <>
                    <span className="er-rt-time-short">{compactTimelineStamp(step.occurred_at)}</span>
                    <span className="er-rt-time-full">{rentalStamp(step.occurred_at)}</span>
                  </>
                ) : step.scheduled_for ? (
                  <>
                    <span className="er-rt-time-short">{compactTimelineStamp(step.scheduled_for)}</span>
                    <span className="er-rt-time-full">Scheduled · {rentalStamp(step.scheduled_for)}</span>
                  </>
                ) : (
                  'Pending'
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Single Equipment Rental Order detail view with bill, deposit ledger, handover OTPs, and lifecycle dialogs. */
export function EquipmentRentalDetails() {
  const { id } = useParams();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [actionError, setActionError] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [copied, setCopied] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const fetchDetail = useCallback(async () => {
    if (!id) throw new Error('Order number is missing.');
    return enrich([await rentalOrdersApi.detail(id)]);
  }, [id]);

  useEffect(() => {
    let live = true;
    fetchDetail()
      .then((res) => {
        if (!live) return;
        setData(res);
        setError('');
        setNotFound(false);
        setLoading(false);
      })
      .catch((e) => {
        if (!live) return;
        if ((e as { response?: { status: number } }).response?.status === 404) setNotFound(true);
        else setError(errorText(e));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [fetchDetail, reloadNonce]);

  const reload = async () => {
    setLoading(true);
    setError('');
    setNotFound(false);
    setReloadNonce((n) => n + 1);
  };

  const o = data?.orders[0];
  const provider = o && data?.providers[o.provider_id];

  const extendReasonText =
    o && !o.can_extend ? sanitizeBannerDates(o.extend_unavailable_reason) : '';
  const uniqueEligibilityReasons = o
    ? Array.from(
        new Set(
          [
            !o.can_cancel ? o.cancel_unavailable_reason : '',
            !o.can_schedule_return ? o.return_unavailable_reason : '',
          ]
            .map((r) => sanitizeBannerDates(r))
            .filter(Boolean)
        )
      )
    : [];
  const showExtendInlineReason = Boolean(
    extendReasonText && !uniqueEligibilityReasons.includes(extendReasonText)
  );

  return (
    <div className="po-page er-page er-detail">
      <div className="er-mobile-back">
        <Link className="er-back-btn" to="/equipment-rental/orders" aria-label="Back to equipment rentals">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <div className="min-w-0">
          <strong>Rental Order Details</strong>
          {o && <small>{o.order_number}</small>}
        </div>
      </div>

      <nav className="er-breadcrumb er-desktop-crumb" aria-label="Breadcrumb">
        <Link to="/equipment-rental">
          <Home aria-hidden="true" />
          Medical Equipment
        </Link>
        <span>›</span>
        <Link to="/equipment-rental/orders">Equipment rentals</Link>
        {o && (
          <>
            <span>›</span>
            <span>Order {o.order_number}</span>
          </>
        )}
      </nav>

      {loading ? (
        <StateLoading layout="detail" />
      ) : notFound ? (
        <section className="booking-state">
          <StateArt kind="not-found" />
          <h1>Rental not found</h1>
          <p>This equipment rental could not be found or may have been removed.</p>
          <div className="booking-state-actions">
            <Link className="booking-button" to="/equipment-rental/orders">
              Back to Equipment Rentals
            </Link>
          </div>
        </section>
      ) : error ? (
        <StateError
          art="pharmacy-error"
          title="Unable to load rental details"
          description="Please try again. If the problem persists, contact our support team."
          retry={() => void reload()}
          back="/equipment-rental/orders"
          backLabel="Back to Equipment Rentals"
        />
      ) : (
        o &&
        provider && (
          <>
            <section className="po-panel er-summary" aria-label="Rental summary">
              <div className="er-summary-thumb">
                <ProviderImage
                  type="equipment"
                  size="large"
                  name={o.product.name}
                  category={o.category}
                  url={o.product.primary_image_url}
                />
              </div>
              <div className="er-summary-info">
                <h1>{o.product.name}</h1>
                <p>
                  <span className="er-rent">Rent</span>
                  {[o.product.brand, o.product.model_number].filter(Boolean).join(' ')}
                </p>
                <p>Qty: {o.quantity}</p>
              </div>
              <div className="er-summary-actions">
                <RentalActions order={o} details onAction={setAction} onError={setActionError} />
              </div>
              <div className="er-summary-status">
                <Status order={o} />
                <Progress order={o} />
              </div>
            </section>

            <Handover order={o} />
            {(o.delivery_address as any)?.feedback?.provider_response?.response_text && (
              <section className="po-panel er-review-reply" aria-label="Reply to your review">
                <p className="er-review-reply-head">
                  <Star aria-hidden="true" /> You rated {(o.delivery_address as any).feedback.rating}/5 · {o.provider.name} replied
                </p>
                <p className="er-review-reply-text">“{(o.delivery_address as any).feedback.provider_response.response_text}”</p>
              </section>
            )}
            {actionError && (
              <p role="alert" className="er-error">
                {actionError}
              </p>
            )}

            <div className="er-timeline-wide">
              <Panel title="Rental status" icon={<Package aria-hidden="true" />} className="er-timeline">
                <RentalResponsiveTimeline order={o} />
              </Panel>
            </div>

            <div className="er-detail-grid">
              <div className="er-left">
                <Panel title="Provider details" icon={<Package aria-hidden="true" />} className="er-provider-panel">
                  <div className="er-provider">
                    <ProviderImage
                      type="equipment"
                      size="medium"
                      name={o.provider.name}
                      url={provider.profile.logo}
                    />
                    <div>
                      <h3>{o.provider.name}</h3>
                      <Rating data={provider} />
                      {o.provider.address && (
                        <p>
                          <MapPin aria-hidden="true" />
                          {o.provider.address}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="er-provider-actions">
                    <Call order={o} />
                    {provider.pin && (
                      <a
                        className="booking-button"
                        href={`https://www.google.com/maps/dir/?api=1&destination=${provider.pin.lat},${provider.pin.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <MapPin aria-hidden="true" />
                        Get directions
                      </a>
                    )}
                  </div>
                </Panel>

                <Panel title="Equipment details" icon={<Package aria-hidden="true" />}>
                  <div className="er-item">
                    <ProviderImage
                      type="equipment"
                      name={o.product.name}
                      category={o.category}
                      url={o.product.primary_image_url}
                    />
                    <div>
                      <h3>{o.product.name}</h3>
                      {o.product.brand && <p>{o.product.brand}</p>}
                      <p>Qty: {o.quantity}</p>
                    </div>
                  </div>
                  <dl>
                    <Row label="Rent">{money(o.daily_rental_price)} / day</Row>
                    <Row label="Deposit (per item)">{money(o.bill.deposit_amount / o.quantity)}</Row>
                    {o.delivery_address.condition_at_delivery && (
                      <Row label="Condition at delivery">{o.delivery_address.condition_at_delivery}</Row>
                    )}
                  </dl>
                </Panel>

                <Panel title="Usage & safety instructions" icon={<ShieldCheck aria-hidden="true" />}>
                  <ul className="er-safety er-safety-checks">
                    {(o.product.instructions ? [o.product.instructions] : safetyText[o.category]).map(
                      (text, idx) => (
                        <li key={`${idx}-${text}`}>
                          <CheckCircle2 aria-hidden="true" />
                          <span>{text}</span>
                        </li>
                      )
                    )}
                  </ul>
                  {o.category === 'OTHER' && !o.product.instructions && (
                    <p className="er-muted">
                      No product instructions have been provided. Contact the provider for guidance.
                    </p>
                  )}
                  <button
                    type="button"
                    className="booking-button er-full-btn"
                    onClick={() => setAction({ kind: 'problem', order: o })}
                  >
                    <AlertCircle aria-hidden="true" />
                    Report a problem
                  </button>
                </Panel>
              </div>

              <div className="er-center">
                <Panel title="Rental period" icon={<CalendarDays aria-hidden="true" />}>
                  <div className="er-period-box">
                    <strong>{rentalDate(o.start_date)}</strong>
                    <ArrowRight aria-hidden="true" />
                    <strong>{rentalDate(o.end_date)}</strong>
                  </div>
                  <div className="er-period-stats">
                    <div>
                      <span>
                        <Clock aria-hidden="true" /> Total period
                      </span>
                      <strong>{pluralize(o.duration_days, 'day')}</strong>
                    </div>
                    <div>
                      <span>
                        <CreditCard aria-hidden="true" /> Rental rate
                      </span>
                      <strong>{money(o.daily_rental_price)} / day</strong>
                    </div>
                    <div>
                      <span>
                        <CalendarDays aria-hidden="true" /> Current day
                      </span>
                      <strong>
                        {isDeliveredRental(o)
                          ? rentalStatus(o) === 'Return scheduled' || o.status === 'COMPLETED'
                            ? `${pluralize(rentalProgress(o).total, 'day')} period`
                            : `Day ${rentalProgress(o).day} of ${rentalProgress(o).total}`
                          : `Starts ${rentalDate(o.start_date)}`}
                      </strong>
                    </div>
                  </div>
                  {showExtendInlineReason && <p className="er-unavailable">{extendReasonText}</p>}
                  {o.extensions.length > 0 && (
                    <section className="er-extensions" aria-label="Rental extensions">
                      <h3>Extensions</h3>
                      {o.extensions.map((x, i) => (
                        <div key={`${x.from_end}-${x.to_end}-${i}`}>
                          <p>
                            {rentalDate(x.from_end)} → {rentalDate(x.to_end)} ·{' '}
                            {pluralize(x.extra_days, 'day')}
                          </p>
                          <p>
                            {money(x.amount)} ·{' '}
                            {x.payment_status === 'DUE'
                              ? 'Due'
                              : x.payment_status === 'PAID'
                              ? 'Paid'
                              : 'Included in rental total'}
                          </p>
                        </div>
                      ))}
                    </section>
                  )}
                </Panel>

                <Panel title="Bill summary" icon={<ClipboardList aria-hidden="true" />} className="er-bill">
                  <dl>
                    <Row
                      label={`Rent (${pluralize(o.duration_days, 'day')} × ${money(o.daily_rental_price)} × ${o.quantity})`}
                    >
                      {money(o.bill.rental_fee)}
                    </Row>
                    <Row label={deliveryFeeLabel(o.delivery_address.fulfilment)}>{money(o.bill.delivery_fee)}</Row>
                    {(Number(o.bill.platform_fee || 0) > 0 || o.bill.fee_waived) && (
                      <Row label={o.bill.fee_waived ? 'Vizito fee (free rebook)' : 'Vizito platform fee'}>{money(o.bill.platform_fee || 0)}</Row>
                    )}
                    <Row label="Discount">{money(o.bill.discount_amount)}</Row>
                    <div className="er-fact er-bill-highlight">
                      <dt>Rental total</dt>
                      <dd>{money(o.bill.total_amount)}</dd>
                    </div>
                    {o.payments.length > 0 && (
                      <Row label="Total paid">
                        <b>{money(paidAmount(o))}</b>
                      </Row>
                    )}
                    {o.bill.amount_due > 0 && (
                      <Row label="Amount due">
                        <b>{money(o.bill.amount_due)}</b>
                      </Row>
                    )}
                    <Row label="Deposit (separate)">{money(o.bill.deposit_amount)}</Row>
                  </dl>
                  <div className="er-info-callout">
                    <Info aria-hidden="true" />
                    <p>
                      {o.bill.deposit_paid_online
                        ? 'The refundable deposit was paid with this order and is not part of the rental total. It goes back to your Vizito wallet after the return inspection.'
                        : 'The refundable deposit is collected separately and is not added to the rental total or Total paid.'}
                    </p>
                  </div>
                </Panel>
              </div>

              <aside className="er-right">
                <Panel title="Payment details" icon={<CreditCard aria-hidden="true" />}>
                  <PaymentChip order={o} />
                  {o.payments.length ? (
                    o.payments.map((p, i) => (
                      <dl key={`${p.for}-${p.paid_at || 'pending'}-${i}`}>
                        <Row label="For">{p.for}</Row>
                        <Row label="Amount">{money(p.amount)}</Row>
                        <Row label="Method">{paymentMethodLabel(p.method)}</Row>
                        <Row label="Paid on">{p.paid_at ? rentalStamp(p.paid_at) : null}</Row>
                        <Row label="Transaction ID">
                          {p.transaction_number && !/^VZT-SIM-/i.test(p.transaction_number)
                            ? p.transaction_number
                            : null}
                        </Row>
                        {p.status !== 'PAID' && (
                          <Row label="Status">{p.status.replaceAll('_', ' ').toLowerCase()}</Row>
                        )}
                        {p.refund && (
                          <Row label="Refund">
                            {p.refund.status === 'REFUNDED_TO_WALLET'
                              ? <>{money(p.refund.amount)} refunded to your Vizito wallet · <ViewWalletLink /></>
                              : p.refund.status === 'REFUND_STARTED'
                              ? `${money(p.refund.amount)} started on ${rentalStamp(p.refund.started_at)}; reaches your account in 5–7 working days`
                              : `${money(p.refund.amount)} is being processed; we retry automatically, then it takes 5–7 working days`}
                          </Row>
                        )}
                      </dl>
                    ))
                  ) : (
                    <p className="er-muted">Pay on delivery. No payment has been recorded.</p>
                  )}
                  <Invoice order={o} onError={setActionError} />
                </Panel>

                <Panel title="Deposit details" icon={<ShieldCheck aria-hidden="true" />}>
                  <div className="er-deposit">
                    <strong>{money(o.deposit.amount)}</strong>
                    <span className="er-pill">
                      {
                        {
                          NOT_COLLECTED: 'Not collected',
                          HELD: 'Held',
                          REFUNDED: 'Refunded',
                          UNDER_REVIEW: 'Under review',
                          PARTIALLY_REFUNDED: 'Partly refunded',
                          RETAINED: 'Kept for damage',
                        }[o.deposit.status]
                      }
                    </span>
                  </div>
                  {/* R4 (9 Dec 2026): what was paid, what was used, what is kept and why, what comes back and where it is. */}
                  <RefundSummary order={o} />
                  {o.deposit.review_note && <p>{o.deposit.review_note}</p>}
                </Panel>

                <Panel title="Booking information" icon={<ClipboardList aria-hidden="true" />}>
                  <dl>
                    <Row label="Order ID">
                      <span>{o.order_number}</span>
                      <button
                        type="button"
                        className="er-copy"
                        aria-label="Copy order ID"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(o.order_number);
                            setCopied(true);
                          } catch {
                            setActionError(
                              'Could not copy the order ID. Select and copy it instead.'
                            );
                          }
                        }}
                      >
                        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </Row>
                    <Row label="Ordered on">{rentalStamp(o.created_at)}</Row>
                  </dl>
                </Panel>
              </aside>
            </div>

            {uniqueEligibilityReasons.length > 0 && (
              <section
                className="po-panel er-eligibility"
                aria-label="Rental actions and eligibility"
              >
                <Info className="er-elig-icon" aria-hidden="true" />
                <div>
                  {uniqueEligibilityReasons.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                </div>
              </section>
            )}
          </>
        )
      )}

      {action && <ActionDialog action={action} onClose={() => setAction(null)} onSaved={reload} />}
    </div>
  );
}
