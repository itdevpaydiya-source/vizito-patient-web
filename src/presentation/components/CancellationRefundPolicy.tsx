import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, Info, RotateCcw, CheckCircle, Clock, Wallet } from 'lucide-react';
import { walletPolicy, type WalletPolicy } from '../../services/walletPolicy';

export type PolicyService = 'doctor' | 'lab' | 'homecare' | 'pharmacy' | 'ambulance' | 'rental' | 'bloodbank';

interface Props {
  service: PolicyService;
  className?: string;
  compact?: boolean;
  /** P5: show only the first two points and a "Read policy" button that opens the full text in place. */
  brief?: boolean;
  /** Hide the "Full policy" link (used on the policy page itself). */
  noLink?: boolean;
}

type Point = { icon: React.ElementType; title: string; desc: string };
const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * Patient-facing cancellation & refund rules (owner + manager policy, 8 Dec 2026). One source for every checkout,
 * booking detail and the /cancellation-policy page. Fee, late window and free-rebook days come from GET /wallet/policy.
 */
export function policyFor(service: PolicyService, p: WalletPolicy): { title: string; label: string; points: Point[] } {
  const fee = rs(p.platform_fee);
  const h = p.late_cancel_hours;
  const feeRule = (what: string): Point => ({
    icon: Wallet,
    title: `${fee} platform fee`,
    desc: `Every online payment includes a ${fee} Vizito platform fee. It is not refunded when you cancel. If you cancelled in time, your next ${what} within ${p.free_rebook_days} days has no platform fee (once).`,
  });
  const wallet: Point = {
    icon: RotateCcw,
    title: 'Refunds go to your Vizito wallet',
    desc: 'Refunds reach your Vizito wallet within minutes. Use the wallet on any Vizito booking. If the business cancels or cannot serve you, you get everything back, platform fee included.',
  };
  switch (service) {
    case 'doctor': return { label: 'Doctor, hospital & home visit', title: 'Appointment cancellation & refund policy', points: [
      { icon: CheckCircle, title: `Cancel ${h}+ hours before`, desc: `Cancel ${h} hours or more before your slot and the consultation fee goes back to your wallet.` },
      { icon: Clock, title: `No refund in the last ${h} hours`, desc: `You can still cancel within ${h} hours of your slot, but nothing is refunded. A missed appointment (no-show) is not refunded.` },
      wallet, feeRule('doctor, hospital or home visit booking'),
    ] };
    case 'lab': return { label: 'Lab tests', title: 'Lab test cancellation & refund policy', points: [
      { icon: CheckCircle, title: 'Full refund before sample collection', desc: 'Cancel any time before your sample is collected and the test and home-collection charges go back to your wallet.' },
      { icon: Clock, title: 'Not cancellable after collection', desc: 'Once a sample is collected, the order is being processed and cannot be cancelled.' },
      wallet, feeRule('lab booking'),
    ] };
    case 'pharmacy': return { label: 'Pharmacy', title: 'Pharmacy order cancellation & refund policy', points: [
      { icon: CheckCircle, title: 'Cancel until packed', desc: 'Cancel until the pharmacy packs your order and the full medicine amount goes back to your wallet. After that, call the pharmacy.' },
      { icon: ShieldAlert, title: 'Refused at the door', desc: 'If you refuse a delivery, you get your money back except the delivery fee and the platform fee.' },
      { icon: Info, title: 'Medicines not available', desc: 'If the pharmacy cannot supply some medicines, you pay only for what you get. Any amount already paid for missing items goes back to your wallet automatically.' },
      wallet, feeRule('pharmacy order'),
    ] };
    case 'homecare': return { label: 'Home care', title: 'Home care cancellation & refund policy', points: [
      { icon: CheckCircle, title: `Cancel ${h}+ hours before the next visit`, desc: 'The price of every unused visit or shift goes back to your wallet.' },
      { icon: Clock, title: `Within ${h} hours: call the agency`, desc: `A visit starting within ${h} hours cannot be cancelled online. If the professional has already set out, half of one visit (at most ₹300) is kept for the agency.` },
      { icon: ShieldAlert, title: 'Once care has started', desc: 'A visit in progress or completed cannot be cancelled.' },
      wallet, feeRule('home care booking'),
    ] };
    case 'ambulance': return { label: 'Ambulance', title: 'Ambulance cancellation & refund policy', points: [
      { icon: CheckCircle, title: 'Free in good time', desc: 'Before an ambulance accepts, more than 2 hours before a scheduled pickup, or within 2 minutes of an urgent ambulance accepting: fare back, ₹10 Vizito fee kept.' },
      { icon: Clock, title: 'Charge after that', desc: 'Cancelling later costs ₹200, or more by distance once the ambulance has set out. The exact table is shown before you book.' },
      wallet, feeRule('ambulance booking'),
    ] };
    case 'rental': return { label: 'Medical equipment', title: 'Equipment rental cancellation & refund policy', points: [
      { icon: CheckCircle, title: 'Cancel before dispatch', desc: 'Cancel before the equipment is dispatched and the rental amount goes back to your wallet.' },
      { icon: Clock, title: 'After dispatch: return it', desc: 'Once dispatched, the order cannot be cancelled. Arrange a return from your order page instead.' },
      { icon: ShieldAlert, title: 'Security deposit', desc: 'The refundable deposit goes back to your wallet after the return inspection, minus any damage charge the provider records.' },
      wallet, feeRule('equipment order'),
    ] };
    case 'bloodbank': return { label: 'Blood bank', title: 'Blood request cancellation & refund policy', points: [
      { icon: CheckCircle, title: 'Cancel until the blood is issued', desc: 'Cancel any time before the blood is issued. The processing charge goes back to your wallet and reserved units return to stock.' },
      wallet, feeRule('blood request'),
    ] };
  }
}

