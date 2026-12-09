import { formatDoctorName } from '../../../utils/doctorLabel';
import ThemedSelect from '../../components/forms/ThemedSelect';
import '../records/MedicalRecords.css';
import './LabReportMobile.css';
import { useState, useEffect } from 'react';
import LabReportImages from './LabReportImages';
import LabReportDocument from './LabReportDocument';
import {myLabReportApi, openMyLabReportPdf, labError, shareOptionsApi, shareReportApi, unshareReportApi, type MyLabReport, type ShareOptions} from '../../../services/labHelper';

// The released report in the app. The report itself is shown in the SAME format as the lab's PDF
// (LabReportDocument mirrors lab-report-pdf.ts, from the same snapshot); then scan images, the PDF
// download (and earlier versions), and sharing.
export default function ReportBlock({ orderId }: { orderId: string }) {
  const [r, setR] = useState<MyLabReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { myLabReportApi(orderId).then(setR).catch((e) => setErr(labError(e, 'Could not load your report.'))); }, [orderId]);
  if (err) return <p role="alert" className="text-sm font-semibold text-rose-700">{err}</p>;
  if (!r) return <p className="text-xs text-slate-400">Loading report…</p>;
  if (!r.released || !r.snapshot) return null;
  return <ReportContent report={r} orderId={orderId} onDownload={v=>void openMyLabReportPdf(orderId,v).catch(e=>setErr(labError(e,'Could not open the report.')))}><ShareBlock orderId={orderId}/></ReportContent>;
}

export function ReportContent({report:r,orderId,onDownload,children,beforeSignoff}:{report:MyLabReport;orderId?:string;onDownload?:(version?:number)=>void;beforeSignoff?:import('react').ReactNode;children?:import('react').ReactNode}){
  const s=r.snapshot;
  if(!r.released||!s)return null;
  const outside=s.tests.flatMap(t=>t.results).filter(x=>x.flag&&x.flag!=='N').length;
  const replaced=(r.versions||[]).filter(v=>v.status==='REPLACED');
  return (
    <div className="mr-report">
      <p className={outside?'mr-warning':undefined}>{outside?`${outside} result${outside===1?' is':'s are'} outside the normal range. Please discuss with your doctor.`:'No results are flagged outside the reference range.'}</p>
      <LabReportDocument report={r}/>
      {orderId&&<LabReportImages orderId={orderId}/>}
      {beforeSignoff}
      {onDownload&&<button className="booking-button" onClick={()=>onDownload()}>Download PDF</button>}
      {replaced.map(v=><button className="booking-button" key={v.version} onClick={()=>onDownload?.(v.version)}>Earlier version {v.version} (replaced)</button>)}
      {children}
    </div>
  );
}

// Share the report with a doctor you have visited on Vizito; stop sharing any time.
export function ShareBlock({ orderId }: { orderId: string }) {
  const [o, setO] = useState<ShareOptions | null>(null);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { shareOptionsApi(orderId).then(setO).catch(() => setO(null)); }, [orderId]);
  if (!o) return null;
  const sharedIds = new Set(o.shared.map((x) => x.doctor_partner_id));
  const choices = o.doctors.filter((d) => !sharedIds.has(d.doctor_partner_id));
  const run = async (fn: () => Promise<ShareOptions>, text: string) => { setBusy(true); setErr(null); try { setO(await fn()); setMsg(text); setPick(''); } catch (e) { setErr(labError(e, 'That did not work.')); } finally { setBusy(false); } };
  return (
    <div aria-label="Share with a doctor" role="group" className="rounded-xl border border-slate-200 p-3 space-y-2">
      <p className="text-xs font-black text-slate-700">Share with a doctor</p>
      {o.ordering_doctor && <p className="text-[11px] text-slate-500">{o.ordering_doctor} ordered these tests and already has the report.</p>}
      {o.shared.map((x) => (
        <p key={x.doctor_partner_id} className="text-xs text-slate-700 flex items-center justify-between gap-2">
          <span>Shared with <b>{formatDoctorName(x.doctor_name)}</b></span>
          <button disabled={busy} onClick={() => run(() => unshareReportApi(orderId, x.doctor_partner_id), `Stopped sharing with ${formatDoctorName(x.doctor_name)}.`)} className="text-xs font-bold text-rose-700 hover:underline">Stop sharing</button>
        </p>
      ))}
      {choices.length ? (
        <div className="flex flex-wrap gap-2 items-center">
          <ThemedSelect aria-label="Doctor" value={pick} onChange={(e) => setPick(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm">
            <option value="">Choose a doctor you have visited…</option>
            {choices.map((d) => <option key={d.doctor_partner_id} value={d.doctor_partner_id}>{d.name}</option>)}
          </ThemedSelect>
          <button disabled={busy || !pick} onClick={() => run(() => shareReportApi(orderId, pick), `Shared with ${choices.find((d) => d.doctor_partner_id === pick)?.name}.`)} className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-bold disabled:opacity-50">Share</button>
        </div>
      ) : !o.shared.length && <p className="text-[11px] text-slate-500">After you visit a doctor on Vizito, you can share this report with them here.</p>}
      {msg && <p role="status" className="text-xs font-semibold text-emerald-800">{msg}</p>}
      {err && <p role="alert" className="text-xs font-semibold text-rose-700">{err}</p>}
    </div>
  );
}
