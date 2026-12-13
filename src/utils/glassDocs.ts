// Vizito patient documents (appointment confirmation + payment receipt) in the approved glass design.
// Rendered as an A4 HTML page in a new window; the browser's Print dialog saves it as a PDF.
// Every value comes from the caller's real booking/payment data. Missing values are left out, never invented.
import logoImg from '../assets/vizito_logo.png';

export interface DocDoctor { name: string; photo?: string | null; qualification?: string | null; speciality?: string | null; experienceYears?: number | null }
export interface AppointmentDoc {
  bookingId: string;
  heading?: string; // defaults by state
  /** Booking state: cancelled/completed bookings must not print as confirmed. Default confirmed. */
  state?: 'confirmed' | 'completed' | 'cancelled';
  doctor: DocDoctor;
  date: string; time?: string | null; consultationType: string; fee?: number | null;
  clinic?: { name?: string | null; address?: string | null; directionsUrl?: string | null } | null;
  patient: { name: string; gender?: string | null; dateOfBirth?: string | null; phone?: string | null; email?: string | null };
  reason?: string | null;
  payment: { amount?: number | null; label: string; paid: boolean };
  tips?: string[];
}
export interface ReceiptDoc {
  receiptNumber?: string | null; bookingId: string; transactionId?: string | null; paidAt?: string | null; mode?: string | null;
  amount: number; statusLabel: string;
  doctor: string; speciality?: string | null; clinic?: string | null; date: string; time?: string | null;
  lines: { label: string; amount: number }[];
  // H11: full details on the receipt.
  patient?: string | null; bookingType?: string | null; clinicAddress?: string | null; gstin?: string | null;
}

export interface InvoiceItemRow {
  name: string;
  meta?: string | null;
  sublines?: string[];
  rx?: boolean;
  sac?: string | null;
  qty: number | string;
  unitPrice: number | null;
  subtotal: number | null;
}
export interface InvoiceParty {
  title?: string;
  icon?: string;
  name: string;
  subtitle?: string | null;
  logoUrl?: string | null;
  address?: string | null;
  phone?: string | null;
  facts?: [string, unknown][];
}
export interface InvoiceBillTo {
  title?: string;
  name?: string | null;
  details?: string | null;
  phone?: string | null;
  address?: string | null;
  addressLabel?: string | null;
  facts?: [string, unknown][];
}
export interface InvoiceTotalLine {
  label: string;
  amount?: number | null;
  text?: string | null;
  tone?: 'normal' | 'positive' | 'negative';
}
export interface InvoicePaymentRecord {
  method?: string | null;
  status?: string | null;
  paidAt?: string | null;
  transactionId?: string | null;
  reference?: string | null;
  receiptNumber?: string | null;
  amount?: number | null;
}
export interface InvoiceDoc {
  docType: string;
  docIcon?: string;
  refLabel: string;
  heroTitle: string;
  heroSubtitle?: string | null;
  heroTone?: 'paid' | 'warn' | 'refund';
  statusBadge?: string | null;
  heroAmount?: number | null;
  heroAmountLabel?: string;
  totalAmount?: number | null;
  totalLabel?: string;
  issuer: InvoiceParty;
  billTo: InvoiceBillTo;
  itemHeading?: string;
  itemHeader?: string;
  qtyHeader?: string;
  rateHeader?: string;
  amountHeader?: string;
  showSac?: boolean;
  items: InvoiceItemRow[];
  emptyItemsNote?: string | null;
  refundSummary?: {
    banner: string;
    bannerRight?: string | null;
    info?: string | null;
    rows: [string, unknown][];
  } | null;
  payment: {
    statusLabel: string;
    tone?: 'paid' | 'warn' | 'refund';
    mode?: string | null;
    paidAt?: string | null;
    transactionId?: string | null;
    reference?: string | null;
    receiptNumber?: string | null;
    records?: InvoicePaymentRecord[];
    amountInWords?: string | null;
    note?: string | null;
  };
  totalsHeading?: string;
  totals: InvoiceTotalLine[];
  notes?: string[];
}
export interface BookingReceiptDoc {
  reference: string;
  doctor: string;
  place?: string | null;
  address?: string | null;
  date: string;
  time?: string | null;
  patient?: string | null;
  paymentMode?: string | null;
  amount: number;
  paid: boolean;
  tip?: string | null;
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const rupees = (n: number, decimals = false) => `₹${Number(n).toLocaleString('en-IN', decimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 })}`;
const abs = (u?: string | null) => {
  if (!u) return '';
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'https://www.vizito.in/';
    const href = new URL(u, base).href;
    return /^https?:|^data:image\//i.test(href) ? href : '';
  } catch { return ''; }
};

