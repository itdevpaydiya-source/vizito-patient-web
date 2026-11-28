import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Download, Headphones, Info, MapPin, Phone, Printer, RefreshCw, Share2, ShieldCheck, Stethoscope, Truck, Store, User, XCircle } from 'lucide-react';
import apiClient from '../../../services/index';
import { mediaUrl } from '../../../services/businessImage';
import { paymentMethodLabel } from '../../../utils/paymentLabels';
import './PharmacyInvoiceScreen.css';

/**
 * Patient pharmacy tax invoice (ChatGPT design approved 28 Nov). Every field comes from
 * GET /orders/:id/mine/invoice (the pharmacy bill behind the order); a field the pharmacy never
 * gave is left out, never invented. A cancelled + refunded order shows the refund note instead.
 */
interface InvoiceItem { name: string; strength: string | null; form: string | null; manufacturer: string | null; rx: boolean; hsn: string | null; batch: string | null; expiry: string | null; pack: string | null; qty: number; mrp: number | null; unit_price: number | null; taxable: number | null; gst_rate: number | null; cgst: number | null; sgst: number | null; total: number | null }
interface Invoice {
  kind: 'INVOICE' | 'REFUND'; order_id: string; invoice_number: string | null; invoice_date: string | null;
  pharmacy: { name: string; branch_name: string | null; address: string | null; pincode: string | null; phone: string | null; logo_url: string | null; gstin: string | null; drug_licence_20: string | null; drug_licence_21: string | null; pharmacist: { name: string; registration_number: string | null; council: string | null } | null };
  patient: { name: string; age: number | null; gender: string | null; mobile_masked: string | null };
  delivery: { type: string; address: string | null; pincode: string | null; delivered_at: string | null };
  payment: { method: string; status: string; reference: string | null; paid_at: string | null };
  prescriber: { name: string | null; registration_number: string | null; council: string | null; prescription_number: string | null } | null;
  items: InvoiceItem[];
  totals: { subtotal: number | null; discount: number | null; taxable: number | null; cgst: number | null; sgst: number | null; delivery_fee: number | null; total: number | null };
  refund: { amount: number | null; refunded_at: string; reference: string | null; reason: string | null; cancelled_by: string | null } | null;
}

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (d: string | null | undefined, time = true) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : null);
const mmyy = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { month: '2-digit', year: '2-digit' }) : '—');
const shortId = (id: string) => id.slice(0, 8).toUpperCase();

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

