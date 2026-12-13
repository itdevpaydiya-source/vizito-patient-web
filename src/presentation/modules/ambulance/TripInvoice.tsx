import { useState } from 'react';
import { toast } from 'sonner';
import { Download, FileText, Printer, Share2, X } from 'lucide-react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import { rupees, tripReceiptApi, type MyTrip, type TripReceipt } from '../../../services/ambulanceHelper';
import { openDocWindow, renderDocWindow, invoicePages, type InvoiceDoc } from '../../../utils/glassDocs';
import { buildPdf, saveBlob, type PdfRow } from '../../../utils/simplePdf';
import { dateText } from './JourneyParts';
import { destinationAddress } from './TrackingDetails';

// Trip invoice (what the patient paid for one ambulance trip): view, real PDF, print and share.
// Amounts come from the trip and its receipt only; a payment reference is Vizito's own record, so it is never shown.

const money = (v: unknown) => Math.round(Number(v || 0) * 100) / 100;
/** Something was paid for this trip, so there is an invoice. */
export const hasInvoice = (t: MyTrip) => !!t.has_receipt || (!!t.prepaid && money(t.paid_amount) > 0);

export interface InvoiceView {
  agency: string; agencyAddress: string | null; agencyPhone: string | null;
  facts: [string, string][]; lines: { label: string; amount: number }[]; total: number; payment: string; paidAt: string | null;
  refund: { amount: number; done: boolean; text: string } | null;
}

export function invoiceView(t: MyTrip, r: TripReceipt | null): InvoiceView {
  const step = (code: string) => [...(t.timeline || [])].reverse().find((e) => e.status === code)?.at;
  const drop = destinationAddress(t.drop_address);
  const fee = t.prepaid ? money(t.patient_fee) : 0;
  const total = t.prepaid ? money(t.paid_amount) : money(r?.total ?? t.final_fare);
  const fare = money(total - fee);
  // The itemised fare is shown only when it adds up to what was paid; a fixed-price booking is one fare line.
  const own = (r?.lines || []).filter((l) => money(l.amount) !== 0);
  const adds = own.length > 0 && money(own.reduce((n, l) => n + money(l.amount), 0)) === fare;
  const km = t.actual_km ?? r?.actual_km ?? t.estimated_km;
  const lines = adds ? own.map((l) => ({ label: l.label, amount: money(l.amount) })) : [{ label: `Ambulance fare${km ? ` (${Number(km)} km, fixed price)` : ''}`, amount: fare }];
  if (fee > 0) lines.push({ label: 'Vizito fee', amount: fee });
  const wallet = money(t.wallet_paid);
  const payment = t.payment_status === 'CASH_RECORDED' ? 'Cash' : wallet <= 0 ? 'Online' : wallet >= total ? 'Vizito wallet' : `Vizito wallet ${rupees(wallet)} + online ${rupees(total - wallet)}`;
  const done = t.refund_status === 'REFUNDED', amount = money(t.refund_amount);
  const refund = amount > 0 && (done || t.refund_status === 'PENDING' || t.refund_status === 'NEEDS_SUPPORT')
    ? { amount, done, text: done ? `Refunded to your ${t.refund_to === 'BANK' ? 'bank account' : 'Vizito wallet'}${t.refunded_at ? ` on ${dateText(t.refunded_at)}` : ''}` : 'Refund on its way' } : null;
  const facts = ([
    ['Trip number', t.trip_number], ['Patient', t.patient_name], ['Trip', t.is_urgent ? 'Urgent' : t.transfer_type_label || 'Scheduled'],
    ['Pickup', t.pickup_address], ['Destination', drop === 'Not specified' ? null : drop],
    ['Ambulance', [t.vehicle_type_label, t.vehicle_registration].filter(Boolean).join(' · ')], ['Driver', t.driver_name],
    [t.is_urgent ? 'Requested' : 'Booked for', dateText(t.is_urgent ? t.created_at || t.scheduled_at : t.scheduled_at)],
    ['Picked up', step('ON_BOARD') ? dateText(step('ON_BOARD')!) : null],
    ['Completed', step('COMPLETED') ? dateText(step('COMPLETED')!) : r?.completed_at ? dateText(r.completed_at) : null],
    ['Status', t.status === 'COMPLETED' ? null : t.status_label],
  ] as [string, string | null | undefined][]).filter((x): x is [string, string] => !!x[1]);
  return { agency: t.operator?.name || r?.operator || 'Ambulance', agencyAddress: t.operator?.address || null, agencyPhone: t.operator?.phone || r?.operator_phone || null, facts, lines, total, payment, paidAt: r?.paid_at ? dateText(r.paid_at) : null, refund };
}

const pdfOf = (t: MyTrip, v: InvoiceView) => {
  const rows: PdfRow[] = [
    { left: 'Vizito', right: 'Trip invoice', bold: true, size: 18 },
    { left: '', right: t.trip_number, size: 11 },
    { left: v.agency, bold: true, size: 14, gap: 12, rule: true },
    ...[v.agencyAddress, v.agencyPhone].filter(Boolean).map((s): PdfRow => ({ left: s!, muted: true })),
    { left: 'Trip details', bold: true, size: 12, gap: 16, rule: true },
    ...v.facts.map(([k, val]): PdfRow => ({ left: k, right: val, gap: 2, muted: true })),
    { left: 'Charges', bold: true, size: 12, gap: 16, rule: true },
    ...v.lines.map((l): PdfRow => ({ left: l.label, right: rupees(l.amount), gap: 2 })),
    { left: 'Total paid', right: rupees(v.total), bold: true, size: 14, gap: 8, rule: true },
    { left: 'Payment', right: v.payment, gap: 4, muted: true },
    ...(v.paidAt ? [{ left: 'Paid on', right: v.paidAt, gap: 2, muted: true }] : []),
    ...(v.refund ? [{ left: v.refund.text, right: rupees(v.refund.amount), bold: true, gap: 10, rule: true }] : []),
    { left: 'Thank you for using Vizito.', muted: true, size: 10, gap: 26 },
  ];
  return buildPdf(`Trip invoice ${t.trip_number}`, rows);
};

