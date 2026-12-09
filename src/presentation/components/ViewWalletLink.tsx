import { Link } from "react-router-dom";
import { Wallet } from "lucide-react";

/** One "View wallet" link for every refunded-to-wallet message (all services), so they look and behave the same. */
export default function ViewWalletLink({ className = "" }: { className?: string }) {
  return (
    <Link
      to="/wallet"
      data-testid="view-wallet-link"
      className={`inline-flex items-center gap-1 font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-900 ${className}`}
    >
      <Wallet size={14} aria-hidden="true" />
      View wallet
    </Link>
  );
}
