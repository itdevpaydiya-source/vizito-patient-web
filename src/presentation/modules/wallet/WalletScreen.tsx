import { useCallback, useEffect, useState, type ElementType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDown, ArrowLeft, ArrowUp, Ambulance, ArrowRight, Building2, Check, ChevronLeft, ChevronRight, Download, Droplet,
  FlaskConical, HeartPulse, Info, PackageCheck, Pill, Printer, RotateCcw, Search, Share2, Stethoscope, Wallet,
} from 'lucide-react';
import apiClient from '../../../services/index';
import ThemedSelect from '../../components/forms/ThemedSelect';
import { StateError, StateFilteredEmpty, StateLoading } from '../bookings/BookingStates';
import { notifySuccess } from '../../../utils/feedback';
import { openDocWindow, renderDocWindow, walletStatementPages } from '../../../utils/glassDocs';
import './WalletScreen.css';

/** Patient wallet (design-refs/wallet/wallet-4-screens.png + wallet-empty.png). Closed wallet: refunds in, bookings out. */
interface Row {
  id: string; type: 'CREDIT' | 'DEBIT'; amount: number; balance_after: number; source: 'REFUND' | 'PAYMENT' | 'REVERSAL';
  business_type: string | null; business_name: string | null; reference: string | null; trip_number?: string | null; note: string | null; created_at: string;
}
interface Ledger { balance: number; items: Row[]; total: number; page: number; page_size: number; businesses: string[] }

