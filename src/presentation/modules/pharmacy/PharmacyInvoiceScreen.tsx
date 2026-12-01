import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2, ClipboardList, Coins, CreditCard, Download, Globe, Headphones,
  Info, MapPin, Phone, Printer, RefreshCw, Share2, Store, User, XCircle,
} from 'lucide-react';
import apiClient from '../../../services/index';
import { mediaUrl } from '../../../services/businessImage';
import { paymentMethodLabel } from '../../../utils/paymentLabels';
import { GLASS_LOGO, invoicePages, openDocWindow, renderDocWindow } from '../../../utils/glassDocs';
import { pharmacyInvoiceToDoc, rupeesInWords, type PharmacyInvoice } from './pharmacyInvoiceDoc';
import { notifySuccess } from '../../../utils/feedback';
import './PharmacyInvoiceScreen.css';

export { rupeesInWords };

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (d: string | null | undefined, time = true) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : null);
const mmyy = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: '2-digit', year: '2-digit' }) : '—');
const shortId = (id: string) => id.slice(0, 8).toUpperCase();
const cleanRef = (v: string | null | undefined) => (v && !/^VZT-SIM-/i.test(v) ? v : null);

function GlassBackground() {
  return (
    <svg className="pinv-bg" viewBox="0 0 794 1123" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="pinv-bg-base" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e3f7f6" />
          <stop offset=".35" stopColor="#f6fdfd" />
          <stop offset=".7" stopColor="#f2fbfb" />
          <stop offset="1" stopColor="#dcf4f3" />
        </linearGradient>
        <linearGradient id="pinv-bg-wave" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8fe0db" stopOpacity=".55" />
          <stop offset="1" stopColor="#1fb3ad" stopOpacity=".75" />
        </linearGradient>
        <linearGradient id="pinv-bg-wave2" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c9f1ee" stopOpacity=".7" />
          <stop offset="1" stopColor="#5fd0ca" stopOpacity=".55" />
        </linearGradient>
        <filter id="pinv-bg-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="38" /></filter>
        <filter id="pinv-bg-softer" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14" /></filter>
      </defs>
      <rect width="794" height="1123" fill="url(#pinv-bg-base)" />
      <ellipse cx="90" cy="60" rx="260" ry="150" fill="#7fdcd6" opacity=".45" filter="url(#pinv-bg-soft)" />
      <ellipse cx="720" cy="40" rx="260" ry="130" fill="#9fe6e1" opacity=".55" filter="url(#pinv-bg-soft)" />
      <ellipse cx="420" cy="430" rx="330" ry="200" fill="#c4efec" opacity=".55" filter="url(#pinv-bg-soft)" />
      <ellipse cx="60" cy="760" rx="200" ry="260" fill="#aeeae6" opacity=".45" filter="url(#pinv-bg-soft)" />
      <ellipse cx="760" cy="700" rx="200" ry="260" fill="#b5ece8" opacity=".45" filter="url(#pinv-bg-soft)" />
      <path d="M-20 170 C 160 90, 330 250, 540 150 S 820 90, 830 120 L 830 -20 L -20 -20 Z" fill="#ffffff" opacity=".35" filter="url(#pinv-bg-softer)" />
      <path d="M260 0 C 340 70, 470 95, 600 40 S 760 -10, 800 30 L 800 0 Z" fill="#bff0ec" opacity=".55" />
      <path d="M-10 1010 C 150 1060, 330 990, 480 1040 S 720 1100, 810 1030 L 810 1130 L -10 1130 Z" fill="url(#pinv-bg-wave2)" />
      <path d="M-10 1075 C 180 1110, 360 1050, 540 1090 S 740 1105, 810 1060 L 810 1130 L -10 1130 Z" fill="url(#pinv-bg-wave)" />
      <path d="M520 1123 C 620 1080, 700 1040, 800 960 L 800 1123 Z" fill="#14a39d" opacity=".55" filter="url(#pinv-bg-softer)" />
    </svg>
  );
}

