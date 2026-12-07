import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarDays, CheckCircle2, Info } from 'lucide-react';
import BookingDialog from './BookingDialog';
import { rupees } from '../../../services/labHelper';
import type { VisitMoney } from '../../../services/dashboardHelper';
import './WalletCancelDialogs.css';

/**
 * Wallet W2 cancel dialogs (design-refs/wallet/wallet-4-screens.png, "Cancel Booking" panel).
 *  - OnTime: cancelling >= 2h before the slot -> price back to the wallet, platform fee kept.
 *  - Late:   cancelling within 2h -> allowed, no refund; a reason is required.
 *  - ByClinic: shown once when the doctor / clinic cancelled -> full amount (fee included) refunded.
 * Amounts always come from the server (visit.money), never computed here.
 */

const LATE_REASONS = [
  'Running late, cannot reach in time',
  'Feeling better',
  'Emergency came up',
  'Booked by mistake',
  'Other',
];

type Ctx = { booking: string; when: string; who: string };

function Facts({ ctx }: { ctx: Ctx }) {
  return (
    <dl className="wcd-facts">
      <div><dt>Doctor</dt><dd>{ctx.who}</dd></div>
      <div><dt>Date &amp; time</dt><dd>{ctx.when}</dd></div>
      <div><dt>Booking ID</dt><dd>{ctx.booking}</dd></div>
    </dl>
  );
}

export function CancelOnTimeDialog({ money, ctx, busy, error, onConfirm, onKeep }: {
  money: VisitMoney; ctx: Ctx; busy: boolean; error: string; onConfirm: (reason: string) => void; onKeep: () => void;
}) {
  const p = money.cancel_preview;
  return (
    <BookingDialog label="Cancel booking" className="lab-action-dialog wcd" onClose={() => !busy && onKeep()}>
      <div className="wcd-icon wcd-icon--brand"><CalendarDays aria-hidden="true" /></div>
      <h2>Cancel Booking?</h2>
      <p className="wcd-banner wcd-banner--success"><CheckCircle2 aria-hidden="true" />{rupees(p.refund)} will be refunded to your wallet instantly.</p>
      <p className="wcd-text">You are cancelling more than 2 hours before your slot.</p>
      <Facts ctx={ctx} />
      <dl className="wcd-money">
        <div><dt>Amount paid:</dt><dd>{rupees(money.paid_online)}</dd></div>
        <div className="wcd-muted"><dt>Platform fee (non-refundable):</dt><dd>−{rupees(p.kept)}</dd></div>
        <div className="wcd-total"><dt>Refund to wallet:</dt><dd>{rupees(p.refund)}</dd></div>
      </dl>
      {error && <p className="lab-action-error" role="alert">{error}</p>}
      <div className="wcd-actions">
        <button className="wcd-btn wcd-btn--primary" disabled={busy} aria-busy={busy} onClick={() => onConfirm('Cancelled by patient (more than 2 hours before the slot)')}>{busy ? 'Cancelling…' : 'Confirm Cancellation'}</button>
        <button className="wcd-btn wcd-btn--outline" disabled={busy} onClick={onKeep}>Keep Booking</button>
      </div>
    </BookingDialog>
  );
}

export function CancelLateDialog({ ctx, busy, error, onConfirm, onKeep }: {
  ctx: Ctx; busy: boolean; error: string; onConfirm: (reason: string) => void; onKeep: () => void;
}) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const missing = touched && !reason;
  return (
    <BookingDialog label="Cancel booking" className="lab-action-dialog wcd" onClose={() => !busy && onKeep()}>
      <div className="wcd-icon wcd-icon--warning"><AlertTriangle aria-hidden="true" /></div>
      <h2>Cancel Booking?</h2>
      <p className="wcd-banner wcd-banner--warning"><AlertTriangle aria-hidden="true" />No refund for cancellations within 2 hours of the slot.</p>
      <p className="wcd-text">You are cancelling within 2 hours of your scheduled slot, so no refund will be provided.</p>
      <Facts ctx={ctx} />
      <label className="wcd-label">Reason for cancellation <span aria-hidden="true">*</span>
        <select aria-label="Reason for cancellation" aria-invalid={missing} value={reason} onChange={(e) => setReason(e.target.value)} onBlur={() => setTouched(true)}>
          <option value="">Select a reason</option>
          {LATE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      {missing && <p className="lab-action-error" role="alert">Select a reason to cancel.</p>}
      {error && <p className="lab-action-error" role="alert">{error}</p>}
      <div className="wcd-actions">
        {/* Patient safety: the money-losing action is red; keeping the booking is the primary choice. */}
        <button className="wcd-btn wcd-btn--danger" disabled={busy} aria-busy={busy} onClick={() => { setTouched(true); if (reason) onConfirm(reason); }}>{busy ? 'Cancelling…' : 'Confirm Cancellation'}</button>
        <button className="wcd-btn wcd-btn--primary" disabled={busy} onClick={onKeep}>Keep Booking</button>
      </div>
    </BookingDialog>
  );
}

export function CancelledByClinicDialog({ money, ctx, by, onClose }: { money: VisitMoney; ctx: Ctx; by: string; onClose: () => void }) {
  const navigate = useNavigate();
  const r = money.refund!;
  return (
    <BookingDialog label={`Booking cancelled by ${by}`} className="lab-action-dialog wcd" onClose={onClose}>
      <div className="wcd-icon wcd-icon--info"><Info aria-hidden="true" /></div>
      <h2>Booking Cancelled by {by === 'doctor' ? 'Doctor' : 'Clinic'}</h2>
      <p className="wcd-banner wcd-banner--info">Full {rupees(r.amount)} refunded to your wallet.</p>
      <p className="wcd-text">The {by} has cancelled your appointment. The total amount paid{money.platform_fee ? `, including the ${rupees(money.platform_fee)} platform fee,` : ''} has been refunded to your Vizito wallet.</p>
      <Facts ctx={ctx} />
      <div className="wcd-actions">
        <button className="wcd-btn wcd-btn--primary" onClick={onClose}>OK</button>
        <button className="wcd-btn wcd-btn--outline" onClick={() => { onClose(); navigate('/wallet'); }}>View Wallet</button>
      </div>
    </BookingDialog>
  );
}

/** The "cancelled by clinic" popup shows once per booking on this device. */
export const clinicCancelSeen = (bookingId: string) => { try { return localStorage.getItem(`vz-clinic-cancel-seen:${bookingId}`) === '1'; } catch { return true; } };
export const markClinicCancelSeen = (bookingId: string) => { try { localStorage.setItem(`vz-clinic-cancel-seen:${bookingId}`, '1'); } catch { /* private mode */ } };