const PAGE = 10;
const money = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (d: string) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Ledger business_type values -> label + icon. Unknown types fall back to their own words. */
const KINDS: [RegExp, string, ElementType][] = [
  [/home.?care/i, 'Home care', HeartPulse],
  [/home|visit/i, 'Home visit', HeartPulse],
  [/lab/i, 'Lab test', FlaskConical],
  [/pharm/i, 'Pharmacy order', Pill],
  [/hosp/i, 'Hospital appointment', Building2],
  [/appointment|doctor|consult|clinic/i, 'Doctor appointment', Stethoscope],
  [/blood/i, 'Blood request', Droplet],
  [/ambul/i, 'Ambulance trip', Ambulance],
  [/rent|equip/i, 'Equipment rental', PackageCheck],
];
export function walletKind(t: string | null): { label: string; Icon: ElementType } {
  const k = KINDS.find(([re]) => re.test(String(t || '')));
  if (k) return { label: k[1], Icon: k[2] };
  const raw = String(t || '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return { label: raw ? raw[0].toUpperCase() + raw.slice(1) : 'Vizito booking', Icon: Wallet };
}
export function walletTitle(r: Pick<Row, 'source' | 'business_type'>) {
  const k = walletKind(r.business_type).label;
  if (r.source === 'REFUND') return `Refund – ${k}`;
  if (r.source === 'REVERSAL') return `Returned – ${k} payment not completed`;
  return `Payment – ${k}`;
}

/** Reference as the patient sees it on that service screen (old pharmacy rows were "#abcd1234"). */
const refLabel = (r: { reference?: string | null; business_type?: string | null; trip_number?: string | null }) => {
  if (r.trip_number) return `Trip ${r.trip_number}`;
  // BK-/AU- numbers are Vizito's own payment records, not a trip the patient can look up.
  if (r.business_type === "ambulance" && !/^AT-/i.test(String(r.reference || ""))) return `Ref ${r.reference}`;
  const raw = String(r.reference || "").replace(/^#/, "");
  const id = /^[0-9a-f]{8}$/i.test(raw) ? raw.toUpperCase() : raw;
  const what = r.business_type === "pharmacy" || r.business_type === "rental" ? "Order" : r.business_type === "bloodbank" ? "Request" : r.business_type === "ambulance" ? "Trip" : "Booking";
  return `${what} #${id}`;
};

export default function WalletScreen() {
  const navigate = useNavigate();
  const [data, setData] = useState<Ledger | null>(null);
  const [error, setError] = useState('');
  const [hasAny, setHasAny] = useState<boolean | null>(null);
  const [q, setQ] = useState(''), [typed, setTyped] = useState('');
  const [type, setType] = useState(''), [business, setBusiness] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [note, setNote] = useState('');

  const params = useCallback((p: number, size: number) => ({ page: p, page_size: size, sort, ...(type && { type }), ...(business && { business }), ...(from && { from }), ...(to && { to }), ...(q && { q }) }), [sort, type, business, from, to, q]);

  // Search waits for typing to pause.
  useEffect(() => { const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [typed]);

  useEffect(() => {
    let live = true; setError('');
    apiClient.get('/wallet/me/ledger', { params: params(page, PAGE) })
      .then((r) => { if (!live) return; setData(r.data); })
      .catch((e) => live && setError(e?.response?.data?.message || 'We could not load your wallet. Please try again.'));
    return () => { live = false; };
  }, [params, page, tick]);

  // Whether the wallet has ANY activity (empty wallet = disabled filters / PDF / share / print).
  useEffect(() => {
    apiClient.get('/wallet/me/ledger', { params: { page: 1, page_size: 1 } }).then((r) => setHasAny(Number(r.data?.total) > 0)).catch(() => setHasAny(null));
  }, [tick]);

  const filtered = !!(q || type || business || from || to);
  const clear = () => { setTyped(''); setQ(''); setType(''); setBusiness(''); setFrom(''); setTo(''); setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  /** Every row matching the current filters (the statement is not limited to the visible page). */
  const allRows = async () => {
    const out: Row[] = [];
    for (let p = 1; p <= 50; p++) {
      const r = (await apiClient.get('/wallet/me/ledger', { params: params(p, 100) })).data as Ledger;
      out.push(...r.items);
      if (out.length >= r.total || !r.items.length) break;
    }
    return out;
  };
  const patientName = () => { try { const u = JSON.parse(localStorage.getItem('vizito_user') || '{}'); return u.fullName || u.full_name || u.name || 'Vizito patient'; } catch { return 'Vizito patient'; } };
  const period = () => from || to ? `${from ? new Date(from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Start'} – ${to ? new Date(to).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Today'}` : 'All time';
  const statement = async (print: boolean) => {
    setNote('');
    let w: Window;
    try { w = openDocWindow(); } catch (e) { setNote((e as Error).message); return; }
    try {
      const rows = await allRows();
      renderDocWindow(w, `Vizito wallet statement - ${period()}`, walletStatementPages({
        patient: patientName(), period: period(), balance: data?.balance ?? 0,
        rows: rows.map((r) => ({ date: when(r.created_at), title: walletTitle(r), business: r.business_name, reference: r.reference ? refLabel(r) : null, credit: r.type === 'CREDIT', amount: r.amount, balance: r.balance_after })),
      }), print);
    } catch { w.close(); setNote('We could not prepare the statement. Please try again.'); }
  };
  const share = async () => {
    const url = `${window.location.origin}/wallet`;
    try {
      if (navigator.share) await navigator.share({ title: 'My Vizito wallet', url });
      else { await navigator.clipboard.writeText(url); notifySuccess('Wallet link copied'); setNote('Wallet link copied. It opens after signing in to Vizito.'); }
    } catch { /* share sheet closed */ }
  };

  const empty = hasAny === false;
  const off = empty || hasAny === null;

  return (
    <div className="wlt-page">
      <header className="wlt-head">
        <button type="button" className="wlt-back" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft /></button>
        <h1>Wallet</h1>
      </header>

      <div className="wlt-top">
        <section className="wlt-balance" aria-label="Wallet balance">
          <span className="wlt-balance-icon"><Wallet aria-hidden="true" /></span>
          <div>
            <p className="wlt-balance-label">Wallet Balance</p>
            <p className="wlt-balance-amount">{data ? <>{money(data.balance).replace(/\.00$/, '')}{data.balance > 0 && <small> available</small>}</> : '—'}</p>
            <p className="wlt-balance-sub">Refunds from cancelled bookings.<br />Usable on your next Vizito booking. Never expires.</p>
          </div>
        </section>
        <section className="wlt-how" aria-label="How your wallet works">
          <h2><Info aria-hidden="true" />How your wallet works</h2>
          <ul>
            <li><Check aria-hidden="true" />Filled only by refunds from cancelled bookings.</li>
            <li><Check aria-hidden="true" />Use it at checkout for doctor and hospital appointments, lab tests, pharmacy orders, ambulance trips, home care and doctor home visits.</li>
            <li><Check aria-hidden="true" />No add money and no withdrawal to bank.</li>
            <li><Check aria-hidden="true" />Wallet money never expires.</li>
          </ul>
        </section>
      </div>

      <section className="wlt-history" aria-label="Transaction history">
        <div className="wlt-history-head">
          <h2>Transaction History</h2>
          <div className="wlt-actions">
            <button type="button" disabled={off} onClick={() => void statement(false)}><Download aria-hidden="true" />Download Statement (PDF)</button>
            <button type="button" disabled={off} onClick={() => void share()}><Share2 aria-hidden="true" />Share</button>
            <button type="button" disabled={off} onClick={() => void statement(true)}><Printer aria-hidden="true" />Print</button>
          </div>
        </div>
        {note && <p className="wlt-note" role="status">{note}</p>}

        <div className="wlt-filters">
          <label className="wlt-search"><Search aria-hidden="true" /><input type="search" aria-label="Search wallet transactions" placeholder="Search booking ID or business" value={typed} disabled={off} onChange={(e) => setTyped(e.target.value)} /></label>
          <ThemedSelect variant="menu" aria-label="Credits or debits" value={type} disabled={off} onChange={(e) => { setType(e.target.value); setPage(1); }}>
            <option value="">Credits &amp; Debits</option><option value="CREDIT">Credits (money in)</option><option value="DEBIT">Debits (money spent)</option>
          </ThemedSelect>
          <ThemedSelect variant="menu" aria-label="Business type" value={business} disabled={off} onChange={(e) => { setBusiness(e.target.value); setPage(1); }}>
            <option value="">All Business Types</option>
            {(data?.businesses || []).map((b) => <option key={b} value={b}>{walletKind(b).label}</option>)}
          </ThemedSelect>
          <label className="wlt-date">From<input type="date" aria-label="From date" value={from} max={to || undefined} disabled={off} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
          <label className="wlt-date">To<input type="date" aria-label="To date" value={to} min={from || undefined} disabled={off} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
        </div>

        {error ? <StateError title="Unable to load your wallet" description={error} retry={() => setTick((t) => t + 1)} />
          : !data || hasAny === null ? <StateLoading layout="rows" />
          : empty ? (
            <div className="wlt-empty">
              <span className="wlt-empty-art"><Wallet aria-hidden="true" /></span>
              <h3>No wallet activity yet.</h3>
              <p>Refunds from cancelled bookings will appear here instantly.</p>
              <Link className="booking-button primary" to="/healthcare-services">Explore services <ArrowRight aria-hidden="true" /></Link>
            </div>
          )
          : !data.items.length ? <StateFilteredEmpty title="No transactions match your filters" description="Try another search, type or date range." clear={clear} />
          : (
            <>
              <div className="wlt-table-wrap">
                <table className="wlt-table">
                  <thead><tr>
                    <th><button type="button" className="wlt-sort" onClick={() => { setSort((s) => (s === 'desc' ? 'asc' : 'desc')); setPage(1); }} aria-label={`Date and time, ${sort === 'desc' ? 'newest first' : 'oldest first'}. Change order`}>Date &amp; Time {sort === 'desc' ? <ArrowDown /> : <ArrowUp />}</button></th>
                    <th>Description</th><th>Type</th><th className="num">Amount</th><th className="num">Balance</th>
                  </tr></thead>
                  <tbody>
                    {data.items.map((r) => {
                      const { Icon } = walletKind(r.business_type); const credit = r.type === 'CREDIT';
                      return (
                        <tr key={r.id}>
                          <td className="wlt-when">{when(r.created_at)}</td>
                          <td>
                            <div className="wlt-desc">
                              <span className="wlt-kind">{r.source === 'REVERSAL' ? <RotateCcw aria-hidden="true" /> : <Icon aria-hidden="true" />}</span>
                              <div>
                                <strong>{walletTitle(r)}</strong>
                                {r.business_name && <span>{r.business_name}</span>}
                                {r.reference && <span className="wlt-ref">{refLabel(r)}</span>}
                                {r.note && <span className="wlt-sub">{r.note}</span>}
                              </div>
                            </div>
                          </td>
                          <td><span className={`wlt-pill ${credit ? 'in' : 'out'}`}>{credit ? 'Credit' : 'Debit'}</span></td>
                          <td className={`num wlt-amt ${credit ? 'in' : 'out'}`}>{credit ? '+' : '−'}{money(r.amount)}</td>
                          <td className="num">{money(r.balance_after)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="wlt-paging">
                <span>Showing {(data.page - 1) * PAGE + 1} – {(data.page - 1) * PAGE + data.items.length} of {data.total} transaction{data.total === 1 ? '' : 's'}</span>
                {pages > 1 && (
                  <nav aria-label="Pages">
                    <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /></button>
                    {Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p === 1 || p === pages || Math.abs(p - page) <= 2).map((p, i, arr) => (
                      <span key={p}>{i > 0 && p - arr[i - 1] > 1 && <em>…</em>}<button type="button" aria-current={p === page ? 'page' : undefined} className={p === page ? 'on' : ''} onClick={() => setPage(p)}>{p}</button></span>
                    ))}
                    <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}><ChevronRight /></button>
                  </nav>
                )}
              </div>
              {filtered && <button type="button" className="wlt-clear" onClick={clear}>Clear filters</button>}
            </>
          )}
      </section>
    </div>
  );
}
