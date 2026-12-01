import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, LocateFixed, Search, X, Home, Briefcase, Plus, MoreVertical, ChevronRight, ChevronDown, Loader2, Check, WifiOff, RefreshCw } from 'lucide-react';
import { getAddressesApi, setDefaultAddressApi, deleteAddressApi, saveAddressApi, type PatientAddress, type AddressInput } from '../../../services/patientHelper';
import { useSearchArea, setSearchArea, getSearchArea, locateOnce, findPlaces, addressAt, locationWasDenied, LOCATE_ERROR_TEXT, type SearchArea, type LocateError, type PlaceResult } from '../../../services/location';
import { notifySuccess, notifyUndo } from '../../../utils/feedback';
import AddressBook from '../../modules/profile/AddressBook';
import './LocationSheet.css';

/**
 * Swiggy / Zepto style location (owner design 28 Nov), in patient-portal colours.
 * - Top-bar pill: area in bold + city/PIN; opens the sheet (right drawer on desktop, bottom sheet on phone).
 * - Sheet: search area/PIN, use current location, saved Home / Work / Other (tap = use it; ⋯ = Edit,
 *   Set as default, Delete), + Add new address (same Add/Edit form as Profile).
 * - GPS is asked only when the patient taps (web.dev permission guidance). The position stays on this
 *   device (services/location.ts); it is only used to sort and check coverage.
 */
const KIND_ICON: Record<string, typeof Home> = { HOME: Home, WORK: Briefcase };
export const addrName = (a: PatientAddress) => (a.addressType === 'HOME' ? 'Home' : a.addressType === 'WORK' ? 'Work' : a.label || 'Other');
const addrLine = (a: PatientAddress) => [a.addressLine1, a.addressLine2, a.city, a.pincode].filter(Boolean).join(', ');
export const areaFromAddress = (a: PatientAddress): SearchArea | null =>
  a.pin ? { lat: a.pin.lat, lng: a.pin.lng, city: a.city || '', pincode: a.pincode || '', label: `${addrName(a)} · ${[a.addressLine2 || a.addressLine1, a.city].filter(Boolean).join(', ')}`, source: 'manual', at: Date.now() } : null;
const me = () => { try { const u = JSON.parse(localStorage.getItem('vizito_user') || 'null'); return { name: String(u?.fullName || u?.full_name || ''), phone: String(u?.mobile || '').replace(/\D/g, '').slice(-10) }; } catch { return { name: '', phone: '' }; } };

/** "Kondapur" + "Hyderabad 500084" for the pill. */
export function pillParts(a: SearchArea | null): { main: string; sub: string } | null {
  if (!a) return null;
  // Labels look like "Kondapur, Hyderabad" (GPS / search) or "Home · Sai Residency, Hyderabad" (saved).
  const parts = a.label.split(/\s*[·,]\s*/).filter(Boolean);
  let main = parts[0] === 'Your current location' ? 'Current location' : parts[0] || 'Selected area';
  let place = parts[1] && parts[1] !== a.pincode ? parts[1] : a.city || '';
  // A PIN search ("500084, Hyderabad"): the place is the headline, the PIN goes underneath.
  if (/^\d{6}$/.test(main)) { const pin = main; main = place || a.city || pin; place = ''; return { main, sub: a.pincode || pin }; }
  return { main, sub: [place, a.pincode || ''].filter(Boolean).join(' ') };
}

