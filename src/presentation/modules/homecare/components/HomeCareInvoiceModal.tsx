import VizitoDialog from '../../../components/dialogs/VizitoDialog';
import React from 'react';
import { X, Printer, Download, FileText, Loader2 } from 'lucide-react';
import { hcInvoiceApi } from '../../../../services/homecareHelper';
import { paymentMethodLabel } from '../../../../utils/paymentLabels';
import { GLASS_LOGO, invoicePages, openDocWindow, renderDocWindow, type InvoiceDoc, type InvoiceTotalLine } from '../../../../utils/glassDocs';

interface HomeCareInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice?: any;
  orderId?: string;
}

const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface ParsedHcInvoice {
  agencyName: string;
  agencyAddress: string;
  agencyGstin: string;
  agencyPhone: string;
  ceReg: string;
  invoiceNumber: string;
  invoiceDate: string;
  orderNumber: string;
  bookingNumber: string;
  patientName: string;
  patientAddress: string;
  patientPhone: string;
  items: Array<{ description: string; sac?: string; quantity: number; rate: number; amount: number }>;
  subtotal: number;
  taxRate: number;
  cgst: number;
  sgst: number;
  taxAmount: number;
  total: number;
  advancePaid: number;
  balanceDue: number;
  taxReason: string;
  paymentStatus: string;
  paymentTone: 'paid' | 'warn' | 'refund';
  paymentMode: string;
  refundAmount: number;
  platformFee: number;
  paidTotal: number;
  keptAmount: number;
}