/**
 * Patient pharmacy tax invoice (glass PDF design). Every field comes from
 * GET /orders/:id/mine/invoice; missing fields are left out, never invented.
 */
export default function PharmacyInvoiceScreen() {
  const { id = '' } = useParams();
  const [inv, setInv] = useState<PharmacyInvoice | null>(null);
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

  const downloadPdf = () => {
    if (!inv) return;
    try {
      setNote('');
      const w = openDocWindow();
      renderDocWindow(w, docName, invoicePages(pharmacyInvoiceToDoc(inv)));
    } catch (e) {
      setNote((e as Error).message || 'Allow pop-ups to download the PDF.');
    }
  };

  const print = () => {
    const doc = document.querySelector('.pinv-doc'); if (!doc) return;
    const holder = document.createElement('div');
    holder.id = 'pinv-print';
    holder.className = 'pinv';
    // Avoid duplicate SVG <defs> IDs with the hidden #root copy when printing.
    holder.innerHTML = doc.outerHTML.replace(/pinv-bg-/g, 'pinv-pr-');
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
      else { await navigator.clipboard.writeText(url); setNote('Invoice link copied. It opens after signing in to Vizito.'); notifySuccess('Invoice link copied'); }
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
  const paid = !refund && inv.payment.status === 'PAID';
  const statusText = refund ? 'Refunded' : paid ? 'Paid' : inv.payment.status;
  const payRef = cleanRef(inv.payment.reference);
  const refundRef = cleanRef(inv.refund?.reference);
  const pharmacyAddress = [ph.address, ph.pincode && !ph.address?.includes(ph.pincode) ? ph.pincode : null].filter(Boolean).join(' – ');
  const deliveryAddress = delivered && inv.delivery.address ? `${inv.delivery.address}${inv.delivery.pincode && !inv.delivery.address.includes(inv.delivery.pincode) ? ` – ${inv.delivery.pincode}` : ''}` : '';
  const generated = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <div className="pinv">
      {crumbs}
      <header className="pinv-top">
        <h1>{refund ? 'Refund note' : 'Order invoice'}</h1>
        <div className="pinv-actions">
          <button type="button" onClick={share}><Share2 aria-hidden="true" />Share</button>
          <button type="button" onClick={downloadPdf}><Download aria-hidden="true" />Download PDF</button>
          <button type="button" onClick={print}><Printer aria-hidden="true" />Print</button>
          <Link to="/help" className="pinv-help"><Headphones aria-hidden="true" />Need help with this order?</Link>
        </div>
      </header>
      {note && <p className="pinv-note" role="status">{note}</p>}

      <article className="pinv-doc pinv-glass-page" aria-label={refund ? 'Refund note' : 'Tax invoice'}>
        <GlassBackground />
        <div className="pinv-glass-sheet">
          <header className="pinv-glass-top">
            <div className="pinv-glass-brand">
              <div className="pinv-glass-mark"><img src={GLASS_LOGO} alt="" /><strong>Vizito</strong></div>
              <small>Your Health. Connected.</small>
            </div>
            <div className="pinv-glass-doctype">
              <div className="pinv-glass-box pinv-glass-pill">{refund ? 'Refund Note' : 'Pharmacy Invoice'}</div>
              <div className="pinv-glass-ref">{inv.invoice_number ? `${refund ? 'Original Invoice' : 'Invoice No'}: ${inv.invoice_number}` : `Order No: #${shortId(inv.order_id)}`}</div>
            </div>
          </header>

          <section className="pinv-glass-box pinv-glass-hero">
            <div className="pinv-hero-main">
              <span className={`pinv-hero-badge ${refund ? 'is-refund' : 'is-paid'}`} aria-hidden="true">
                {refund ? <XCircle /> : <CheckCircle2 />}
              </span>
              <span className="pinv-hero-div" aria-hidden="true" />
              <div>
                <h2 className="pinv-title">{refund ? 'REFUND NOTE (CANCELLED ORDER)' : 'TAX INVOICE'}</h2>
                <p className="pinv-hero-sub">
                  {[
                    !refund && inv.invoice_date ? `Invoice Date: ${when(inv.invoice_date)}` : null,
                    `Order #${shortId(inv.order_id)}`,
                    delivered ? 'Home delivery' : 'Store pickup',
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            {(refund ? inv.refund?.amount ?? t.total : t.total) != null && (
              <div className="pinv-hero-total">
                <span className={`pinv-pill ${refund ? 'is-refund' : 'is-paid'}`}>{statusText}</span>
                <small>{refund ? 'Refund Amount' : 'Grand Total'}</small>
                <strong>{inr(refund ? (inv.refund?.amount ?? t.total) : t.total)}</strong>
              </div>
            )}
          </section>

          <div className="pinv-glass-grid">
            <section className="pinv-glass-box pinv-glass-card">
              <h3><Store aria-hidden="true" />Pharmacy</h3>
              <div className="pinv-brand">
                {logo ? <img src={logo} alt="" /> : <span className="pinv-logo" aria-hidden="true">{(ph.name || 'P').slice(0, 1)}</span>}
                <div>
                  <h4>{ph.name}</h4>
                  <p className="pinv-sub">{ph.branch_name && ph.branch_name !== ph.name ? ph.branch_name : 'A Vizito partner pharmacy'}</p>
                </div>
              </div>
              {pharmacyAddress && <p className="pinv-line"><MapPin aria-hidden="true" /><span>{pharmacyAddress}</span></p>}
              {ph.phone && <p className="pinv-line"><Phone aria-hidden="true" /><span>{ph.phone}</span></p>}
              {(ph.gstin || ph.drug_licence_20 || ph.drug_licence_21 || ph.pharmacist) && (
                <dl className="pinv-kv">
                  {ph.gstin && <><dt>GSTIN</dt><dd>{ph.gstin}</dd></>}
                  {ph.drug_licence_20 && <><dt>Form 20 (Retail) No.</dt><dd>{ph.drug_licence_20}</dd></>}
                  {ph.drug_licence_21 && <><dt>Form 21 No.</dt><dd>{ph.drug_licence_21}</dd></>}
                  {ph.pharmacist && <><dt>Pharmacist</dt><dd>{ph.pharmacist.name}{ph.pharmacist.registration_number ? ` · Reg. No. ${ph.pharmacist.registration_number}` : ''}{ph.pharmacist.council ? ` (${ph.pharmacist.council})` : ''}</dd></>}
                </dl>
              )}
            </section>

            <section className="pinv-glass-box pinv-glass-card">
              <h3><User aria-hidden="true" />Billed to (patient)</h3>
              <p className="pinv-strong">{inv.patient.name}</p>
              {(inv.patient.age != null || inv.patient.gender) && <p className="pinv-sub">{[inv.patient.age != null ? `${inv.patient.age} yrs` : null, inv.patient.gender].filter(Boolean).join(' · ')}</p>}
              {inv.patient.mobile_masked && <p className="pinv-line"><Phone aria-hidden="true" /><span>+91 {inv.patient.mobile_masked}</span></p>}
              {deliveryAddress && <p className="pinv-line"><MapPin aria-hidden="true" /><span><b>Delivery address:</b> {deliveryAddress}</span></p>}
              <dl className="pinv-kv">
                <dt>Order No.</dt><dd>#{shortId(inv.order_id)}</dd>
                <dt>Order ID</dt><dd>{inv.order_id}</dd>
                <dt>Fulfilment</dt><dd>{delivered ? 'Home delivery' : 'Store pickup'}</dd>
                {!refund && inv.delivery.delivered_at && <><dt>{delivered ? 'Delivered on' : 'Collected on'}</dt><dd>{when(inv.delivery.delivered_at)}</dd></>}
                {inv.prescriber?.name && <><dt>Prescribing doctor</dt><dd>{inv.prescriber.name}</dd></>}
                {inv.prescriber?.registration_number && <><dt>Doctor Reg. No.</dt><dd>{inv.prescriber.registration_number}</dd></>}
                {inv.prescriber?.prescription_number && <><dt>Prescription Ref.</dt><dd>{inv.prescriber.prescription_number}</dd></>}
              </dl>
            </section>
          </div>

          {refund ? (
            <section className="pinv-glass-box pinv-glass-card">
              <h3><Info aria-hidden="true" />Refund summary</h3>
              <p className="pinv-refund-banner">
                <span>Order cancelled</span>
                <span><RefreshCw aria-hidden="true" />Refunded {inv.refund?.amount != null ? inr(inv.refund.amount) : ''} on {when(inv.refund?.refunded_at || null, false)}</span>
              </p>
              <p className="pinv-refund-info">No medicines were dispensed for this order. The full amount was refunded to your original payment method.</p>
              <dl className="pinv-kv pinv-kv-notop">
                <dt>Order amount</dt><dd>{inr(t.total)}</dd>
                <dt>Refund amount</dt><dd className="is-green">{inr(inv.refund?.amount)}</dd>
                {inv.refund?.refunded_at && <><dt>Refunded on</dt><dd>{when(inv.refund.refunded_at)}</dd></>}
                <dt>Refund mode</dt><dd>{paymentMethodLabel(inv.payment.method) || inv.payment.method}</dd>
                {refundRef && <><dt>Refund reference</dt><dd>{refundRef}</dd></>}
                {inv.refund?.reason && <><dt>Reason</dt><dd>{inv.refund.reason}</dd></>}
              </dl>
            </section>
          ) : (
            <section className="pinv-glass-box pinv-glass-card">
              <h3><ClipboardList aria-hidden="true" />Medicines ({inv.items.length})</h3>
              <div className="pinv-table-wrap">
                <table className="pinv-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Medicine</th>
                      <th className="c">Qty</th>
                      <th className="num">Unit price</th>
                      <th className="num">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.items.map((it, i) => {
                      const meta = [
                        [it.strength, it.form].filter(Boolean).join(' · '),
                        it.manufacturer,
                        it.pack,
                        it.batch ? `Batch: ${it.batch}` : null,
                        it.expiry ? `Exp: ${mmyy(it.expiry)}` : null,
                        it.hsn ? `HSN: ${it.hsn}` : null,
                        it.mrp != null ? `MRP: ${inr(it.mrp)}` : null,
                        it.gst_rate != null ? `GST ${it.gst_rate}%: ${inr((it.cgst || 0) + (it.sgst || 0))}` : null,
                      ].filter(Boolean).join(' · ');
                      return (
                        <tr key={`${it.name}-${it.batch}-${i}`}>
                          <td>{i + 1}</td>
                          <td>
                            <div className="pinv-med-name">{it.rx && <span className="pinv-rx" title="Prescription medicine">Rx</span>}{it.name}</div>
                            {meta && <small className="pinv-med-meta">{meta}</small>}
                          </td>
                          <td className="c">{it.qty}</td>
                          <td className="num">{inr(it.unit_price)}</td>
                          <td className="num"><b>{inr(it.total ?? (it.unit_price != null ? it.unit_price * it.qty : null))}</b></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="pinv-cards" aria-label="Medicines">
                {inv.items.map((it, i) => (
                  <li key={`${it.name}-${i}`}>
                    <p className="pinv-card-head">{it.rx && <span className="pinv-rx">Rx</span>}<b>{it.name}</b><b className="num">{inr(it.total)}</b></p>
                    {it.manufacturer && <p className="pinv-muted">{it.manufacturer}</p>}
                    <p className="pinv-facts">{[it.hsn && `HSN: ${it.hsn}`, it.batch && `Batch: ${it.batch}`, it.expiry && `Exp: ${mmyy(it.expiry)}`, it.pack && `Pack: ${it.pack}`, `Qty: ${it.qty}`, it.unit_price != null && `Rate: ${inr(it.unit_price)}`, it.gst_rate != null && `GST ${it.gst_rate}%: ${inr((it.cgst || 0) + (it.sgst || 0))}`].filter(Boolean).join('  ·  ')}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="pinv-bottom">
            <section className="pinv-glass-box pinv-glass-card">
              <h3><CreditCard aria-hidden="true" />Payment details</h3>
              <dl className="pinv-kv pinv-kv-notop">
                <dt>Payment status</dt><dd><span className={`pinv-pill ${refund ? 'is-refund' : 'is-paid'}`}>{statusText}</span></dd>
                <dt>Payment mode</dt><dd>{paymentMethodLabel(inv.payment.method) || inv.payment.method}</dd>
                {inv.payment.paid_at && <><dt>Payment date</dt><dd>{when(inv.payment.paid_at)}</dd></>}
                {payRef && <><dt>Reference</dt><dd>{payRef}</dd></>}
              </dl>
              {!refund && t.total != null && (
                <div className="pinv-words">
                  <span>Amount in words</span>
                  <b>{rupeesInWords(t.total)}</b>
                </div>
              )}
            </section>

            <section className="pinv-glass-box pinv-glass-card pinv-totals-card">
              <h3><Coins aria-hidden="true" />{refund ? 'Refund totals' : 'Invoice summary'}</h3>
              <div className="pinv-totals-list">
                {t.subtotal != null && <div className="pinv-sum"><span>Subtotal</span><b>{inr(t.subtotal)}</b></div>}
                {!!t.discount && <div className="pinv-sum is-green"><span>Discount</span><b>- {inr(t.discount)}</b></div>}
                {hasGst && t.taxable != null && <div className="pinv-sum"><span>Taxable amount</span><b>{inr(t.taxable)}</b></div>}
                {hasGst && (gstByRate.size ? [...gstByRate.entries()].sort((a, b) => a[0] - b[0]).flatMap(([rate, half]) => [
                  <div className="pinv-sum" key={`c${rate}`}><span>CGST @ {rate / 2}%</span><b>{inr(half)}</b></div>,
                  <div className="pinv-sum" key={`s${rate}`}><span>SGST @ {rate / 2}%</span><b>{inr(half)}</b></div>,
                ]) : <>
                  <div className="pinv-sum"><span>CGST</span><b>{inr(t.cgst)}</b></div>
                  <div className="pinv-sum"><span>SGST</span><b>{inr(t.sgst)}</b></div>
                </>)}
                {!hasGst && !refund && <div className="pinv-sum pinv-muted"><span>GST</span><b>Included in MRP</b></div>}
                {!!t.delivery_fee && <div className="pinv-sum"><span>Delivery fee</span><b>{inr(t.delivery_fee)}</b></div>}
                {Math.abs(roundOff) >= 0.01 && Math.abs(roundOff) < 1 && (
                  <div className="pinv-sum"><span>Round-off</span><b>{roundOff > 0 ? '' : '- '}{inr(Math.abs(roundOff))}</b></div>
                )}
              </div>
              <div className="pinv-grand">
                <span>{refund ? 'Refund amount' : 'Grand total'}</span>
                <b>{inr(refund ? (inv.refund?.amount ?? t.total) : t.total)}</b>
              </div>
            </section>
          </div>

          <section className="pinv-glass-box pinv-glass-notes">
            <ul>
              <li>Medicines once sold are returned only as per the store’s return policy.</li>
              {!refund && <li>Check batch and expiry on delivery.</li>}
              {ph.pharmacist && (
                <li>Dispensed under the supervision of <b>{ph.pharmacist.name}</b>{ph.pharmacist.registration_number ? ` (Reg. No. ${ph.pharmacist.registration_number}${ph.pharmacist.council ? `, ${ph.pharmacist.council}` : ''})` : ''}.</li>
              )}
              <li>This is a computer-generated {refund ? 'note' : 'invoice'} and does not need a physical signature.</li>
            </ul>
          </section>

          <footer className="pinv-glass-foot">
            <div className="pinv-foot-brand"><img src={GLASS_LOGO} alt="" />Vizito</div>
            <span><Globe aria-hidden="true" />www.vizito.in</span>
            <span className="pinv-foot-gen">Generated {generated}</span>
          </footer>
        </div>
      </article>
    </div>
  );
}
