import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import CancellationRefundPolicy, { POLICY_SERVICES, policyFor, useWalletPolicy } from '../../components/CancellationRefundPolicy';

/** /cancellation-policy: every service's cancellation & refund rules on one page (deep link: #lab, #ambulance …). */
export default function CancellationPolicyScreen() {
  const p = useWalletPolicy();
  const { hash } = useLocation();
  const navigate = useNavigate();
  // Wait a frame: on a deep link the page is still laying out when this first runs.
  useEffect(() => { if (!hash) return; const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 50); return () => clearTimeout(t); }, [hash]);
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      <nav className="text-xs text-slate-500"><Link to="/dashboard" className="hover:underline">Dashboard</Link> › <Link to="/help" className="hover:underline">Help &amp; Support</Link> › Cancellation &amp; refunds</nav>
      <header className="space-y-1.5">
        <h1 className="text-2xl font-black text-slate-900">Cancellation &amp; refund policy</h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Refunds go to your Vizito wallet. Every online payment includes a ₹{p.platform_fee} Vizito platform fee, which is kept when you cancel and refunded when the business cancels.
          After an in-time cancellation, your next booking of the same type within {p.free_rebook_days} days has no platform fee (once).
        </p>
      </header>
      <nav aria-label="Services" className="flex flex-wrap gap-2">
        {POLICY_SERVICES.map((s) => <a key={s} href={`#${s}`} onClick={(e) => { e.preventDefault(); navigate({ hash: s }, { replace: true }); document.getElementById(s)?.scrollIntoView({ block: 'start' }); }} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:border-teal-400">{policyFor(s, p).label}</a>)}
      </nav>
      {POLICY_SERVICES.map((s) => (
        <section key={s} id={s} aria-label={policyFor(s, p).label} className="scroll-mt-24">
          <CancellationRefundPolicy service={s} noLink />
        </section>
      ))}
      <p className="text-xs text-slate-500">Questions about a refund? <Link to="/wallet" className="text-teal-700 font-bold">See your wallet history</Link> or <Link to="/help" className="text-teal-700 font-bold">contact support</Link>.</p>
    </div>
  );
}
