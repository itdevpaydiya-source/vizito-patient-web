import { paymentMethodLabel } from '../../../utils/paymentLabels';
import { dedupeAddressParts } from '../../../utils/address';
import { invoicePages, renderDocHtml, type InvoiceDoc, type InvoiceTotalLine } from '../../../utils/glassDocs';
import type { HcOrder } from '../../../services/homecareHelper';

// Print-ready Home Care receipt / booking slip on the shared glass A4 PDF system.
// Only real HcOrder fields are shown; anything missing is left out.

const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const stamp = (v: string) => new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const day = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const t12 = (v?: string | null) => {
  if (!v) return '';
  const [h, m] = v.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const cleanRef = (v?: string | null) => (v && !/^VZT-SIM-/i.test(v) ? v : null);

export function careReceiptToDoc(o: HcOrder): InvoiceDoc {
  const refunded = o.payment_status === 'REFUNDED' || o.refund?.status === 'REFUNDED';
  const paid = o.payment_status === 'PAID' || refunded;
  const docType = refunded ? 'Refund Receipt' : paid ? 'Payment Receipt' : 'Booking Slip';
  const statusLabel = refunded ? 'Refunded' : paid ? 'Paid' : 'Pending';
  const tone: 'paid' | 'warn' | 'refund' = refunded ? 'refund' : paid ? 'paid' : 'warn';

  const first = o.payments[0];
  const receiptNo = first?.receipt_number || o.order_number;
  const issued = first?.paid_at || o.created_at;
  const unit = o.kind === 'SHIFT' ? 'shift' : 'visit';
  const rate = Number(o.unit_price || (o.sessions ? o.total_amount / o.sessions : o.total_amount));
  const subtotal = Number(o.total_amount);
  const paidAmount = o.payments.filter(p => p.status === 'PAID' || p.status === 'REFUNDED').reduce((n, p) => n + Number(p.amount || 0), 0);
  const refund = o.refund?.amount ? Number(o.refund.amount) : 0;
  const duration = o.kind === 'SHIFT' ? (o.shift_hours ? `${o.shift_hours}-hour shift` : '') : (o.duration_minutes ? `${o.duration_minutes} min visit` : '');
  const address = dedupeAddressParts(o.address, o.landmark, o.pincode);

  const visits = o.visits.map(v => `${day(v.date)}${v.start_time ? ` · ${t12(v.start_time)}${v.end_time ? `–${t12(v.end_time)}` : ''}` : ''}`);

  const records = (o.payments || []).map(p => ({
    method: p.method ? paymentMethodLabel(p.method) : null,
    amount: p.amount != null ? Number(p.amount) : null,
    paidAt: p.paid_at ? stamp(p.paid_at) : null,
    receiptNumber: p.receipt_number || null,
    transactionId: cleanRef(p.transaction_number),
    reference: cleanRef(p.payment_reference),
    status: p.status === 'REFUNDED' || refunded ? 'Refunded' : 'Paid',
  }));
  const singlePay = records.length === 1 ? records[0] : null;

  const totals: InvoiceTotalLine[] = [
    { label: `Subtotal (${o.sessions} ${unit}${o.sessions === 1 ? '' : 's'} × ${inr(rate)})`, amount: subtotal },
  ];
  if (o.cancellation_fee) {
    totals.push({ label: 'Late cancellation fee kept', amount: Number(o.cancellation_fee) });
  }
  if (refund) {
    totals.push({
      label: `Refunded${o.refund?.at ? ` on ${stamp(o.refund.at)}` : ''}`,
      text: `- ${inr(refund)}`,
      tone: 'negative',
    });
  }

  const bigLabel = refunded ? 'Net Paid' : paid ? 'Amount Paid' : 'Amount Due';
  const bigValue = refunded ? Math.max(0, (paidAmount || subtotal) - refund) : paid ? (paidAmount || subtotal) : subtotal;

  return {
    docType,
    docIcon: paid ? 'card' : 'calendar',
    refLabel: first?.receipt_number ? `Receipt No: ${first.receipt_number}` : `Booking ID: ${o.order_number}`,
    heroTitle: refunded ? 'Payment Refunded' : paid ? 'Payment Receipt' : 'Booking Slip',
    heroSubtitle: [
      `No. ${receiptNo}`,
      issued ? stamp(issued) : null,
    ].filter(Boolean).join(' · '),
    heroTone: tone,
    statusBadge: statusLabel,
    totalAmount: bigValue,
    totalLabel: bigLabel,
    issuer: {
      title: 'Service Provider',
      icon: 'home',
      name: o.agency_name || 'Home care agency',
      subtitle: o.branch_name && o.branch_name !== o.agency_name ? o.branch_name : null,
      phone: o.agency_phone || o.branch_phone,
      facts: [
        ['Category', o.category_label],
        ['Service Type', o.kind === 'SHIFT' ? 'Shift care' : 'Home visit'],
      ],
    },
    billTo: {
      title: 'Billed To',
      name: o.patient_name || null,
      address: address || null,
      addressLabel: 'Service address',
      facts: [
        ['Booking ID', o.order_number],
        ['Booked On', o.created_at ? stamp(o.created_at) : null],
      ],
    },
    itemHeading: 'Service Details',
    itemHeader: 'Service',
    qtyHeader: 'Qty',
    rateHeader: 'Rate',
    amountHeader: 'Amount',
    items: [
      {
        name: o.service_name,
        meta: duration || null,
        sublines: visits,
        qty: o.sessions,
        unitPrice: rate,
        subtotal,
      },
    ],
    payment: {
      statusLabel,
      tone,
      mode: singlePay ? singlePay.method : (!records.length && o.payment_mode ? paymentMethodLabel(o.payment_mode) : null),
      paidAt: singlePay ? singlePay.paidAt : null,
      receiptNumber: singlePay ? singlePay.receiptNumber : null,
      transactionId: singlePay ? singlePay.transactionId : null,
      reference: singlePay ? singlePay.reference : null,
      records: records.length > 1 ? records : undefined,
      note: !records.length ? 'No online payment recorded yet.' : null,
    },
    totalsHeading: 'Payment Summary',
    totals,
    notes: [
      `Booking ID ${o.order_number} · Booked on ${stamp(o.created_at)}`,
      'Cancel up to 2 hours before the next visit: unused visits go back to your Vizito wallet (the platform fee is kept). Within 2 hours, call the agency.',
      'Computer-generated receipt, no signature required.',
    ],
  };
}

export function careReceiptHtml(o: HcOrder): string {
  const doc = careReceiptToDoc(o);
  return renderDocHtml(`Vizito ${doc.docType} ${o.order_number}`, invoicePages(doc));
}