const P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICON: Record<string, string> = {
  calendar: `<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>`,
  clock: `<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>`,
  steth: `<path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/>`,
  coins: `<ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v4c0 1.7 2.7 3 6 3s6-1.3 6-3V6"/><path d="M3 10v4c0 1.7 2.7 3 6 3 1 0 1.9-.1 2.7-.3"/><ellipse cx="17" cy="15" rx="5" ry="2.5"/><path d="M12 15v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4"/>`,
  clinic: `<path d="M12 6v4M14 14h-4M14 18h-4M14 8h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>`,
  user: `<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>`,
  clipboard: `<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6M9 16h6"/>`,
  card: `<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>`,
  shield: `<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.7 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>`,
  idcard: `<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c.5-1.5 1.7-2 3-2s2.5.5 3 2M14 10h5M14 14h4"/>`,
  file: `<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h6M9 13h6M9 17h6"/>`,
  pin: `<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>`,
  globe: `<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>`,
  check: `<path d="M20 6 9 17l-5-5"/>`,
  x: `<path d="M18 6 6 18M6 6l12 12"/>`,
  link: `<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>`,
  receipt: `<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8M8 11h8M8 15h5"/>`,
  home: `<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`,
  phone: `<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>`,
  store: `<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/>`,
  info: `<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>`,
  heart: `<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.2 12.5h4.3l1.5-3 3 6 1.5-3h7.3"/>`,
  pill: `<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>`,
  tube: `<path d="M14.5 2v17.5c0 1.4-1.1 2.5-2.5 2.5s-2.5-1.1-2.5-2.5V2M8.5 2h7M14.5 16h-5"/>`,
  chat: `<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>`,
  warn: `<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>`,
};
const icon = (name: string, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" ${P}>${ICON[name]}</svg>`;
const tick = (cls = '') => `<span class="tick ${cls}"><svg viewBox="0 0 24 24" ${P} stroke-width="3.2">${ICON.check}</svg></span>`;

// Background: soft aqua light and curved translucent shapes, pre-blurred in SVG so it prints identically everywhere.
const BACKGROUND = `<svg class="bg" viewBox="0 0 794 1123" preserveAspectRatio="none" aria-hidden="true">
<defs>
 <linearGradient id="base" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e3f7f6"/><stop offset=".35" stop-color="#f6fdfd"/><stop offset=".7" stop-color="#f2fbfb"/><stop offset="1" stop-color="#dcf4f3"/></linearGradient>
 <linearGradient id="wave" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8fe0db" stop-opacity=".55"/><stop offset="1" stop-color="#1fb3ad" stop-opacity=".75"/></linearGradient>
 <linearGradient id="wave2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c9f1ee" stop-opacity=".7"/><stop offset="1" stop-color="#5fd0ca" stop-opacity=".55"/></linearGradient>
 <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="38"/></filter>
 <filter id="softer" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
</defs>
<rect width="794" height="1123" fill="url(#base)"/>
<ellipse cx="90" cy="60" rx="260" ry="150" fill="#7fdcd6" opacity=".45" filter="url(#soft)"/>
<ellipse cx="720" cy="40" rx="260" ry="130" fill="#9fe6e1" opacity=".55" filter="url(#soft)"/>
<ellipse cx="420" cy="430" rx="330" ry="200" fill="#c4efec" opacity=".55" filter="url(#soft)"/>
<ellipse cx="60" cy="760" rx="200" ry="260" fill="#aeeae6" opacity=".45" filter="url(#soft)"/>
<ellipse cx="760" cy="700" rx="200" ry="260" fill="#b5ece8" opacity=".45" filter="url(#soft)"/>
<path d="M-20 170 C 160 90, 330 250, 540 150 S 820 90, 830 120 L 830 -20 L -20 -20 Z" fill="#ffffff" opacity=".35" filter="url(#softer)"/>
<path d="M260 0 C 340 70, 470 95, 600 40 S 760 -10, 800 30 L 800 0 Z" fill="#bff0ec" opacity=".55"/>
<path d="M-10 1010 C 150 1060, 330 990, 480 1040 S 720 1100, 810 1030 L 810 1130 L -10 1130 Z" fill="url(#wave2)"/>
<path d="M-10 1075 C 180 1110, 360 1050, 540 1090 S 740 1105, 810 1060 L 810 1130 L -10 1130 Z" fill="url(#wave)"/>
<path d="M520 1123 C 620 1080, 700 1040, 800 960 L 800 1123 Z" fill="#14a39d" opacity=".55" filter="url(#softer)"/>
</svg>`;

const CSS = `
@page{size:A4;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#cfd8dc}
body{font-family:Inter,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#0b2540;-webkit-font-smoothing:antialiased}
.toolbar{position:sticky;top:0;z-index:5;display:flex;gap:10px;justify-content:center;padding:12px;background:#0f3b47}
.toolbar button{font:600 14px Inter,sans-serif;border:0;border-radius:999px;padding:10px 22px;background:#fff;color:#0f3b47;cursor:pointer}
.toolbar button.primary{background:#16b3a8;color:#fff}
.page{position:relative;width:210mm;height:297mm;margin:16px auto;overflow:hidden;background:#f2fbfb;box-shadow:0 10px 40px rgba(0,0,0,.18);page-break-after:always;break-after:page}
.page:last-child{page-break-after:auto;break-after:auto}
.bg{position:absolute;inset:0;width:100%;height:100%}
.sheet{position:relative;padding:30px 36px 0;height:100%;display:flex;flex-direction:column}
.ic{width:22px;height:22px;color:#139f98;flex:none}
.glass{position:relative;background:linear-gradient(135deg,rgba(255,255,255,.72),rgba(255,255,255,.48));backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%);border:1.5px solid rgba(255,255,255,.9);border-radius:18px;box-shadow:0 8px 24px rgba(15,107,107,.10),inset 0 1px 0 rgba(255,255,255,.9),inset 0 -1px 0 rgba(160,225,220,.35)}
.glass.hero{background:linear-gradient(110deg,rgba(255,255,255,.78) 0%,rgba(236,251,250,.6) 55%,rgba(190,238,234,.55) 100%);border-radius:20px}
.glass.pill{border-radius:999px;background:linear-gradient(180deg,rgba(255,255,255,.85),rgba(232,250,248,.7))}
/* O18: a prescription is a plain white page with one thin clinic-colour line (no gradients or glass). */
.page.rx-page{background:#fff;border-top:5px solid #0f766e}
.page.rx-page .bg{display:none}
.page.rx-page .glass,.page.rx-page .glass.hero,.page.rx-page .glass.pill{background:#fff;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none;border:1px solid #d8e2e2}
.page.rx-page .tick,.page.rx-page .tick.no{box-shadow:none}
.top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px}
.brand{display:flex;flex-direction:column;align-items:flex-start}
.brand .mark{display:flex;align-items:center;gap:8px}
.brand img{height:50px;width:auto}
.brand strong{font-size:38px;font-weight:800;letter-spacing:-.5px;color:#0c4a63;line-height:1}
.brand small{font-size:12px;color:#23384d;margin:6px 0 0 6px;font-weight:500}
.doc-type{display:flex;flex-direction:column;align-items:flex-end;gap:12px}
.doc-type .pill{display:flex;align-items:center;gap:10px;padding:9px 22px;font-weight:700;font-size:16px;color:#0b2540}
.doc-type .ref{font-size:14px;font-weight:500;color:#0b2540;margin-right:12px}
.hero{display:flex;align-items:center;gap:22px;padding:18px 26px;margin-bottom:14px}
.hero .div{width:1px;align-self:stretch;background:rgba(15,107,107,.25);margin:4px 0}
.hero h1{margin:0 0 6px;font-size:25px;font-weight:800;letter-spacing:-.3px}
.hero p{margin:0;font-size:15px;color:#23384d}
.tick{display:inline-grid;place-items:center;border-radius:50%;background:linear-gradient(160deg,#4fd67a,#17a34a);color:#fff;box-shadow:0 4px 10px rgba(23,163,74,.3)}
.tick svg{width:62%;height:62%}
.tick.xl{width:66px;height:66px;box-shadow:0 0 0 7px rgba(79,214,122,.18),0 8px 18px rgba(23,163,74,.35)}
.tick.no{background:linear-gradient(160deg,#f87171,#dc2626);box-shadow:0 0 0 7px rgba(248,113,113,.18),0 8px 18px rgba(220,38,38,.3)}
.tick.sm{width:20px;height:20px}
.card{padding:16px 20px;margin-bottom:14px}
.card h2{display:flex;align-items:center;gap:12px;margin:0 0 12px;font-size:17px;font-weight:700}
.doctor{display:flex;gap:26px;align-items:center;padding-bottom:14px;border-bottom:1px solid rgba(15,107,107,.14)}
.doctor img,.doctor .ph{width:104px;height:92px;border-radius:12px;object-fit:cover;background:#dff3f2;flex:none;display:grid;place-items:center;color:#139f98;font-size:34px;font-weight:700}
.doctor h3{margin:0 0 8px;font-size:23px;font-weight:700}
.doctor p{margin:3px 0;font-size:14px;color:#23384d}
.doctor .sep{display:inline-block;width:1px;height:13px;background:#9bb;margin:0 12px;vertical-align:middle}
.facts{display:grid;grid-template-columns:1fr 1.25fr 1.15fr 1fr;padding-top:12px}
.facts>div{display:flex;gap:10px;align-items:flex-start;padding:0 10px;border-left:1px solid rgba(15,107,107,.14)}
.facts>div:first-child{border-left:0;padding-left:4px}
.facts span{display:block;font-size:11px;color:#23384d;margin-bottom:3px}
.facts b{font-size:12.5px;font-weight:700;white-space:nowrap}
.facts b.big{font-size:17px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.grid2 .card{margin-bottom:14px}
.clinic h3{margin:0 0 8px;font-size:17px;font-weight:700}
.clinic .addr{display:flex;gap:12px;font-size:14px;line-height:1.45;color:#23384d}
.clinic a{display:inline-flex;gap:6px;align-items:center;margin:8px 0 0 34px;font-weight:700;color:#0f8f88;font-size:14px}
.clinic a .ic{width:16px;height:16px}
dl.kv{display:grid;grid-template-columns:auto 1fr;gap:5px 26px;margin:0;font-size:13.5px}
dl.kv dt{color:#23384d}
dl.kv dd{margin:0;font-weight:700;word-break:break-word}
.reason span{display:block;font-size:12.5px;color:#23384d;margin:0 0 6px 4px}
.reason div{background:rgba(220,240,240,.65);border-radius:10px;padding:8px 18px;font-weight:700;font-size:15px}
.pay-row{display:flex;justify-content:space-between;align-items:center;font-size:14px;margin:6px 4px}
.badge{display:inline-flex;gap:7px;align-items:center;padding:4px 14px 4px 5px;border-radius:999px;background:rgba(214,247,224,.95);color:#0d8a3a;font-weight:700;font-size:14px}
.badge.warn{background:#fff3d6;color:#8a5a00;padding-left:14px}
.tips{display:grid;grid-template-columns:repeat(3,1fr)}
.tips>div{display:flex;gap:14px;align-items:center;padding:4px 18px;font-size:13.5px;line-height:1.4;color:#23384d;border-left:1px solid rgba(15,107,107,.14)}
.tips>div:first-child{border-left:0}
.tips .ic{width:30px;height:30px}
.foot{margin-top:auto;padding:18px 6px 64px;display:flex;align-items:center;gap:22px;font-size:13px;font-weight:600;border-top:1px solid rgba(15,107,107,.12)}
.foot .brand-s{display:flex;align-items:center;gap:6px;font-size:24px;font-weight:800;color:#0c4a63;padding-right:22px;border-right:1px solid rgba(15,107,107,.3)}
.foot .brand-s img{height:32px}
.foot span{display:flex;align-items:center;gap:8px}
.foot .ic{width:16px;height:16px}
.amount{display:flex;align-items:center;padding:20px 40px 20px 96px;margin-bottom:14px}
.amount .label{font-size:16px;font-weight:600;margin-bottom:2px}
.amount .value{font-size:46px;font-weight:800;letter-spacing:-1px;color:#0b2540}
.amount .div{width:1px;height:62px;background:rgba(15,107,107,.3);margin:0 72px}
.paid-btn{display:inline-flex;align-items:center;gap:8px;padding:10px 26px;border-radius:999px;background:linear-gradient(180deg,#38c766,#169b45);color:#fff;font-weight:700;font-size:18px;box-shadow:0 6px 14px rgba(22,155,69,.3)}
.paid-btn.warn{background:linear-gradient(180deg,#f5b742,#d48806)}
.paid-btn svg{width:20px;height:20px}
.rc{display:flex;justify-content:space-between;align-items:center}
.rc dl.kv{font-size:15px;gap:7px 56px;margin-left:24px}
.rc dl.kv dd{font-weight:500}
.rc dl.kv dd.strong{font-weight:700}
.illus{flex:none;margin-right:6px}
.sum{display:flex;justify-content:space-between;font-size:15.5px;margin:6px 24px 10px;font-weight:500}
.sum b{font-weight:700}
.total{display:flex;justify-content:space-between;align-items:center;margin:4px 4px 2px;padding:12px 20px;border-radius:12px;background:linear-gradient(90deg,rgba(170,232,228,.8),rgba(205,243,240,.7));font-size:19px;font-weight:800}
.total b{font-size:24px}
.rcpt-hero{gap:26px}
.rcpt-hero .ri{width:60px;height:60px;position:relative;color:#139f98}
.rcpt-hero .ri svg.doc{width:52px;height:60px}
.rcpt-hero .ri .tick{position:absolute;right:-6px;bottom:-4px;width:26px;height:26px}
.inv-page .glass,.inv-page .glass.hero,.inv-page .glass.pill{border:1px solid rgba(15,107,107,.22)}
.inv-page .top{margin-bottom:14px}
.inv-hero{justify-content:space-between;gap:18px;padding:15px 22px;margin-bottom:12px}
.inv-hero-main{display:flex;align-items:center;gap:18px;min-width:0;flex:1}
.inv-hero-main h1{margin:0 0 3px;font-size:21px;font-weight:800;letter-spacing:-.25px}
.inv-hero-main p{margin:0;font-size:13.5px;color:#23384d}
.inv-hero-right{display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex:none;text-align:right}
.inv-hero-lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#23384d}
.inv-hero-amt{font-size:26px;font-weight:800;letter-spacing:-.5px;color:#0b2540;line-height:1.05;font-variant-numeric:tabular-nums}
.inv-card{padding:14px 18px;margin-bottom:12px}
.inv-card h2{display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:15.5px;font-weight:700}
.inv-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.inv-grid .inv-card{margin-bottom:12px}
.inv-issuer{display:flex;gap:12px;align-items:flex-start;margin-bottom:6px}
.inv-issuer img,.inv-issuer .ph{width:44px;height:44px;border-radius:10px;object-fit:cover;background:#dff3f2;border:1px solid rgba(15,107,107,.2);flex:none;display:grid;place-items:center;color:#139f98;font-size:18px;font-weight:800}
.inv-issuer h3{margin:0 0 2px;font-size:16px;font-weight:800;color:#0b2540;line-height:1.25}
.inv-sub{margin:0;font-size:12px;color:#23384d}
.inv-line{display:flex;gap:7px;align-items:flex-start;font-size:12.5px;line-height:1.4;color:#23384d;margin:4px 0}
.inv-line .ic{width:14px;height:14px;margin-top:2px}
.inv-kv{font-size:12.5px;gap:4px 16px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(15,107,107,.14)}
.inv-kv.no-top{margin-top:0;padding-top:0;border-top:0}
.inv-kv dt{color:#23384d}
.inv-kv dd{margin:0;font-weight:700;word-break:break-word}
.inv-bill-name{font-size:15px;font-weight:800;color:#0b2540;margin:0 0 3px}
.inv-bill-sub{font-size:12.5px;color:#23384d;margin:2px 0;line-height:1.4}
.inv-table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
.inv-table th{text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#23384d;padding:7px 8px;background:rgba(208,242,239,.65);border-top:1px solid rgba(15,107,107,.22);border-bottom:1.5px solid rgba(15,107,107,.28);white-space:nowrap}
.inv-table td{padding:8px;border-bottom:1px solid rgba(15,107,107,.14);vertical-align:top;color:#0b2540}
.inv-table tr:last-child td{border-bottom:0}
.inv-table .num{text-align:right;white-space:nowrap}
.inv-table .c{text-align:center;white-space:nowrap}
.inv-item-name{font-weight:700;color:#0b2540}
.inv-item-meta{font-size:11.5px;color:#23384d;margin-top:2px;line-height:1.35}
.inv-item-list{margin:4px 0 0;padding-left:16px;font-size:11.5px;color:#23384d;line-height:1.4}
.inv-rx{display:inline-block;margin-right:6px;padding:1px 5px;border-radius:4px;background:rgba(19,159,152,.14);border:1px solid rgba(19,159,152,.35);color:#0b5e59;font-size:10.5px;font-weight:800;vertical-align:1px}
.inv-bottom{display:grid;grid-template-columns:1.08fr .92fr;gap:14px;align-items:stretch}
.inv-bottom .inv-card{display:flex;flex-direction:column}
.inv-sum{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px;color:#23384d;padding:4px 2px}
.inv-sum b{font-weight:700;color:#0b2540;font-variant-numeric:tabular-nums;white-space:nowrap}
.inv-sum.pos b{color:#0d8a3a}
.inv-sum.neg b{color:#9f1239}
.inv-total{display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding:10px 14px;border-radius:12px;background:linear-gradient(90deg,rgba(170,232,228,.8),rgba(205,243,240,.7));border:1px solid rgba(15,107,107,.26);font-size:15.5px;font-weight:800;color:#0b2540}
.inv-total b{font-size:19px;font-variant-numeric:tabular-nums}
.inv-words{margin-top:10px;padding:8px 12px;border-radius:10px;background:rgba(220,240,240,.6);border:1px solid rgba(15,107,107,.18);font-size:12px}
.inv-words span{display:block;font-size:11px;color:#23384d;margin-bottom:2px}
.inv-words b{font-weight:700;color:#0b2540}
.inv-pay-rec{padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.55);border:1px solid rgba(15,107,107,.16);margin-top:8px}
.inv-note{margin:8px 0 0;font-size:12px;color:#23384d;line-height:1.4}
.inv-notes{padding:10px 16px;margin-bottom:10px;font-size:11.5px;color:#23384d}
.inv-notes ul{margin:0;padding-left:16px;line-height:1.45}
.badge.inv-b{border:1px solid rgba(13,138,58,.35)}
.badge.warn.inv-b{border:1px solid rgba(138,90,0,.35)}
.badge.refund{background:#ffe4e6;color:#9f1239;padding-left:14px;border:1px solid rgba(159,18,57,.32)}
.badge.lg{font-size:15.5px;padding:7px 20px 7px 10px}
.badge.lg.warn,.badge.lg.refund{padding-left:20px}
.inv-refund-banner{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:10px 14px;border-radius:10px;background:#fff1f2;border:1px solid rgba(159,18,57,.28);color:#9f1239;font-weight:700;font-size:13.5px;margin-bottom:10px}
.inv-refund-banner span{color:#0d8a3a;font-weight:700}
.rx-doc{display:flex;gap:18px;align-items:center;padding:14px 18px;margin-bottom:12px}
.rx-doc .ph{width:84px;height:84px;border-radius:14px;background:#dff3f2;display:grid;place-items:center;color:#0f766e;font-size:30px;font-weight:800;flex:none}
.rx-doc .who{flex:1.3;min-width:0}.rx-doc .who h3{margin:0 0 5px;font-size:21px;font-weight:800}.rx-doc .who p{margin:2px 0;font-size:13px;color:#23384d}
.rx-doc .div{width:1px;align-self:stretch;background:rgba(15,107,107,.2)}
.rx-doc .cl{flex:1;min-width:0;display:flex;gap:10px}.rx-doc .cl h4{margin:0 0 4px;font-size:16px;font-weight:800}.rx-doc .cl p{margin:2px 0;font-size:13px;color:#23384d}
.rx-row{display:grid;grid-template-columns:1fr 1.15fr;gap:14px}.rx-row>.card{margin-bottom:12px}
.rx-vitals{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:7px}
.rx-vitals div{background:#fff;border:1px solid rgba(15,107,107,.15);border-radius:10px;text-align:center;padding:8px 4px}
.rx-vitals span{display:block;font-size:11.5px;font-weight:700;color:#23384d}.rx-vitals b{display:block;font-size:19px;margin:4px 0 2px}.rx-vitals small{font-size:10.5px;color:#4b5d70}
.rx-empty{font-size:13px;color:#4b5d70;margin:4px 0 0}
.rx-allergy{display:flex;align-items:center;gap:12px;padding:10px 16px;margin-bottom:12px;background:linear-gradient(135deg,rgba(254,232,232,.92),rgba(254,242,242,.8));border-color:rgba(248,180,180,.9)}
.rx-allergy .ic{color:#b91c1c}.rx-allergy b{color:#b91c1c;font-size:14px}.rx-allergy span{color:#8c142d;font-weight:700;font-size:13.5px}
.rx-dx{margin:0;font-size:14.5px;font-weight:700}.rx-sub{margin:6px 0 0;font-size:13px;color:#23384d}
.rx-table{width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed}
.rx-table th{text-align:left;font-size:11.5px;font-weight:700;color:#0b2540;padding:7px 8px;background:rgba(208,242,239,.8)}
.rx-table th:first-child{border-radius:8px 0 0 8px}.rx-table th:last-child{border-radius:0 8px 8px 0}
.rx-table td{padding:9px 8px;border-bottom:1px solid rgba(15,107,107,.12);vertical-align:top;background:#fff;word-break:break-word}
.rx-table tr:last-child td{border-bottom:0}.rx-table td.n{font-weight:800}.rx-table td.f{font-weight:700}.rx-table small{display:block;color:#4b5d70;font-size:11px;margin-top:2px}
.rx-mark{margin-left:auto;font:italic 700 24px Georgia,serif;color:#0f766e}
.rx-list{margin:0;padding-left:20px;font-size:13.5px;line-height:1.55}.rx-list li::marker{color:#139f98}
.rx-fu{display:flex;align-items:center;gap:16px;padding:12px 18px;margin-bottom:12px}.rx-fu h2{display:flex;align-items:center;gap:12px;margin:0;font-size:17px;font-weight:700;white-space:nowrap}
.rx-fu .chip{flex:1;background:rgba(208,242,239,.7);border-radius:10px;padding:9px 14px;font-weight:700;font-size:14px}
.rx-pharm{font-size:13px;padding:12px 18px;margin-bottom:12px}
.rx-sign{display:flex;justify-content:flex-end;padding-top:8px}.rx-sign>div{min-width:240px}
.rx-sign img{max-height:56px;max-width:220px;display:block;margin:0 0 4px 8px}.rx-sign .rule{border-top:1.5px solid #8aa6b5;margin-bottom:6px}
.rx-sign b{display:block;font-size:15px}.rx-sign span{display:block;font-size:12.5px;color:#23384d}
.rx-valid{display:flex;justify-content:space-between;gap:12px;font-size:11px;color:#23384d;padding:8px 4px 0}
.rx-page .foot{padding-bottom:40px;margin-top:0}.rx-page .rx-valid{margin-top:auto}
@media print{html,body{background:none}.toolbar{display:none}.page{margin:0;box-shadow:none}.inv-page .glass{box-shadow:none}}
`;

const RECEIPT_ILLUS = `<svg class="illus" width="118" height="110" viewBox="0 0 118 110" aria-hidden="true"><defs><linearGradient id="rp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/><stop offset="1" stop-color="#d7f3f1" stop-opacity=".8"/></linearGradient></defs><path d="M22 8h70a10 10 0 0 1 10 10v74l-10 6-10-6-10 6-10-6-10 6-10-6-10 6-10-6V18A10 10 0 0 1 22 8z" transform="rotate(8 59 55)" fill="url(#rp)" stroke="#bfe9e5" stroke-width="1.5"/><g transform="rotate(8 59 55)" stroke="#7fd3cd" stroke-width="5" stroke-linecap="round"><path d="M32 32h46M32 46h30M32 60h40"/></g></svg>`;
const CLINIC_ILLUS = `<svg class="illus" width="180" height="104" viewBox="0 0 180 104" aria-hidden="true"><ellipse cx="90" cy="96" rx="88" ry="8" fill="#bfeae6" opacity=".7"/><circle cx="96" cy="50" r="48" fill="#d9f4f2" opacity=".7"/><rect x="58" y="34" width="76" height="58" rx="3" fill="#b9e8e4"/><rect x="80" y="20" width="32" height="72" rx="3" fill="#8fdad3"/><rect x="84" y="2" width="24" height="24" rx="4" fill="#25b8ae"/><path d="M96 7v14M89 14h14" stroke="#fff" stroke-width="4" stroke-linecap="round"/><g fill="#5cc9c0"><rect x="64" y="44" width="9" height="8"/><rect x="64" y="60" width="9" height="8"/><rect x="119" y="44" width="9" height="8"/><rect x="119" y="60" width="9" height="8"/><rect x="88" y="34" width="7" height="8"/><rect x="98" y="34" width="7" height="8"/></g><rect x="88" y="72" width="16" height="20" fill="#5cc9c0"/><g fill="#38b97d"><ellipse cx="38" cy="66" rx="9" ry="13"/><ellipse cx="156" cy="66" rx="9" ry="13"/></g><path d="M38 76v16M156 76v16" stroke="#2c8f62" stroke-width="2"/></svg>`;

function header(type: string, typeIcon: string, refLabel: string) {
  return `<header class="top"><div class="brand"><div class="mark"><img src="${esc(abs(logoImg))}" alt=""><strong>Vizito</strong></div><small>Your Health. Connected.</small></div>
<div class="doc-type"><div class="glass pill">${icon(typeIcon)}${esc(type)}</div><div class="ref">${esc(refLabel)}</div></div></header>`;
}
const footer = () => `<footer class="foot"><div class="brand-s"><img src="${esc(abs(logoImg))}" alt="">Vizito</div><span>${icon('globe')}www.vizito.in</span><span style="margin-left:auto;font-weight:500;color:#23384d">Generated ${esc(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span></footer>`;
const page = (body: string, cls = '') => `<section class="page${cls ? ` ${cls}` : ''}">${BACKGROUND}<div class="sheet">${body}${footer()}</div></section>`;
const kv = (rows: [string, unknown, string?][], cls = '') => {
  const valid = rows.filter(([, v]) => v != null && v !== '');
  return valid.length ? `<dl class="kv${cls ? ` ${cls}` : ''}">${valid.map(([k, v, c]) => `<dt>${esc(k)}</dt><dd${c ? ` class="${c}"` : ''}>${v}</dd>`).join('')}</dl>` : '';
};

export function appointmentPage(d: AppointmentDoc) {
  const doc = d.doctor;
  const initials = doc.name.replace(/^dr\.?\s*/i, '').split(/\s+/).map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const meta = [doc.speciality, doc.experienceYears != null ? `${doc.experienceYears} years experience` : null].filter(Boolean).map(esc).join('<span class="sep"></span>');
  const facts = [
    ['calendar', 'Date', esc(d.date)], ['clock', 'Time', esc(d.time || '')], ['steth', 'Consultation type', esc(d.consultationType)],
    ['coins', 'Consultation fee', d.fee != null ? `<b class="big">${rupees(d.fee)}</b>` : ''],
  ].filter(f => f[2]).map(([i, k, v]) => `<div>${icon(i)}<div><span>${k}</span>${v.startsWith('<b') ? v : `<b>${v}</b>`}</div></div>`).join('');
  const clinic = d.clinic?.name || d.clinic?.address ? `<section class="glass card clinic"><h2>${icon('clinic')}${d.consultationType.toLowerCase().includes('video') ? 'Consultation Details' : 'Clinic Details'}</h2>${d.clinic?.name ? `<h3>${esc(d.clinic.name)}</h3>` : ''}${d.clinic?.address ? `<div class="addr">${icon('pin')}<span>${esc(d.clinic.address)}</span></div>` : ''}${d.clinic?.directionsUrl ? `<a href="${esc(d.clinic.directionsUrl)}">Get directions ${icon('link')}</a>` : ''}</section>` : '';
  const p = d.patient;
  const patient = `<section class="glass card"><h2>${icon('user')}Patient Details</h2>${kv([['Name', esc(p.name)], ['Gender', p.gender ? esc(p.gender) : null], ['Date of birth', p.dateOfBirth ? esc(new Date(`${p.dateOfBirth}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })) : null], ['Phone', p.phone ? esc(p.phone) : null], ['Email', p.email ? esc(p.email) : null]])}</section>`;
  const visit = `<section class="glass card reason"><h2>${icon('clipboard')}Visit Details</h2><span>Visit reason</span><div>${esc(d.reason || 'Not provided')}</div></section>`;
  const pay = `<section class="glass card"><h2>${icon('card')}Payment Details</h2>${d.payment.amount != null ? `<div class="pay-row"><span>Amount</span><b>${rupees(d.payment.amount)}</b></div>` : ''}<div class="pay-row"><span>Payment status</span>${d.payment.paid ? `<span class="badge">${tick('sm')}${esc(d.payment.label)}</span>` : `<span class="badge warn">${esc(d.payment.label)}</span>`}</div></section>`;
  const tips = d.tips ?? ['Arrive 10 minutes early.', 'Carry a valid government ID.', 'Bring previous reports (if any).'];
  const tipIcons = ['clock', 'idcard', 'file'];
  const state = d.state || 'confirmed';
  const heroIcon = state === 'cancelled' ? `<span class="tick xl no"><svg viewBox="0 0 24 24" ${P} stroke-width="3.2">${ICON.x}</svg></span>` : tick('xl');
  const heading = d.heading || (state === 'cancelled' ? 'Appointment Cancelled' : state === 'completed' ? 'Appointment Completed' : 'Your Appointment is Confirmed');
  const sub = state === 'cancelled' ? 'This appointment was cancelled and will not take place.' : state === 'completed' ? 'This visit is complete. Thank you for choosing Vizito.' : 'Thank you for booking with Vizito.';
  return page(`${header(state === 'confirmed' ? 'Appointment Confirmation' : 'Appointment Details', 'calendar', `Booking ID: ${d.bookingId}`)}
