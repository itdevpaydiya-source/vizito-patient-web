import { Fragment } from 'react';
import { AlertTriangle } from 'lucide-react';
import VizitoDialog from '../dialogs/VizitoDialog';
import { isDraft, type LegalDoc } from '../../../legal';
import './terms.css';

// [BRACKETED] gaps in a draft are shown highlighted so nobody mistakes them for final text.
const withGaps = (text: string) =>
  text.split(/(\[[^\]]*\])/).map((part, i) =>
    /^\[.*\]$/.test(part) ? <mark key={i} className="vz-terms-gap">{part}</mark> : <Fragment key={i}>{part}</Fragment>);

export function TermsDocument({ doc }: { doc: LegalDoc }) {
  return (
    <article className="vz-terms" aria-label={doc.title}>
      {isDraft(doc) && (
        <p className="vz-terms-draft" role="note">
          <AlertTriangle size={16} aria-hidden="true" />
          <span><strong>Draft for legal review.</strong> This text is not final. Highlighted gaps will be filled in before these terms are published.</span>
        </p>
      )}
      <p className="vz-terms-meta">Document {doc.id} · Version {doc.version} · {doc.date}</p>
      <section className="vz-terms-summary">
        <h3>Summary in plain language</h3>
        <p>{withGaps(doc.summary)}</p>
      </section>
      <nav className="vz-terms-toc" aria-label="Contents">
        {doc.sections.map((s) => <a key={s.num} href={`#${doc.slug}-${s.num}`}>{s.num}. {s.heading}</a>)}
      </nav>
      {doc.sections.map((s) => (
        <section key={s.num} id={`${doc.slug}-${s.num}`} className="vz-terms-section">
          <h3>{s.num}. {s.heading}</h3>
          {s.clauses.map((c, i) => <p key={i}>{withGaps(c)}</p>)}
        </section>
      ))}
    </article>
  );
}

type Props = { doc: LegalDoc; onClose: () => void; onAccept?: () => void; accepting?: boolean };

/** Read a terms document; with onAccept the footer offers "I agree". */
export default function TermsDialog({ doc, onClose, onAccept, accepting }: Props) {
  return (
    <VizitoDialog
      title={doc.title}
      onClose={onClose}
      className="vz-terms-dialog"
      footer={
        <>
          <button type="button" className="vz-terms-btn" onClick={() => window.print()}>Print</button>
          <span className="vz-terms-spacer" />
          <button type="button" className="vz-terms-btn" onClick={onClose}>Close</button>
          {onAccept && <button type="button" className="vz-terms-btn vz-terms-primary" aria-busy={!!accepting} disabled={accepting} onClick={onAccept}>{accepting && <span className="vz-btn__spinner" aria-hidden="true" />}{accepting ? 'Saving…' : 'I agree'}</button>}
        </>
      }
    >
      <TermsDocument doc={doc} />
    </VizitoDialog>
  );
}