export const POLICY_SERVICES: PolicyService[] = ['doctor', 'lab', 'pharmacy', 'homecare', 'ambulance', 'rental', 'bloodbank'];
const FALLBACK: WalletPolicy = { platform_fee: 10, late_cancel_hours: 2, free_rebook_days: 7 };

export function useWalletPolicy(): WalletPolicy {
  const [p, setP] = useState<WalletPolicy>(FALLBACK);
  useEffect(() => { let alive = true; walletPolicy().then((v) => alive && setP(v)).catch(() => undefined); return () => { alive = false; }; }, []);
  return p;
}

export default function CancellationRefundPolicy({ service, className = '', compact = false, noLink = false, brief = false }: Props) {
  const policy = policyFor(service, useWalletPolicy());
  const more = !noLink && <Link to={`/cancellation-policy#${service}`} className="text-teal-700 font-bold hover:underline">Full policy</Link>;
  const [readOpen, setReadOpen] = useState(false);
  useEffect(() => {
    if (!readOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setReadOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOpen]);

  if (brief) {
    return (
      <div className={`rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600 space-y-1 ${className}`} data-testid="cancellation-policy">
        {policy.points.slice(0, 2).map((pt, i) => <p key={i}><strong className="text-slate-700">{pt.title}:</strong> {pt.desc}</p>)}
        <button type="button" onClick={() => setReadOpen(true)} className="text-teal-700 font-bold hover:underline cursor-pointer">Read policy</button>
        {readOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setReadOpen(false)}>
            <div role="dialog" aria-modal="true" aria-labelledby="policy-read-title" className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-3 text-left" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3">
                <h2 id="policy-read-title" className="text-base font-extrabold text-slate-900">{policy.title}</h2>
                <button type="button" autoFocus onClick={() => setReadOpen(false)} aria-label="Close policy" className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 cursor-pointer">✕</button>
              </div>
              <ul className="space-y-2 text-sm text-slate-700">
                {policy.points.map((pt, i) => <li key={i}><strong className="text-slate-900">{pt.title}:</strong> {pt.desc}</li>)}
              </ul>
              {more && <p className="text-xs">{more}</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (compact) {
    return (
      <div className={`rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5 ${className}`} data-testid="cancellation-policy">
        <p className="font-bold text-slate-800 flex items-center gap-1.5 text-xs">
          <Info className="w-3.5 h-3.5 text-teal-600 shrink-0" />
          {policy.title}
        </p>
        <ul className="space-y-1 text-slate-600 text-[11px] leading-relaxed">
          {policy.points.map((pt, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <span className="text-teal-600 font-bold shrink-0">•</span>
              <span><strong className="text-slate-700">{pt.title}:</strong> {pt.desc}</span>
            </li>
          ))}
        </ul>
        {more && <p className="text-[11px]">{more}</p>}
      </div>
    );
  }

  return (
    <div className={`rounded-2xl bg-gradient-to-br from-slate-50 to-teal-50/20 border border-teal-100 p-4 sm:p-5 space-y-3 shadow-2xs ${className}`} data-testid="cancellation-policy">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
        <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-teal-600 shrink-0" />
          {policy.title}
        </h4>
        {more && <span className="text-[11px]">{more}</span>}
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        {policy.points.map((pt, i) => {
          const Icon = pt.icon;
          return (
            <div key={i} className="bg-white/80 rounded-xl p-3 border border-slate-100 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <Icon className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                <span>{pt.title}</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">{pt.desc}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