<section class="glass hero">${heroIcon}<span class="div"></span><div><h1>${esc(heading)}</h1><p>${sub}</p></div></section>
<section class="glass card"><div class="doctor">${doc.photo ? `<img src="${esc(abs(doc.photo))}" alt="">` : `<div class="ph">${esc(initials)}</div>`}<div><h3>${esc(doc.name)}</h3>${doc.qualification ? `<p>${esc(doc.qualification)}</p>` : ''}${meta ? `<p>${meta}</p>` : ''}</div></div><div class="facts">${facts}</div></section>
<div class="grid2">${clinic || visit}${patient}${clinic ? visit : ''}${pay}</div>
${state === 'confirmed' ? `<section class="glass card"><h2>${icon('shield')}Before Your Visit</h2><div class="tips">${tips.map((t, i) => `<div>${icon(tipIcons[i % 3])}<span>${esc(t)}</span></div>`).join('')}</div></section>` : ''}`);
}

export function receiptPage(r: ReceiptDoc) {
  const paid = /paid/i.test(r.statusLabel) && !/unpaid|refund/i.test(r.statusLabel);
  const docIcon = `<svg class="doc" viewBox="0 0 24 28" ${P} stroke-width="1.6"><path d="M4 2h12l4 4v18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M6 9h10M6 13h10M6 17h6"/></svg>`;
  const paidAt = r.paidAt ? new Date(r.paidAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : null;
  return page(`${header('Payment Receipt', 'card', r.receiptNumber ? `Receipt No: ${r.receiptNumber}` : `Booking ID: ${r.bookingId}`)}
