import React, { useEffect, useState, useCallback } from 'react';
import { FileText, ChevronRight, Sparkles, AlertTriangle } from 'lucide-react';
import { hcEnquiriesMineApi, hcEnquiryWithdrawApi, hcQuoteDeclineApi, type HcEnquiry, type HcQuote } from '../../../../services/homecareHelper';
import EnquiryTrackerModal from './EnquiryTrackerModal';
import QuoteReviewModal from './QuoteReviewModal';

interface EnquiriesListProps {
  onQuoteAccepted?: () => void;
  initialEnquiryId?: string | null;
  className?: string;
}

const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  NEW: { label: 'Enquiry Received', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  CALLED: { label: 'Care Manager Called', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  CALLBACK_SCHEDULED: { label: 'Callback Scheduled', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  ASSESSMENT_SCHEDULED: { label: 'Assessment Scheduled', cls: 'bg-purple-50 text-purple-800 border-purple-200' },
  ASSESSED: { label: 'Assessed — Quote Coming', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  QUOTE_SENT: { label: 'Care Quote Ready', cls: 'bg-amber-50 text-amber-900 border-amber-300 font-extrabold ring-2 ring-amber-400/20' },
  QUOTED: { label: 'Care Quote Ready', cls: 'bg-amber-50 text-amber-900 border-amber-300 font-extrabold ring-2 ring-amber-400/20' },
  ACCEPTED: { label: 'Care Plan Active', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CLOSED: { label: 'Closed', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  LOST: { label: 'Closed / Archived', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export default function EnquiriesList({ onQuoteAccepted, initialEnquiryId, className = '' }: EnquiriesListProps) {
  const [enquiries, setEnquiries] = useState<HcEnquiry[] | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState(false);
  const [selectedEnquiry, setSelectedEnquiry] = useState<HcEnquiry | null>(null);
  const [deepLinkHandled, setDeepLinkHandled] = useState(false);
  const [reviewQuote, setReviewQuote] = useState<HcQuote | null>(null);

  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [withdrawError, setWithdrawError] = useState('');
  const REASONS = ['No longer needed', 'Found care elsewhere', 'Too expensive', 'Plans changed'];
  const openConfirm = (id: string) => { setConfirmFor(id); setReason(''); setWithdrawError(''); };
  const withdrawOrDecline = async (enq: HcEnquiry, nextQuote?: HcQuote | null) => {
    const isRenewalDecline = enq.status === 'ACCEPTED' && Boolean(nextQuote && nextQuote.status === 'SENT');
    if (reason.trim().length < 3) { setWithdrawError('Choose or type a reason (at least 3 characters).'); return; }
    setWithdrawing(enq.id); setWithdrawError('');
    try {
      if (isRenewalDecline && nextQuote) {
        await hcQuoteDeclineApi(nextQuote.id, reason.trim());
      } else {
        await hcEnquiryWithdrawApi(enq.id, reason.trim());
      }
      setConfirmFor(null);
      await loadEnquiries();
    } catch (err: any) {
      const m = err?.response?.data?.message;
      setWithdrawError(Array.isArray(m) ? m.join(' ') : m || 'Unable to update. Please try again.');
    } finally {
      setWithdrawing(null);
    }
  };
  const loadEnquiries = useCallback(async () => {
    setError(false);
    try {
      const data = await hcEnquiriesMineApi();
      setEnquiries(data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEnquiries();
  }, [loadEnquiries]);

  useEffect(() => {
    if (!initialEnquiryId || deepLinkHandled || !enquiries?.length) return;
    const match = enquiries.find((e) => e.id === initialEnquiryId || e.enquiry_number === initialEnquiryId);
    if (match) setSelectedEnquiry(match);
    setDeepLinkHandled(true);
  }, [initialEnquiryId, deepLinkHandled, enquiries]);

  if (loading) {
    return <div className="text-xs text-slate-400 py-3">Loading active enquiries...</div>;
  }

  if(error)return <section role="alert" className="hcj-state"><h2>Unable to load your care quotes</h2><p>Please try again.</p><button onClick={loadEnquiries}>Retry</button></section>;
  if (!enquiries || enquiries.length === 0) return <section className="hcj-state"><h2>No care quote requests yet</h2><p>Share your long-term care needs to request a quote from an agency.</p><a className="hcj-primary" href="/home-care?tab=long-term">Request a quote</a></section>;

  return (
    <div className={`space-y-3 ${className}`} data-testid="patient-enquiries-section">
      {enquiries.flatMap(e=>(e.quotes|| (e.quote?[e.quote]:[])).filter(q=>q.status==='SENT'&&new Date(q.valid_until).getTime()>Date.now()).map(q=>({q,agency:e.agency?.name}))).length>1&&<section className="hcj hcj-team"><h2>Compare available quotes</h2><div className="hcj-table-scroll"><table><thead><tr><th>Agency / plan</th><th>Shift price</th><th>Shifts / cycle</th><th>Total incl. tax</th><th>Advance</th><th>Includes</th><th/></tr></thead><tbody>{enquiries.flatMap(e=>(e.quotes||(e.quote?[e.quote]:[])).filter(q=>q.status==='SENT'&&new Date(q.valid_until).getTime()>Date.now()).map(q=><tr key={q.id}><td>{e.agency?.name}<br/>{q.service.name}{(q.total_cycles ?? 1) > 1 || (q.cycle_no ?? 1) > 1 ? ` (Cycle ${q.cycle_no ?? 1} of ${q.total_cycles ?? 1})` : ''}</td><td>₹{q.rate_per_shift}</td><td>{q.shifts_per_cycle} / {q.cycle_days} days</td><td>₹{q.total}</td><td>₹{q.advance}</td><td>{q.includes||'Not provided'}</td><td><button onClick={()=>setReviewQuote(q)}>Review & accept</button></td></tr>))}</tbody></table></div></section>}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
          <FileText className="w-4 h-4 text-teal-700" />
          <span>Active Enquiries & Care Quotes ({enquiries.length})</span>
        </h3>
        <span className="text-[11px] font-bold text-slate-500">
          Live Agency Status
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {enquiries.map((enq) => {
          const st = enq.status === 'ACCEPTED' && enq.coverage?.renewal_ended ? { label: 'Plan ended', cls: 'bg-slate-100 text-slate-700 border-slate-200' } : STATUS_MAP[enq.status] || { label: enq.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
          const latestQuote: HcQuote | undefined = enq.quote || (enq.quotes && enq.quotes.find((q: any) => q.status === 'SENT')) || (enq.quotes && enq.quotes[0]);
          const quoteExpired = Boolean(latestQuote && latestQuote.status === 'EXPIRED');
          const hasQuote = Boolean(latestQuote && !quoteExpired && latestQuote.status === 'SENT');
          const isRenewalQuote = Boolean(hasQuote && latestQuote && ((latestQuote.cycle_no ?? 1) > 1 || enq.status === 'ACCEPTED'));
          const cycleBadge = latestQuote && ((latestQuote.total_cycles ?? 1) > 1 || (latestQuote.cycle_no ?? 1) > 1)
            ? `Cycle ${latestQuote.cycle_no ?? 1} of ${latestQuote.total_cycles ?? 1}`
            : null;
          const canWithdrawOrDecline = confirmFor !== enq.id && (!['ACCEPTED', 'CLOSED'].includes(enq.status) || isRenewalQuote);

          return (
            <div
              key={enq.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-teal-300 transition space-y-3 flex flex-col justify-between min-w-0 max-w-full"
              data-testid="enquiry-card"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-teal-700 block">
                      Enquiry #{enq.enquiry_number}
                    </span>
                    <h4 className="text-sm font-black text-slate-900 mt-0.5">
                      {enq.agency?.name}
                    </h4>
                  </div>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                <div className="text-xs text-slate-600 mt-2 space-y-1">
                  <div>
                    <span className="font-semibold text-slate-700">Plan:</span>{' '}
                    {enq.care_type_label || enq.service?.name || 'Home care'}
                    {enq.shift_label || enq.duration_preference ? ` · ${enq.shift_label || enq.duration_preference}` : ''}
                    {enq.duration_days ? ` · ${enq.duration_days} days` : ''}
                  </div>
                  {enq.patient_name || enq.patient?.name ? (
                    <div>
                      <span className="font-semibold text-slate-700">Patient:</span> {enq.patient_name || enq.patient?.name}
                    </div>
                  ) : null}
                </div>

                {enq.coverage && enq.coverage.covered_days > 0 && (
                  <div className="mt-2.5 p-2.5 rounded-xl border border-teal-200 bg-teal-50/70 space-y-1.5" data-testid="patient-enquiry-coverage">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-teal-950">
                      <span>{enq.coverage.summary}</span>
                      <span className="font-mono text-[11px] text-teal-800 shrink-0">{enq.coverage.covered_days}/{enq.coverage.total_days}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-teal-100 overflow-hidden">
                      <div
                        className="h-full bg-teal-700 rounded-full"
                        style={{ width: `${enq.coverage.total_days > 0 ? Math.min(100, Math.round((enq.coverage.covered_days / enq.coverage.total_days) * 100)) : 0}%` }}
                      />
                    </div>
                  </div>
                )}

                {enq.coverage?.renewal_ended && (
                  <div className="mt-2 p-2.5 rounded-xl border border-rose-200 bg-rose-50/80 text-xs font-semibold text-rose-900 flex items-start gap-2" data-testid="patient-renewal-ended">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Care ends after the current cycle{enq.coverage.renewal_end_reason ? ` (${enq.coverage.renewal_end_reason})` : ''}.</span>
                  </div>
                )}

                {hasQuote && latestQuote && (
                  <div className="mt-2.5 p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 font-bold" data-testid="patient-quote-banner">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="truncate">
                        Quote #{latestQuote.quote_number}
                        {cycleBadge ? ` · ${cycleBadge}` : ''}: <b>₹{latestQuote.total.toLocaleString('en-IN')}</b>
                      </span>
                    </div>
                    <span className="text-[10px] bg-amber-200/80 text-amber-900 px-1.5 py-0.5 rounded uppercase shrink-0">
                      {cycleBadge || 'Action Required'}
                    </span>
                  </div>
                )}
              </div>

              {/* Action buttons */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedEnquiry(enq)}
                  data-testid="track-enquiry-btn"
                  className="text-xs font-bold text-slate-700 hover:text-teal-700 inline-flex items-center gap-1 transition"
                >
                  <span>Track Status</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {canWithdrawOrDecline && (
                    <button
                      type="button"
                      onClick={() => openConfirm(enq.id)}
                      data-testid="withdraw-enquiry-btn"
                      className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 text-slate-700 font-bold text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                    >
                      {hasQuote ? 'Decline quote' : 'Withdraw'}
                    </button>
                  )}
                  {hasQuote && latestQuote && (
                    <button
                      type="button"
                      onClick={() => setReviewQuote(latestQuote)}
                      data-testid="review-quote-btn"
                      className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow-sm transition"
                    >
                      Review & Pay
                    </button>
                  )}
                  </div>
              </div>
              {confirmFor === enq.id && (
                <div role="group" aria-labelledby={`wd-${enq.id}`} className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 space-y-2.5" data-testid="withdraw-confirm">
                  <div>
                    <p id={`wd-${enq.id}`} className="text-xs font-black text-slate-900">
                      {isRenewalQuote
                        ? `Decline ${cycleBadge || 'next cycle'} quote?`
                        : hasQuote
                          ? 'Decline this quote and close the enquiry?'
                          : 'Withdraw this enquiry?'}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {isRenewalQuote
                        ? 'Your active shifts continue to the end of this cycle, and care ends afterwards. No renewals will be billed.'
                        : `${enq.agency?.name || 'The agency'} will be told${hasQuote ? ' and the quote cancelled' : ''}. This can’t be undone.`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {REASONS.map((r) => (
                      <button key={r} type="button" aria-pressed={reason === r} onClick={() => { setReason(r); setWithdrawError(''); }}
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition ${reason === r ? 'bg-teal-700 border-teal-700 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-teal-400'}`}>{r}</button>
                    ))}
                  </div>
                  <label className="sr-only" htmlFor={`wd-reason-${enq.id}`}>Reason</label>
                  <input id={`wd-reason-${enq.id}`} value={reason} maxLength={300} onChange={(e) => { setReason(e.target.value); setWithdrawError(''); }} placeholder="Or type a reason"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-300" />
                  {withdrawError && <p role="alert" className="text-[11px] font-bold text-rose-700">{withdrawError}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setConfirmFor(null)} disabled={withdrawing === enq.id} className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 hover:bg-white transition">Keep it</button>
                    <button type="button" onClick={() => withdrawOrDecline(enq, latestQuote)} disabled={withdrawing === enq.id} data-testid="withdraw-confirm-btn"
                      className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-black shadow-sm disabled:opacity-60 transition">
                      {withdrawing === enq.id ? 'Saving…' : hasQuote ? 'Decline quote' : 'Withdraw enquiry'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Tracker Modal */}
      {selectedEnquiry && (
        <EnquiryTrackerModal
          isOpen={true}
          onClose={() => setSelectedEnquiry(null)}
          enquiry={selectedEnquiry}
          onOpenQuote={(q) => {
            setSelectedEnquiry(null);
            setReviewQuote(q);
          }}
        />
      )}

      {/* Quote Review Modal */}
      {reviewQuote && (
        <QuoteReviewModal
          isOpen={true}
          onClose={() => setReviewQuote(null)}
          quote={reviewQuote}
          onAccepted={() => {
            loadEnquiries();
            if (onQuoteAccepted) onQuoteAccepted();
          }}
          onDeclined={() => {
            loadEnquiries();
          }}
        />
      )}
    </div>
  );
}