const glassOf = (t: MyTrip, v: InvoiceView): InvoiceDoc => ({
  docType: 'Trip invoice', docIcon: 'receipt', refLabel: `Trip ${t.trip_number}`, heroTitle: v.refund?.done ? 'Refunded' : 'Paid', heroTone: v.refund ? 'refund' : 'paid',
  heroSubtitle: v.paidAt ? `Paid on ${v.paidAt}` : null, heroAmount: v.total, heroAmountLabel: 'Total paid',
  issuer: { title: 'Ambulance agency', name: v.agency, address: v.agencyAddress, phone: v.agencyPhone },
  billTo: { title: 'Trip details', name: t.patient_name, facts: v.facts.filter(([k]) => k !== 'Patient') },
  itemHeading: 'Charges', itemHeader: 'Item', items: v.lines.map((l) => ({ name: l.label, qty: 1, unitPrice: l.amount, subtotal: l.amount })),
  payment: { statusLabel: v.refund?.done ? 'Refunded' : 'Paid', tone: v.refund ? 'refund' : 'paid', mode: v.payment, paidAt: v.paidAt, note: v.refund ? `${v.refund.text}: ${rupees(v.refund.amount)}` : null },
  totals: [{ label: 'Total paid', amount: v.total }, ...(v.refund ? [{ label: v.refund.done ? 'Refunded' : 'Refund on its way', amount: v.refund.amount, tone: 'positive' as const }] : [])],
});

/** "View trip invoice" + "Download PDF" buttons and the invoice window. */
export default function TripInvoiceActions({ trip }: { trip: MyTrip }) {
  const [receipt, setReceipt] = useState<TripReceipt | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!hasInvoice(trip)) return null;

  // The receipt adds the itemised lines and the payment time; the invoice still works from the trip without it.
  const load = async () => {
    if (receipt || !trip.has_receipt) return receipt;
    setBusy(true);
    try { const r = await tripReceiptApi(trip.id); setReceipt(r); return r; } catch { return null; } finally { setBusy(false); }
  };
  const name = `Vizito-trip-invoice-${trip.trip_number}.pdf`;
  const view = async () => { await load(); setOpen(true); };
  const download = async () => { saveBlob(pdfOf(trip, invoiceView(trip, await load())), name); toast.success('Trip invoice downloaded'); };
  const print = () => {
    let w: Window;
    try { w = openDocWindow(); } catch (e) { toast.error((e as Error).message); return; }
    renderDocWindow(w, `Trip invoice ${trip.trip_number}`, invoicePages(glassOf(trip, invoiceView(trip, receipt))), true);
  };
  const share = async () => {
    const title = `Trip invoice ${trip.trip_number}`;
    try {
      const file = new File([pdfOf(trip, invoiceView(trip, receipt))], name, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ title, files: [file] }); return; }
      const url = `${window.location.origin}/ambulance-trips?open=${encodeURIComponent(trip.id)}`;
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast.success('Invoice link copied. It opens after signing in to Vizito.');
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.error('Could not share the invoice. Download the PDF instead.'); }
  };
  const v = open ? invoiceView(trip, receipt) : null;

  return (
    <>
      <button type="button" className="amb2-btn amb2-btn--ghost" onClick={() => void view()} disabled={busy}><FileText size={15} aria-hidden="true" />{busy ? 'Loading…' : 'View trip invoice'}</button>
      <button type="button" className="amb2-btn amb2-btn--ghost" onClick={() => void download()} disabled={busy}><Download size={15} aria-hidden="true" />Download PDF</button>
      {v && (
        <VizitoDialog title="Trip invoice" className="amb2-inv-dialog" onClose={() => setOpen(false)} footer={<>
          <button type="button" className="amb2-inv-btn" onClick={() => void share()}><Share2 size={15} aria-hidden="true" />Share</button>
          <button type="button" className="amb2-inv-btn" onClick={print}><Printer size={15} aria-hidden="true" />Print</button>
          <button type="button" className="amb2-inv-btn is-primary" onClick={() => void download()}><Download size={15} aria-hidden="true" />Download PDF</button>
        </>}>
          <header><h2>Trip invoice</h2><p>{trip.trip_number}</p></header>
          <section className="amb2-inv">
            <div className="amb2-inv-agency"><b>{v.agency}</b>{v.agencyAddress && <p>{v.agencyAddress}</p>}{v.agencyPhone && <p>{v.agencyPhone}</p>}</div>
            <dl className="amb2-inv-facts">{v.facts.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}</dl>
            <dl className="amb2-inv-lines">
              {v.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{rupees(l.amount)}</dd></div>)}
              <div className="is-total"><dt>Total paid</dt><dd>{rupees(v.total)}</dd></div>
              <div className="is-quiet"><dt>Payment</dt><dd>{v.payment}{v.paidAt ? `, ${v.paidAt}` : ''}</dd></div>
              {v.refund && <div className="is-refund"><dt>{v.refund.text}</dt><dd>{rupees(v.refund.amount)}</dd></div>}
            </dl>
          </section>
        </VizitoDialog>
      )}
    </>
  );
}