<section class="glass hero rcpt-hero"><span class="ri">${docIcon}${paid ? tick() : ''}</span><span class="div"></span><div><h1>${paid ? 'Payment Successful' : esc(r.statusLabel)}</h1><p>${paid ? 'Your payment for the appointment has been received.' : 'This is the payment record for your appointment.'}</p></div></section>
<section class="glass amount"><div><div class="label">Amount Paid</div><div class="value">${rupees(r.amount, true)}</div></div><span class="div"></span><span class="paid-btn${paid ? '' : ' warn'}">${paid ? `<svg viewBox="0 0 24 24" ${P} stroke-width="3.2">${ICON.check}</svg>` : ''}${esc(r.statusLabel)}</span></section>
<section class="glass card"><h2>${icon('card')}Payment Details</h2><div class="rc">${kv([['Booking ID', esc(r.bookingId)], ['Transaction ID', r.transactionId ? esc(r.transactionId) : null], ['Payment Date & Time', paidAt ? esc(paidAt) : null], ['Payment Mode', r.mode ? esc(r.mode) : null], ['Patient', r.patient ? esc(r.patient) : null], ['Booking Type', r.bookingType ? esc(r.bookingType) : null], ['Payment Status', paid ? `<span class="badge">${tick('sm')}${esc(r.statusLabel)}</span>` : `<span class="badge warn">${esc(r.statusLabel)}</span>`]])}${RECEIPT_ILLUS}</div></section>
<section class="glass card"><h2>${icon('calendar')}Appointment Summary</h2><div class="rc">${kv([['Doctor', esc(r.doctor), 'strong'], ['Speciality', r.speciality ? esc(r.speciality) : null], ['Clinic', r.clinic ? esc(r.clinic) : null], ['Address', r.clinicAddress ? esc(r.clinicAddress) : null], ['GSTIN', r.gstin ? esc(r.gstin) : null], ['Visit Date', esc(r.date)], ['Visit Time', r.time ? esc(r.time) : null]])}${CLINIC_ILLUS}</div></section>
<section class="glass card"><h2>${icon('coins')}Payment Summary</h2>${r.lines.map(l => `<div class="sum"><span>${esc(l.label)}</span><b>${rupees(l.amount, true)}</b></div>`).join('')}<div class="total"><span>Amount Paid</span><b>${rupees(r.amount, true)}</b></div></section>`);
}

const statusBadgeHtml = (label: string, tone: 'paid' | 'warn' | 'refund' = 'paid', large = false) => {
  const cls = `badge inv-b${large ? ' lg' : ''}${tone === 'refund' ? ' refund' : tone === 'warn' ? ' warn' : ''}`;
  return `<span class="${cls}">${tone === 'paid' ? tick('sm') : ''}${esc(label)}</span>`;
};

const renderInvoiceChunk = (d: InvoiceDoc, chunkItems: InvoiceItemRow[], chunkStart: number, isFirst: boolean, isLast: boolean, pageLabel?: string) => {
  const tone = d.heroTone || 'paid';
  const docIcon = `<svg class="doc" viewBox="0 0 24 28" ${P} stroke-width="1.6"><path d="M4 2h12l4 4v18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M6 9h10M6 13h10M6 17h6"/></svg>`;
  const heroAmt = d.heroAmount !== undefined ? d.heroAmount : d.totalAmount;
  const heroLbl = d.heroAmountLabel || d.totalLabel || 'Total';
  const hero = isFirst ? `<section class="glass hero rcpt-hero inv-hero">