export default function PharmacyInvoiceScreen() {
  const { id = '' } = useParams();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setError(''); setInv(null);
    apiClient.get(`/orders/${encodeURIComponent(id)}/mine/invoice`)
      .then((r) => { if (live) setInv(r.data); })
      .catch((e) => { if (live) setError(e?.response?.status === 404 ? 'This invoice was not found.' : 'The invoice could not be loaded. Please try again.'); });
    return () => { live = false; };
  }, [id, tick]);

  const refund = inv?.kind === 'REFUND';
  const docName = inv ? `${refund ? 'Refund note' : 'Invoice'} ${inv.invoice_number || shortId(inv.order_id)} - ${inv.pharmacy.name}` : 'Invoice';
  // Download PDF / Print use the browser's print dialog ("Save as PDF"), the same as other Vizito documents.
  // The app shell scrolls inside a clipped container, so print a body-level copy of the invoice only.
  const print = () => {
    const doc = document.querySelector('.pinv-doc'); if (!doc) return;
    const holder = document.createElement('div'); holder.id = 'pinv-print'; holder.className = 'pinv'; holder.innerHTML = doc.outerHTML;
    document.body.appendChild(holder); document.body.classList.add('pinv-printing');
    const t = document.title; document.title = docName;
    const done = () => { holder.remove(); document.body.classList.remove('pinv-printing'); document.title = t; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(() => { if (document.body.contains(holder) && !window.matchMedia('print').matches) done(); }, 1500);
  };
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: docName, url });
      else { await navigator.clipboard.writeText(url); setNote('Invoice link copied. It opens after signing in to Vizito.'); }
    } catch { /* share sheet closed */ }
  };

  const crumbs = (
    <nav className="pinv-crumbs" aria-label="Breadcrumb">
      <Link to="/pharmacy-orders">Pharmacy orders</Link><span aria-hidden="true">›</span>
      <Link to={`/pharmacy-orders/${id}`}>Order #{shortId(id)}</Link><span aria-hidden="true">›</span>
      <strong aria-current="page">{refund ? 'Refund note' : 'Invoice'}</strong>
    </nav>
  );

  if (error) return <div className="pinv">{crumbs}<div className="pinv-state" role="alert"><XCircle aria-hidden="true" /><p>{error}</p><button type="button" onClick={() => setTick((t) => t + 1)}><RefreshCw aria-hidden="true" />Retry</button></div></div>;
  if (!inv) return <div className="pinv">{crumbs}<div className="pinv-state" role="status" aria-busy="true"><p>Loading your invoice…</p></div></div>;

  const ph = inv.pharmacy, t = inv.totals;
  const hasGst = (t.cgst || 0) + (t.sgst || 0) > 0;
  const gstByRate = new Map<number, number>();
  for (const it of inv.items) if (it.gst_rate && (it.cgst || it.sgst)) gstByRate.set(it.gst_rate, (gstByRate.get(it.gst_rate) || 0) + (it.cgst || 0));
  const roundOff = t.total != null ? Math.round((t.total - ((t.taxable && hasGst ? t.taxable + (t.cgst || 0) + (t.sgst || 0) : (t.subtotal || 0) - (t.discount || 0)) + (t.delivery_fee || 0))) * 100) / 100 : 0;
  const logo = mediaUrl(ph.logo_url);
  const delivered = inv.delivery.type === 'DELIVERY';

  return (
    <div className="pinv">
      {crumbs}
      <header className="pinv-top">
        <h1>{refund ? 'Refund note' : 'Order invoice'}</h1>
        <div className="pinv-actions">
          <button type="button" onClick={share}><Share2 aria-hidden="true" />Share</button>
          <button type="button" onClick={print}><Download aria-hidden="true" />Download PDF</button>
          <button type="button" onClick={print}><Printer aria-hidden="true" />Print</button>
          <Link to="/help" className="pinv-help"><Headphones aria-hidden="true" />Need help with this order?</Link>
        </div>
      </header>
      {note && <p className="pinv-note" role="status">{note}</p>}

      <article className="pinv-doc" aria-label={refund ? 'Refund note' : 'Tax invoice'}>
        <section className="pinv-seller">
          <div className="pinv-brand">
            {logo ? <img src={logo} alt="" /> : <span className="pinv-logo" aria-hidden="true">{ph.name.slice(0, 1)}</span>}
            <div>
              <h2>{ph.name}</h2>
              <p className="pinv-sub">A Vizito partner pharmacy</p>
              {ph.branch_name && ph.branch_name !== ph.name && <p className="pinv-branch">{ph.branch_name}</p>}
              {ph.address && <p className="pinv-line"><MapPin aria-hidden="true" />{ph.address}{ph.pincode ? ` – ${ph.pincode}` : ''}</p>}
              {ph.phone && <p className="pinv-line"><Phone aria-hidden="true" />{ph.phone}</p>}
            </div>
          </div>
          <dl className="pinv-legal">
            {ph.gstin && <><dt>GSTIN</dt><dd>{ph.gstin}</dd></>}
            {ph.drug_licence_20 && <><dt>Form 20 (Retail) No.</dt><dd>{ph.drug_licence_20}</dd></>}
            {ph.drug_licence_21 && <><dt>Form 21 No.</dt><dd>{ph.drug_licence_21}</dd></>}
            {ph.pharmacist && <><dt>Pharmacist</dt><dd>{ph.pharmacist.name}{ph.pharmacist.registration_number ? ` · Reg. No. ${ph.pharmacist.registration_number}` : ''}</dd></>}
          </dl>
        </section>

        <h3 className="pinv-title">{refund ? 'REFUND NOTE (CANCELLED ORDER)' : 'TAX INVOICE'}</h3>

        <section className="pinv-meta">
          <dl>
            {inv.invoice_number && <><dt>{refund ? 'Original invoice' : 'Invoice No.'}</dt><dd>{inv.invoice_number}</dd></>}
            {!refund && inv.invoice_date && <><dt>Invoice date &amp; time</dt><dd>{when(inv.invoice_date)}</dd></>}
            <dt>Order No.</dt><dd>#{shortId(inv.order_id)}</dd>
          </dl>
          <dl>
            <dt>Payment mode</dt><dd>{paymentMethodLabel(inv.payment.method as any) || inv.payment.method}</dd>
            <dt>Payment status</dt><dd><span className={`pinv-pill ${refund ? 'is-refund' : 'is-paid'}`}>{refund ? 'Refunded' : inv.payment.status === 'PAID' ? 'Paid' : inv.payment.status}</span></dd>
          </dl>
          <dl>
            <dt>Fulfilment</dt><dd>{delivered ? <><Truck aria-hidden="true" />Home delivery</> : <><Store aria-hidden="true" />Store pickup</>}</dd>
            {!refund && inv.delivery.delivered_at && <><dt>{delivered ? 'Delivered on' : 'Collected on'}</dt><dd><CheckCircle2 aria-hidden="true" />{when(inv.delivery.delivered_at)}</dd></>}
          </dl>
        </section>

        <section className="pinv-parties">
          <div>
            <h4><User aria-hidden="true" />Billed to (patient)</h4>
            <p className="pinv-strong">{inv.patient.name}</p>
            {(inv.patient.age != null || inv.patient.gender) && <p>{[inv.patient.age != null ? `${inv.patient.age} yrs` : null, inv.patient.gender].filter(Boolean).join(' · ')}</p>}
            {inv.patient.mobile_masked && <p>Mobile: +91 {inv.patient.mobile_masked}</p>}
          </div>
          {delivered && inv.delivery.address && (
            <div>
              <h4><MapPin aria-hidden="true" />Delivery address</h4>
              <p>{inv.delivery.address}{inv.delivery.pincode && !inv.delivery.address.includes(inv.delivery.pincode) ? ` – ${inv.delivery.pincode}` : ''}</p>
            </div>
          )}
          {inv.prescriber && (
            <div>
              <h4><Stethoscope aria-hidden="true" />Prescription details</h4>
              {inv.prescriber.name && <p>Prescribing doctor: <b>{inv.prescriber.name}</b></p>}
              {inv.prescriber.registration_number && <p>Registration No.: {inv.prescriber.registration_number}</p>}
              {inv.prescriber.prescription_number && <p>Prescription Ref.: {inv.prescriber.prescription_number}</p>}
            </div>
          )}
        </section>

        {refund ? (
          <section className="pinv-refund">
            <p className="pinv-refund-banner"><XCircle aria-hidden="true" />Order cancelled<span><RefreshCw aria-hidden="true" />Refunded {inv.refund?.amount != null ? inv.refund.amount && inr(inv.refund.amount) : ''} on {when(inv.refund?.refunded_at || null, false)}</span></p>
            <p className="pinv-refund-info"><Info aria-hidden="true" />No medicines were dispensed for this order. The full amount was refunded to your original payment method.</p>
            <dl className="pinv-refund-rows">
              <dt>Order amount</dt><dd>{inr(t.total)}</dd>
              <dt>Refund amount</dt><dd className="is-green">{inr(inv.refund?.amount)}</dd>
              <dt>Refunded on</dt><dd>{when(inv.refund?.refunded_at || null)}</dd>
              <dt>Refund mode</dt><dd>{paymentMethodLabel(inv.payment.method as any) || inv.payment.method}</dd>
              {inv.refund?.reference && <><dt>Refund reference</dt><dd>{inv.refund.reference}</dd></>}
              {inv.refund?.reason && <><dt>Reason</dt><dd>{inv.refund.reason}</dd></>}
            </dl>
          </section>
        ) : (
          <>
            <div className="pinv-table-wrap">
              <table className="pinv-table">
                <thead>
                  <tr><th>#</th><th>Medicine<small>Strength / form</small></th><th>Manufacturer</th><th>HSN</th><th>Batch No.</th><th>Exp.<small>(MM/YY)</small></th><th>Pack</th><th className="num">Qty</th><th className="num">MRP (₹)</th><th className="num">Taxable (₹)</th><th className="num">GST</th><th className="num">Line total (₹)</th></tr>
                </thead>
                <tbody>
                  {inv.items.map((it, i) => (
                    <tr key={`${it.name}-${it.batch}-${i}`}>
                      <td>{i + 1}</td>
                      <td>{it.rx && <span className="pinv-rx" title="Prescription medicine">Rx</span>}<b>{it.name}</b><small>{[it.strength, it.form].filter(Boolean).join(' · ')}</small></td>
                      <td>{it.manufacturer || '—'}</td>
                      <td>{it.hsn || '—'}</td>
                      <td>{it.batch || '—'}</td>
                      <td>{mmyy(it.expiry)}</td>
                      <td>{it.pack || '—'}</td>
                      <td className="num">{it.qty}</td>
                      <td className="num">{it.mrp == null ? '—' : inr(it.mrp).slice(1)}</td>
                      <td className="num">{it.taxable == null ? '—' : inr(it.taxable).slice(1)}</td>
                      <td className="num">{it.gst_rate == null ? '—' : `${it.gst_rate}% · ${inr((it.cgst || 0) + (it.sgst || 0)).slice(1)}`}</td>
                      <td className="num"><b>{inr(it.total).slice(1)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="pinv-cards" aria-label="Medicines">
              {inv.items.map((it, i) => (
                <li key={`${it.name}-${i}`}>
                  <p className="pinv-card-head">{it.rx && <span className="pinv-rx">Rx</span>}<b>{it.name}</b><b className="num">{inr(it.total)}</b></p>
                  {it.manufacturer && <p className="pinv-muted">{it.manufacturer}</p>}
                  <p className="pinv-facts">{[it.hsn && `HSN: ${it.hsn}`, it.batch && `Batch: ${it.batch}`, it.expiry && `Exp: ${mmyy(it.expiry)}`, it.pack && `Pack: ${it.pack}`, `Qty: ${it.qty}`, it.mrp != null && `MRP: ${inr(it.mrp)}`, it.gst_rate != null && `GST ${it.gst_rate}%: ${inr((it.cgst || 0) + (it.sgst || 0))}`].filter(Boolean).join('  ·  ')}</p>
                </li>
              ))}
            </ul>

            <section className="pinv-bottom">
              <div className="pinv-words"><h4>Amount in words</h4><p>{t.total != null ? rupeesInWords(t.total) : '—'}</p></div>
              <dl className="pinv-totals">
                <dt>Subtotal</dt><dd>{inr(t.subtotal)}</dd>
                {!!t.discount && <><dt className="is-green">Discount</dt><dd className="is-green">- {inr(t.discount)}</dd></>}
                {hasGst && <><dt>Taxable amount</dt><dd>{inr(t.taxable)}</dd></>}
                {hasGst && (gstByRate.size ? [...gstByRate.entries()].sort((a, b) => a[0] - b[0]).flatMap(([rate, half]) => [
                  <dt key={`c${rate}`}>CGST @ {rate / 2}%</dt>, <dd key={`cv${rate}`}>{inr(half)}</dd>,
                  <dt key={`s${rate}`}>SGST @ {rate / 2}%</dt>, <dd key={`sv${rate}`}>{inr(half)}</dd>,
                ]) : <><dt>CGST</dt><dd>{inr(t.cgst)}</dd><dt>SGST</dt><dd>{inr(t.sgst)}</dd></>)}
                {!hasGst && <><dt className="pinv-muted">GST</dt><dd className="pinv-muted">Included in MRP</dd></>}
                {!!t.delivery_fee && <><dt>Delivery fee</dt><dd>{inr(t.delivery_fee)}</dd></>}
                {Math.abs(roundOff) >= 0.01 && Math.abs(roundOff) < 1 && <><dt>Round-off</dt><dd>{roundOff > 0 ? '' : '- '}{inr(Math.abs(roundOff))}</dd></>}
                <dt className="pinv-grand">Grand total</dt><dd className="pinv-grand">{inr(t.total)}</dd>
              </dl>
            </section>
          </>
        )}

        <footer className="pinv-foot">
          <ul>
            <li>Medicines once sold are returned only as per the store’s return policy.</li>
            {!refund && <li>Check batch and expiry on delivery.</li>}
            <li>This is a computer-generated {refund ? 'note' : 'invoice'} and does not need a physical signature.</li>
          </ul>
          {ph.pharmacist && (
            <div className="pinv-sign">
              <ShieldCheck aria-hidden="true" />
              <p>Dispensed under the supervision of</p>
              <b>{ph.pharmacist.name}</b>
              {ph.pharmacist.registration_number && <span>Reg. No. {ph.pharmacist.registration_number}{ph.pharmacist.council ? ` (${ph.pharmacist.council})` : ''}</span>}
            </div>
          )}
        </footer>
      </article>
    </div>
  );
}
