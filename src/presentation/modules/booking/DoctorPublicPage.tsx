import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Share2 } from 'lucide-react';
import api from '../../../services';
import { photoUrl } from '../../../services/patientHelper';
import { formatDoctorName } from '../../../utils/doctorLabel';
import logo from '../../../assets/vizito_logo.png';
import TermsDialog from '../../components/legal/TermsDialog';
import { EmptyState, ErrorState, LineSkeleton, SlotGridSkeleton } from '../../components/ui';
import { PATIENT_PROFILE_TERMS, PATIENT_TERMS, type LegalDoc } from '../../../legal';
import { cleanText, type PublicDoctor } from './publicDoctor/publicDoctor';
import { useVisitChoice } from './publicDoctor/useVisitChoice';
import { usePageMeta } from './publicDoctor/usePageMeta';
import { useOwnHeight } from './publicDoctor/useOwnHeight';
import { BookVisit, QuickBook } from './publicDoctor/BookVisit';
import { DoctorPanel } from './publicDoctor/DoctorPanel';
import { About, Background, Clinics, GoodToKnow, PatientReviews, Questions, Treats } from './publicDoctor/ProfileSections';
import { ShareProfile } from './publicDoctor/ShareProfile';
import './DoctorPublicPage.css';

const hasPatientSession = (): boolean => {
  try {
    const raw = localStorage.getItem('vizito_user');
    if (raw && JSON.parse(raw)?.token) return true;
    return Boolean(localStorage.getItem('vizito_token'));
  } catch {
    return false;
  }
};

const privacyChoices: LegalDoc = {
  ...PATIENT_PROFILE_TERMS,
  title: 'Patient privacy choices',
  summary: 'Privacy choices, retention and account closure from the Vizito Patient Profile Terms.',
  sections: PATIENT_PROFILE_TERMS.sections.filter((section) => /^Privacy choices/.test(section.heading)),
};

function Logo() {
  return (
    <Link className="dp-logo" to="/" aria-label="Vizito home">
      <span aria-hidden="true" className="dp-logo-mark" style={{ backgroundImage: `url(${logo})` }} />
      <span>Vizito</span>
    </Link>
  );
}