<div class="inv-hero-main"><span class="ri">${docIcon}${tone === 'paid' ? tick() : ''}</span><span class="div"></span><div><h1>${esc(d.heroTitle)}</h1>${d.heroSubtitle ? `<p>${esc(d.heroSubtitle)}</p>` : ''}</div></div>
${(d.statusBadge || heroAmt != null) ? `<div class="inv-hero-right">${d.statusBadge ? statusBadgeHtml(d.statusBadge, tone) : ''}${heroAmt != null ? `<span class="inv-hero-lbl">${esc(heroLbl)}</span><div class="inv-hero-amt">${esc(rupees(heroAmt, true))}</div>` : ''}</div>` : ''}
</section>` : '';

  const issuerInitials = d.issuer.name.split(/\s+/).filter(Boolean).map(s => s[0]).join('').slice(0, 2).toUpperCase() || 'V';
  const issuerLogo = abs(d.issuer.logoUrl);
  const issuerFacts = kv((d.issuer.facts || []).map(([k, v]) => [k, v != null && v !== '' ? esc(v) : null]), 'inv-kv');
  const issuerCard = `<section class="glass card inv-card">
<h2>${icon(d.issuer.icon || 'clinic')}${esc(d.issuer.title || 'Pharmacy')}</h2>
<div class="inv-issuer">${issuerLogo ? `<img src="${esc(issuerLogo)}" alt="">` : `<div class="ph">${esc(issuerInitials)}</div>`}<div><h3>${esc(d.issuer.name)}</h3>${d.issuer.subtitle ? `<p class="inv-sub">${esc(d.issuer.subtitle)}</p>` : ''}</div></div>
${d.issuer.address ? `<div class="inv-line">${icon('pin')}<span>${esc(d.issuer.address)}</span></div>` : ''}
${d.issuer.phone ? `<div class="inv-line">${icon('phone')}<span>${esc(d.issuer.phone)}</span></div>` : ''}
${issuerFacts}
</section>`;

  const billFacts = kv((d.billTo.facts || []).map(([k, v]) => [k, v != null && v !== '' ? esc(v) : null]), (d.billTo.name || d.billTo.details || d.billTo.phone || d.billTo.address) ? 'inv-kv' : 'inv-kv no-top');
  const billCard = `<section class="glass card inv-card">
