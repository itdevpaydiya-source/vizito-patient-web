import type { DriverLocation, MyTrip } from '../../../services/ambulanceHelper';
import { destinationAddress } from './TrackingDetails';

type Point = { latitude: number; longitude: number };

/** Straight-line metres between two map points. */
export function metresBetween(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

/** 80 → "80 m", 1860 → "1.9 km", 12400 → "12 km". */
export const distanceText = (metres: number) => (metres < 1000 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : metres < 10000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 1000)} km`);

export const agoText = (seconds: number) => (seconds < 10 ? 'just now' : seconds < 60 ? `${Math.round(seconds)} sec ago` : `${Math.round(seconds / 60)} min ago`);

export interface Arrival {
  /** The one thing the patient wants to know. */
  headline: string;
  detail: string | null;
  /** Metres left to the pickup (or the destination once on board); null when not known. */
  metres: number | null;
  eta: number | null;
  connection: 'LIVE' | 'WAITING' | 'LOST' | 'NONE';
}

/** Headline, distance and time for a trip in progress. Only real positions are used: nothing is estimated while the location is old. */
export function tripArrival(trip: MyTrip, location: DriverLocation | null): Arrival {
  const live = location?.state === 'LIVE';
  const route = live && location.route?.available ? location.route : null;
  const here = live && location.latitude != null && location.longitude != null ? { latitude: location.latitude, longitude: location.longitude } : null;
  const toPickup = here && location?.pickup ? metresBetween(here, location.pickup) : null;
  const metres = route?.distance_km != null ? route.distance_km * 1000 : trip.status === 'ON_BOARD' ? null : toPickup;
  const eta = route?.eta_minutes ?? null;
  const connection: Arrival['connection'] = live ? 'LIVE' : location?.state === 'STALE' ? 'LOST' : location?.state === 'UNAVAILABLE' ? 'WAITING' : 'NONE';
  const place = trip.status === 'ON_BOARD' ? trip.destination_hospital_name || dropName(trip) : 'your pickup';
  const away = metres === null ? null : route ? `${distanceText(metres)} from ${place}` : `About ${distanceText(metres)} from ${place}`;
  const minutes = eta === null ? null : eta <= 1 ? (trip.status === 'ON_BOARD' ? 'Almost there' : 'Arriving now') : `${eta} min away`;

  switch (trip.status) {
    case 'ASSIGNED':
      return { headline: 'Driver assigned', detail: [away, eta !== null ? `about ${Math.max(1, eta)} min once the ambulance sets off` : null].filter(Boolean).join(' · ') || 'The ambulance will set off soon.', metres, eta: null, connection };
    case 'EN_ROUTE':
      return { headline: minutes || (live ? 'On its way to you' : 'Arrival time not available yet'), detail: away, metres, eta, connection };
    case 'AT_PICKUP': {
      // The driver marked "arrived": if the map puts them clearly away from the pin, say so instead of hiding it.
      const far = toPickup !== null && toPickup - (location?.accuracy_m || 0) > 150;
      return { headline: 'Your ambulance is here', detail: far ? `The map shows it about ${distanceText(toPickup!)} from your pin. Call if you can’t see it.` : 'Please bring the patient to the ambulance, or call if you need help.', metres: null, eta: null, connection };
    }
    case 'ON_BOARD':
      return { headline: minutes || 'On the way to the destination', detail: away || (place ? `Going to ${place}` : null), metres, eta, connection };
    default:
      return { headline: '', detail: null, metres: null, eta: null, connection };
  }
}

function dropName(trip: MyTrip) {
  const drop = destinationAddress(trip.drop_address);
  return drop === 'Not specified' ? 'the destination' : drop.split(',')[0];
}
