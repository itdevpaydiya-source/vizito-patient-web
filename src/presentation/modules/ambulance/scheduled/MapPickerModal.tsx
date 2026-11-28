import { useEffect, useId, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Building2, Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import { addressAt, findPlaces, getSearchArea, LOCATE_ERROR_TEXT, locateOnce, type LocateError } from '../../../../services/location';
import { ambulanceError, searchHospitalsApi } from '../../../../services/ambulanceHelper';

// One map window per point (pickup or destination). The pin stays fixed in the centre and the person moves the map
// under it, so placement is exact and a tap never moves anything. The view re-centres only when the window opens or a
// search result / current location is chosen.
const TILES = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_CENTER: [number, number] = [17.4126, 78.4392];

export interface PickedPoint { lat: number; lng: number; label: string; source: 'PIN' | 'DEVICE'; hospitalId?: string }
interface Hit { key: string; title: string; sub?: string | null; lat: number | null; lng: number | null; hospitalId?: string }

export default function MapPickerModal({ kind, initial, hint, onClose, onConfirm }: {
  kind: 'pickup' | 'drop';
  initial: PickedPoint | null;
  /** Shown above the map, e.g. "Pin the exact entrance of Care Hospital". */
  hint?: string | null;
  onClose: () => void;
  onConfirm: (p: PickedPoint) => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const [hospitalHits, setHospitalHits] = useState<Hit[]>([]);
  const [placeHits, setPlaceHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState<'search' | 'gps' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(initial?.label || '');
  const [labelBusy, setLabelBusy] = useState(false);
  const [note, setNote] = useState<string | null>(hint || null);
  const [hospitalId, setHospitalId] = useState(initial?.hospitalId || '');
  // DEVICE only while the map still sits exactly on the phone's location; any move makes it a chosen pin.
  const source = useRef<'PIN' | 'DEVICE'>(initial?.source || 'PIN');
  const keepLabel = useRef(!!initial?.label);
  const isPickup = kind === 'pickup';
  const title = isPickup ? 'Set the pickup point' : 'Set the destination';

  // Map: created once; re-centred only by recenter() (open, search result, current location).
  useEffect(() => {
    if (!box.current) return;
    const area = getSearchArea();
    const start: [number, number] = initial ? [initial.lat, initial.lng] : area ? [area.lat, area.lng] : DEFAULT_CENTER;
    const m = L.map(box.current, { center: start, zoom: initial ? 17 : area ? 14 : 12, zoomControl: true, attributionControl: true });
    L.tileLayer(TILES, { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    let timer = 0;
    m.on('movestart', () => { setLabelBusy(true); });
    m.on('moveend', () => {
      window.clearTimeout(timer);
      // OpenStreetMap's usage policy: at most one reverse lookup per second, and only once the map has stopped.
      timer = window.setTimeout(() => {
        if (keepLabel.current) { keepLabel.current = false; setLabelBusy(false); return; }
        const c = m.getCenter();
        addressAt({ lat: c.lat, lng: c.lng } as never).then((a) => setLabel(a?.text || `Pinned location (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)})`))
          .catch(() => setLabel(`Pinned location (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)})`))
          .finally(() => setLabelBusy(false));
      }, 900);
    });
    m.on('dragstart', () => { source.current = 'PIN'; });
    map.current = m;
    const t = window.setTimeout(() => m.invalidateSize(), 150);
    return () => { window.clearTimeout(t); window.clearTimeout(timer); m.remove(); map.current = null; };
    // The initial point is read once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recenter = (lat: number, lng: number, newLabel: string, src: 'PIN' | 'DEVICE') => {
    keepLabel.current = true;
    setLabel(newLabel);
    source.current = src;
    map.current?.setView([lat, lng], 17, { animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches });
  };

  // Body scroll lock, Esc to close, focus kept inside the window.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !dialog.current) return;
      const f = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, [href], [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  // Vizito hospitals as you type (destination only).
  useEffect(() => {
    if (isPickup || !typing || query.trim().length < 3) return;
    let live = true;
    const t = window.setTimeout(() => {
      searchHospitalsApi(query).then((rows) => { if (live) setHospitalHits(rows.map((h) => ({ key: `h:${h.id}`, title: h.name, sub: h.address || 'Hospital on Vizito', lat: h.lat ?? null, lng: h.lng ?? null, hospitalId: h.id }))); })
        .catch(() => { if (live) setHospitalHits([]); });
    }, 350);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, typing, isPickup]);

  const search = async () => {
    if (query.trim().length < 3) { setError('Type at least 3 letters of the place or area.'); return; }
    setBusy('search'); setError(null);
    try {
      // Nearest first: the same name often exists in other cities (e.g. "Hitech City" in Coimbatore).
      const c = map.current?.getCenter();
      const rows = (await findPlaces(query)).map((p) => ({ p, d: c ? c.distanceTo([p.lat, p.lng]) : 0 })).sort((a, b) => a.d - b.d).map((x) => x.p);
      setPlaceHits(rows.map((p, i) => ({ key: `p:${i}`, title: p.label, sub: [p.city, p.pincode].filter(Boolean).join(' ') || null, lat: p.lat, lng: p.lng })));
      if (!rows.length) setError('No place found. Try the area or a landmark, or move the map to the spot.');
    } catch (e) { setError(ambulanceError(e, 'Place search is not available right now. Move the map to the spot instead.')); }
    finally { setBusy(null); }
  };

  const clearResults = () => { setPlaceHits(null); setHospitalHits([]); setTyping(false); };

  const pick = async (h: Hit) => {
    clearResults(); setError(null);
    if (h.hospitalId && h.lat !== null && h.lng !== null) {
      // A Vizito hospital with its own pin: nothing to adjust.
      onConfirm({ lat: h.lat, lng: h.lng, label: h.title, source: 'PIN', hospitalId: h.hospitalId });
      return;
    }
    if (h.hospitalId) {
      // No pin on Vizito yet: show its area if the address can be found, and ask for the entrance.
      setHospitalId(h.hospitalId);
      setNote(`${h.title} has no map pin yet. Move the map so the pin sits on its entrance.`);
      const near = h.sub ? await findPlaces(h.sub).catch(() => []) : [];
      if (near[0]) recenter(near[0].lat, near[0].lng, h.title, 'PIN');
      else { keepLabel.current = true; setLabel(h.title); }
      return;
    }
    setHospitalId('');
    if (h.lat !== null && h.lng !== null) recenter(h.lat, h.lng, h.title, 'PIN');
  };

  const locateMe = async () => {
    setBusy('gps'); setError(null);
    try {
      const at = await locateOnce(true);
      if (at.accuracy && at.accuracy > 1000) { setError('Your location is too approximate. Search the place or move the map to the exact spot.'); return; }
      const addr = await addressAt(at).catch(() => null);
      recenter(at.lat, at.lng, addr?.text || at.label || 'Current location', 'DEVICE');
    } catch (e) {
      setError(LOCATE_ERROR_TEXT[e as LocateError] || 'Could not get your location. Search the place or move the map.');
    } finally { setBusy(null); }
  };

  const confirm = () => {
    const c = map.current?.getCenter();
    if (!c) return;
    onConfirm({ lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)), label: label.trim() || `Pinned location (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)})`, source: source.current, hospitalId: hospitalId || undefined });
  };

  const hits = [...(!isPickup && typing && query.trim().length >= 3 ? hospitalHits : []), ...(placeHits || [])];
  return (
    <div className="sb-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} className="sb-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="sb-modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="sb-icon-btn" onClick={onClose} aria-label="Close map"><X aria-hidden="true" /></button>
        </header>
        <div className="sb-modal-search">
          <div className="sb-search-row">
            <span className="sb-search-input">
              <Search aria-hidden="true" />
              <input ref={inputRef} value={query} maxLength={200} autoComplete="off" aria-label={isPickup ? 'Search the pickup place' : 'Search a hospital, clinic or address'}
                placeholder={isPickup ? 'Search area, building or landmark' : 'Search a hospital, clinic or address'}
                onChange={(e) => { setQuery(e.target.value); setTyping(true); setPlaceHits(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
            </span>
            <button type="button" className="sb-btn sb-btn--soft" onClick={() => void search()} disabled={busy !== null}>
              {busy === 'search' ? <Loader2 className="sb-spin" aria-hidden="true" /> : null}Search
            </button>
          </div>
          {isPickup && (
            <button type="button" className="sb-link" onClick={() => void locateMe()} disabled={busy !== null}>
              {busy === 'gps' ? <Loader2 className="sb-spin" aria-hidden="true" /> : <Crosshair aria-hidden="true" />}Use my current location
            </button>
          )}
          {hits.length > 0 && (
            <ul className="sb-results sb-results--float" aria-label="Search results">
              {hits.slice(0, 8).map((h) => (
                <li key={h.key}>
                  <button type="button" onClick={() => void pick(h)}>
                    {h.hospitalId ? <Building2 aria-hidden="true" /> : <MapPin aria-hidden="true" />}
                    <span><b>{h.title}</b>{h.sub && <small>{h.sub}</small>}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="sb-field-error" role="alert">{error}</p>}
          {note && !error && <p className="sb-modal-note">{note}</p>}
        </div>
        <div className="sb-modal-map">
          <div ref={box} className="sb-picker-map" role="application" aria-label={isPickup ? 'Pickup map: move the map so the pin sits on the pickup point' : 'Destination map: move the map so the pin sits on the entrance'} />
          <span className={`sb-centre-pin sb-centre-pin--${kind}`} aria-hidden="true"><span /></span>
        </div>
        <footer className="sb-modal-foot">
          <p className="sb-modal-addr" aria-live="polite">
            {labelBusy ? <span className="sb-muted">Finding the address…</span> : label ? <b>{label}</b> : <span className="sb-muted">Move the map so the pin sits on the exact {isPickup ? 'pickup point' : 'entrance'}.</span>}
          </p>
          <button type="button" className="sb-btn" onClick={confirm}>{isPickup ? 'Confirm pickup' : 'Confirm destination'}</button>
        </footer>
      </div>
    </div>
  );
}
