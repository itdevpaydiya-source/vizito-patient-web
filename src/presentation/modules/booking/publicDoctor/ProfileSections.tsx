import { useState, type ReactNode } from 'react';
import { ChevronDown, Navigation, Phone, Star } from 'lucide-react';
import api from '../../../../services';
import { mediaUrl } from '../../../../services/businessImage';
import { cleanText, istToday, reviewVisit, telHref, visitLabels, weekRows, type Clinic, type PublicDoctor, type Reviews, type Visit, type VisitType } from './publicDoctor';

/** One part of the profile sheet: its name on the left, the facts on the right. */
export function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="dp-section" aria-labelledby={`${id}-heading`}>
      <header><h2 id={`${id}-heading`}>{title}</h2>{aside}</header>
      <div>{children}</div>
    </section>
  );
}

export function About({ doctor }: { doctor: PublicDoctor['doctor'] }) {
  const [open, setOpen] = useState(false);
  const short = cleanText(doctor.short_bio);
  const long = cleanText(doctor.about_biography);
  const more = short && long && short !== long ? long : null;
  return (
    <Section id="about" title="About">
      <p className="dp-prose">{short || long}</p>
      {more && open && <p className="dp-prose">{more}</p>}
      {more && <button type="button" className="dp-link" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Read less' : 'Read more'}</button>}
    </Section>
  );
}

export function Treats({ items }: { items: string[] }) {
  return <Section id="services" title="Treats"><ul className="dp-tags">{items.map((item) => <li key={item}>{item}</li>)}</ul></Section>;
}

/** The clinic's own picture. A wide photo gets the full width; a square or tall one (often a logo) stays small beside the name. */
function ClinicPhoto({ clinic }: { clinic: Clinic }) {
  const [small, setSmall] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = mediaUrl(clinic.photo_url);
  if (!src || failed) return null;
  return (
    <img
      className="dp-clinic-photo" data-small={small || undefined} src={src} alt={`Photo of ${clinic.name}`}
      onLoad={(e) => setSmall(e.currentTarget.naturalWidth < e.currentTarget.naturalHeight * 1.15)}
      onError={() => setFailed(true)}
    />
  );
}

function ClinicCard({ clinic }: { clinic: Clinic }) {
  const rows = weekRows(clinic, istToday());
  const destination = clinic.lat != null && clinic.lng != null ? `${clinic.lat},${clinic.lng}` : clinic.address;
  return (
    <article className="dp-clinic">
      <div>
        <div className="dp-clinic-head">
          <ClinicPhoto clinic={clinic} />
          <div>
            <h3>{clinic.name}</h3>
            {clinic.address && <p>{clinic.address}</p>}
          </div>
        </div>
        <div className="dp-actions">
          {destination && (
            <a className="vz-btn vz-btn--secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`} target="_blank" rel="noopener noreferrer">
              <Navigation aria-hidden="true" /><span>Directions</span>
            </a>
          )}
          {clinic.phone && <a className="vz-btn vz-btn--secondary" href={telHref(clinic.phone)}><Phone aria-hidden="true" /><span>Call clinic</span></a>}
        </div>
      </div>
      <div>
        <h4>Doctor’s hours, next 7 days</h4>
        {rows.some((row) => row.hours.length) ? (
          <dl className="dp-hours">
            {rows.map((row) => (
              <div key={row.key}>
                <dt>{row.label}<span>{row.dates}</span></dt>
                <dd>{row.hours.length ? row.hours.map((h) => <strong key={h}>{h.replace(/ (?=[AP]M)/g, '\u00a0')}</strong>) : 'No clinic hours'}</dd>
              </div>
            ))}
          </dl>
        ) : <p>No clinic hours from {rows[0].dates}</p>}
      </div>
    </article>
  );
}

export function Clinics({ clinics }: { clinics: Clinic[] }) {
  return <Section id="clinics" title={clinics.length === 1 ? 'Clinic and hours' : 'Clinics and hours'}>{clinics.map((clinic) => <ClinicCard key={clinic.facility_id} clinic={clinic} />)}</Section>;
}

export function Background({ doctor }: { doctor: PublicDoctor['doctor'] }) {
  return (
    <Section id="education" title="Education and experience">
      <div className="dp-history">
        {doctor.experience.length > 0 && (
          <div>
            <h3>Experience</h3>
            <dl>{doctor.experience.map((e, i) => <div key={i}><dt>{e.from} to {e.to ?? 'now'}</dt><dd><strong>{e.role}</strong>{e.hospital && <span>{e.hospital}</span>}</dd></div>)}</dl>
          </div>
        )}
        {doctor.education.length > 0 && (
          <div>
            <h3>Education</h3>
            <dl>{doctor.education.map((e, i) => <div key={i}><dt>{e.year > 0 ? e.year : ''}</dt><dd><strong>{e.degree}</strong>{e.college && <span>{e.college}</span>}</dd></div>)}</dl>
          </div>
        )}
      </div>
    </Section>
  );
}

const reviewDate = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span className="dp-stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden="true" data-on={n <= Math.round(value) || undefined} />)}
    </span>
  );
}

