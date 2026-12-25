import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../../../services';
import { bookingPath, dayParts, findSlot, nearestSlots, sameSlot, type DayPart, type PublicDoctor, type Slot, type VisitType } from './publicDoctor';

/** More times than this in a day: pick morning, afternoon or evening first. */
const MANY_TIMES = 12;

/**
 * What the visitor is about to book, shared by the laptop card and the phone sheet.
 * The first open time is always the current choice until the visitor picks another one,
 * so the main button can name a real day and time and is never a dead end.
 */
export function useVisitChoice(initialDoc: PublicDoctor, slug: string) {
  const navigate = useNavigate();
  const [doc, setDoc] = useState(initialDoc);
  const [type, setType] = useState<VisitType | undefined>((initialDoc.visits.find((v) => v.next_available) ?? initialDoc.visits[0])?.type);
  const [day, setDay] = useState<string>();
  const [part, setPart] = useState<DayPart['id']>();
  const [chosen, setChosen] = useState<Slot | null>(null);
  const [taken, setTaken] = useState<{ message: string; others: Slot[] } | null>(null);
  const [checking, setChecking] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const loadedAt = useRef(0);

  const visit = doc.visits.find((v) => v.type === type) ?? doc.visits[0];
  const activeDay = visit?.days.find((d) => d.date === day && d.slots.length) ?? visit?.days.find((d) => d.slots.length);
  const parts = dayParts(activeDay?.slots ?? []);
  const byPart = (activeDay?.slots.length ?? 0) > MANY_TIMES && parts.length > 1;
  const activePart = parts.find((p) => chosen && p.slots.some((s) => sameSlot(s, chosen))) ?? parts.find((p) => p.id === part) ?? parts[0];
  const slot = chosen ?? activePart?.slots[0] ?? visit?.next_available ?? null;

  const refresh = useCallback(async (): Promise<PublicDoctor | null> => {
    try {
      const response = await api.get<{ data: PublicDoctor }>(`/patients/doctors/page/${encodeURIComponent(slug)}`);
      const fresh = response.data?.data;
      if (!fresh?.doctor) throw new Error('No doctor in the response');
      loadedAt.current = Date.now();
      setDoc(fresh);
      setLoadError(false);
      return fresh;
    } catch {
      setLoadError(true);
      return null;
    }
  }, [slug]);

  /** The chosen time was booked by someone else: say so and offer the closest open times. */
  const markTaken = useCallback((fresh: PublicDoctor, gone: Slot, visitType: VisitType) => {
    const others = nearestSlots(fresh.visits.find((v) => v.type === visitType), gone);
    setChosen(null);
    setTaken({ message: others.length ? 'Someone just booked that time. These are the closest open times' : 'Someone just booked that time and no other time is open', others });
  }, []);

  // Coming back to this tab after a while: load the open times again without being asked.
  useEffect(() => {
    loadedAt.current = Date.now();
    const onShow = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - loadedAt.current < 60000) return;
      loadedAt.current = Date.now();
      const fresh = await refresh();
      if (!fresh || !chosen || !visit) return;
      if (!findSlot(fresh.visits.find((v) => v.type === visit.type), chosen)) markTaken(fresh, chosen, visit.type);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [chosen, markTaken, refresh, visit]);

  const book = async () => {
    if (!visit || !slot || checking) return;
    setChecking(true);
    setTaken(null);
    try {
      const fresh = await refresh();
      // If the check itself failed, go on: checkout checks the time again before any payment.
      const open = fresh ? findSlot(fresh.visits.find((v) => v.type === visit.type), slot) : slot;
      if (fresh && !open) markTaken(fresh, slot, visit.type);
      else navigate(bookingPath(fresh ?? doc, visit.type, open ?? slot));
    } finally {
      setChecking(false);
    }
  };

  const clear = () => { setChosen(null); setTaken(null); };
  return {
    doc, visit, activeDay, parts, byPart, activePart, slot, taken, checking, loadError, refresh, book,
    pickType: (next: VisitType) => { clear(); setType(next); setDay(undefined); setPart(undefined); },
    pickDay: (next: string) => { clear(); setDay(next); setPart(undefined); },
    pickPart: (next: DayPart['id']) => { clear(); setPart(next); },
    pickSlot: (next: Slot) => { setTaken(null); setDay(next.slot_date); setChosen(next); },
  };
}
export type VisitChoice = ReturnType<typeof useVisitChoice>;
