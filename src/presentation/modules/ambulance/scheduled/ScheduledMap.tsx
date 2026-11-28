import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Read-only route preview: pickup and destination pins and the road route. It never moves a pin and never hijacks
// page scrolling (no drag / zoom gestures); tapping a pin opens that point's map window.
const TILES = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export interface Point { lat: number; lng: number }
const pinIcon = (kind: 'pickup' | 'drop') => L.divIcon({
  className: `sb-pin sb-pin--${kind}`,
  html: '<span aria-hidden="true"></span>',
  iconSize: [30, 38],
  iconAnchor: [15, 36],
});

export default function ScheduledMap({ pickup, drop, route, onPin, className = '', label = 'Route map' }: {
  pickup: Point | null;
  drop: Point | null;
  route?: [number, number][] | null;
  onPin?: (kind: 'pickup' | 'drop') => void;
  className?: string;
  label?: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const onPinRef = useRef(onPin);
  useEffect(() => { onPinRef.current = onPin; }, [onPin]);

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, attributionControl: true });
    L.tileLayer(TILES, { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
    m.setView([17.4126, 78.4392], 11);
    layers.current = L.layerGroup().addTo(m);
    map.current = m;
    const t = window.setTimeout(() => m.invalidateSize(), 150);
    return () => { window.clearTimeout(t); m.remove(); map.current = null; layers.current = null; };
  }, []);

  // Redrawn only when a point or the route changes (i.e. after a confirm), never on a tap.
  useEffect(() => {
    const m = map.current, g = layers.current;
    if (!m || !g) return;
    g.clearLayers();
    const pts: [number, number][] = [];
    for (const [kind, p] of [['pickup', pickup], ['drop', drop]] as const) {
      if (!p) continue;
      const mk = L.marker([p.lat, p.lng], { icon: pinIcon(kind), keyboard: false, title: kind === 'pickup' ? 'Pickup' : 'Destination' }).addTo(g);
      mk.on('click', () => onPinRef.current?.(kind));
      pts.push([p.lat, p.lng]);
    }
    const line = route && route.length > 1 ? route : null;
    if (line) L.polyline(line, { color: '#0f766e', weight: 5, opacity: 0.85 }).addTo(g);
    const all = line ? [...line, ...pts] : pts;
    if (all.length > 1) m.fitBounds(L.latLngBounds(all), { padding: [28, 28], maxZoom: 16 });
    else if (all.length === 1) m.setView(all[0], 15);
  }, [pickup, drop, route]);

  return <div ref={box} role="img" aria-label={label} className={`sb-map ${className}`} />;
}
