import CancellationRefundPolicy from '../../components/CancellationRefundPolicy';
import { useEffect, useState } from 'react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import { payOrderApi, type PatientOrderV2 } from '../../../services/pharmacyOrderHelper';
import { onlinePaymentConfig, payOnline, PaymentCancelled, type OnlinePaymentConfig } from '../../../services/razorpayCheckout';
import type { ProcessPaymentInput } from '../../../services/bookingHelper';
import { errorText, money } from './pharmacyV2Ui';
import { useOrderFeeQuote } from '../../../services/walletPolicy';
import { useWalletBalance, walletSplit, WalletPayPanel } from '../../../components/wallet/WalletPayPanel';

export default function PharmacyPaymentDialog({ order, onClose, onPaid }: {
  order: PatientOrderV2;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState<OnlinePaymentConfig | null>(null);
  // Wallet W3c: online payment = order total + Vizito platform fee; the wallet pays first.
  const feeQuote = useOrderFeeQuote(order.id); // 0 with a free rebook (pharmacy order cancelled in time, last 7 days)
  const platformFee = feeQuote?.fee ?? null;
  const walletBal = useWalletBalance();
  const [useWallet, setUseWallet] = useState(true);
  const payTotal = platformFee != null ? Math.round((Number(order.total_amount) + platformFee) * 100) / 100 : null;
  const split = walletSplit(payTotal, walletBal, useWallet);
  const online = split.online ?? 0;
  const walletOn = split.wallet > 0;

  useEffect(() => {
    let active = true;
    onlinePaymentConfig().then((value) => { if (active) setConfig(value); }).catch(() => { if (active) setConfig(null); });
    return () => { active = false; };
  }, []);

  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      // Razorpay only for what the wallet does not cover; nothing at all when the wallet pays everything.
      const paid = online > 0 ? await payOnline({
        amount: online,
        purpose: 'pharmacy',
        reference: order.id,
        description: `Pharmacy order #${order.id.slice(0, 8).toUpperCase()}`,
      }) : { payment_method: 'WALLET' };
      const result = await payOrderApi(order.id, { ...(paid as object), use_wallet: walletOn } as unknown as ProcessPaymentInput);
      if (!result.success || result.payment_status !== 'PAID') {
        throw new Error(`${result.failure_reason || 'Payment was not completed.'} If money left your account, contact Help with this order number.`);
      }
      onPaid();
    } catch (failure) {
      setError(failure instanceof PaymentCancelled ? failure.message : errorText(failure, 'Payment could not be completed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <VizitoDialog
      title="Pay for your order"
      className="ph2-dialog"
      onClose={() => { if (!busy) onClose(); }}
      footer={<div className="ph2-dialog-actions">
        <button type="button" className="ph2-btn ph2-btn--ghost" disabled={busy} onClick={onClose}>Back</button>
        <button type="button" className="ph2-btn ph2-btn--primary" disabled={busy || payTotal == null || (online > 0 && config?.provider !== 'razorpay')} onClick={() => void pay()}>
          {busy ? 'Waiting for payment...' : online > 0 ? `Pay ${money(online)}` : 'Pay from wallet'}
        </button>
      </div>}
    >
      <dl className="ph2-pay-sum">
        <div><dt>Order total</dt><dd>{money(order.total_amount)}</dd></div>
        <div><dt>Platform fee{feeQuote?.waived&&<small style={{display:'block',fontWeight:400,color:'#047857'}}>Free rebook (waived)</small>}</dt><dd>{platformFee != null ? money(platformFee) : 'Checking…'}</dd></div>
        <div><dt><b>Total</b></dt><dd><b>{payTotal != null ? money(payTotal) : '—'}</b></dd></div>
      </dl>
      <CancellationRefundPolicy service="pharmacy" compact className="ph2-policy" />
      <WalletPayPanel balance={walletBal} total={payTotal} on={useWallet} onChange={setUseWallet} disabled={busy} />
      {online > 0 && <p>Pay {money(online)} securely with UPI, card or net banking{config?.test_mode ? ' (test mode)' : ''}.</p>}
      <p className="ph2-muted">If you cancel, the order total goes back to your Vizito wallet (the platform fee is not refunded). If the pharmacy cancels, everything comes back.</p>
      {online > 0 && config && config.provider !== 'razorpay' && <p role="alert">Online payment is not available right now. Choose pay on pickup/delivery instead.</p>}
      {error && <p role="alert" className="ph2-error">{error}</p>}
    </VizitoDialog>
  );
}
