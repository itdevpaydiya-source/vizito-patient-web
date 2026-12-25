import type { ReactNode } from 'react';
import { ShieldCheck, Star } from 'lucide-react';
import { cleanText, initials, realSpecialization, type PublicDoctor } from './publicDoctor';

/** Who the doctor is: plain facts only, each row shown only when the doctor has filled it in. */
export function DoctorPanel({ doc, name, photo, onPhotoError }: { doc: PublicDoctor; name: string; photo: string; onPhotoError: () => void }) {
  const { doctor, clinics, reviews } = doc;
  const specialization = realSpecialization(doctor.specialization);
  const qualification = cleanText(doctor.qualification);
  const languages = cleanText(doctor.languages);
  const years = Number(doctor.experience_years) || 0;
  const number = doctor.registration_verified ? cleanText(doctor.medical_registration_number) : null;
  const council = cleanText(doctor.medical_council_name);
  const clinic = clinics[0];
  const place = clinics.length > 1
    ? [`${clinics.length} clinics`, [...new Set(clinics.map((c) => c.city).filter(Boolean))].join(', ')]
    : clinic ? [clinic.name, clinic.city] : null;

  const rows: { label: string; value: ReactNode }[] = [];
  if (reviews.count > 0 && reviews.average != null) {
    rows.push({
      label: 'Patient rating',
      value: <><strong className="dp-id-score"><Star aria-hidden="true" />{reviews.average.toFixed(1)}</strong><a href="#reviews">{reviews.count} {reviews.count === 1 ? 'review' : 'reviews'}</a></>,
    });
  }
  if (years > 0) rows.push({ label: 'Experience', value: <strong>{years} {years === 1 ? 'year' : 'years'}</strong> });
  if (languages) rows.push({ label: 'Speaks', value: <strong>{languages}</strong> });
  if (place) rows.push({ label: clinics.length > 1 ? 'Clinics' : 'Clinic', value: <><strong>{place[0]}</strong>{place[1] && <span>{place[1]}</span>}</> });
  if (number) rows.push({ label: 'Registration', value: <><strong>No. {number}</strong>{council && <span>{council}</span>}</> });

  return (
    <section className="dp-id" aria-label="Doctor"><div className="dp-id-in">
      <div className="dp-photo" data-initials={photo ? undefined : ''}>
        {photo ? <img src={photo} alt={name} onError={onPhotoError} /> : <span aria-hidden="true">{initials(name)}</span>}
      </div>
      <div className="dp-id-name">
        <h1>{name}</h1>
        {specialization && <p className="dp-spec">{specialization}</p>}
        {qualification && <p>{qualification}</p>}
        {doctor.registration_verified && <p className="dp-verified"><ShieldCheck aria-hidden="true" /><span>Registration verified</span></p>}
      </div>
      {rows.length > 0 && <dl>{rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>}
    </div></section>
  );
}
