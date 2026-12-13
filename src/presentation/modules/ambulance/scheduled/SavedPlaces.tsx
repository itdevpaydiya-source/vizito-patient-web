import { useEffect, useState } from 'react';
import { BriefcaseBusiness, Check, Crosshair, Home, Loader2, MapPin, Search } from 'lucide-react';
import { addressText, getAddressesApi, type PatientAddress } from '../../../../services/patientHelper';

export const savedName = (a: PatientAddress) => (a.addressType === 'HOME' ? 'Home' : a.addressType === 'WORK' ? 'Work' : a.label || 'Saved address');
export const savedIcon = (a: PatientAddress) => (a.addressType === 'HOME' ? Home : a.addressType === 'WORK' ? BriefcaseBusiness : MapPin);

/** The patient's saved addresses, default first. Booking works without them, so a failed load is just an empty list. */
export function useSavedAddresses(): { rows: PatientAddress[]; loading: boolean } {
  const [rows, setRows] = useState<PatientAddress[] | null>(null);
  useEffect(() => {
    let live = true;
    getAddressesApi().then((l) => { if (live) setRows([...l].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, []);
  return { rows: rows || [], loading: rows === null };
}

/** Pickup choices: saved addresses first, then current location, then the map. One tap sets the pickup. */
export default function SavedPlaces({ rows, loading, selected, onSaved, onCurrent, onMap, locating, error }: {
  rows: PatientAddress[]; loading: boolean; selected?: { lat: number; lng: number } | null;
  onSaved: (a: PatientAddress) => void; onCurrent: () => void; onMap: () => void; locating: boolean; error: string | null;
}) {
  const [all, setAll] = useState(false);
  return (
    <div className="sb-places" role="group" aria-label="Choose the pickup">
      {loading && <p className="sb-help" role="status">Loading your saved addresses…</p>}
      <p className="sb-places-title">{rows.length > 0 ? 'Pickup from a saved address' : 'Choose the pickup'}</p>
      <div className="sb-places-list">
        {(all ? rows : rows.slice(0, 3)).map((a) => {
          const Icon = savedIcon(a);
          const on = !!selected && !!a.pin && Math.abs(selected.lat - a.pin.lat) < 1e-5 && Math.abs(selected.lng - a.pin.lng) < 1e-5;
          return (
            <button key={a.addressId} type="button" aria-pressed={on} className={`sb-place${on ? ' is-on' : ''}`} onClick={() => onSaved(a)}>
              <span className="sb-place-icon"><Icon aria-hidden="true" /></span>
              <span className="sb-place-body">
                <b>{savedName(a)}{a.isDefault && <em>Default</em>}</b>
                <small>{addressText(a)}</small>
                {!a.pin && <small>Needs a map pin</small>}
              </span>
              {on && <Check className="sb-place-check" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {rows.length > 3 && <button type="button" className="sb-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} addresses`}</button>}
      <div className="sb-places-more">
        <button type="button" className="sb-btn sb-btn--soft" onClick={onCurrent} disabled={locating} aria-busy={locating}>
          {locating ? <Loader2 className="sb-spin" aria-hidden="true" /> : <Crosshair aria-hidden="true" />}{locating ? 'Finding you…' : 'Use current location'}
        </button>
        <button type="button" className="sb-btn sb-btn--soft" onClick={onMap}><Search aria-hidden="true" />Search or pick on map</button>
      </div>
      {error && <p className="sb-field-error" role="alert">{error}</p>}
    </div>
  );
}
