import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Copy, Phone, Truck } from 'lucide-react';
import { rentalOrdersApi, type RentalOrder } from '../../modules/equipment/rentalOrdersApi';
// MainLayout already sits behind the session guard; skip polling if the token is gone (logout).
const hasActiveSession = () => Boolean(localStorage.getItem('vizito_token') || localStorage.getItem('vizito_user'));

/**
 * Shown on every patient page while an equipment rental is at the door: the delivery code (or the return
 * pickup code) the patient reads to the agent — no digging through Bookings. Disappears once handed over.
 */
const POLL_MS = 30000;

const codeOf = (o: RentalOrder) =>
  o.delivery_code
    ? { kind: 'delivery' as const, code: o.delivery_code }
    : o.return_code
    ? { kind: 'return' as const, code: o.return_code }
    : null;

export const HandoverCodeBanner: React.FC = () => {
  const [orders, setOrders] = useState<RentalOrder[]>([]);
  const [copied, setCopied] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => {
      if (!hasActiveSession()) return;
      rentalOrdersApi
        .list()
        .then((x) => live && setOrders(x.filter((o) => codeOf(o))))
        .catch(() => undefined); // banner is a shortcut; the order page still has the code
    };
    load();
    const t = window.setInterval(load, POLL_MS);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      live = false;
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const { pathname } = useLocation();
  // The order's own page already shows its code in full.
  const shown = orders.filter((o) => !pathname.startsWith(`/equipment-rental/orders/${o.id}`));
  if (!shown.length) return null;

  const copy = (o: RentalOrder, code: string) => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(o.id);
      window.setTimeout(() => setCopied(null), 2000);
    });
  };

  return (
    <div className="mb-4 space-y-2" aria-live="polite">
      {shown.map((o) => {
        const c = codeOf(o)!;
        return (
          <section
            key={o.id}
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#F0DFCF] bg-[#FDF7F1] px-4 py-3 shadow-2xs"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#F3DEC9] text-[#9C4119]">
              <Truck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 truncate">
                {c.kind === 'delivery' ? `${o.product?.name || 'Your equipment'} is on the way` : `Pickup for ${o.product?.name || 'your equipment'}`}
              </p>
              <p className="text-xs text-slate-600">
                Tell this code to the {c.kind === 'delivery' ? 'delivery' : 'pickup'} agent
                {o.agent?.name ? ` (${o.agent.name})` : ''} at your door.
              </p>
            </div>
            <strong
              className="rounded-xl bg-white border border-[#E7DDD3] px-4 py-1.5 text-2xl font-extrabold tracking-[0.3em] text-slate-900 tabular-nums"
              aria-label={`${c.kind} code ${c.code.split('').join(' ')}`}
            >
              {c.code}
            </strong>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copy(o, c.code)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E7DDD3] bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                {copied === o.id ? <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                {copied === o.id ? 'Copied' : 'Copy'}
              </button>
              {o.agent?.phone && (
                <a
                  href={`tel:${o.agent.phone}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E7DDD3] bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  Call
                </a>
              )}
              <Link
                to={`/equipment-rental/orders/${o.id}/track`}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#B45F28] px-4 text-xs font-bold text-white hover:bg-[#93491D]"
              >
                Track
              </Link>
            </div>
          </section>
        );
      })}
    </div>
  );
};

export default HandoverCodeBanner;
