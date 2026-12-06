import { useEffect, useState } from "react";
import apiClient from "../../services/index";
import "./WalletPayPanel.css";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The patient's Vizito wallet balance (GET /wallet/me); null while loading or if it could not be read. */
export function useWalletBalance(): number | null {
  const [bal, setBal] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    apiClient.get("/wallet/me").then((r) => alive && setBal(Number(r.data?.balance ?? 0))).catch(() => alive && setBal(null));
    return () => { alive = false; };
  }, []);
  return bal;
}

/** Wallet pays first: wallet part = min(balance, total); the rest goes to Razorpay. Same rule as the server. */
/** Confirmation "Payment" line: which part the wallet paid and which part went online. */
export function paidViaLabel(total: number, wallet: number | undefined, money: (n: number) => string) {
  const w = r2(wallet || 0), online = r2(total - w);
  if (w > 0 && online <= 0) return `Paid from Vizito wallet · ${money(w)}`;
  if (w > 0) return `Vizito wallet ${money(w)} + online ${money(online)}`;
  return `Paid online · ${money(total)}`;
}

export function walletSplit(total: number | null, balance: number | null, use: boolean) {
  if (total == null) return { wallet: 0, online: null as number | null, left: balance ?? 0 };
  const wallet = use && balance ? r2(Math.min(balance, total)) : 0;
  return { wallet, online: r2(total - wallet), left: r2((balance ?? 0) - wallet) };
}

const WalletIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2" /><path d="M3 7.5V18a1.5 1.5 0 0 0 1.5 1.5H20a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1H5.5A2.5 2.5 0 0 1 3 7.5Z" /><path d="M16.5 14.25h.01" />
  </svg>
);

/** "Use Vizito wallet" switch + Wallet Deduction / Pay Online rows (design-refs/wallet). */
export function WalletPayPanel({ balance, total, on, onChange, disabled }: { balance: number | null; total: number | null; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const empty = !balance;
  const s = walletSplit(total, balance, on);
  return (
    <div className="wpp">
      <label className={`wpp-toggle${empty ? " is-empty" : ""}`}>
        <span className="wpp-ico"><WalletIcon /></span>
        <span className="wpp-label">
          <strong>Use Vizito wallet ({balance == null ? "checking…" : `${inr(balance)} available`})</strong>
          {empty && balance != null && <small>Refunds from cancelled bookings appear here.</small>}
        </span>
        <input type="checkbox" role="switch" aria-label="Use Vizito wallet" checked={on && !empty} disabled={disabled || empty} onChange={(e) => onChange(e.target.checked)} />
        <span className="wpp-switch" aria-hidden="true" />
      </label>
      {on && !empty && total != null && <>
        <div className="wpp-row wpp-deduct"><span>Wallet Deduction</span><strong>−{inr(s.wallet)}</strong></div>
        {s.online === 0 ? <>
          <div className="wpp-full" role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" /><path d="m7 12.5 3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span><strong>Paid fully from wallet</strong><small>The total amount ({inr(total)}) will be deducted from your wallet.</small></span>
          </div>
          <div className="wpp-left"><WalletIcon /><span>{inr(s.left)} remains in your wallet.</span></div>
        </> : <div className="wpp-row wpp-online"><span>Pay Online (via Razorpay)</span><strong>{inr(s.online!)}</strong></div>}
      </>}
    </div>
  );
}
