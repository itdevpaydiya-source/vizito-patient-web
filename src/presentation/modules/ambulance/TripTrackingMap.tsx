import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './TripTrackingMap.css';
import { LocateFixed, Maximize2, Minimize2 } from 'lucide-react';
import { useAmbulanceSocket } from './useAmbulanceSocket';
import { driverLocationApi, type DriverLocation } from '../../../services/ambulanceHelper';

// Patient live tracking for driver-dispatched trips (SCHEDULED_DISPATCH_SPEC.md §16). Shows the confirmed pickup pin
// and the driver's position ONLY while it is fresh (server decides: LIVE). Stale / unavailable / searching are shown as
// text with no driver marker, so an old position is never shown as live. Route geometry and ETA
// come from the backend only while fresh. Stops polling when the trip ends. If the map cannot load, the text status still works; the trip status
// live outside this component.
const TILES = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const STOP = ['ENDED', 'NOT_TRACKED'];

const AMBULANCE_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.684-.948l-1.923-.641a1 1 0 0 1-.578-.502l-1.539-3.076A1 1 0 0 0 16.382 8H14"/><path d="M8 8v4"/><path d="M9 18h6"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
const ambulanceIcon = () => L.divIcon({ className: 'trip-pin', html: `<span class="trip-pin-van">${AMBULANCE_SVG}</span>`, iconSize: [40, 40], iconAnchor: [20, 20] });
const placeIcon = (label: string, kind: string) => L.divIcon({ className: 'trip-pin', html: `<span class="trip-pin-place ${kind}"><b>${label}</b><i></i></span>`, iconSize: [0, 0], iconAnchor: [0, 0] });

