import type {PatientPrescription} from '../../../services/patientHelper';
import {formatDoctorName} from '../../../utils/doctorLabel';
import {formatDate} from '../../../utils/dateFormat';
import {openDocWindow, prescriptionPages, renderDocWindow, type PrescriptionDoc} from '../../../utils/glassDocs';

const temp = (v: string | number) => String(Number(v));

const modeLabel = (mode: string | null) => {
  const m = String(mode || '').toUpperCase();
  if (!m) return null;
  if (m.includes('ONLINE') || m.includes('VIDEO')) return 'Online consultation';
  if (m.includes('HOME')) return 'Home visit';
  if (m.includes('WALK')) return 'Walk-in visit';
  return 'Clinic visit';
};

const FREQ_HINT: Record<string, string> = {
  '1-0-0': 'Morning', '0-1-0': 'Afternoon', '0-0-1': 'Night', '1-0-1': 'Morning – Night', '1-1-0': 'Morning – Afternoon',
  '0-1-1': 'Afternoon – Night', '1-1-1': 'Morning – Afternoon – Night', '1-1-1-1': 'Four times a day', SOS: 'Only when needed',
};

const sexWord = (s: string | null) => {
  const v = String(s || '').trim();
  if (!v) return '';
  const c = v.charAt(0).toUpperCase();
  return c === 'M' ? 'Male' : c === 'F' ? 'Female' : c + v.slice(1);
};

/** Maps the API prescription to the glass document (only recorded fields; nothing invented). */
export function toPrescriptionDoc(rx: PatientPrescription): PrescriptionDoc {
  const d = rx.doctor;
  const v = rx.vitals || null;
  const vitals: [string, string, string][] = [];
  if (v?.bp) vitals.push(['BP', String(v.bp), 'mmHg']);
  if (v?.pulse) vitals.push(['Pulse', String(v.pulse), '/min']);
  if (v?.temperature) vitals.push(['Temp', temp(v.temperature), '°F']);
  if (v?.weight) vitals.push(['Weight', String(v.weight), 'kg']);
  if (v?.spo2) vitals.push(['SpO2', String(v.spo2), '%']);
  const sex = sexWord(rx.patient_sex);
  const patient: [string, string][] = [['Name', rx.patient_name || 'Patient']];
  if (rx.patient_age != null || sex) patient.push(['Age / Sex', [rx.patient_age != null ? `${rx.patient_age} Years` : '', sex].filter(Boolean).join(' / ')]);
  if (rx.date) patient.push(['Visit Date', formatDate(rx.date, '')]);
  const visit = modeLabel(rx.consultation_mode);
  if (visit) patient.push(['Visit', visit]);
  const days = rx.followup_after_days;
  const followUp = rx.followup_required
    ? `Review on: ${rx.followup_date ? formatDate(rx.followup_date) : 'as advised'}${days ? ` (in ${days} day${days === 1 ? '' : 's'})` : ''}`
    : null;
  const qual = [d?.qualification, d?.specialization ? (d.qualification ? `(${d.specialization})` : d.specialization) : ''].filter(Boolean).join(' ');
  const regNo = d?.medical_registration_number ? `Reg. No: ${d.medical_registration_number}` : '';
  const reg = [regNo, regNo ? d?.medical_council_name : ''].filter(Boolean).join(' · ');
  const exp = [d?.experience_years ? `${d.experience_years} years experience` : '', d?.registration_verified ? 'Registration verified' : ''].filter(Boolean).join(' · ');
  return {
    number: rx.prescription_number || '—',
    issued: rx.date ? formatDate(rx.date, '') : null,
    doctor: {
      name: formatDoctorName(d?.name) || 'Doctor',
      lines: [qual, reg, exp].filter(Boolean),
      sign: [qual, regNo].filter(Boolean),
      signature: rx.signature_url || d?.signature_url || null,
    },
    clinic: d ? { name: d.clinic_name, address: d.address, phone: d.phone ? `Phone: ${d.phone}` : null } : null,
    patient,
    vitals,
    allergies: rx.allergies.length
      ? rx.allergies.map((a) => [a.allergen, a.reaction && `(${a.reaction})`, a.severity && `- ${a.severity}`].filter(Boolean).join(' ')).join('; ')
      : null,
    allergyNote: rx.allergies.length ? null : rx.no_known_allergies ? 'Allergies: No known drug allergies' : null,
    diagnosis: rx.diagnosis,
    complaint: rx.chief_complaint,
    medicines: rx.medicines.map((m) => {
      const freq = String(m.frequency || '').trim();
      return {
        name: m.name || '—', dose: m.dosage || '—', frequency: freq || '—',
        hint: FREQ_HINT[freq] || FREQ_HINT[freq.toUpperCase()] || '',
        duration: m.duration || '—', instructions: m.instructions || '—',
      };
    }),
    frequencyNote: rx.medicines.some((m) => /^\d-\d-\d$/.test(String(m.frequency || '').trim()))
      ? 'Frequency is morning - afternoon - night. For example, 1-0-1 means one dose in the morning and one at night.'
      : null,
    tests: rx.tests.map((t) => [t.name, t.fasting_required ? '(fasting)' : '', t.urgency && !/routine/i.test(t.urgency) ? `- ${t.urgency}` : ''].filter(Boolean).join(' ')),
    advice: String(rx.notes || '').split(/\n+/).map((l) => l.trim()).filter(Boolean),
    followUp,
    pharmacy: rx.pharmacy_name || rx.pharmacy_status
      ? [rx.pharmacy_name || 'Pharmacy', rx.pharmacy_address, rx.pharmacy_phone ? `Ph: ${rx.pharmacy_phone}` : '', rx.pharmacy_status ? `(${rx.pharmacy_status})` : ''].filter(Boolean).join(' · ')
      : null,
  };
}

/** Patient copy of the prescription in the Vizito glass design; browser Print → Save as PDF gives the file. */
export function printPatientPrescription(rx: PatientPrescription) {
  let w: Window;
  try { w = openDocWindow(); } catch { return; }
  renderDocWindow(w, `Prescription ${rx.prescription_number || ''}`.trim(), prescriptionPages(toPrescriptionDoc(rx)));
}
