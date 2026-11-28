import { paymentMethodLabel } from '../../../utils/paymentLabels';
import { dedupeAddressParts } from '../../../utils/address';
import type { HcOrder } from '../../../services/homecareHelper';

// Print-ready Home Care receipt / booking slip (A4 and phone width, black-and-white safe).
// Only real HcOrder fields are shown; anything missing is left out.

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const stamp = (v: string) => new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const day = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const t12 = (v?: string | null) => {
  if (!v) return '';
  const [h, m] = v.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export function careReceiptHtml(o: HcOrder): string {
  const refunded = o.payment_status === 'REFUNDED' || o.refund?.status === 'REFUNDED';
  const paid = o.payment_status === 'PAID' || refunded;
  const title = paid ? 'Payment receipt' : 'Booking slip';
  const status = refunded ? 'REFUNDED' : paid ? 'PAID' : 'PENDING';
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

  const visits = o.visits.map(v => `<li>${esc(day(v.date))}${v.start_time ? ` · ${esc(t12(v.start_time))}${v.end_time ? `–${esc(t12(v.end_time))}` : ''}` : ''}</li>`).join('');

  const payRows = o.payments.map(p => {
    const cells = [
      ['Method', paymentMethodLabel(p.method)],
      ['Transaction ID', p.transaction_number],
      ['Reference', p.payment_reference],
      ['Receipt no.', p.receipt_number],
      ['Paid at', p.paid_at ? stamp(p.paid_at) : null],
      ['Status', p.status === 'REFUNDED' || refunded ? 'Refunded' : 'Paid'],
    ].filter(([, v]) => v);
    return `<div class="pay">${cells.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
  }).join('');

  const totals = [
    `<div><span>Subtotal (${esc(o.sessions)} ${unit}${o.sessions === 1 ? '' : 's'} × ${esc(inr(rate))})</span><b>${esc(inr(subtotal))}</b></div>`,
    o.cancellation_fee ? `<div><span>Late cancellation fee kept</span><b>${esc(inr(o.cancellation_fee))}</b></div>` : '',
    refund ? `<div class="neg"><span>Refunded${o.refund?.at ? ` on ${esc(stamp(o.refund.at))}` : ''}</span><b>− ${esc(inr(refund))}</b></div>` : '',
  ].join('');
  const bigLabel = refunded ? 'Net paid' : paid ? 'Amount paid' : 'Amount due';
  const bigValue = refunded ? Math.max(0, (paidAmount || subtotal) - refund) : paid ? (paidAmount || subtotal) : subtotal;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vizito ${esc(title)} ${esc(o.order_number)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef3f1;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a}
.sheet{max-width:794px;margin:24px auto;background:#fff;border:1px solid #dfe8e4;border-radius:14px;overflow:hidden}
.top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding:28px 32px 20px;border-bottom:4px solid #0f5d52}
.brand{font-size:26px;font-weight:900;letter-spacing:-.03em;color:#0f5d52}.brand i{font-style:normal;color:#e8590c}
.brand small{display:block;font-size:11px;font-weight:600;letter-spacing:0;color:#64748b}
.doc{text-align:right}.doc h1{margin:0;font-size:20px;color:#0b3b36}.doc p{margin:2px 0 0;color:#475569;font-size:12.5px}
.stamp{display:inline-block;margin-top:8px;border:2px solid currentColor;border-radius:6px;padding:2px 10px;font-weight:900;letter-spacing:.12em;font-size:12px;transform:rotate(-3deg)}
.s-PAID{color:#0f7a4f}.s-REFUNDED{color:#b45309}.s-PENDING{color:#e8590c}
.body{padding:24px 32px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:22px}
.parties div{border:1px solid #e3eae7;border-radius:10px;padding:12px 14px}
.parties span,.lbl{display:block;color:#64748b;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.parties b{display:block;margin-top:2px;font-size:15px;color:#0b3b36}.parties p{margin:2px 0 0;color:#475569;font-size:12.5px}
table{width:100%;border-collapse:collapse;margin-bottom:18px}th{background:#f2faf6;color:#0b3b36;text-align:left;font-size:11.5px;letter-spacing:.03em;text-transform:uppercase;padding:9px 12px}
td{padding:12px;border-bottom:1px solid #e3eae7;vertical-align:top}td.n,th.n{text-align:right;white-space:nowrap}
td ul{margin:6px 0 0;padding-left:16px;color:#475569;font-size:12.5px}td strong{color:#0b3b36}td small{color:#64748b}
.sum{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:20px;align-items:start;margin-bottom:20px}.sum .pay{grid-template-columns:1fr 1fr;margin:0}.box{width:100%;border:1px solid #e3eae7;border-radius:10px;overflow:hidden}
.box>div{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:9px 14px;font-size:13px}.box>div span{color:#475569}.box .neg b{color:#b45309}
.box .big{background:#0f5d52;color:#fff;padding:14px}.box .big span{color:#d7efe7;font-weight:700}.box .big b{font-size:22px}
.pay{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 16px;border:1px dashed #cfdad6;border-radius:10px;padding:12px 14px;margin-bottom:10px}
.pay span{display:block;color:#64748b;font-size:11px}.pay b{display:block;font-size:12.5px;overflow-wrap:anywhere;color:#0f172a}
.foot{padding:16px 32px 24px;border-top:1px solid #e3eae7;color:#64748b;font-size:12px}.foot p{margin:4px 0}.foot b{color:#0b3b36}
.actions{max-width:794px;margin:0 auto 24px;text-align:right}.actions button{border:0;border-radius:8px;background:#e8590c;color:#fff;font-weight:800;padding:11px 18px;cursor:pointer}
@media (max-width:600px){.sum{grid-template-columns:1fr}.sheet{margin:0;border-radius:0;border:0}.top,.body,.foot{padding-left:16px;padding-right:16px}.top{flex-direction:column}.doc{text-align:left}
.parties{grid-template-columns:1fr}.pay{grid-template-columns:1fr 1fr}th.h,td.h{display:none}.actions{padding:0 16px 16px}.actions button{width:100%}}
@media print{body{background:#fff}.sheet{margin:0;border:0;border-radius:0}.actions{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:12mm}}
</style></head><body>
<main class="sheet">
<header class="top">
  <div class="brand">vizit<i>o</i><small>Your Health. Connected.</small></div>
  <div class="doc"><h1>${esc(title)}</h1><p>No. <b>${esc(receiptNo)}</b></p><p>${esc(stamp(issued))}</p><span class="stamp s-${status}">${status}</span></div>
</header>
<section class="body">
  <div class="parties">
    <div><span>Billed to</span><b>${esc(o.patient_name || 'Patient')}</b>${address ? `<p>${esc(address)}</p>` : ''}</div>
    <div><span>Service provider</span><b>${esc(o.agency_name || 'Home care agency')}</b>${o.agency_phone ? `<p>Phone ${esc(o.agency_phone)}</p>` : ''}${o.category_label ? `<p>${esc(o.category_label)}</p>` : ''}</div>
  </div>
  <table>
    <thead><tr><th>Service</th><th class="n h">Qty</th><th class="n h">Rate</th><th class="n">Amount</th></tr></thead>
    <tbody><tr>
      <td><strong>${esc(o.service_name)}</strong>${duration ? `<br><small>${esc(duration)}</small>` : ''}${visits ? `<ul>${visits}</ul>` : ''}</td>
      <td class="n h">${esc(o.sessions)}</td><td class="n h">${esc(inr(rate))}</td><td class="n"><strong>${esc(inr(subtotal))}</strong></td>
    </tr></tbody>
  </table>
  <div class="sum"><div>${payRows ? `<span class="lbl" style="margin-bottom:6px">Payment</span>${payRows}` : `<p class="lbl">No online payment recorded yet.</p>`}</div><div class="box">${totals}<div class="big"><span>${bigLabel}</span><b>${esc(inr(bigValue))}</b></div></div></div>
</section>
<footer class="foot">
  <p>Booking ID <b>${esc(o.order_number)}</b> · Booked on ${esc(stamp(o.created_at))}</p>
  <p>Full refund if you cancel before the professional sets out; after that, half of one visit (max ₹300) is kept.</p>
  <p>Computer-generated receipt, no signature required.</p>
</footer>
</main>
<div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div>
</body></html>`;
}