<h2>${icon('user')}${esc(d.billTo.title || 'Bill To')}</h2>
${d.billTo.name ? `<p class="inv-bill-name">${esc(d.billTo.name)}</p>` : ''}
${d.billTo.details ? `<p class="inv-bill-sub">${esc(d.billTo.details)}</p>` : ''}
${d.billTo.phone ? `<div class="inv-line">${icon('phone')}<span>${esc(d.billTo.phone)}</span></div>` : ''}
${d.billTo.address ? `<div class="inv-line">${icon('pin')}<span>${d.billTo.addressLabel ? `<b>${esc(d.billTo.addressLabel)}:</b> ` : ''}${esc(d.billTo.address)}</span></div>` : ''}
${billFacts}
</section>`;

  const itemsCard = d.refundSummary ? `<section class="glass card inv-card">
<h2>${icon('info')}Refund Summary</h2>
<div class="inv-refund-banner"><span>${esc(d.refundSummary.banner)}</span>${d.refundSummary.bannerRight ? `<span>${esc(d.refundSummary.bannerRight)}</span>` : ''}</div>
${d.refundSummary.info ? `<p class="inv-note" style="margin:0 0 10px">${esc(d.refundSummary.info)}</p>` : ''}
${kv(d.refundSummary.rows.map(([k, v]) => [k, v != null && v !== '' ? esc(v) : null]), 'inv-kv no-top')}
</section>` : `<section class="glass card inv-card">
<h2>${icon('clipboard')}${esc(d.itemHeading || 'Items')}${pageLabel ? `<span style="margin-left:auto;font-size:12px;font-weight:600;color:#23384d">${esc(pageLabel)}</span>` : ''}</h2>
<table class="inv-table">
<thead><tr><th>#</th><th>${esc(d.itemHeader || (d.showSac ? 'Service / Description' : 'Medicine'))}</th>${d.showSac ? '<th>SAC</th>' : ''}<th class="c">${esc(d.qtyHeader || 'Qty')}</th><th class="num">${esc(d.rateHeader || 'Unit Price')}</th><th class="num">${esc(d.amountHeader || 'Subtotal')}</th></tr></thead>
<tbody>
${chunkItems.length === 0 ? `<tr><td colspan="${d.showSac ? 6 : 5}" class="c" style="padding:14px;color:#23384d">${esc(d.emptyItemsNote || 'No items recorded')}</td></tr>` : chunkItems.map((it, idx) => `<tr>
<td>${chunkStart + idx + 1}</td>
<td><div class="inv-item-name">${it.rx ? '<span class="inv-rx">Rx</span>' : ''}${esc(it.name)}</div>${it.meta ? `<div class="inv-item-meta">${esc(it.meta)}</div>` : ''}${it.sublines?.length ? `<ul class="inv-item-list">${it.sublines.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</td>
${d.showSac ? `<td>${it.sac ? esc(it.sac) : '—'}</td>` : ''}
<td class="c">${esc(it.qty)}</td>
<td class="num">${it.unitPrice != null ? esc(rupees(it.unitPrice, true)) : '—'}</td>
<td class="num"><b>${it.subtotal != null ? esc(rupees(it.subtotal, true)) : '—'}</b></td>
</tr>`).join('')}
</tbody>
</table>
</section>`;

  const payTone = d.payment.tone || 'paid';
  const paySingleKv = kv([
    ['Payment Status', statusBadgeHtml(d.payment.statusLabel, payTone)],
    ['Payment Mode', d.payment.mode ? esc(d.payment.mode) : null],
    ['Payment Date', d.payment.paidAt ? esc(d.payment.paidAt) : null],
    ['Receipt No.', d.payment.receiptNumber ? esc(d.payment.receiptNumber) : null],
    ['Transaction ID', d.payment.transactionId ? esc(d.payment.transactionId) : null],
    ['Reference', d.payment.reference ? esc(d.payment.reference) : null],
  ], 'inv-kv no-top');
  const payRecordsHtml = (d.payment.records || []).map(r => `<div class="inv-pay-rec">${kv([
    ['Method', r.method ? esc(r.method) : null],
    ['Amount', r.amount != null ? esc(rupees(r.amount, true)) : null],
    ['Paid At', r.paidAt ? esc(r.paidAt) : null],
    ['Receipt No.', r.receiptNumber ? esc(r.receiptNumber) : null],
    ['Transaction ID', r.transactionId ? esc(r.transactionId) : null],
    ['Reference', r.reference ? esc(r.reference) : null],
    ['Status', r.status ? esc(r.status) : null],
  ], 'inv-kv no-top')}</div>`).join('');

  const bottomGrid = isLast ? `<div class="inv-bottom">
<section class="glass card inv-card">
<h2>${icon('card')}Payment Details</h2>
${paySingleKv}
${payRecordsHtml}
${d.payment.amountInWords ? `<div class="inv-words"><span>Amount in words</span><b>${esc(d.payment.amountInWords)}</b></div>` : ''}
${d.payment.note ? `<p class="inv-note">${esc(d.payment.note)}</p>` : ''}
</section>
<section class="glass card inv-card">
<h2>${icon('coins')}${esc(d.totalsHeading || 'Totals')}</h2>
${d.totals.map(t => `<div class="inv-sum${t.tone === 'positive' ? ' pos' : t.tone === 'negative' ? ' neg' : ''}"><span>${esc(t.label)}</span><b>${t.text != null ? esc(t.text) : t.amount != null ? esc(rupees(t.amount, true)) : ''}</b></div>`).join('')}
${d.totalAmount != null ? `<div class="inv-total"><span>${esc(d.totalLabel || 'Grand Total')}</span><b>${esc(rupees(d.totalAmount, true))}</b></div>` : ''}
</section>
</div>` : '';

  const notesCard = isLast && d.notes?.length ? `<section class="glass card inv-notes"><ul>${d.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>` : '';

  return page(`${header(d.docType, d.docIcon || 'receipt', d.refLabel)}${hero}${isFirst ? `<div class="inv-grid">${issuerCard}${billCard}</div>` : ''}${itemsCard}${bottomGrid}${notesCard}`, 'inv-page');
};

/** Single-page glass invoice (reuses shared page, header, glass cards, background and footer). */
export function invoicePage(d: InvoiceDoc): string {
  return renderInvoiceChunk(d, d.items, 0, true, true);
}

/** Paginates large invoices across A4 glass pages while keeping compact invoices on 1 page. */
export function invoicePages(d: InvoiceDoc, pageSize = 7): string[] {
  if (d.refundSummary || d.items.length <= pageSize) return [invoicePage(d)];
  const chunks: InvoiceItemRow[][] = [];
  for (let i = 0; i < d.items.length; i += pageSize) chunks.push(d.items.slice(i, i + pageSize));
  return chunks.map((chunk, i) => renderInvoiceChunk(d, chunk, i * pageSize, i === 0, i === chunks.length - 1, `Page ${i + 1} of ${chunks.length}`));
}

/** Glass A4 booking receipt / slip for UniversalBookingScreen (only real BookingSummary fields). */
export function bookingReceiptPage(b: BookingReceiptDoc): string {
  const friendlyDate = (() => {
    if (!b.date) return '';
    const d = new Date(`${b.date.slice(0, 10)}T00:00:00`);
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : b.date;
  })();
  const friendlyTime = (() => {
    if (!b.time) return '';
    const [h, m] = b.time.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return b.time;
    return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  })();
  const docIcon = `<svg class="doc" viewBox="0 0 24 28" ${P} stroke-width="1.6"><path d="M4 2h12l4 4v18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M6 9h10M6 13h10M6 17h6"/></svg>`;
  const statusText = b.paid ? 'Paid' : 'Pay at clinic';
  return page(`${header(b.paid ? 'Payment Receipt' : 'Booking Slip', b.paid ? 'card' : 'calendar', `Booking ID: ${b.reference}`)}
<section class="glass hero rcpt-hero"><span class="ri">${docIcon}${b.paid ? tick() : ''}</span><span class="div"></span><div><h1>${b.paid ? 'Payment Successful' : 'Appointment Booking Slip'}</h1><p>${b.paid ? 'Your payment for the appointment has been received.' : 'Show this booking reference at the reception.'}</p></div></section>
<section class="glass amount"><div><div class="label">${b.paid ? 'Amount Paid' : 'Amount to Pay at Clinic'}</div><div class="value">${esc(rupees(b.amount, true))}</div></div><span class="div"></span>${statusBadgeHtml(statusText, b.paid ? 'paid' : 'warn', true)}</section>
<section class="glass card"><h2>${icon('calendar')}Appointment Summary</h2><div class="rc">${kv([
    ['Booking ID', esc(b.reference), 'strong'],
    ['Doctor', esc(b.doctor), 'strong'],
    ['Clinic / Hospital', b.place ? esc(b.place) : null],
    ['Address', b.address ? esc(b.address) : null],
    ['Visit Date', friendlyDate ? esc(friendlyDate) : null],
    ['Visit Time', friendlyTime ? esc(friendlyTime) : null],
    ['Patient', b.patient ? esc(b.patient) : null],
  ])}${CLINIC_ILLUS}</div></section>
<section class="glass card"><h2>${icon('card')}Payment Summary</h2><div class="rc">${kv([
    ['Payment Mode', b.paymentMode ? esc(b.paymentMode) : null],
    ['Payment Status', statusBadgeHtml(statusText, b.paid ? 'paid' : 'warn')],
  ])}${RECEIPT_ILLUS}</div><div class="total" style="margin-top:12px"><span>${b.paid ? 'Amount Paid' : 'Amount Due at Clinic'}</span><b>${esc(rupees(b.amount, true))}</b></div></section>
${b.tip ? `<section class="glass card inv-notes"><div class="inv-line" style="margin:0">${icon('clock')}<span>${esc(b.tip)}</span></div></section>` : ''}`, 'inv-page');
}

/** Patient copy of a prescription. Only fields the doctor actually recorded; empty ones are left out. */
export interface PrescriptionDoc {
  number: string;
  issued?: string | null;
  visitType?: string | null;
  doctor: { name: string; lines: string[]; sign: string[]; signature?: string | null };
  clinic?: { name?: string | null; address?: string | null; phone?: string | null } | null;
  patient: [string, string][];
  vitals: [string, string, string][];
  allergies?: string | null;
  allergyNote?: string | null;
  diagnosis?: string | null;
  complaint?: string | null;
  medicines: { name: string; dose: string; frequency: string; hint?: string; duration: string; instructions: string }[];
  frequencyNote?: string | null;
  tests: string[];
  advice: string[];
  followUp?: string | null;
  pharmacy?: string | null;
}

/** Glass A4 prescription pages. Estimated block heights pack the pages; a long medicine list continues with its header. */
export function prescriptionPages(d: PrescriptionDoc): string[] {
  const PAGE = 1123, TOP = 30 + 104, FOOT = 128, FIRST_EXTRA = 0;
  const lines = (t: string, perLine: number) => Math.max(1, Math.ceil(t.length / perLine));
  const initials = d.doctor.name.replace(/^dr\.?\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || 'Dr';

  const doctorCard = `<section class="glass rx-doc"><div class="ph">${esc(initials)}</div><div class="who"><h3>${esc(d.doctor.name)}</h3>${d.doctor.lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>${d.clinic?.name || d.clinic?.address ? `<span class="div"></span><div class="cl">${icon('pin')}<div>${d.clinic?.name ? `<h4>${esc(d.clinic.name)}</h4>` : ''}${d.clinic?.address ? `<p>${esc(d.clinic.address)}</p>` : ''}${d.clinic?.phone ? `<p>${esc(d.clinic.phone)}</p>` : ''}</div></div>` : ''}</section>`;
  const patientRow = `<div class="rx-row"><section class="glass card"><h2>${icon('user')}Patient Details</h2>${kv(d.patient.map(([k, v], i) => [k, esc(v), i === 0 ? 'strong' : undefined]))}</section>
<section class="glass card"><h2>${icon('heart')}Vitals (at visit)</h2>${d.vitals.length ? `<div class="rx-vitals">${d.vitals.map(([k, v, u]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b><small>${esc(u)}</small></div>`).join('')}</div>` : '<p class="rx-empty">Not recorded at this visit</p>'}</section></div>`;
  const allergy = d.allergies ? `<section class="glass rx-allergy">${icon('warn')}<b>Allergies</b><span>${esc(d.allergies)}</span></section>` : '';
  const dx = `<section class="glass card"><h2>${icon('clipboard')}Diagnosis</h2><p class="rx-dx">${esc(d.diagnosis || 'Not recorded')}</p>${d.complaint ? `<p class="rx-sub">Chief complaint: ${esc(d.complaint)}</p>` : ''}${d.allergyNote ? `<p class="rx-sub">${esc(d.allergyNote)}</p>` : ''}</section>`;
  const medRow = (m: PrescriptionDoc['medicines'][number], i: number) => `<tr><td>${i + 1}.</td><td class="n">${esc(m.name)}</td><td>${esc(m.dose)}</td><td class="f">${esc(m.frequency)}${m.hint ? `<small>${esc(m.hint)}</small>` : ''}</td><td>${esc(m.duration)}</td><td>${esc(m.instructions)}</td></tr>`;
  const medCard = (rows: string, cont: boolean, note: boolean) => `<section class="glass card"><h2>${icon('pill')}${cont ? 'Medicines (continued)' : 'Medicines'}<span class="rx-mark">R<sub style="font-size:14px">x</sub></span></h2>
<table class="rx-table"><colgroup><col style="width:6%"><col style="width:27%"><col style="width:13%"><col style="width:19%"><col style="width:12%"><col style="width:23%"></colgroup><thead><tr><th>Sl.</th><th>Medicine</th><th>Dose</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No medicines listed.</td></tr>'}</tbody></table>${note && d.frequencyNote ? `<p class="rx-sub">${esc(d.frequencyNote)}</p>` : ''}</section>`;
  const listCard = (ic: string, title: string, items: string[]) => `<section class="glass card"><h2>${icon(ic)}${esc(title)}</h2><ul class="rx-list">${items.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>`;
  const testsAdvice = d.tests.length && d.advice.length
    ? `<div class="rx-row" style="grid-template-columns:1fr 1fr">${listCard('tube', 'Tests Advised', d.tests)}${listCard('chat', 'Advice', d.advice)}</div>`
    : d.tests.length ? listCard('tube', 'Tests Advised', d.tests) : d.advice.length ? listCard('chat', 'Advice', d.advice) : '';
  const followUp = d.followUp ? `<section class="glass rx-fu"><h2>${icon('calendar')}Follow-up</h2><div class="chip">${esc(d.followUp)}</div></section>` : '';
  const pharmacy = d.pharmacy ? `<section class="glass rx-pharm"><b>Pharmacy:</b> ${esc(d.pharmacy)}</section>` : '';
  const sign = `<div class="rx-sign"><div>${d.doctor.signature ? `<img src="${esc(abs(d.doctor.signature))}" alt="">` : ''}<div class="rule"></div><b>${esc(d.doctor.name)}</b>${d.doctor.sign.map(l => `<span>${esc(l)}</span>`).join('')}</div></div>`;
  const valid = `<div class="rx-valid"><span>Issued via Vizito · digitally generated</span><span>Medicines to be dispensed by a registered pharmacist only.</span></div>`;

  // Height estimates (px at 96 dpi) used only to decide page breaks.
  const hDoctor = Math.max(118, 44 + d.doctor.lines.length * 19), hPatient = 22 + Math.max(d.patient.length * 23 + 62, 150), hAllergy = allergy ? 52 : 0;
  const hDx = 62 + lines(d.diagnosis || '', 85) * 22 + (d.complaint ? 22 : 0) + (d.allergyNote ? 22 : 0);
  const rowH = (m: PrescriptionDoc['medicines'][number]) => 26 + 17 * Math.max(lines(m.name, 22), lines(m.instructions, 20), m.hint ? 2 : 1, lines(m.dose, 10));
  const hListCard = (items: string[], per: number) => 66 + items.reduce((a, t) => a + lines(t, per) * 21, 0);
  const both = d.tests.length && d.advice.length;
  const hTail = (testsAdvice ? Math.max(d.tests.length ? hListCard(d.tests, both ? 40 : 90) : 0, d.advice.length ? hListCard(d.advice, both ? 40 : 90) : 0) + 12 : 0)
    + (followUp ? 70 : 0) + (pharmacy ? 56 : 0) + 120;
  const MED_HEAD = 108 + (d.frequencyNote ? 24 : 0);

  const pages: string[] = [];
  const hdr = header('Prescription', 'file', `Rx No. ${d.number}${d.issued ? ` · ${d.issued}` : ''}`);
  let body = hdr + doctorCard + patientRow + allergy + dx;
  let room = PAGE - TOP - FOOT - FIRST_EXTRA - hDoctor - hPatient - hAllergy - hDx;
  let i = 0, cont = false;
  const meds = d.medicines;
  do {
    let rows = '', used = MED_HEAD;
    const start = i;
    while (i < meds.length && used + rowH(meds[i]!) <= room) { used += rowH(meds[i]!); rows += medRow(meds[i]!, i); i++; }
    if (i === start && meds.length && !cont && room < MED_HEAD + rowH(meds[0]!)) {
      // Not even one row fits under the patient blocks: start the medicines on the next page.
    } else {
      body += medCard(rows, cont, i === meds.length);
      room -= used + 12;
    }
    if (i < meds.length) {
      pages.push(page(body + valid, 'rx-page'));
      body = header('Prescription', 'file', `Rx No. ${d.number} · ${d.patient[0]?.[1] || ''}`);
      room = PAGE - TOP - FOOT; cont = i > 0;
    }
  } while (i < meds.length);
  if (room < hTail) {
    pages.push(page(body + valid, 'rx-page'));
    body = header('Prescription', 'file', `Rx No. ${d.number} · ${d.patient[0]?.[1] || ''}`);
  }
  pages.push(page(body + testsAdvice + followUp + pharmacy + sign + valid, 'rx-page'));
  return pages;
}

export function renderDocHtml(title: string, pages: string[], autoPrint = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="toolbar"><button class="primary" onclick="window.print()">Download PDF / Print</button><button onclick="if(navigator.share){navigator.share({title:document.title,text:document.title}).catch(function(){})}else{window.print()}">Share</button><button onclick="window.close()">Close</button></div>${pages.join('')}
${autoPrint ? '<script>(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})</script>' : ''}</body></html>`;
}

/** Open the window synchronously inside the click handler (pop-up blockers), then fill it with renderDocWindow. */
export function openDocWindow(): Window {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups to view this document.');
  w.document.write('<!doctype html><title>Preparing document…</title><p style="font:16px system-ui;padding:40px">Preparing your document…</p>');
  return w;
}

export function renderDocWindow(w: Window, title: string, pages: string[], autoPrint = false) {
  w.document.open();
  w.document.write(renderDocHtml(title, pages, autoPrint));
  w.document.close();
}

/** Opens the glass documents in one A4 window (confirmation page, plus receipt page when paid). */
export function showAppointmentDocuments(w: Window, appt: AppointmentDoc, receipt?: ReceiptDoc | null) {
  renderDocWindow(w, `Vizito ${receipt ? 'receipt' : 'appointment'} — ${appt.bookingId}`, [appointmentPage(appt), ...(receipt ? [receiptPage(receipt)] : [])]);
}

export const GLASS_BACKGROUND = BACKGROUND;
export const GLASS_LOGO = logoImg;

/** Wallet statement (patient Wallet page > Download Statement). Rows are the ledger rows already filtered on screen. */
export interface WalletStatementRow { date: string; title: string; business?: string | null; reference?: string | null; credit: boolean; amount: number; balance: number }
export function walletStatementPages(s: { patient: string; period: string; balance: number; rows: WalletStatementRow[] }, pageSize = 14): string[] {
  const chunks: WalletStatementRow[][] = [];
  for (let i = 0; i < s.rows.length; i += pageSize) chunks.push(s.rows.slice(i, i + pageSize));
  if (!chunks.length) chunks.push([]);
  const inT = s.rows.filter(r => r.credit).reduce((a, r) => a + r.amount, 0), outT = s.rows.filter(r => !r.credit).reduce((a, r) => a + r.amount, 0);
  const td = 'padding:9px 10px;border-bottom:1px solid #e3ebf1;font-size:12.5px;vertical-align:top';
  return chunks.map((rows, idx) => page(`${header('Wallet Statement', 'card', `Page ${idx + 1} of ${chunks.length}`)}
${idx === 0 ? `<section class="glass card"><h2>${icon('coins')}Statement summary</h2><div class="sum"><span>Account holder</span><b>${esc(s.patient)}</b></div><div class="sum"><span>Period</span><b>${esc(s.period)}</b></div><div class="sum"><span>Money in (refunds)</span><b>+${rupees(inT, true)}</b></div><div class="sum"><span>Money spent</span><b>−${rupees(outT, true)}</b></div><div class="total"><span>Current balance</span><b>${rupees(s.balance, true)}</b></div></section>` : ''}
<section class="glass card"><h2>${icon('card')}Transactions</h2>${rows.length ? `<table style="width:100%;border-collapse:collapse"><thead><tr>${['Date & time', 'Description', 'Reference', 'Amount', 'Balance'].map((h, i) => `<th style="${td};text-align:${i > 2 ? 'right' : 'left'};font-size:11px;color:#5b6b7a;text-transform:uppercase">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><td style="${td};white-space:nowrap">${esc(r.date)}</td><td style="${td}"><b>${esc(r.title)}</b>${r.business ? `<br><span style="color:#5b6b7a">${esc(r.business)}</span>` : ''}</td><td style="${td};white-space:nowrap;font-size:11.5px">${esc(r.reference || '—')}</td><td style="${td};text-align:right;white-space:nowrap;font-weight:700;color:${r.credit ? '#0a7a4b' : '#1d2b38'}">${r.credit ? '+' : '−'}${rupees(r.amount, true)}</td><td style="${td};text-align:right;white-space:nowrap">${rupees(r.balance, true)}</td></tr>`).join('')}</tbody></table>` : '<p>No wallet activity in this period.</p>'}<p style="font-size:11px;color:#5b6b7a;margin-top:10px">The Vizito wallet is filled only by refunds from cancelled bookings. It cannot be topped up or withdrawn to a bank account.</p></section>`));
}
