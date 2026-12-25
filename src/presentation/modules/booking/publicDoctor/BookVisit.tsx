import { useState } from 'react';
import { ArrowRight, Phone, RefreshCw } from 'lucide-react';
import { rupees } from '../../../../services/labHelper';
import {
  bookLabel, dateWord, dayText, istToday, sameSlot, sentence, slotKey, telHref, timeText, visitLabels,
  type PublicDoctor, type Slot, type Visit, type VisitType,
} from './publicDoctor';
import type { VisitChoice } from './useVisitChoice';
import { visitIcons } from './visitIcons';

/** Times shown before "Show all". */
const FIRST_TIMES = 24;

const clinicPhone = (doc: PublicDoctor) => doc.clinics.find((c) => c.phone)?.phone ?? null;
const clinicName = (doc: PublicDoctor, slot: Slot | null) =>
  slot?.facility_name ?? doc.clinics.find((c) => c.facility_id === slot?.facility_id)?.name ?? doc.clinics[0]?.name ?? null;

/** Where the visit happens, for the visit type cards. */
function placeOf(doc: PublicDoctor, visit: Visit) {
  if (visit.type === 'VIDEO') return 'On your phone or computer';
  if (visit.type === 'HOME_VISIT') return 'At your address';
  const names = new Set(visit.days.flatMap((d) => d.slots).map((s) => s.facility_name).filter(Boolean));
  return names.size > 1 ? `At ${names.size} clinics` : clinicName(doc, visit.next_available);
}

/** The place of the chosen time, for the line above the price. */
function whereLine(doc: PublicDoctor, type: VisitType, slot: Slot) {
  if (type === 'VIDEO') return 'Video consult';
  if (type === 'HOME_VISIT') return 'Home visit at your address';
  const name = clinicName(doc, slot);
  return name ? `Clinic visit at ${name}` : 'Clinic visit';
}

function Times({ slots, selected, showClinic, onPick }: { slots: Slot[]; selected: Slot | null; showClinic: boolean; onPick: (slot: Slot) => void }) {
  const [all, setAll] = useState(false);
  const hiddenChoice = selected != null && slots.slice(FIRST_TIMES).some((s) => sameSlot(s, selected));
  const open = all || hiddenChoice;
  return (
    <>
      <div className="dp-times" data-wide={showClinic || undefined} data-fill={slots.length > 5 || undefined}>
        {(open ? slots : slots.slice(0, FIRST_TIMES)).map((slot) => (
          <button key={slotKey(slot)} type="button" className="dp-time" aria-pressed={selected ? sameSlot(selected, slot) : false} onClick={() => onPick(slot)}>
            <span>{timeText(slot)}</span>
            {showClinic && slot.facility_name && <small>{slot.facility_name}</small>}
          </button>
        ))}
      </div>
      {slots.length > FIRST_TIMES && !hiddenChoice && (
        <button type="button" className="dp-link" aria-expanded={open} onClick={() => setAll((v) => !v)}>
          {open ? 'Show fewer times' : `Show all ${slots.length} times`}
        </button>
      )}
    </>
  );
}

function VisitTypes({ choice }: { choice: VisitChoice }) {
  const { doc, visit } = choice;
  const only = doc.visits.length === 1;
  return (
    <div className="dp-types" role={only ? undefined : 'group'} aria-label={only ? undefined : 'Visit type'}>
      {doc.visits.map((item) => {
        const Icon = visitIcons[item.type];
        const place = placeOf(doc, item);
        const body = (
          <>
            <Icon aria-hidden="true" />
            <span className="dp-type-name"><strong>{visitLabels[item.type]}</strong>{place && <span>{place}</span>}</span>
            {item.fee != null && <span className="dp-type-fee">{rupees(item.fee)}</span>}
          </>
        );
        return only
          ? <div key={item.type} className="dp-type">{body}</div>
          : (
            <button key={item.type} type="button" className="dp-type" aria-pressed={item.type === visit?.type} aria-label={`${visitLabels[item.type]}${item.fee != null ? `, ${rupees(item.fee)}` : ''}`} onClick={() => choice.pickType(item.type)}>
              {body}
            </button>
          );
      })}
    </div>
  );
}