function parseHcInvoice(invoice: any): ParsedHcInvoice {
  const sup = invoice?.supplier || invoice?.agency || {};
  const billed = invoice?.billed_to || invoice?.patient || {};
  const rawLines = invoice?.lines || invoice?.items || [];
  const items: Array<{ description: string; sac?: string; quantity: number; rate: number; amount: number }> =
    rawLines.map((l: any) => ({
      description: l.description || '',
      sac: l.sac || undefined,
      quantity: Number(l.quantity || 0),
      rate: Number(l.rate || 0),
      amount: Number(l.taxable_value ?? l.amount ?? Number(l.rate || 0) * Number(l.quantity || 0)),
    }));
  const subtotal = items.reduce((s, it) => s + (it.amount || 0), 0);
  const taxRate = Number(invoice?.gst?.rate ?? 0);
  const cgst = Number(invoice?.gst?.cgst ?? 0);
  const sgst = Number(invoice?.gst?.sgst ?? 0);
  const taxAmount = Number(invoice?.gst?.total ?? 0);
  const total = Number(invoice?.total ?? subtotal + taxAmount);
  const statusRaw = String(invoice?.payment?.status || '').toUpperCase();
  const refunded = statusRaw === 'REFUNDED' || String(invoice?.refund?.status || '').toUpperCase() === 'REFUNDED';
  const paid = statusRaw === 'PAID';
  const advancePaid = paid ? total : 0;
  const balanceDue = Math.max(0, total - advancePaid);
  const paymentStatus = refunded ? 'Refunded' : paid ? 'Paid' : statusRaw ? statusRaw.replaceAll('_', ' ') : 'Pending';
  const paymentTone: 'paid' | 'warn' | 'refund' = refunded ? 'refund' : paid ? 'paid' : 'warn';
  const rawMode = invoice?.payment?.mode || '';
  const paymentMode = rawMode ? paymentMethodLabel(rawMode) : '';
  const refundAmount = invoice?.refund?.amount ? Number(invoice.refund.amount) : 0;
  const platformFee = Number(invoice?.platform_fee ?? 0);
  const paidTotal = Number(invoice?.paid_total ?? total + platformFee);
  const keptAmount = invoice?.refund ? Number(invoice.refund.kept ?? Math.max(0, paidTotal - refundAmount)) : 0;

  return {
    agencyName: sup.name || '',
    agencyAddress: sup.address || '',
    agencyGstin: sup.gstin || '',
    agencyPhone: sup.phone || '',
    ceReg: sup.clinical_establishment_reg || '',
    invoiceNumber: invoice?.invoice_number || '',
    invoiceDate: invoice?.date ? new Date(`${String(invoice.date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
    orderNumber: invoice?.order_number || '',
    bookingNumber: invoice?.booking_number || '',
    patientName: billed.name || '',
    patientAddress: [billed.address, billed.pincode].filter(Boolean).join(' · '),
    patientPhone: billed.phone || '',
    items,
    subtotal,
    taxRate,
    cgst,
    sgst,
    taxAmount,
    total,
    advancePaid,
    balanceDue,
    taxReason: invoice?.gst?.note || '',
    paymentStatus,
    paymentTone,
    paymentMode,
    refundAmount,
    platformFee,
    paidTotal,
    keptAmount,
  };
}

export function homeCareInvoiceToDoc(invoice: any): InvoiceDoc {
  const d = parseHcInvoice(invoice);
  const totals: InvoiceTotalLine[] = [
    { label: 'Subtotal', amount: d.subtotal },
    ...(d.taxAmount > 0 && (d.cgst > 0 || d.sgst > 0)
      ? [
          { label: `CGST (${d.taxRate / 2}%)`, amount: d.cgst },
          { label: `SGST (${d.taxRate / 2}%)`, amount: d.sgst },
        ]
      : [{ label: `GST (${d.taxRate}%)`, amount: d.taxAmount }]),
    { label: 'Total Invoice Amount', amount: d.total },
    ...(d.platformFee > 0 ? [{ label: 'Vizito platform fee (paid to Vizito, not the agency)', amount: d.platformFee }] : []),
    ...(d.advancePaid > 0 || d.refundAmount > 0 ? [{ label: 'Total paid by you', amount: d.paidTotal }] : []),
    { label: 'Advance Paid', text: `- ${inr(d.advancePaid)}`, tone: 'positive' },
    ...(d.refundAmount > 0 ? [{ label: 'Refunded to you', text: `${inr(d.refundAmount)}`, tone: 'negative' as const }] : []),
    ...(d.refundAmount > 0 && d.keptAmount > 0 ? [{ label: 'Kept (fee and charges)', amount: d.keptAmount }] : []),
  ];

  return {
    docType: 'Tax Invoice',
    docIcon: 'receipt',
    refLabel: d.invoiceNumber ? `Invoice No: ${d.invoiceNumber}` : d.orderNumber ? `Order No: ${d.orderNumber}` : 'Home Care Invoice',
    heroTitle: 'TAX INVOICE',
    heroSubtitle: [d.invoiceDate ? `Date: ${d.invoiceDate}` : null, d.orderNumber ? `Order #${d.orderNumber}` : null].filter(Boolean).join(' · ') || null,
    heroTone: d.paymentTone,
    statusBadge: d.paymentStatus,
    heroAmount: d.total,
    heroAmountLabel: 'Invoice Total',
    totalAmount: d.balanceDue,
    totalLabel: 'Net Balance Due',
    issuer: {
      title: 'Service Provider',
      icon: 'home',
      name: d.agencyName || 'Home care agency',
      address: d.agencyAddress || null,
      phone: d.agencyPhone || null,
      facts: [
        ['Clinical Establishment Reg.', d.ceReg || null],
        ['GSTIN', d.agencyGstin || null],
      ],
    },
    billTo: {
      title: 'Billed To (Patient / Family)',
      name: d.patientName || null,
      phone: d.patientPhone || null,
      address: d.patientAddress || null,
      facts: [
        ['Order No.', d.orderNumber || null],
        ['Booking No.', d.bookingNumber || null],
        ['Invoice Date', d.invoiceDate || null],
      ],
    },
    itemHeading: 'Services',
    showSac: d.items.some((i) => !!i.sac),
    qtyHeader: 'Qty',
    rateHeader: 'Rate',
    amountHeader: 'Amount',
    items: d.items.map((it) => ({
      name: it.description,
      sac: it.sac || null,
      qty: it.quantity,
      unitPrice: it.rate,
      subtotal: it.amount,
    })),
    emptyItemsNote: 'No line items recorded',
    payment: {
      statusLabel: d.paymentStatus,
      tone: d.paymentTone,
      mode: d.paymentMode || null,
    },
    totalsHeading: 'Invoice Summary',
    totals,
    notes: [
      ...(d.taxReason ? [`GST note: ${d.taxReason}`] : []),
      'This is a computer-generated tax invoice and does not need a physical signature.',
    ],
  };
}

export default function HomeCareInvoiceModal({
  isOpen,
  onClose,
  invoice: initialInvoice,
  orderId,
}: HomeCareInvoiceModalProps) {
  const [data, setData] = React.useState<any>(initialInvoice || null);
  const [loading, setLoading] = React.useState<boolean>(!initialInvoice && !!orderId);
  const [popupError, setPopupError] = React.useState('');

  React.useEffect(() => {
    if (initialInvoice) {
      setData(initialInvoice);
      setLoading(false);
    } else if (orderId) {
      setLoading(true);
      hcInvoiceApi(orderId)
        .then((res) => setData(res))
        .catch(() => setData(null))
        .finally(() => setLoading(false));
    }
  }, [initialInvoice, orderId]);

  if (!isOpen) return null;

  const invoice = data;
  const d = invoice ? parseHcInvoice(invoice) : null;
  const showSac = !!d && d.items.some((it) => !!it.sac);

  const openGlass = (autoPrint: boolean) => {
    if (!invoice) return;
    try {
      setPopupError('');
      const w = openDocWindow();
      const doc = homeCareInvoiceToDoc(invoice);
      renderDocWindow(w, `Vizito Tax Invoice — ${d?.invoiceNumber || d?.orderNumber || 'Home Care'}`, invoicePages(doc), autoPrint);
    } catch (e) {
      setPopupError((e as Error).message || 'Allow pop-ups to view this invoice.');
    }
  };

  return (
    <VizitoDialog title="Home Care Invoice Modal" onClose={onClose} className="portal-migrated bk-detail-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-700 min-w-0">
          <FileText className="w-4 h-4" />
          <span>Tax Invoice / Statement</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openGlass(false)}
            disabled={loading || !invoice}
            className="px-3 py-1.5 rounded-lg border border-teal-700 bg-white hover:bg-teal-50 disabled:opacity-50 text-teal-800 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={() => openGlass(true)}
            disabled={loading || !invoice}
            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Invoice</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white transition"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {popupError && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-800">
          {popupError}
        </p>
      )}

      {loading ? (
        <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
          <p className="text-xs font-semibold">Generating invoice statement...</p>
        </div>
      ) : !d ? (
        <div className="p-12 text-center text-slate-500">
          <p className="text-sm font-semibold">No invoice statement available for this order.</p>
        </div>
      ) : (
        <div
          className="mt-3 rounded-2xl border border-teal-200/70 bg-gradient-to-b from-[#e3f7f6] via-[#f6fdfd] to-[#dcf4f3] p-5 space-y-4 text-[#0b2540] text-xs"
          data-testid="homecare-invoice-modal"
        >
          {/* Glass Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <img src={GLASS_LOGO} alt="" className="h-8 w-auto" />
              <div>
                <div className="text-xl font-extrabold text-[#0c4a63] leading-none">Vizito</div>
                <div className="text-[10px] text-[#23384d] font-medium mt-0.5">Your Health. Connected.</div>
              </div>
            </div>
            <div className="text-right">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white/80 px-3.5 py-1 text-xs font-bold text-[#0b2540]">
                TAX INVOICE
              </div>
              {d.invoiceNumber && <div className="text-[#0b2540] font-bold mt-1">Invoice #: {d.invoiceNumber}</div>}
              {d.invoiceDate && <div className="text-[#23384d]">Date: {d.invoiceDate}</div>}
              {d.orderNumber && <div className="text-[#23384d]">Order #: {d.orderNumber}</div>}
            </div>
          </div>

          {/* Parties */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/90 bg-white/75 backdrop-blur p-4 shadow-sm space-y-1">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#139f98]">Service Provider</div>
              {d.agencyName && <h2 className="text-base font-black text-[#0b2540]">{d.agencyName}</h2>}
              {d.agencyAddress && <p className="text-[#23384d]">{d.agencyAddress}</p>}
              {d.ceReg && <p className="text-[#23384d]">Clinical Establishment reg.: <b className="text-[#0b2540]">{d.ceReg}</b></p>}
              {d.agencyGstin && <p className="text-[#23384d]">GSTIN: <b className="text-[#0b2540]">{d.agencyGstin}</b></p>}
              {d.agencyPhone && <p className="text-[#23384d]">Phone: {d.agencyPhone}</p>}
            </div>

            <div className="rounded-2xl border border-white/90 bg-white/75 backdrop-blur p-4 shadow-sm space-y-1">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#139f98]">
                Billed To (Patient / Primary Family Member)
              </div>
              {d.patientName && <div className="font-black text-sm text-[#0b2540]">{d.patientName}</div>}
              {d.patientAddress && <div className="text-[#23384d]">{d.patientAddress}</div>}
              {d.patientPhone && <div className="text-[#23384d]">Phone: {d.patientPhone}</div>}
              {d.bookingNumber && <div className="text-[#23384d]">Booking #: <b className="text-[#0b2540]">{d.bookingNumber}</b></div>}
            </div>
          </div>

          {/* Line Items */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs overflow-x-auto">
            <table className="vz-data-table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <th scope="col" className="py-2.5 px-3">Description</th>
                  {showSac && <th scope="col" className="py-2.5 px-3">SAC</th>}
                  <th scope="col" className="py-2.5 px-3 text-center">Qty</th>
                  <th scope="col" className="py-2.5 px-3 text-right">Rate</th>
                  <th scope="col" className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-teal-100">
                {d.items.length === 0 ? (
                  <tr>
                    <td colSpan={showSac ? 5 : 4} className="py-4 text-center text-[#23384d]">
                      No line items recorded
                    </td>
                  </tr>
                ) : (
                  d.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-2 break-words min-w-0">
                        <div className="font-bold text-[#0b2540] break-words">{item.description}</div>
                      </td>
                      {showSac && <td className="py-2.5 px-2 text-[#23384d]">{item.sac || '—'}</td>}
                      <td className="py-2.5 px-2 text-center font-semibold">{item.quantity}</td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">{inr(item.rate)}</td>
                      <td className="py-2.5 px-2 text-right font-bold text-[#0b2540] whitespace-nowrap">{inr(item.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Payment & Totals */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/90 bg-white/75 backdrop-blur p-4 shadow-sm space-y-2">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#139f98]">Payment Details</div>
              <div className="flex items-center justify-between">
                <span className="text-[#23384d]">Status</span>
                <span className={`px-2.5 py-0.5 rounded-full font-bold border ${
                  d.paymentTone === 'paid'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : d.paymentTone === 'refund'
                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                    : 'bg-amber-100 text-amber-800 border-amber-300'
                }`}>
                  {d.paymentStatus}
                </span>
              </div>
              {d.paymentMode && (
                <div className="flex items-center justify-between">
                  <span className="text-[#23384d]">Payment Mode</span>
                  <span className="font-bold text-[#0b2540]">{d.paymentMode}</span>
                </div>
              )}
              {d.taxReason && (
                <div className="mt-2 p-2.5 rounded-xl bg-teal-50/70 border border-teal-200/70 text-[11px] text-[#23384d] leading-relaxed">
                  <b>GST note:</b> {d.taxReason}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/90 bg-white/75 backdrop-blur p-4 shadow-sm space-y-1.5">
              <div className="flex justify-between text-[#23384d]">
                <span>Subtotal:</span>
                <span className="font-semibold text-[#0b2540]">{inr(d.subtotal)}</span>
              </div>
              {d.taxAmount > 0 && (d.cgst > 0 || d.sgst > 0) ? (
                <>
                  <div className="flex justify-between text-[#23384d]">
                    <span>CGST ({d.taxRate / 2}%):</span>
                    <span className="font-semibold text-[#0b2540]">{inr(d.cgst)}</span>
                  </div>
                  <div className="flex justify-between text-[#23384d]">
                    <span>SGST ({d.taxRate / 2}%):</span>
                    <span className="font-semibold text-[#0b2540]">{inr(d.sgst)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-[#23384d]">
                  <span>GST ({d.taxRate}%):</span>
                  <span className="font-semibold text-[#0b2540]">{inr(d.taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-[#0b2540] pt-1 border-t border-teal-100">
                <span>Total Invoice Amount:</span>
                <span>{inr(d.total)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Advance Paid:</span>
                <span>-{inr(d.advancePaid)}</span>
              </div>
              <div className="flex justify-between items-center rounded-xl bg-gradient-to-r from-[#aae8e4]/80 to-[#cdf3f0]/70 border border-teal-300/60 px-3 py-2 text-sm font-black text-[#0b2540] mt-2">
                <span>Net Balance Due:</span>
                <span className={d.balanceDue > 0 ? 'text-rose-800' : 'text-emerald-800'}>{inr(d.balanceDue)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </VizitoDialog>
  );
}