export function PatientReviews({ initial, slug, doctorName }: { initial: Reviews; slug: string; doctorName: string }) {
  const [results, setResults] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const loadMore = async () => {
    if (busy || results.next_offset == null) return;
    setBusy(true);
    setFailed(false);
    try {
      const { data } = await api.get<{ data: Reviews }>(`/patients/doctors/page/${encodeURIComponent(slug)}/reviews`, { params: { offset: results.next_offset } });
      setResults((old) => ({ ...data.data, reviews: [...old.reviews, ...data.data.reviews] }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="reviews" title="Patient reviews" aside={results.average != null && (
      <div className="dp-score">
        <strong>{results.average.toFixed(1)}</strong>
        <div>
          <Stars value={results.average} label={`${results.average.toFixed(1)} out of 5 stars`} />
          <span>{results.count} {results.count === 1 ? 'review' : 'reviews'}</span>
        </div>
        <p>Only patients who finished a visit can leave a review</p>
      </div>
    )}>
      <div className="dp-reviews">
        {results.reviews.map((review, index) => (
          <article key={`${review.name}-${review.date}-${index}`}>
            <header>
              <h3>{review.name}</h3>
              <Stars value={review.rating} label={`${review.rating} out of 5 stars`} />
              <p>{reviewVisit(review.visit_type) && <span>{reviewVisit(review.visit_type)}</span>}<span>{reviewDate(review.date)}</span></p>
            </header>
            {review.text && <p className="dp-prose">{review.text}</p>}
            {review.partner_response && (
              <div className="dp-reply">
                <h4>{doctorName} replied{review.responded_at && <small>{reviewDate(review.responded_at)}</small>}</h4>
                <p>{review.partner_response}</p>
              </div>
            )}
          </article>
        ))}
      </div>
      {failed && <p className="dp-note" role="alert">More reviews could not be loaded</p>}
      {results.next_offset != null && (
        <button type="button" className="vz-btn vz-btn--secondary dp-more" disabled={busy} onClick={() => void loadMore()}>{busy ? 'Loading' : failed ? 'Try again' : 'Show more reviews'}</button>
      )}
    </Section>
  );
}

const onTheDay: Record<VisitType, string> = {
  IN_PERSON: 'Your booking, the clinic address and directions stay in your Vizito account',
  VIDEO: 'Open the booking in your Vizito account at your time and join the call from there',
  HOME_VISIT: 'The doctor confirms your request first. If they decline, you get the full amount back in your Vizito wallet',
};

/** What a patient asks before paying, for the visit type now chosen, with the real cancellation rule. */
export function GoodToKnow({ visit, cancelHours, platformFee }: { visit: Visit; cancelHours: number; platformFee: number }) {
  const hours = `${cancelHours} ${cancelHours === 1 ? 'hour' : 'hours'}`;
  return (
    <Section id="booking" title="Before you book">
      <dl className="dp-know">
        <div><dt>Payment</dt><dd>You pay the full amount online. We check the time is still open first</dd></div>
        <div><dt>{visitLabels[visit.type]}</dt><dd>{onTheDay[visit.type]}</dd></div>
        {cancelHours > 0 && (
          <div>
            <dt>Cancelling</dt>
            <dd>
              <p><strong>{hours} or more before your visit</strong>Consultation fee back in your Vizito wallet{platformFee > 0 && '. The platform fee is not refunded'}</p>
              <p><strong>Later than that</strong>No refund</p>
            </dd>
          </div>
        )}
      </dl>
    </Section>
  );
}

export function Questions({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <Section id="faq" title="Common questions">
      <div className="dp-faq">{items.map((item, i) => <details key={i}><summary><span>{item.question}</span><ChevronDown aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</div>
    </Section>
  );
}
