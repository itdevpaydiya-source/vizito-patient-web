import { mediaUrl } from '../../../services/businessImage';
import type { ProviderDetail } from '../../../services/bookingHelper';
import type { PatientOrder } from '../../../services/types';
import { paymentMethodLabel, shortOrderId } from '../../../utils/paymentLabels';
import type { InvoiceDoc, InvoiceItemRow, InvoiceTotalLine } from '../../../utils/glassDocs';

export interface PharmacyInvoiceItem {
  name: string;
  strength: string | null;
  form: string | null;
  manufacturer: string | null;
  rx: boolean;
  hsn: string | null;
  batch: string | null;
  expiry: string | null;
  pack: string | null;
  qty: number;
  mrp: number | null;
  unit_price: number | null;
  taxable: number | null;
  gst_rate: number | null;
  cgst: number | null;
  sgst: number | null;
  total: number | null;
}

export interface PharmacyInvoice {
  kind: 'INVOICE' | 'REFUND';
  order_id: string;
  invoice_number: string | null;
  invoice_date: string | null;
  pharmacy: {
    name: string;
    branch_name: string | null;
    address: string | null;
    pincode: string | null;
    phone: string | null;
    logo_url: string | null;
    gstin: string | null;
    drug_licence_20: string | null;
    drug_licence_21: string | null;
    pharmacist: { name: string; registration_number: string | null; council: string | null } | null;
  };
  patient: { name: string; age: number | null; gender: string | null; mobile_masked: string | null };
  delivery: { type: string; address: string | null; pincode: string | null; delivered_at: string | null };
  payment: { method: string; status: string; reference: string | null; paid_at: string | null };
  prescriber: { name: string | null; registration_number: string | null; council: string | null; prescription_number: string | null } | null;
  items: PharmacyInvoiceItem[];
  totals: { subtotal: number | null; discount: number | null; taxable: number | null; cgst: number | null; sgst: number | null; delivery_fee: number | null; total: number | null };
  refund: { amount: number | null; refunded_at: string; reference: string | null; reason: string | null; cancelled_by: string | null } | null;
}

const fmtInr = (n: number) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtWhen = (d: string | null | undefined, time = true) =>
  d && Number.isFinite(new Date(d).getTime())
    ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) })
    : null;
const fmtMmyy = (d: string | null | undefined) =>
  d && Number.isFinite(new Date(d).getTime())
    ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: '2-digit', year: '2-digit' })
    : null;
const cleanRef = (v: string | null | undefined) => (v && !/^VZT-SIM-/i.test(v) ? v : null);
const numOrNull = (v: unknown): number | null => {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "Rupees One Thousand One Hundred Forty Nine and Fifty Paise Only" (Indian numbering). */
export function rupeesInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`);
  const three = (n: number) => [n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred` : '', n % 100 ? two(n % 100) : ''].filter(Boolean).join(' ');
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 1e7), lakh = Math.floor((n % 1e7) / 1e5), thousand = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(' ');
  };
  const r = Math.floor(amount), p = Math.round((amount - r) * 100);
  return `Rupees ${words(r)}${p ? ` and ${two(p)} Paise` : ''} Only`;
}

