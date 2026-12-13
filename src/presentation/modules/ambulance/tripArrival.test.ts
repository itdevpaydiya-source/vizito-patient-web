import { describe, expect, it } from 'vitest';
import type { DriverLocation, MyTrip } from '../../../services/ambulanceHelper';
import { agoText, distanceText, metresBetween, tripArrival } from './tripArrival';

const pickup = { latitude: 17.4485, longitude: 78.39 };
const trip = (status: string) => ({ status, drop_address: 'Rasooi Ghar, Gachibowli', destination_hospital_name: null }) as unknown as MyTrip;
const loc = (over: Partial<DriverLocation> = {}) => ({ available: true, state: 'LIVE', status: '', poll_seconds: 5, pickup, latitude: 17.4485, longitude: 78.386, accuracy_m: 20, route: { available: true, target: 'PICKUP', distance_km: 1.86, eta_minutes: 4 }, ...over }) as DriverLocation;

describe('tripArrival', () => {
  it('shows minutes and road distance while on the way', () => {
    expect(tripArrival(trip('EN_ROUTE'), loc())).toMatchObject({ headline: '4 min away', detail: '1.9 km from your pickup', eta: 4, connection: 'LIVE' });
  });
  it('falls back to the straight-line distance when there is no route', () => {
    const a = tripArrival(trip('EN_ROUTE'), loc({ route: { available: false } }));
    expect(a.headline).toBe('On its way to you');
    expect(a.detail).toMatch(/^About 4\d0 m from your pickup$/);
  });
  it('shows no distance or time when the position is old', () => {
    expect(tripArrival(trip('EN_ROUTE'), loc({ state: 'STALE', latitude: undefined, longitude: undefined, route: undefined }))).toMatchObject({ headline: 'Arrival time not available yet', detail: null, metres: null, eta: null, connection: 'LOST' });
  });
  it('says so when the driver marked arrived but is clearly away from the pin', () => {
    expect(tripArrival(trip('AT_PICKUP'), loc({ route: { available: false } })).detail).toMatch(/about 4\d0 m from your pin/);
    expect(tripArrival(trip('AT_PICKUP'), loc({ longitude: 78.3902 })).detail).toMatch(/bring the patient/);
  });
  it('points at the destination once on board', () => {
    expect(tripArrival(trip('ON_BOARD'), loc({ route: { available: true, target: 'DESTINATION', distance_km: 3.2, eta_minutes: 9 } }))).toMatchObject({ headline: '9 min away', detail: '3.2 km from Rasooi Ghar' });
  });
  it('formats', () => {
    expect([distanceText(84), distanceText(1860), distanceText(12400), agoText(4), agoText(120)]).toEqual(['80 m', '1.9 km', '12 km', 'just now', '2 min ago']);
    expect(Math.round(metresBetween(pickup, pickup))).toBe(0);
  });
});