export default function LocationSheet({ onClose }: { onClose: () => void }) {
  const current = useSearchArea();
  const [saved, setSaved] = useState<PatientAddress[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [busy, setBusy] = useState<'gps' | 'search' | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<string | null>(null);
  // 'current': a new address starting at the patient's area (map pin there, street/city/PIN pre-filled).
  const [editing, setEditing] = useState<PatientAddress | 'new' | 'current' | null>(null);
  const [confirmDel, setConfirmDel] = useState<PatientAddress | null>(null);
  const [note, setNote] = useState('');
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const handleTouchStart = (e: ReactTouchEvent) => {
    if (window.innerWidth > 639) return;
    dragStartY.current = e.touches[0].clientY;
  };
  const handleTouchMove = (e: ReactTouchEvent) => {
    if (dragStartY.current == null) return;
    const delta = e.touches[0].clientY - dragStartY.current;
    if (delta > 0) setDragY(Math.min(delta, 180));
  };
  const handleTouchEnd = () => {
    if (dragY >= 72) {
      setDragY(0);
      dragStartY.current = null;
      onClose();
    } else {
      setDragY(0);
      dragStartY.current = null;
    }
  };
  const load = () => { setLoadErr(false); getAddressesApi().then((l) => setSaved([...l].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)))).catch(() => { setSaved([]); setLoadErr(true); }); };
  useEffect(load, []);
  useEffect(() => { panel.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing) onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [editing, onClose]);

  const use = (a: SearchArea) => { setSearchArea(a); onClose(); };
  const gps = async () => {
    if (busy) return;
    if (locationWasDenied()) { try { const p = await navigator.permissions.query({ name: 'geolocation' as PermissionName }); if (p.state === 'denied') { setError(LOCATE_ERROR_TEXT.denied); return; } } catch { /* ask again */ } }
    setBusy('gps'); setError(''); setResults(null);
    try {
      let a = await locateOnce(true);
      try { const r = await addressAt(a); if (r) a = { ...a, label: [r.area || r.line1, r.city].filter(Boolean).join(', ') || r.text, city: r.city, pincode: r.pincode }; } catch { /* keep the real coordinates */ }
      use(a);
    } catch (e) { setError(LOCATE_ERROR_TEXT[e as LocateError] || LOCATE_ERROR_TEXT.unavailable); } finally { setBusy(null); }
  };
  const search = async () => {
    const q = query.trim(); setError(''); setResults(null);
    if (q.length < 3) { setError('Type at least 3 letters of your area, or a 6-digit PIN code.'); return; }
    if (/^\d+$/.test(q) && !/^\d{6}$/.test(q)) { setError('Enter a valid 6-digit PIN code.'); return; }
    setBusy('search');
    try { setResults(await findPlaces(q)); } catch { setError('We couldn’t search right now. Check your connection, or use your current location.'); } finally { setBusy(null); }
  };
  const makeDefault = async (a: PatientAddress) => { setMenu(null); try { await setDefaultAddressApi(a.addressId); setNote(`${addrName(a)} is now your default address.`); load(); } catch { setError('Could not change the default address. Try again.'); } };
  const remove = async (a: PatientAddress) => {
    setConfirmDel(null);
    const k = String(a.addressType || 'OTHER').toUpperCase();
    const restoreInput: AddressInput = {
      address_type: (k === 'HOME' || k === 'WORK' ? k : 'OTHER'),
      label: a.label || addrName(a),
      address_line_1: a.addressLine1 || '',
      address_line_2: a.addressLine2 || undefined,
      landmark: a.landmark || undefined,
      pincode: a.pincode || '',
      city: a.city || '',
      state: a.state || '',
      contact_name: a.contactName || undefined,
      contact_phone: a.contactPhone || undefined,
      is_default: a.isDefault,
      ...(a.pin ? { latitude: a.pin.lat, longitude: a.pin.lng } : {}),
    };
    try {
      await deleteAddressApi(a.addressId);
      setNote(`${addrName(a)} address deleted.`);
      load();
      notifyUndo(`${addrName(a)} address removed.`, async () => {
        await saveAddressApi(restoreInput);
        load();
        notifySuccess(`${addrName(a)} address restored.`);
      });
    } catch {
      setError('Could not delete the address. Try again.');
    }
  };
  const pickSaved = (a: PatientAddress) => { const area = areaFromAddress(a); if (area) use(area); else setEditing(a); };
  const isOn = (a: PatientAddress) => !!current && !!a.pin && Math.abs(current.lat - a.pin.lat) < 1e-6 && Math.abs(current.lng - a.pin.lng) < 1e-6;

  if (editing) {
    return <AddressBook editorOnly start={editing} addresses={saved || []} me={me()} onChanged={load} toast={setNote} toastError={setError}
      onClose={() => { setEditing(null); load(); }} />;
  }
  return createPortal(
    <div className="ls-overlay" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ls-title"
        className="ls-panel"
        style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="ls-grab" aria-hidden="true" onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} />
        <header className="ls-head" onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}><h2 id="ls-title">Your location</h2><button type="button" data-tooltip="Close" data-tooltip-pos="bottom" aria-label="Close" onClick={onClose}><X /></button></header>
        <form className="ls-search" onSubmit={(e) => { e.preventDefault(); void search(); }} role="search">
          <Search aria-hidden="true" />
          <input aria-label="Search area, street or PIN" placeholder="Search area, street or PIN" value={query} onChange={(e) => { setQuery(e.target.value); setResults(null); setError(''); }} autoComplete="off" />
          {busy === 'search' ? <Loader2 className="ls-spin" aria-label="Searching" /> : query && <button type="submit" className="ls-go">Search</button>}
        </form>
        {results && results.length > 0 && (
          <ul className="ls-results" aria-label="Matching areas">
            {results.map((r) => <li key={r.lat + ',' + r.lng}><button type="button" onClick={() => use({ ...r, source: 'manual', at: Date.now() })}><MapPin aria-hidden="true" /><span><b>{r.label}</b>{(r.city || r.pincode) && <small>{[r.city, r.pincode].filter(Boolean).join(' · ')}</small>}</span></button></li>)}
          </ul>
        )}
        {results?.length === 0 && <p className="ls-muted" role="status">No matching areas. Try a nearby locality or another PIN code.</p>}

        <button type="button" className="ls-gps" onClick={() => void gps()} disabled={busy !== null}>
          <span className="ls-gps-icon">{busy === 'gps' ? <Loader2 className="ls-spin" /> : <LocateFixed />}</span>
          <span><b>{busy === 'gps' ? 'Finding your location…' : 'Use current location'}</b><small>Using GPS</small></span>
          <ChevronRight aria-hidden="true" />
        </button>
        {error && <p className="ls-error" role="alert">{error}</p>}
        {note && <p className="ls-note" role="status"><Check aria-hidden="true" />{note}</p>}

        <section aria-labelledby="ls-saved">
          <h3 id="ls-saved">Saved addresses</h3>
          {saved === null ? <div className="ls-skel" role="status" aria-label="Loading saved addresses"><i /><i /></div>
            : loadErr ? <div className="ls-state"><WifiOff aria-hidden="true" /><div><b>Couldn’t load your addresses</b><small>Check your connection and try again.</small></div><button type="button" onClick={load}><RefreshCw aria-hidden="true" />Retry</button></div>
            : saved.length === 0 ? <div className="ls-state"><Home aria-hidden="true" /><div><b>No saved addresses yet</b><small>Add your home, work or another address for faster booking.</small></div></div>
            : (
              <ul className="ls-saved">
                {saved.map((a) => {
                  const Icon = KIND_ICON[String(a.addressType)] || MapPin;
                  return (
                    <li key={a.addressId} className={isOn(a) ? 'is-on' : ''}>
                      <button type="button" className="ls-addr" onClick={() => pickSaved(a)} aria-label={`Use ${addrName(a)}: ${addrLine(a)}`}>
                        <span className="ls-addr-icon"><Icon aria-hidden="true" /></span>
                        <span className="ls-addr-text"><b>{addrName(a)}{a.isDefault && <em>Default</em>}</b><small>{addrLine(a)}</small>{!a.pin && <small className="ls-warn">No map pin yet. Tap to add one.</small>}</span>
                        {isOn(a) && <Check className="ls-tick" aria-label="In use" />}
                      </button>
                      <div className="ls-menu-wrap">
                        <button type="button" data-tooltip={`More options for ${addrName(a)}`} aria-label={`More options for ${addrName(a)}`} aria-expanded={menu === a.addressId} onClick={() => setMenu(menu === a.addressId ? null : a.addressId)}><MoreVertical /></button>
                        {menu === a.addressId && (
                          <ul className="ls-menu" role="menu">
                            <li><button role="menuitem" type="button" onClick={() => { setMenu(null); setEditing(a); }}>Edit</button></li>
                            {!a.isDefault && <li><button role="menuitem" type="button" onClick={() => void makeDefault(a)}>Set as default</button></li>}
                            <li><button role="menuitem" type="button" className="is-danger" onClick={() => { setMenu(null); setConfirmDel(a); }}>Delete</button></li>
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          {confirmDel && (
            <div className="ls-confirm" role="alertdialog" aria-label="Delete address">
              <p>Delete <b>{addrName(confirmDel)}</b>? Bookings already made keep their address.</p>
              <div><button type="button" onClick={() => setConfirmDel(null)}>Keep</button><button type="button" className="is-danger" onClick={() => void remove(confirmDel)}>Delete</button></div>
            </div>
          )}
          <button type="button" className="ls-add" onClick={() => setEditing(current ? 'current' : 'new')}><Plus aria-hidden="true" />{saved && saved.length === 0 ? 'Add your first address' : 'Add new address'}</button>
        </section>
        <p className="ls-privacy">We only use your location to sort results and check home-service coverage. It stays on this device.</p>
      </div>
    </div>,
    document.body,
  );
}

/** Top-bar location pill (every patient page). */
export function LocationPill() {
  const area = useSearchArea();
  const [open, setOpen] = useState(false);
  const finding = useAutoLocation();
  const p = pillParts(area);
  return (
    <>
      <button type="button" className="ls-pill" onClick={() => setOpen(true)} aria-label={p ? `Location: ${p.main} ${p.sub}. Change location` : 'Set your location'}>
        {finding ? <Loader2 className="ls-spin" aria-hidden="true" /> : <MapPin aria-hidden="true" />}
        <span>{finding ? <b>Finding your location…</b> : p ? <><b>{p.main}</b>{p.sub && <small>{p.sub}</small>}</> : <b>Set location</b>}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && <LocationSheet onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * First open after login with no location yet (Swiggy-like, without a surprise prompt):
 * 1. browser permission already granted -> detect quietly; 2. else the default saved address with a pin;
 * 3. else nothing (the dashboard shows "See care near you" with a Use current location button).
 */
// One run per logged-in patient per page load, shared by every pill (React may mount effects twice).
let autoTried = '';
let autoFinding = false;
const autoListeners = new Set<() => void>();
const setAutoFinding = (v: boolean) => { autoFinding = v; autoListeners.forEach((l) => l()); };
async function runAutoLocation() {
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (perm?.state === 'granted' && window.isSecureContext) {
      setAutoFinding(true);
      try {
        const a = await locateOnce();
        if (!getSearchArea()) setSearchArea({ ...a, label: 'Your current location' });
        setAutoFinding(false);
        // Name the area in the background; the coordinates are already in use.
        const r = await addressAt(a).catch(() => null);
        const now = getSearchArea();
        if (r && now && now.source === 'gps' && now.lat === a.lat && now.lng === a.lng) setSearchArea({ ...now, label: [r.area || r.line1, r.city].filter(Boolean).join(', ') || r.text, city: r.city, pincode: r.pincode });
        return;
      } catch { setAutoFinding(false); /* fall back to the saved address */ }
    }
  } catch { /* permissions API unavailable */ }
  try {
    const list = await getAddressesApi();
    const def = list.find((x) => x.isDefault && x.pin) || null;
    const area = def ? areaFromAddress(def) : null;
    if (area && !getSearchArea()) setSearchArea(area);
  } catch { /* no saved address: the dashboard asks */ }
}
export function useAutoLocation(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    autoListeners.add(l);
    let owner = ''; try { const u = JSON.parse(localStorage.getItem('vizito_user') || 'null'); owner = String(u?.patient_id || u?.mobile || ''); } catch { /* ignore */ }
    if (owner && autoTried !== owner && !getSearchArea()) { autoTried = owner; void runAutoLocation(); }
    return () => { autoListeners.delete(l); };
  }, []);
  return autoFinding;
}

/** Dashboard card when no location is set yet. */
export function SeeCareNearYou() {
  const area = useSearchArea();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(false);
  if (area) return null;
  const gps = async () => {
    setBusy(true); setError('');
    try {
      let a = await locateOnce(true);
      try { const r = await addressAt(a); if (r) a = { ...a, label: [r.area || r.line1, r.city].filter(Boolean).join(', ') || r.text, city: r.city, pincode: r.pincode }; } catch { /* keep coordinates */ }
      setSearchArea(a);
    } catch (e) { setError(LOCATE_ERROR_TEXT[e as LocateError] || LOCATE_ERROR_TEXT.unavailable); } finally { setBusy(false); }
  };
  return (
    <section className="ls-first" aria-labelledby="ls-first-title">
      <span className="ls-first-icon" aria-hidden="true"><MapPin /></span>
      <div className="ls-first-body">
        <h2 id="ls-first-title">{busy ? 'Finding your location…' : 'See care near you'}</h2>
        <p>{busy ? 'Please wait, we’re getting your current location.' : 'Allow Vizito to use your location to show doctors, labs and pharmacies near you.'}</p>
        {error && <p className="ls-error" role="alert">{error}</p>}
        <div className="ls-first-actions">
          <button type="button" className="ls-primary" onClick={() => void gps()} disabled={busy}>{busy ? <Loader2 className="ls-spin" aria-hidden="true" /> : <LocateFixed aria-hidden="true" />}Use current location</button>
          <button type="button" className="ls-secondary" onClick={() => setSheet(true)}><Search aria-hidden="true" />Search area or PIN</button>
        </div>
        <small>We only use this to sort results and check home-service coverage.</small>
      </div>
      {sheet && <LocationSheet onClose={() => setSheet(false)} />}
    </section>
  );
}