/** Maps GET /orders/:id/mine/invoice into the shared glass InvoiceDoc contract. */
export function pharmacyInvoiceToDoc(inv: PharmacyInvoice): InvoiceDoc {
  const refund = inv.kind === 'REFUND';
  const ph = inv.pharmacy;
  const t = inv.totals;
  const short = inv.order_id.slice(0, 8).toUpperCase();
  const delivered = inv.delivery.type === 'DELIVERY';
  const hasGst = (t.cgst || 0) + (t.sgst || 0) > 0;
  const gstByRate = new Map<number, number>();
  for (const it of inv.items) if (it.gst_rate && (it.cgst || it.sgst)) gstByRate.set(it.gst_rate, (gstByRate.get(it.gst_rate) || 0) + (it.cgst || 0));
  const roundOff = t.total != null ? Math.round((t.total - ((t.taxable && hasGst ? t.taxable + (t.cgst || 0) + (t.sgst || 0) : (t.subtotal || 0) - (t.discount || 0)) + (t.delivery_fee || 0))) * 100) / 100 : 0;

  const isPaid = !refund && inv.payment.status?.toUpperCase() === 'PAID';
  const statusLabel = refund ? 'Refunded' : isPaid ? 'Paid' : inv.payment.status || 'Pending';
  const tone: 'paid' | 'warn' | 'refund' = refund ? 'refund' : isPaid ? 'paid' : 'warn';

  const pharmacyAddress = [ph.address, ph.pincode && !ph.address?.includes(ph.pincode) ? ph.pincode : null].filter(Boolean).join(' – ') || null;
  const deliveryAddress = delivered && inv.delivery.address
    ? `${inv.delivery.address}${inv.delivery.pincode && !inv.delivery.address.includes(inv.delivery.pincode) ? ` – ${inv.delivery.pincode}` : ''}`
    : null;

  const items: InvoiceItemRow[] = inv.items.map((it) => ({
    name: it.name,
    rx: it.rx,
    meta: [
      [it.strength, it.form].filter(Boolean).join(' · '),
      it.manufacturer,
      it.pack,
      it.batch ? `Batch: ${it.batch}` : null,
      fmtMmyy(it.expiry) ? `Exp: ${fmtMmyy(it.expiry)}` : null,
      it.hsn ? `HSN: ${it.hsn}` : null,
      it.mrp != null ? `MRP: ${fmtInr(it.mrp)}` : null,
      it.gst_rate != null ? `GST ${it.gst_rate}%: ${fmtInr((it.cgst || 0) + (it.sgst || 0))}` : null,
    ].filter(Boolean).join(' · ') || null,
    qty: it.qty,
    unitPrice: numOrNull(it.unit_price),
    subtotal: numOrNull(it.total) ?? (it.unit_price != null ? Number(it.unit_price) * Number(it.qty) : null),
  }));

  const totals: InvoiceTotalLine[] = [];
  if (t.subtotal != null) totals.push({ label: 'Subtotal', amount: Number(t.subtotal) });
  if (t.discount) totals.push({ label: 'Discount', text: `- ${fmtInr(t.discount)}`, tone: 'positive' });
  if (hasGst) {
    if (t.taxable != null) totals.push({ label: 'Taxable amount', amount: Number(t.taxable) });
    if (gstByRate.size) {
      for (const [rate, half] of [...gstByRate.entries()].sort((a, b) => a[0] - b[0])) {
        totals.push({ label: `CGST @ ${rate / 2}%`, amount: half });
        totals.push({ label: `SGST @ ${rate / 2}%`, amount: half });
      }
    } else {
      if (t.cgst != null) totals.push({ label: 'CGST', amount: Number(t.cgst) });
      if (t.sgst != null) totals.push({ label: 'SGST', amount: Number(t.sgst) });
    }
  } else if (!refund) {
    totals.push({ label: 'GST', text: 'Included in MRP' });
  }
  if (t.delivery_fee) totals.push({ label: 'Delivery fee', amount: Number(t.delivery_fee) });
  if (Math.abs(roundOff) >= 0.01 && Math.abs(roundOff) < 1) {
    totals.push({ label: 'Round-off', text: `${roundOff > 0 ? '' : '- '}${fmtInr(Math.abs(roundOff))}` });
  }

  return {
    docType: refund ? 'Refund Note' : 'Pharmacy Invoice',
    docIcon: 'receipt',
    refLabel: inv.invoice_number ? `${refund ? 'Original Invoice' : 'Invoice No'}: ${inv.invoice_number}` : `Order No: #${short}`,
    heroTitle: refund ? 'REFUND NOTE (CANCELLED ORDER)' : 'TAX INVOICE',
    heroSubtitle: [
      !refund && inv.invoice_date ? `Invoice Date: ${fmtWhen(inv.invoice_date)}` : null,
      `Order #${short}`,
      delivered ? 'Home delivery' : 'Store pickup',
    ].filter(Boolean).join(' · '),
    heroTone: tone,
    statusBadge: statusLabel,
    totalAmount: refund ? numOrNull(inv.refund?.amount ?? t.total) : numOrNull(t.total),
    totalLabel: refund ? 'Refund Amount' : 'Grand Total',
    issuer: {
      title: 'Pharmacy',
      icon: 'store',
      name: ph.name,
      subtitle: ph.branch_name && ph.branch_name !== ph.name ? ph.branch_name : 'A Vizito partner pharmacy',
      logoUrl: mediaUrl(ph.logo_url),
      address: pharmacyAddress,
      phone: ph.phone,
      facts: [
        ['GSTIN', ph.gstin],
        ['Form 20 (Retail) No.', ph.drug_licence_20],
        ['Form 21 No.', ph.drug_licence_21],
        ['Pharmacist', ph.pharmacist ? `${ph.pharmacist.name}${ph.pharmacist.registration_number ? ` · Reg. No. ${ph.pharmacist.registration_number}` : ''}${ph.pharmacist.council ? ` (${ph.pharmacist.council})` : ''}` : null],
      ],
    },
    billTo: {
      title: 'Billed To (Patient)',
      name: inv.patient.name,
      details: [inv.patient.age != null ? `${inv.patient.age} yrs` : null, inv.patient.gender].filter(Boolean).join(' · ') || null,
      phone: inv.patient.mobile_masked ? `+91 ${inv.patient.mobile_masked}` : null,
      address: deliveryAddress,
      addressLabel: 'Delivery address',
      facts: [
        ['Order No.', `#${short}`],
        ['Fulfilment', delivered ? 'Home delivery' : 'Store pickup'],
        [!refund && inv.delivery.delivered_at ? (delivered ? 'Delivered On' : 'Collected On') : '', !refund && inv.delivery.delivered_at ? fmtWhen(inv.delivery.delivered_at) : null],
        ['Prescribing Doctor', inv.prescriber?.name],
        ['Doctor Reg. No.', inv.prescriber?.registration_number],
        ['Prescription Ref.', inv.prescriber?.prescription_number],
      ],
    },
    itemHeading: `Medicines (${items.length})`,
    items,
    refundSummary: refund ? {
      banner: 'Order cancelled',
      bannerRight: inv.refund?.amount != null ? `Refunded ${fmtInr(inv.refund.amount)}${inv.refund.refunded_at ? ` on ${fmtWhen(inv.refund.refunded_at, false)}` : ''}` : null,
      info: 'No medicines were dispensed for this order. The full amount was refunded to your original payment method.',
      rows: [
        ['Order Amount', t.total != null ? fmtInr(t.total) : null],
        ['Refund Amount', inv.refund?.amount != null ? fmtInr(inv.refund.amount) : null],
        ['Refunded On', fmtWhen(inv.refund?.refunded_at)],
        ['Refund Mode', paymentMethodLabel(inv.payment.method) || inv.payment.method],
        ['Refund Reference', cleanRef(inv.refund?.reference)],
        ['Reason', inv.refund?.reason],
      ],
    } : null,
    payment: {
      statusLabel,
      tone,
      mode: paymentMethodLabel(inv.payment.method) || inv.payment.method,
      paidAt: fmtWhen(inv.payment.paid_at),
      reference: cleanRef(inv.payment.reference),
      amountInWords: !refund && t.total != null ? rupeesInWords(Number(t.total)) : null,
    },
    totalsHeading: refund ? 'Refund Totals' : 'Invoice Summary',
    totals,
    notes: [
      'Medicines once sold are returned only as per the store’s return policy.',
      ...(!refund ? ['Check batch and expiry on delivery.'] : []),
      ...(ph.pharmacist ? [`Dispensed under the supervision of ${ph.pharmacist.name}${ph.pharmacist.registration_number ? ` (Reg. No. ${ph.pharmacist.registration_number}${ph.pharmacist.council ? `, ${ph.pharmacist.council}` : ''})` : ''}.`] : []),
      `This is a computer-generated ${refund ? 'note' : 'invoice'} and does not need a physical signature.`,
    ],
  };
}

