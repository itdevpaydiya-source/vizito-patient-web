import './LabReportDocument.css';
import type { MyLabReport } from '../../../services/labHelper';

// The released lab report in the app, laid out exactly like the lab's PDF (vizito-booking
// src/labs/lab-report-pdf.ts): laboratory header + verification QR, title and status, notice banner,
// patient / sample box, results by department, pending tests, flag legend, critical calls, release
// block, end-of-report line. Built from the same frozen snapshot the PDF is printed from, so both
// show the same report in the same format. Keep the two in step when either changes.

const IST = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const properName = (v: string | null | undefined) => {
  const t = String(v || '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const words = t.replace(/^dr\.?\s*/i, '').split(' ').map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w));
  return /^dr\.?(\s|$)/i.test(t) ? `Dr. ${words.join(' ')}` : words.join(' ');
};
const FLAG: Record<string, string> = { L: 'Low', H: 'High', LL: 'Critical low', HH: 'Critical high', A: 'Abnormal' };

export default function LabReportDocument({ report }: { report: MyLabReport }) {
  const s = report.snapshot;
  if (!s) return null;
  const lab = s.lab || { name: '' };
  const patient = s.patient || { name: '', age: null, sex: null, reference: '' };
  const status = s.amended ? `AMENDED · VERSION ${s.version ?? report.version}` : s.partial ? 'PARTIAL REPORT' : s.continues_partial ? 'COMPLETE REPORT' : 'FINAL REPORT';
  const statusTone = s.amended ? 'red' : s.partial ? 'amber' : 'brand';
  const firstCollected = s.tests.map((t) => t.collected_at).filter(Boolean).sort()[0] || null;
  const lastReceived = s.tests.map((t) => t.received_at).filter(Boolean).sort().slice(-1)[0] || null;
  const reportNo = `${s.report_number || report.report_number} · v${s.version ?? report.version}`;
  const info: [string, string][] = [
    ['Patient name', patient.name], ['Age / gender', [patient.age, patient.sex].filter(Boolean).join(' / ')], ['Lab No.', patient.reference],
    ['Referred by', properName(s.referred_by) || (s.source === 'WALK_IN' ? 'Self (walk-in)' : 'Self')], ['Sample collection', s.collection || '—'], ['Report no.', reportNo],
    ['Collected', IST(firstCollected)], ['Received at lab', IST(lastReceived)], ['Reported', IST(s.released_at)],
  ];
  const departments: string[] = [];
  for (const t of s.tests) { const d = t.department || 'Laboratory'; if (!departments.includes(d)) departments.push(d); }
  const calls = s.critical_calls || [];

  return (
    <article className="lrd" aria-label={`Laboratory test report ${reportNo}`}>
      <header className="lrd-head">
        <div className="lrd-lab">
          <h2>{lab.name}</h2>
          {lab.unit && <p className="lrd-unit">{lab.unit}</p>}
          {(lab.centre || lab.address) && <p className="lrd-addr">{[lab.centre, lab.address].filter(Boolean).join(', ')}</p>}
          {lab.registration && <p className="lrd-reg">Laboratory Reg. No. {lab.registration}</p>}
          <p className="lrd-verified">Verified laboratory on Vizito</p>
        </div>
        {report.verify_qr && (
          <a className="lrd-qr" href={report.verify_url || undefined} target="_blank" rel="noreferrer" aria-label="Verify this report">
            <img src={report.verify_qr} alt="" width={66} height={66} />
            <span>Scan to verify</span>
          </a>
        )}
      </header>

      <div className="lrd-title">
        <h3>LABORATORY TEST REPORT</h3>
        <span className={`lrd-status ${statusTone}`}>{status}</span>
      </div>

      {s.amended ? (
        <div className="lrd-banner red"><strong>Amended report: version {s.version ?? report.version} replaces version {s.previous_version}.</strong><p>Reason: {s.amendment_reason || ''}</p></div>
      ) : s.partial ? (
        <div className="lrd-banner amber"><strong>Partial report: some tests are still in progress.</strong><p>The results below are final for the tests shown. A complete report including the pending tests will be issued when they are ready.</p></div>
      ) : s.continues_partial ? (
        <div className="lrd-banner blue"><strong>Complete report: replaces partial report version {s.previous_version}.</strong><p>Includes every test of this order. Results released in the partial report are reproduced unchanged.</p></div>
      ) : null}

      <dl className="lrd-info">
        {info.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>
        ))}
      </dl>

      {departments.map((dept) => (
        <section key={dept} className="lrd-dept" aria-label={dept}>
          <h4 className="lrd-band">{dept.toUpperCase()}</h4>
          {s.tests.filter((t) => (t.department || 'Laboratory') === dept).map((t) => (
            <div key={t.code} className="lrd-test">
              <h5>{t.name}</h5>
              <p className="lrd-sample">{[`Sample: ${t.specimen_type || '—'}`, t.barcode ? `Barcode ${t.barcode}` : null, `Collected ${IST(t.collected_at)}`, `Received ${IST(t.received_at)}`].filter(Boolean).join('  ·  ')}</p>
              <div className="lrd-table-wrap">
                <table>
                  <thead><tr><th>INVESTIGATION</th><th>RESULT</th><th>UNIT</th><th>BIOLOGICAL REF. INTERVAL</th><th>METHOD</th></tr></thead>
                  <tbody>
                    {t.results.map((r, i) => {
                      const flagged = !!r.flag && r.flag !== 'N';
                      const critical = r.flag === 'LL' || r.flag === 'HH';
                      return (
                        <tr key={i}>
                          <td>{r.name}{r.corrected_from && <span className="lrd-corrected">Corrected result — previously reported as {r.corrected_from}</span>}</td>
                          <td className={critical ? 'v crit' : flagged ? 'v flag' : 'v'}>
                            {r.value}{flagged && <span className="lrd-flag" title={FLAG[r.flag!] || r.flag!}>{r.flag === 'A' ? '*' : r.flag}</span>}
                            {flagged && <span className="sr-only"> ({FLAG[r.flag!] || r.flag})</span>}
                          </td>
                          <td>{r.unit || ''}</td>
                          <td>{r.reference || ''}</td>
                          <td className="m">{r.method || ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {t.note && <div className="lrd-note"><strong>Interpretation</strong><p>{t.note}</p></div>}
            </div>
          ))}
        </section>
      ))}

      {s.partial && !!s.pending?.length && (
        <div className="lrd-pending">
          <strong>Tests in progress (not in this report)</strong>
          <ul>{s.pending.map((p) => <li key={p.name}>{p.name} — {p.status}</li>)}</ul>
          {s.expected_by && <p>Expected by {IST(s.expected_by)}.</p>}
        </div>
      )}

      <p className="lrd-legend">Flags: {Object.entries(FLAG).map(([k, v]) => `${k === 'A' ? '*' : k} = ${v}`).join(' · ')}. Reference intervals are for the patient's age and gender as recorded at the time of testing.</p>

      {calls.length > 0 && (
        <div className="lrd-calls">
          <strong>Critical results communicated</strong>
          {calls.map((c, i) => <p key={i}>{c.parameter}: told to {c.told} by {c.method.toLowerCase().replace('_', ' ')} on {IST(c.at)}, read back confirmed (recorded by {c.by}).</p>)}
        </div>
      )}

      <footer className="lrd-sign">
        <p className="lrd-sign-label">Electronically verified and released by</p>
        <p className="lrd-sign-name">{s.pathologist.name}</p>
        <p className="lrd-sign-role">{s.pathologist.registration_number ? `${s.pathologist.qualification} · Consultant Pathologist · Reg. No. ${s.pathologist.registration_number} (${s.pathologist.council})` : lab.name}</p>
        <p className="lrd-fine">Released {IST(s.released_at)}. Results relate only to the sample(s) tested and should be interpreted by a doctor together with the clinical findings. This electronic report is valid without a physical signature; check it using the QR code.</p>
        <p className="lrd-end">{s.partial ? '— End of partial report —' : '— End of report —'}</p>
      </footer>
      <p className="lrd-page-foot">{patient.name} · Lab No. {patient.reference} · {s.report_number || report.report_number} v{s.version ?? report.version}{s.amended ? ' (amended)' : s.partial ? ' (partial)' : ''}</p>
    </article>
  );
}
