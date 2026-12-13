import { useState } from "react";
import { toast } from "sonner";
import { Download, Printer, Share2, Star } from "lucide-react";
import { bloodError, rateBloodRequestApi, type MyBloodRequest } from "../../../services/bloodbankHelper";
import { invoicePages, openDocWindow, renderDocWindow, type InvoiceDoc } from "../../../utils/glassDocs";
import { buildPdf, saveBlob, type PdfRow } from "../../../utils/simplePdf";
import { componentLabel } from "./FindBloodScreen";

// Receipt for a blood request paid online: the processing charge and Vizito's fee, never a price for blood.
const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const when = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : null);

function view(r: MyBloodRequest) {
  const b = r.payment_breakdown!;
  const online = Math.round((b.total - b.wallet_amount) * 100) / 100;
  return {
    bank: r.bloodbank_name || "Blood bank",
    paidAt: when(r.paid_at),
    payment: b.wallet_amount <= 0 ? "Online" : online <= 0 ? "Vizito wallet" : `Vizito wallet ${money(b.wallet_amount)} + online ${money(online)}`,
    total: b.total,
    lines: [
      { label: `Processing charge: ${r.quantity} × ${componentLabel(r.component_code)}`, amount: b.charge },
      ...(b.platform_fee > 0 ? [{ label: "Vizito platform fee", amount: b.platform_fee }] : []),
    ],
    facts: ([
      ["Request number", r.request_number], ["Patient", r.patient_name], ["Blood", `${r.requested_group} · ${componentLabel(r.component_code)} · ${r.quantity} unit${r.quantity === 1 ? "" : "s"}`],
      ["Hospital", r.admitted_hospital], ["Collected", when(r.issued_at)],
    ] as [string, string | null | undefined][]).filter((x): x is [string, string] => !!x[1]),
  };
}

const pdfOf = (r: MyBloodRequest) => {
  const v = view(r);
  const rows: PdfRow[] = [
    { left: "Vizito", right: "Blood request receipt", bold: true, size: 18 },
    { left: "", right: r.request_number, size: 11 },
    { left: v.bank, bold: true, size: 14, gap: 12, rule: true },
    ...[r.bloodbank?.address, r.bloodbank?.phone].filter(Boolean).map((s): PdfRow => ({ left: s!, muted: true })),
    { left: "Request details", bold: true, size: 12, gap: 16, rule: true },
    ...v.facts.map(([k, val]): PdfRow => ({ left: k, right: val, gap: 2, muted: true })),
    { left: "Charges", bold: true, size: 12, gap: 16, rule: true },
    ...v.lines.map((l): PdfRow => ({ left: l.label, right: money(l.amount), gap: 2 })),
    { left: "Total paid", right: money(v.total), bold: true, size: 14, gap: 8, rule: true },
    { left: "Payment", right: v.payment, gap: 4, muted: true },
    ...(v.paidAt ? [{ left: "Paid on", right: v.paidAt, gap: 2, muted: true }] : []),
    { left: "This is a processing charge. Blood itself is never sold.", muted: true, size: 10, gap: 26 },
  ];
  return buildPdf(`Blood request receipt ${r.request_number}`, rows);
};

const docOf = (r: MyBloodRequest): InvoiceDoc => {
  const v = view(r);
  return {
    docType: "Blood request receipt", docIcon: "receipt", refLabel: `Request ${r.request_number}`, heroTitle: "Paid", heroTone: "paid",
    heroSubtitle: v.paidAt ? `Paid on ${v.paidAt}` : null, heroAmount: v.total, heroAmountLabel: "Total paid",
    issuer: { title: "Blood bank", name: v.bank, address: r.bloodbank?.address || null, phone: r.bloodbank?.phone || null },
    billTo: { title: "Request details", name: r.patient_name || "", facts: v.facts.filter(([k]) => k !== "Patient") },
    itemHeading: "Charges", itemHeader: "Item", items: v.lines.map((l) => ({ name: l.label, qty: 1, unitPrice: l.amount, subtotal: l.amount })),
    payment: { statusLabel: "Paid", tone: "paid", mode: v.payment, paidAt: v.paidAt, note: null },
    totals: [{ label: "Total paid", amount: v.total }],
  };
};

export function BloodReceipt({ r }: { r: MyBloodRequest }) {
  const name = `Vizito-blood-receipt-${r.request_number}.pdf`;
  const title = `Blood request receipt ${r.request_number}`;
  const download = () => { saveBlob(pdfOf(r), name); toast.success("Receipt downloaded"); };
  const print = () => {
    try { renderDocWindow(openDocWindow(), title, invoicePages(docOf(r)), true); } catch (e) { toast.error((e as Error).message); }
  };
  const share = async () => {
    try {
      const file = new File([pdfOf(r)], name, { type: "application/pdf" });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ title, files: [file] }); return; }
      const url = `${window.location.origin}/blood-requests?open=${encodeURIComponent(r.id)}`;
      if (navigator.share) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast.success("Link copied. It opens after signing in to Vizito.");
    } catch (e) { if ((e as Error).name !== "AbortError") toast.error("Could not share the receipt. Download the PDF instead."); }
  };
  return (
    <section aria-label="Receipt" className="flex flex-wrap gap-2">
      <button type="button" className="bb-btn inline-flex items-center gap-1.5" onClick={download}><Download size={15} aria-hidden />Download receipt</button>
      <button type="button" className="bb-btn inline-flex items-center gap-1.5" onClick={() => void share()}><Share2 size={15} aria-hidden />Share</button>
      <button type="button" className="bb-btn inline-flex items-center gap-1.5" onClick={print}><Printer size={15} aria-hidden />Print</button>
    </section>
  );
}

const Stars = ({ value, onPick }: { value: number; onPick?: (n: number) => void }) => (
  <div className="flex gap-1" role="group" aria-label="Rating">
    {[1, 2, 3, 4, 5].map((n) => (
      <button key={n} type="button" disabled={!onPick} aria-label={`${n} star${n === 1 ? "" : "s"}`} aria-pressed={n <= value} onClick={() => onPick?.(n)} className="grid h-11 w-11 place-items-center">
        <Star aria-hidden className={n <= value ? "h-7 w-7 fill-amber-400 text-amber-400" : "h-7 w-7 text-slate-300"} />
      </button>
    ))}
  </div>
);

export function BloodRating({ r, onRated }: { r: MyBloodRequest; onRated: () => void }) {
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (r.my_rating != null) return (
    <section aria-label="Your rating" className="rounded-xl border border-slate-200 p-3">
      <p className="text-sm font-bold">Your rating</p>
      <Stars value={r.my_rating} />
      {r.my_review && <p className="text-sm text-slate-600">{r.my_review}</p>}
    </section>
  );
  const submit = async () => {
    setBusy(true); setError("");
    try { await rateBloodRequestApi(r.id, rating, review.trim()); toast.success("Thanks for your rating"); onRated(); }
    catch (e) { setError(bloodError(e, "Could not send your rating.")); }
    finally { setBusy(false); }
  };
  return (
    <section aria-label="Rate this blood bank" className="space-y-2 rounded-xl border border-slate-200 p-3">
      <p className="text-sm font-bold">Rate {r.bloodbank_name || "this blood bank"}</p>
      <Stars value={rating} onPick={setRating} />
      <textarea aria-label="Review" maxLength={500} value={review} onChange={(e) => setReview(e.target.value)} placeholder="How was your experience? (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
      {error && <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p>}
      <button type="button" className="bb-btn bb-primary" disabled={!rating || busy} onClick={() => void submit()}>{busy ? "Sending…" : "Submit rating"}</button>
    </section>
  );
}
