import { useEffect, useState } from 'react';
import { PATIENT_LEGAL_DOCS, type LegalDoc } from '../../../legal';
import { acceptTermsApi, fetchMyAcceptancesApi, type LegalAcceptance } from '../../../services/legalHelper';
import TermsDialog from './TermsDialog';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Profile: each terms document with what this account accepted, and "I agree" when it hasn't yet. */
export default function TermsPoliciesList() {
  const [rows, setRows] = useState<LegalAcceptance[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [open, setOpen] = useState<LegalDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = () => fetchMyAcceptancesApi().then((r) => { setRows(r); setLoadErr(''); }).catch(() => setLoadErr('Could not load your acceptance record.'));
  useEffect(() => { void load(); }, []);

  const current = (d: LegalDoc) => rows?.find((r) => r.document_id === d.id && r.version === d.version);
  const status = (d: LegalDoc) => {
    if (loadErr) return null;
    if (!rows) return <small>Checking…</small>;
    const a = current(d);
    if (a) return <small>Accepted version {a.version} on {fmt(a.accepted_at)}</small>;
    if (rows.some((r) => r.document_id === d.id)) return <small className="vz-legal-pending">Updated to version {d.version}. Please review and agree.</small>;
    return <small className="vz-legal-pending">Not yet accepted</small>;
  };
  const accept = async () => {
    if (!open) return;
    setBusy(true); setErr('');
    try { await acceptTermsApi(open.id, open.version); await load(); setOpen(null); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Could not save. Please try again.'); }
    finally { setBusy(false); }
  };

  return (
    <>
      {PATIENT_LEGAL_DOCS.map((d) => (
        <button key={d.id} type="button" className="ph-link" onClick={() => { setErr(''); setOpen(d); }}>
          <span className="vz-legal-row"><span>{d.title.replace('Vizito ', '')}{status(d)}</span><span aria-hidden="true">›</span></span>
        </button>
      ))}
      {loadErr && <small role="alert" className="vz-legal-pending">{loadErr}</small>}
      {err && <small role="alert" className="vz-legal-pending">{err}</small>}
      {open && <TermsDialog doc={open} onClose={() => setOpen(null)} onAccept={rows && !current(open) ? accept : undefined} accepting={busy} />}
    </>
  );
}