/** Glide a marker to its new place instead of jumping there on every update. */
function glide(marker: L.Marker, to: L.LatLng) {
  const from = marker.getLatLng();
  if (from.equals(to)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden || from.distanceTo(to) > 2000) { marker.setLatLng(to); return; }
  const began = performance.now();
  const id = String(began); (marker as L.Marker & { glideId?: string }).glideId = id;
  const step = (t: number) => {
    if ((marker as L.Marker & { glideId?: string }).glideId !== id) return;
    const k = Math.min(1, Math.max(0, (t - began) / 1500));
    marker.setLatLng([from.lat + (to.lat - from.lat) * k, from.lng + (to.lng - from.lng) * k]);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const ago = (s: number) => (s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`);

const TripTrackingMap = ({ tripId, onLocation, showEta = true }: { tripId: string; onLocation?: (location: DriverLocation | null) => void; showEta?: boolean }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const pickupMarker = useRef<L.Marker | null>(null);
  const dropMarker = useRef<L.Marker | null>(null);
  const driverMarker = useRef<L.Marker | null>(null);
  const routeLine = useRef<L.Polyline | null>(null);
  const accuracy = useRef<L.Circle | null>(null);
  const [loc, setLoc] = useState<DriverLocation | null>(null);
  const [offline, setOffline] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  // The map follows the ambulance until the patient moves it themselves; "Recenter" turns following back on.
  const following = useRef(true);
  const [moved, setMoved] = useState(false);
  const [big, setBig] = useState(false);
  const [resized, setResized] = useState(0);
  const frame = useRef<HTMLDivElement | null>(null);
  const kick = useRef<() => void>(() => {});
  useAmbulanceSocket({ presence: () => kick.current(), 'trip.status': () => kick.current() }, { tripId });

  // Poll: every poll_seconds; on a connection failure back off (5 → 10 → 20 → 30 s) and keep trying.
  useEffect(() => {
    let stop = false, timer = 0, fails = 0;
    const tick = async () => {
      try {
        const r = await driverLocationApi(tripId);
        if (stop) return;
        fails = 0; setOffline(false); setLoc(r); onLocation?.(r);
        if (STOP.includes(r.state)) return;
        timer = window.setTimeout(tick, (r.poll_seconds || 5) * 1000);
      } catch {
        if (stop) return;
        fails += 1;
        // One missed refresh is normal on a moving phone: say so only after a few in a row.
        if (fails >= 3) { setOffline(true); onLocation?.(null); }
        timer = window.setTimeout(tick, Math.min(30, 5 * 2 ** (fails - 1)) * 1000);
      }
    };
    let last = 0; // pushes can be frequent: at most one extra request every 2 s
    kick.current = () => { if (stop || Date.now() - last < 2000) return; last = Date.now(); window.clearTimeout(timer); void tick(); };
    tick();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [tripId, onLocation]);

  useEffect(() => {
    if (!box.current || map.current || mapFailed) return;
    let sizes: ResizeObserver | undefined;
    try {
      const m = L.map(box.current, { center: [22.5, 79], zoom: 5, scrollWheelZoom: false });
      const letGo = () => { following.current = false; setMoved(true); };
      m.on('dragstart', letGo); m.on('dblclick', letGo);
      m.getContainer().addEventListener('click', e => { if ((e.target as Element).closest('.leaflet-control-zoom')) letGo(); });
      m.getContainer().addEventListener('touchmove', e => { if (e.touches.length > 1) letGo(); }, { passive: true });
      L.tileLayer(TILES, { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
      map.current = m;
      sizes = new ResizeObserver(() => { m.invalidateSize(); setResized(n => n + 1); });
      sizes.observe(box.current);
    } catch { setMapFailed(true); }
    return () => { sizes?.disconnect(); map.current?.remove(); map.current = null; pickupMarker.current = null; dropMarker.current = null; driverMarker.current = null; routeLine.current = null; accuracy.current = null; };
  }, [mapFailed]);

  // Draw: pickup pin always (when known); the driver only when LIVE and the connection is up.
  const live = !!loc && loc.state === 'LIVE' && !offline;
  useEffect(() => {
    const m = map.current;
    if (!m || !loc) return;
    routeLine.current?.remove(); routeLine.current = null;
    if (live && loc.route?.available && loc.route.coordinates?.length) routeLine.current = L.polyline(loc.route.coordinates, {color:'#008b79',weight:5,opacity:.9}).addTo(m);
    if (loc.pickup) {
      const at: [number, number] = [loc.pickup.latitude, loc.pickup.longitude];
      if (!pickupMarker.current) pickupMarker.current = L.marker(at, { icon: placeIcon('Pickup', 'pickup'), interactive: false, keyboard: false }).addTo(m);
      else pickupMarker.current.setLatLng(at);
    }
    if (live && loc.latitude != null && loc.longitude != null) {
      const at: [number, number] = [loc.latitude, loc.longitude];
      if (!driverMarker.current) driverMarker.current = L.marker(at, { icon: ambulanceIcon(), alt: 'Ambulance', title: 'Ambulance', keyboard: false, zIndexOffset: 1000 }).addTo(m);
      else glide(driverMarker.current, L.latLng(at));
      if (loc.accuracy_m) {
        if (!accuracy.current) accuracy.current = L.circle(at, { radius: loc.accuracy_m, color: '#3b82f6', weight: 1, fillOpacity: 0.08 }).addTo(m);
        else accuracy.current.setLatLng(at).setRadius(loc.accuracy_m);
      }
    } else {
      // Not live (stale, unavailable, searching after a reassignment, ended or offline): no driver on the map.
      driverMarker.current?.remove(); driverMarker.current = null;
      accuracy.current?.remove(); accuracy.current = null;
    }
    // On the way to the destination: the route's last point is where the trip ends.
    const end = live && loc.route?.target === 'DESTINATION' ? loc.route.coordinates?.at(-1) : undefined;
    if (end && !dropMarker.current) dropMarker.current = L.marker(end, { icon: placeIcon('Destination', 'drop'), interactive: false, keyboard: false }).addTo(m);
    if (!following.current) return;
    const ambulanceAt = live && loc.latitude != null && loc.longitude != null ? L.latLng(loc.latitude, loc.longitude) : undefined;
    const pts = [end ? L.latLng(end) : pickupMarker.current?.getLatLng(), ambulanceAt].filter(Boolean) as L.LatLng[];
    if (routeLine.current) m.fitBounds(routeLine.current.getBounds(), { padding: [44, 44], maxZoom: 16 });
    else if (pts.length === 2) m.fitBounds(L.latLngBounds(pts), { padding: [56, 56], maxZoom: 17 });
    else if (pts.length === 1) m.setView(pts[0], Math.max(m.getZoom(), 15));
  }, [loc, live, moved, big, resized]);

  useEffect(() => {
    // Top layer, so no page container can clip the full-screen map.
    const el = frame.current;
    if (!big || !el) return;
    el.setAttribute('popover', 'manual');
    el.showPopover?.();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(false); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', esc);
    return () => { el.hidePopover?.(); el.removeAttribute('popover'); document.body.style.overflow = overflow; window.removeEventListener('keydown', esc); };
  }, [big]);
  const recenter = () => { following.current = true; setMoved(false); };

  const text = offline
    ? 'Could not refresh the ambulance’s location. Trying again…'
    : !loc ? 'Loading tracking…'
    : loc.state === 'STALE' ? `The ambulance’s location is not updating${loc.age_seconds != null ? ` (last seen ${ago(loc.age_seconds)})` : ''}. It will show again as soon as it does.`
    : loc.reason || 'Tracking is not available.';
  const tone = live ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : loc?.state === 'ENDED' || loc?.state === 'NOT_TRACKED' ? 'bg-slate-50 text-slate-700 border-slate-200' : 'bg-amber-50 text-amber-900 border-amber-200';

  if (loc?.state === 'NOT_TRACKED') return <p aria-label="Live tracking" data-state="NOT_TRACKED" className={`rounded-xl border px-3 py-2 text-xs ${tone}`}>{loc.reason}</p>;
  return (
    <section aria-label="Live tracking" data-state={offline ? 'OFFLINE' : loc?.state || 'LOADING'} className="space-y-2">
      <div className="row wrap">{showEta&&live&&loc?.route?.available&&loc.route.eta_minutes!=null&&<b aria-label="Arrival ETA">ETA {loc.route.eta_minutes} mins</b>}</div>
      {!live && (showEta || offline || loc?.state !== "STALE") && <p role="status" aria-label="Tracking status" className={`rounded-xl border px-3 py-2 text-xs font-semibold ${tone}`}>{text}</p>}
      {!mapFailed && (
        <div ref={frame} className={`trip-map ${big ? 'trip-map--big' : ''}`}>
          <div ref={box} aria-label="Tracking map" className="trip-map-box" />
          <div className="trip-map-tools">
            {moved && live && <button type="button" onClick={recenter}><LocateFixed size={16} aria-hidden="true" />Recenter</button>}
            <button type="button" onClick={() => setBig(!big)} aria-label={big ? 'Close full map' : 'Open full map'}>{big ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}</button>
          </div>
        </div>
      )}
      {mapFailed && <p className="text-xs text-slate-600">The map could not load. The status above still updates.</p>}
    </section>
  );
};

export default TripTrackingMap;