/** Fallback mapper when only PatientOrder + ProviderDetail are available (BookingDetailsContent). */
export function pharmacyOrderToInvoiceDoc(
  order: PatientOrder,
  provider: ProviderDetail | null,
  deliveryAddress?: string | null,
  patientName?: string | null,
): InvoiceDoc {
  const rawOrder = order as PatientOrder & {
    fulfilling_branch?: { name?: string; address?: string; phone?: string | null } | null;
    delivery_address_text?: string | null;
    delivery_pincode?: string | null;
  };
  const short = shortOrderId(order.id);
  const delivered = order.fulfillment_type === 'DELIVERY';
  const refund = order.payment_status === 'REFUNDED';
  const paid = order.payment_status === 'PAID';
  const statusLabel = paid
    ? 'Paid'
    : refund
      ? 'Refunded'
      : order.payment_status === 'REFUND_PENDING'
        ? 'Refund pending'
        : order.payment_method === 'CASH'
          ? `Pay on ${delivered ? 'delivery' : 'pickup'}`
          : 'Pending';
  const tone: 'paid' | 'warn' | 'refund' = refund ? 'refund' : paid ? 'paid' : 'warn';

  const branch = rawOrder.fulfilling_branch;
  const pharmacyName = provider?.business_name || branch?.name || 'Pharmacy';
  const pharmacyAddress = branch?.address || provider?.pharmacy?.address || null;
  const pharmacyPhone = branch?.phone || provider?.pharmacy?.phone || null;

  const addrText = deliveryAddress || (rawOrder.delivery_address_text
    ? [rawOrder.delivery_address_text, rawOrder.delivery_pincode && !rawOrder.delivery_address_text.includes(rawOrder.delivery_pincode) ? rawOrder.delivery_pincode : null].filter(Boolean).join(' – ')
    : null);

  const items: InvoiceItemRow[] = (order.items || []).map((item) => {
    const m = item.medicine;
    const strength = [m?.strength, m?.strength_unit].filter(Boolean).join(' ');
    const pack = [m?.packaging_type, m?.units_per_pack ? `of ${m.units_per_pack}` : null].filter(Boolean).join(' ');
    return {
      name: m?.medicine_name || item.medicine_id,
      rx: !!m?.requires_prescription,
      meta: [strength, m?.dosage_form, pack].filter(Boolean).join(' · ') || null,
      qty: item.quantity,
      unitPrice: numOrNull(item.unit_price),
      subtotal: numOrNull(item.subtotal),
    };
  });

  const subtotal = numOrNull(order.subtotal_amount);
  const discount = numOrNull(order.discount_amount);
  const deliveryFee = numOrNull(order.delivery_fee);
  const total = numOrNull(order.total_amount);

  const totals: InvoiceTotalLine[] = [];
  if (subtotal != null) totals.push({ label: 'Items subtotal', amount: subtotal });
  if (discount != null && discount > 0) totals.push({ label: 'Discount', text: `- ${fmtInr(discount)}`, tone: 'positive' });
  if (deliveryFee != null && deliveryFee > 0) totals.push({ label: 'Delivery fee', amount: deliveryFee });

  const firstPaid = order.payments?.find((p) => p.status === 'PAID') || order.payments?.[0];
  const mode = paymentMethodLabel(firstPaid?.method || order.payment_method);

  return {
    docType: refund ? 'Refund Note' : order.invoice_number ? 'Tax Invoice' : 'Pharmacy Invoice',
    docIcon: 'receipt',
    refLabel: order.invoice_number ? `Invoice No: ${order.invoice_number}` : `Order ID: ${short}`,
    heroTitle: refund ? 'REFUND NOTE' : order.invoice_number ? 'TAX INVOICE' : 'PHARMACY INVOICE',
    heroSubtitle: [fmtWhen(order.created_at) ? `Ordered: ${fmtWhen(order.created_at)}` : null, `Order ${short}`, delivered ? 'Home delivery' : 'Store pickup'].filter(Boolean).join(' · '),
    heroTone: tone,
    statusBadge: statusLabel,
    totalAmount: total,
    totalLabel: paid ? 'Total Paid' : refund ? 'Refunded Amount' : 'Grand Total',
    issuer: {
      title: 'Pharmacy',
      icon: 'store',
      name: pharmacyName,
      subtitle: branch?.name && branch.name !== pharmacyName ? branch.name : 'A Vizito partner pharmacy',
      logoUrl: mediaUrl(provider?.image_url),
      address: pharmacyAddress,
      phone: pharmacyPhone,
      facts: [['Licence No.', provider?.pharmacy?.license_number]],
    },
    billTo: {
      title: 'Billed To',
      name: patientName || null,
      address: delivered ? addrText : null,
      addressLabel: 'Delivery address',
      facts: [
        ['Order No.', short],
        ['Order Date', fmtWhen(order.created_at)],
        ['Fulfilment', delivered ? 'Home delivery' : 'Store pickup'],
      ],
    },
    itemHeading: `Medicines (${items.length})`,
    items,
    payment: {
      statusLabel,
      tone,
      mode: mode && mode !== 'Not recorded' ? mode : null,
      paidAt: fmtWhen(firstPaid?.paid_at),
      transactionId: cleanRef(firstPaid?.transaction_number || order.payment_reference),
      amountInWords: !refund && total != null ? rupeesInWords(total) : null,
    },
    totalsHeading: 'Invoice Summary',
    totals,
    notes: [
      'Medicines once sold are returned only as per the store’s return policy.',
      'This is a computer-generated invoice and does not need a physical signature.',
    ],
  };
}
