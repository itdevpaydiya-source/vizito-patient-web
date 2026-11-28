import { Building2, ChevronRight, Info, MapPin, Navigation, Phone, RefreshCw, WifiOff, Home, Ban, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { mediaUrl, pickBusinessImage } from '../../../services/businessImage';
import './ChooseBranch.css';

/**
 * Shared "Choose a branch" step (owner rule 28 Nov): every business with more than one branch
 * (lab centres, pharmacy stores, hospital branches) asks the patient to pick a branch FIRST; that
 * branch's tests / medicines / doctors and prices come next. Real data only: a line the business
 * did not give us (hours, phone, price) is simply not shown.
 */
export type BranchNoun = 'centre' | 'store' | 'branch';
export interface BranchChip { label: string; tone: 'ok' | 'neutral' | 'no' }
export interface BranchCard {
  id: string | number;
  name: string;
  address: string | null;
  metres: number | null;            // distance from the patient's area; null when unknown
  hours: { state: 'open' | 'closed'; text: string } | null; // e.g. "Open today 7:00 AM – 8:00 PM"
  chips: BranchChip[];
  priceLine: string | null;         // e.g. "Tests from ₹230 at this centre"
  phone: string | null;
  directionsUrl: string | null;
  unavailableReason: string | null; // e.g. "No tests listed yet" -> button disabled
  photoUrl?: string | null;         // the branch's own cover photo (business image rule)
}
export interface ChooseBranchProps {
  noun: BranchNoun;
  crumbs: { label: string; onClick?: () => void }[];
  business: { name: string; typeLabel: string; logoUrl?: string | null; coverUrl?: string | null; newOnVizito?: boolean; city?: string | null };
  areaLabel: string | null;         // "Kondapur 500084"; null = location not set
  onChangeArea: () => void;
  state: 'loading' | 'error' | 'ready';
  onRetry: () => void;
  branches: BranchCard[];
  actionLabel: string;              // "See tests at this centre"
  note: string;                     // "Test prices and availability can differ between centres."
  onPick: (id: BranchCard['id']) => void;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
export const formatKm = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
const plural: Record<BranchNoun, string> = { centre: 'centres', store: 'stores', branch: 'branches' };

/** Image tile: branch photo > business upload > icon/initials (also when the image fails to load). */
function Tile({ src, className, fallback }: { src: string | null; className: string; fallback: React.ReactNode }) {
  const [bad, setBad] = useState<string | null>(null);
  return src && bad !== src
    ? <img src={src} alt="" className={`${className} cb-photo`} loading="lazy" onError={() => setBad(src)} />
    : <span className={className} aria-hidden="true">{fallback}</span>;
}

export default function ChooseBranch(p: ChooseBranchProps) {
  const title = `Choose a ${p.noun}`;
  // Nearest first when the patient's area is known; otherwise A–Z (never a guessed order).
  const list = [...p.branches].sort((a, b) => (p.areaLabel && a.metres != null && b.metres != null ? a.metres - b.metres : a.name.localeCompare(b.name)));
  return (
    <section className="cb" aria-labelledby="cb-title">
      <nav className="cb-crumbs" aria-label="Breadcrumb">
        {p.crumbs.map((c, i) => (
          <span key={c.label}>
            {c.onClick ? <button type="button" onClick={c.onClick}>{c.label}</button> : <span>{c.label}</span>}
            <ChevronRight aria-hidden="true" />
          </span>
        ))}
        <strong aria-current="page">{title}</strong>
      </nav>
      <h1 id="cb-title" className="cb-sr">{title}</h1>

      {p.state === 'ready' ? (
        <header className="cb-head">
          <Tile src={mediaUrl(p.business.logoUrl) || mediaUrl(p.business.coverUrl)} className="cb-logo" fallback={initials(p.business.name)} />
          <div>
            <h2>{p.business.name}</h2>
            <p>{p.business.typeLabel}</p>
            <p>{p.branches.length} {p.branches.length === 1 ? p.noun : plural[p.noun]}{p.business.city ? ` in ${p.business.city}` : ''}</p>
          </div>
          {p.business.newOnVizito && <span className="cb-new">New on Vizito</span>}
        </header>
      ) : p.state === 'loading' ? <div className="cb-head cb-skeleton" aria-hidden="true"><span /><div><i /><i /></div></div> : null}

      {p.areaLabel ? (
        <p className="cb-area"><MapPin aria-hidden="true" />Showing {plural[p.noun]} near <b>{p.areaLabel}</b> · <button type="button" onClick={p.onChangeArea}>Change</button></p>
      ) : (
        <div className="cb-noarea" role="note">
          <MapPin aria-hidden="true" />
          <div><b>Set your location to sort by distance</b><p>{plural[p.noun][0]!.toUpperCase() + plural[p.noun].slice(1)} are shown in A–Z order.</p></div>
          <button type="button" onClick={p.onChangeArea}>Set location</button>
        </div>
      )}

      {p.state === 'loading' && (
        <div className="cb-list" role="status" aria-busy="true" aria-label={`Loading ${plural[p.noun]}`}>
          {[0, 1].map((i) => <div key={i} className="cb-card cb-skeleton"><span /><div><i /><i /><i /></div></div>)}
        </div>
      )}

      {p.state === 'error' && (
        <div className="cb-error" role="alert">
          <WifiOff aria-hidden="true" />
          <div><b>Couldn’t load {plural[p.noun]}</b><p>There was a network problem. Please try again.</p></div>
          <button type="button" onClick={p.onRetry}><RefreshCw aria-hidden="true" />Retry</button>
        </div>
      )}

      {p.state === 'ready' && (
        <ul className="cb-list" aria-label={`${p.business.name} ${plural[p.noun]}`}>
          {list.map((b) => (
            <li key={b.id} className="cb-card">
              <Tile src={pickBusinessImage({ branch: b.photoUrl, cover: p.business.coverUrl, logo: p.business.logoUrl })} className="cb-icon" fallback={<Building2 />} />
              <div className="cb-main">
                <h3>{b.name}</h3>
                {b.address && <p className="cb-line"><MapPin aria-hidden="true" />{b.address}</p>}
                {(b.phone || b.directionsUrl) && (
                  <p className="cb-links">
                    {b.phone && <a href={`tel:${b.phone}`}><Phone aria-hidden="true" />Call</a>}
                    {b.phone && b.directionsUrl && <span aria-hidden="true">|</span>}
                    {b.directionsUrl && <a href={b.directionsUrl} target="_blank" rel="noreferrer"><Navigation aria-hidden="true" />Get directions</a>}
                  </p>
                )}
              </div>
              <div className="cb-side">
                {b.metres != null && p.areaLabel && <p className="cb-line"><MapPin aria-hidden="true" />{formatKm(b.metres)}</p>}
                {b.hours && <p className={`cb-hours is-${b.hours.state}`}><i aria-hidden="true" />{b.hours.text}</p>}
                {b.chips.length > 0 && (
                  <ul className="cb-chips">
                    {b.chips.map((c) => <li key={c.label} className={`is-${c.tone}`}>{c.tone === 'no' ? <Ban aria-hidden="true" /> : c.tone === 'ok' ? <Home aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}{c.label}</li>)}
                  </ul>
                )}
                {b.unavailableReason ? <p className="cb-muted"><Info aria-hidden="true" />{b.unavailableReason}</p> : b.priceLine && <p className="cb-price">{b.priceLine}</p>}
              </div>
              <button type="button" className="cb-go" disabled={!!b.unavailableReason} onClick={() => p.onPick(b.id)} aria-label={`${p.actionLabel}: ${b.name}`}>
                {p.actionLabel}<ChevronRight aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="cb-note"><Info aria-hidden="true" />{p.note}</p>
    </section>
  );
}
