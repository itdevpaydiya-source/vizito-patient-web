import { Link } from 'react-router-dom';
import { FileText, Store, Phone, MapPin } from 'lucide-react';
import type { PatientPrescription } from '../../../services/patientHelper';
import type { PharmacyRequestItem } from '../../../services/types';
import { formatDoctorName } from '../../../utils/doctorLabel';

/** Prescriptions the doctor sent straight to a pharmacy (no patient request row exists for them). */
export function doctorSentPrescriptions(prescriptions: Iterable<PatientPrescription>, requests: PharmacyRequestItem[]) {
  const requested = new Set(requests.map((r) => `${r.prescription_id}:${r.pharmacy_partner_id}`));
  return [...prescriptions]
    .filter((rx) => rx.pharmacy_partner_id && rx.pharmacy_status && !requested.has(`${rx.id}:${rx.pharmacy_partner_id}`))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

const statusText = (s: string | null) =>
  s === 'Dispensed' ? 'Dispensed' : s === 'Partly dispensed' ? 'Partly dispensed' : s === 'Processing' ? 'Being prepared' : 'Waiting at pharmacy';

export default function DoctorSentPrescriptions({ items }: { items: PatientPrescription[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Sent by your doctor" className="mb-4 rounded-2xl border border-sky-100 bg-sky-50/40 p-3 sm:p-4">
      <h2 className="flex items-center gap-2 text-sm font-extrabold"><FileText className="h-4 w-4" />Sent by your doctor ({items.length})</h2>
      <p className="mt-1 text-xs text-slate-500">Your doctor sent these prescriptions to a pharmacy. Give the pickup code at the counter to collect your medicines.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {items.map((rx) => {
          const code = (rx as any).pickup_code as string | null | undefined;
          const done = rx.pharmacy_status === 'Dispensed';
          const meds = rx.medicines || [];
          return (
            <article key={rx.id} data-testid="doctor-sent-rx" className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4">
              <header className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-slate-500">PRESCRIPTION {rx.prescription_number || ''}</p>
                  {rx.date && <p className="mt-1 text-[10px] text-slate-500">{new Date(rx.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>}
                </div>
                <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${done ? 'bg-emerald-50 text-emerald-800' : 'bg-sky-50 text-sky-800'}`}>{statusText(rx.pharmacy_status)}</span>
              </header>
              <h3 className="mt-3 break-words text-sm font-extrabold">{rx.diagnosis ? `Prescription for ${rx.diagnosis}` : 'Prescription'}</h3>
              {rx.doctor?.name && <p className="mt-1 text-xs text-slate-500">By {formatDoctorName(rx.doctor.name)}</p>}
              {meds.length > 0 && <p className="mt-2 truncate text-xs text-slate-600">{meds.length} {meds.length === 1 ? 'medicine' : 'medicines'}: {meds.map((m) => m.name).filter(Boolean).join(', ')}</p>}
              <div className="mt-3 space-y-1 text-xs">
                <p className="flex items-center gap-2 font-semibold"><Store className="h-4 w-4 shrink-0 text-orange-600" />{rx.pharmacy_name || 'Pharmacy'}</p>
                {rx.pharmacy_address && <p className="flex items-start gap-2 text-slate-600"><MapPin className="h-4 w-4 shrink-0" />{rx.pharmacy_address}</p>}
                {(rx as any).pharmacy_phone && <a className="flex items-center gap-2 text-sky-700" href={`tel:${(rx as any).pharmacy_phone}`}><Phone className="h-4 w-4 shrink-0" />{(rx as any).pharmacy_phone}</a>}
              </div>
              {!done && (code
                ? <div className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-900"><p className="text-[11px] font-semibold">Pickup code</p><p data-testid="doctor-sent-code" className="font-mono text-xl font-extrabold tracking-[0.3em]">{code}</p><p className="mt-1 text-[11px]">Tell this code at the counter with prescription {rx.prescription_number}.</p></div>
                : <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">The pickup code appears once your doctor finalizes the prescription.</p>)}
              {done && <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">Medicines given at {rx.pharmacy_name || 'the pharmacy'}.</p>}
              <div className="mt-auto flex flex-wrap gap-2 border-t border-slate-100 pt-3 mt-4">
                <Link to={`/my-records?open=${encodeURIComponent(rx.id)}`} className="rounded-xl border border-orange-300 px-3 py-2.5 text-xs font-semibold text-orange-800">View prescription</Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
