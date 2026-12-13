import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, CalendarCheck, Stethoscope, Video } from 'lucide-react';
import apiClient from '../../../services/index';

// O8: the doctor's own public webpage, vizito.in/doctor/:name. Open to logged-out visitors and
// logged-in patients alike. Only an approved doctor resolves; anything else shows "not available".
interface PublicDoctor {
  id: string;
  business_name: string;
  image_url: string | null;
  doctor: {
    full_name: string; specialization: string | null; super_specialization: string | null; designation: string | null;
    qualification: string | null; experience_years: number | null; languages: string | null; about: string | null;
    in_clinic_fee: number | null; video_consultation_fee: number | null;
    medical_registration_number: string | null; medical_council_name: string | null; registration_verified: boolean;
  } | null;
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default function DoctorPublicPage() {
  const { name = '' } = useParams();
  const [doc, setDoc] = useState<PublicDoctor | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');

  const load = () => {
    setState('loading');
    apiClient.get(`/patients/doctors/page/${encodeURIComponent(name)}`)
      .then((r) => { setDoc(r.data?.data ?? null); setState(r.data?.data?.doctor ? 'ok' : 'missing'); })
      .catch((e) => setState(e?.response?.status === 404 ? 'missing' : 'error'));
  };
  useEffect(load, [name]);
  useEffect(() => { if (doc?.doctor) document.title = `${doc.doctor.full_name} · Vizito`; }, [doc]);

  const d = doc?.doctor;
  return (
    <main className="min-h-screen bg-slate-50 flex items-start sm:items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <header className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <Link to="/" className="text-lg font-black text-slate-900">vizito</Link>
          <span className="text-xs font-semibold text-slate-500">Doctor profile</span>
        </header>
        {state === 'loading' && <p className="p-6 text-sm text-slate-500">Loading doctor profile…</p>}
        {state === 'missing' && (
          <div className="p-6 space-y-3">
            <h1 className="text-lg font-bold text-slate-900">This doctor page is not available</h1>
            <p className="text-sm text-slate-600">The link may be wrong, or the doctor is not on Vizito yet.</p>
            <Link to="/find-doctors" className="inline-flex rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">Find a doctor</Link>
          </div>
        )}
        {state === 'error' && (
          <div className="p-6 space-y-3">
            <p className="text-sm text-slate-600">We couldn’t load this page right now.</p>
            <button type="button" onClick={load} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Try again</button>
          </div>
        )}
        {state === 'ok' && d && doc && (
          <div className="p-5 space-y-5">
            <div className="flex gap-4 items-start">
              {doc.image_url
                ? <img src={doc.image_url} alt={d.full_name} className="h-20 w-20 rounded-xl object-cover border border-slate-200" />
                : <span className="grid h-20 w-20 place-items-center rounded-xl bg-violet-50 text-violet-600"><Stethoscope className="h-8 w-8" /></span>}
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-slate-900">{d.full_name}</h1>
                <p className="text-sm text-slate-600">{[d.specialization, d.super_specialization].filter(Boolean).join(' · ') || 'Doctor'}</p>
                {d.qualification && <p className="text-sm text-slate-500">{d.qualification}</p>}
                {d.experience_years != null && <p className="text-sm text-slate-500">{d.experience_years} years experience</p>}
                {d.registration_verified && <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><BadgeCheck className="h-4 w-4" />Registration verified{d.medical_council_name ? ` · ${d.medical_council_name}` : ''}</p>}
              </div>
            </div>
            {d.about && <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">{d.about}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {Number(d.in_clinic_fee) > 0 && <div className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">Clinic visit</p><p className="font-bold text-slate-900">{rupees(Number(d.in_clinic_fee))}</p></div>}
              {Number(d.video_consultation_fee) > 0 && <div className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500 inline-flex items-center gap-1"><Video className="h-3.5 w-3.5" />Video consultation</p><p className="font-bold text-slate-900">{rupees(Number(d.video_consultation_fee))}</p></div>}
            </div>
            {d.languages && <p className="text-sm text-slate-600">Speaks: {d.languages}</p>}
            <Link to={`/find-doctors?doctor=${encodeURIComponent(doc.id)}&book=1`} className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-700">
              <CalendarCheck className="h-4 w-4" />Book appointment
            </Link>
            <p className="text-center text-xs text-slate-500">You’ll sign in or create a free Vizito account to book.</p>
          </div>
        )}
      </div>
    </main>
  );
}