function DoctorProfile({ initialDoc, slug }: { initialDoc: PublicDoctor; slug: string }) {
  const choice = useVisitChoice(initialDoc, slug);
  const { doc, visit, slot, taken } = choice;
  const { doctor, clinics, reviews } = doc;
  const name = formatDoctorName(doctor.full_name) ?? doctor.full_name;
  const [imageFailed, setImageFailed] = useState(false);
  const photo = imageFailed ? '' : photoUrl(doc.image_url);
  const [shareOpen, setShareOpen] = useState(false);
  const [legal, setLegal] = useState<LegalDoc | null>(null);
  const location = useLocation();
  const [signedIn] = useState(hasPatientSession);
  const bookCard = useOwnHeight<HTMLElement>();
  const [summary, setSummary] = useState<HTMLElement | null>(null);
  const [summaryAway, setSummaryAway] = useState(false);
  usePageMeta(doc, name, photo);

  const hasAbout = Boolean(cleanText(doctor.short_bio) || cleanText(doctor.about_biography));
  const hasBackground = doctor.education.length > 0 || doctor.experience.length > 0;
  const sections = [
    { id: 'book', label: 'Book' },
    hasAbout && { id: 'about', label: 'About' },
    doctor.expertise.length > 0 && { id: 'services', label: 'Treats' },
    reviews.count > 0 && { id: 'reviews', label: 'Reviews' },
    hasBackground && { id: 'education', label: 'Experience' },
    clinics.length > 0 && { id: 'clinics', label: clinics.length === 1 ? 'Clinic' : 'Clinics' },
    visit && { id: 'booking', label: 'Before you book' },
    doc.faq?.length ? { id: 'faq', label: 'Questions' } : null,
  ].filter((s): s is { id: string; label: string } => Boolean(s));
  const showNav = sections.length > 3;
  const sectionIds = sections.map((s) => s.id).join(',');
  const [active, setActive] = useState(() => location.hash.slice(1) || 'book');
  const holdUntil = useRef(0);

  // Marks the part being read. A clicked link stays marked while the page moves there, also when the page ends first.
  useEffect(() => {
    if (!showNav) return;
    const onScroll = () => {
      if (Date.now() < holdUntil.current) return;
      const ids = sectionIds.split(',');
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = ids.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 180);
      setActive(atEnd ? ids[ids.length - 1] : passed[passed.length - 1] ?? ids[0]);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [showNav, sectionIds]);

  // The short booking bar shows only while the main button is off the screen, so there is never a second one beside it.
  useEffect(() => {
    if (!summary) return;
    const check = () => {
      const { top, bottom, height } = summary.getBoundingClientRect();
      setSummaryAway(Math.min(bottom, window.innerHeight) - Math.max(top, 0) < height * 0.6);
    };
    // The observer also catches changes that are not a scroll: another day or visit type moves the button.
    const observer = new IntersectionObserver(check, { threshold: [0, 0.6, 1] });
    observer.observe(summary);
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [summary]);
  const showQuick = Boolean(slot && summary && summaryAway);

  // The time was booked by someone else while the visitor was further down: bring the message and the other times to them.
  useEffect(() => {
    if (taken) bookCard.current?.querySelector('.dp-taken')?.scrollIntoView({ block: 'center' });
  }, [taken, bookCard]);

  return (
    <div className="dp" data-bookable={slot ? '' : undefined}>
      <header className="dp-top" data-nav={showNav || undefined}>
        <div className="dp-shell">
          <Logo />
          {showNav && (
            <nav className="dp-nav" aria-label="Doctor profile sections">
              {sections.map((s) => <a key={s.id} href={`#${s.id}`} aria-current={active === s.id ? 'location' : undefined} onClick={() => { holdUntil.current = Date.now() + 1000; setActive(s.id); }}>{s.label}</a>)}
            </nav>
          )}
          <div className="dp-top-actions">
            {showQuick && <QuickBook choice={choice} className="dp-quick dp-quick--top" />}
            <button type="button" className="vz-btn vz-btn--secondary" onClick={() => setShareOpen(true)}><Share2 aria-hidden="true" /><span>Share</span></button>
            <Link className="vz-btn vz-btn--ghost" to={signedIn ? '/dashboard' : `/auth/login?next=${encodeURIComponent(location.pathname)}`}>{signedIn ? 'Dashboard' : 'Sign in'}</Link>
          </div>
        </div>
      </header>

      <main className="dp-layout">
        <DoctorPanel doc={doc} name={name} photo={photo} onPhotoError={() => setImageFailed(true)} />
        <div className="dp-main">
          <section id="book" className="dp-book" aria-labelledby="book-heading" ref={bookCard}>
            <h2 id="book-heading">Book a visit</h2>
            <BookVisit choice={choice} signedIn={signedIn} summaryRef={setSummary} />
          </section>
          <div className="dp-sheet">
            {hasAbout && <About doctor={doctor} />}
            {doctor.expertise.length > 0 && <Treats items={doctor.expertise} />}
            {reviews.count > 0 && <PatientReviews initial={initialDoc.reviews} slug={slug} doctorName={name} />}
            {hasBackground && <Background doctor={doctor} />}
          </div>
          <div className="dp-sheet dp-sheet--visit">
            {clinics.length > 0 && <Clinics clinics={clinics} />}
            {visit && <GoodToKnow visit={visit} cancelHours={doc.cancellation_hours} platformFee={Number(doc.platform_fee) || 0} />}
            {doc.faq?.length ? <Questions items={doc.faq} /> : null}
          </div>
        </div>
      </main>

      {showQuick && <QuickBook choice={choice} className="dp-quick dp-quick--bottom" />}

      <footer className="dp-footer">
        <div className="dp-shell">
          <Logo />
          <p>In a medical emergency, <a href="tel:108">call 108</a></p>
          <div>
            <button type="button" className="dp-link" onClick={() => setLegal(privacyChoices)}>Privacy</button>
            <button type="button" className="dp-link" onClick={() => setLegal(PATIENT_TERMS)}>Terms</button>
          </div>
        </div>
      </footer>

      <ShareProfile open={shareOpen} onClose={() => setShareOpen(false)} name={name} slug={slug} />
      {legal && <TermsDialog doc={legal} onClose={() => setLegal(null)} />}
    </div>
  );
}

function Loading() {
  return (
    <main className="dp-layout" aria-busy="true" aria-label="Loading doctor">
      <div className="dp-id"><div className="dp-id-in"><div className="dp-photo" /><div className="dp-id-name"><span className="dp-bone" /><span className="dp-bone" /></div></div></div>
      <div className="dp-main">
        <div className="dp-book"><LineSkeleton width="8rem" height={20} /><LineSkeleton width="100%" height={64} /><LineSkeleton width="100%" height={76} /><SlotGridSkeleton slots={8} /><LineSkeleton width="100%" height={48} /></div>
      </div>
    </main>
  );
}

export default function DoctorPublicPage() {
  const { name = '' } = useParams();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ slug: string; state: 'ok' | 'missing' | 'busy' | 'error'; doc?: PublicDoctor }>();

  useEffect(() => {
    const controller = new AbortController();
    api.get<{ data: PublicDoctor }>(`/patients/doctors/page/${encodeURIComponent(name)}`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ slug: name, state: data.data?.doctor ? 'ok' : 'missing', doc: data.data }); })
      .catch((error) => { if (!controller.signal.aborted) setResult({ slug: name, state: error?.response?.status === 404 ? 'missing' : error?.response?.status === 429 ? 'busy' : 'error' }); });
    return () => controller.abort();
  }, [name, retry]);

  if (result?.slug === name && result.doc && result.state === 'ok') return <DoctorProfile key={name} initialDoc={result.doc} slug={name} />;

  const state = result?.slug === name ? result.state : 'loading';
  return (
    <div className="dp">
      <header className="dp-top"><div className="dp-shell"><Logo /></div></header>
      {state === 'loading' ? <Loading /> : (
        <main className="dp-shell dp-state">
          {state === 'missing' ? (
            <EmptyState
              title="This doctor page is not available"
              description="The link may have changed, or the doctor is not taking bookings on Vizito now"
              secondaryAction={<Link className="vz-btn vz-btn--brand" to="/find-doctors">Search doctors</Link>}
            />
          ) : (
            <ErrorState title="This page could not be loaded" message={state === 'busy' ? 'Many people are opening it right now. Wait a minute and try again' : 'Check your connection and try again'} retryLabel="Try again" onRetry={() => { setResult(undefined); setRetry((n) => n + 1); }} />
          )}
        </main>
      )}
    </div>
  );
}