/** The open times, full price and one button, in this order: how, which day, what time, how much. */
export function BookVisit({ choice, signedIn, summaryRef }: { choice: VisitChoice; signedIn: boolean; summaryRef: (el: HTMLElement | null) => void }) {
  const { doc, visit, activeDay, parts, byPart, activePart, slot, taken, loadError, checking } = choice;
  const today = istToday();
  if (!visit) {
    const phone = clinicPhone(doc);
    return (
      <div className="dp-closed">
        <strong>Online booking is not open right now</strong>
        <p>{phone ? 'Call the clinic to ask for a time' : 'Please check again later'}</p>
        {phone && <a className="vz-btn vz-btn--secondary" href={telHref(phone)}><Phone aria-hidden="true" /><span>Call clinic</span></a>}
      </div>
    );
  }
  const shown = byPart ? activePart?.slots ?? [] : activeDay?.slots ?? [];
  const manyClinics = new Set((activeDay?.slots ?? []).map((s) => s.facility_id).filter((id) => id != null)).size > 1;
  const platformFee = Number(doc.platform_fee) || 0;
  const cancelHours = doc.cancellation_hours;

  return (
    <>
      <VisitTypes choice={choice} />

      <div className="dp-block">
        <h3>Day <span>{[...new Set(visit.days.map((d) => dayText(d.date, { month: 'long' })))].join(' to ')}</span></h3>
        <div className="dp-week" role="group" aria-label="Day">
          {visit.days.map((item) => {
            const n = item.slots.length;
            return (
              <button
                key={item.date}
                type="button"
                className="dp-day"
                disabled={!n}
                aria-pressed={activeDay?.date === item.date}
                aria-label={`${dayText(item.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${n ? `${n} open ${n === 1 ? 'time' : 'times'}` : 'no open times'}`}
                onClick={() => choice.pickDay(item.date)}
              >
                <span>{item.date === today ? 'Today' : dayText(item.date, { weekday: 'short' })}</span>
                <strong>{dayText(item.date, { day: 'numeric' })}</strong>
                <small>{n ? `${n} open` : 'None'}</small>
              </button>
            );
          })}
        </div>
      </div>

      {activeDay ? (
        <div className="dp-block">
          <div className="dp-block-head">
            <h3>Time <span>{sentence(dateWord(activeDay.date, today))}</span></h3>
            {byPart && (
              <div className="dp-parts" role="group" aria-label="Part of the day">
                {parts.map((p) => (
                  <button key={p.id} type="button" className="dp-part" aria-pressed={p.id === activePart?.id} onClick={() => choice.pickPart(p.id)}>{p.label}</button>
                ))}
              </div>
            )}
          </div>
          <Times key={`${visit.type}${activeDay.date}${byPart ? activePart?.id : ''}`} slots={shown} selected={slot} showClinic={manyClinics} onPick={choice.pickSlot} />
        </div>
      ) : (
        <p className="dp-note">
          {visit.next_available
            ? `No open times in the next ${visit.days.length} days. The next one is ${dateWord(visit.next_available.slot_date, today)} at ${timeText(visit.next_available)}`
            : `No open times for a ${visitLabels[visit.type].toLowerCase()} right now`}
        </p>
      )}

      {loadError && (
        <p className="dp-note" role="alert">
          The latest times could not be loaded
          <button type="button" className="dp-link" onClick={() => void choice.refresh()}><RefreshCw aria-hidden="true" />Try again</button>
        </p>
      )}

      {taken && (
        <div className="dp-taken" role="alert">
          <p>{taken.message}</p>
          {taken.others.length > 0 && (
            <div className="dp-times">
              {taken.others.map((other) => (
                <button key={slotKey(other)} type="button" className="dp-time" onClick={() => choice.pickSlot(other)}>
                  <span>{timeText(other)}</span><small>{sentence(dateWord(other.slot_date, today))}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {slot && (
        <div className="dp-sum" ref={summaryRef}>
          <p className="dp-sum-when"><strong>{sentence(dateWord(slot.slot_date, today))}, {timeText(slot)}</strong><span>{whereLine(doc, visit.type, slot)}</span></p>
          <p className="dp-sum-price">
            <strong><span>Total</span> {rupees(slot.fee + platformFee)}</strong>
            {platformFee > 0 && <span>{rupees(slot.fee)} fee and {rupees(platformFee)} platform fee</span>}
          </p>
          <button type="button" className="vz-btn vz-btn--primary dp-cta" disabled={checking} aria-live="polite" onClick={() => void choice.book()}>
            {checking && <span className="vz-btn__spinner" aria-hidden="true" />}
            <span>{checking ? 'Checking this time' : bookLabel(visit.type, slot, today)}</span>
            {!checking && <ArrowRight aria-hidden="true" />}
          </button>
          {!signedIn && <p className="dp-sum-note">You sign in on the next step, then pay online</p>}
          {cancelHours > 0 && <p className="dp-sum-note dp-sum-refund">Fee back in your wallet if you cancel at least {cancelHours} {cancelHours === 1 ? 'hour' : 'hours'} before</p>}
        </div>
      )}
    </>
  );
}

/** The chosen time, kept in reach once the main button has scrolled away: the header on a laptop, the bottom edge on a phone. */
export function QuickBook({ choice, className }: { choice: VisitChoice; className: string }) {
  const { doc, visit, slot, checking } = choice;
  if (!visit || !slot) return null;
  return (
    <div className={className} role="region" aria-label="Your chosen time">
      <p><strong>{sentence(dateWord(slot.slot_date, istToday()))}, {timeText(slot)}</strong><span>{visitLabels[visit.type]}, {rupees(slot.fee + (Number(doc.platform_fee) || 0))} in total</span></p>
      <button type="button" className="vz-btn vz-btn--primary" disabled={checking} onClick={() => void choice.book()}>
        {checking ? 'Checking' : visit.type === 'HOME_VISIT' ? 'Request visit' : 'Book visit'}
      </button>
    </div>
  );
}
