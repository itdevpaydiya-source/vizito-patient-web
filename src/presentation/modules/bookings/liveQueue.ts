import {clock,timeLabel,timeOf} from './bookingsPresentation';
import type {DoctorBooking} from './doctorAppointmentsData';
import type {PatientLiveQueue} from '../../../services/opdLiveHelper';

// Pure helpers for the patient live queue card (OPD QMS Phase 4).
export const ACTIVE_STATUSES=['SCHEDULED','CONFIRMED','CHECKED_IN','IN_PROGRESS'];
export const TERMINAL_STATUSES=['COMPLETED','CANCELLED','NO_SHOW'];
export const istToday=(now=new Date())=>now.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const mins=(t:string|null)=>{const m=/^(\d{1,2}):(\d{2})/.exec(t||'');return m?Number(m[1])*60+Number(m[2]):null;};
const hhmm=(n:number)=>`${String(Math.floor(n/60)%24).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;

/** Only today's in-clinic (not video, not home visit) appointments that are still active get the live card. */
export function isLiveCandidate(b:DoctorBooking,now=new Date()){
 if(!b.appointmentId||b.kind==='HOME_VISIT'||b.kind==='VIDEO_CONSULT'||b.visit?.video)return false;
 return (b.appointmentDate||'').slice(0,10)===istToday(now)&&ACTIVE_STATUSES.includes(String(b.appointmentStatus||'').toUpperCase());
}

/** D4: reach by = slot − 15 min, shifted later by the doctor's running delay. */
export function reachBy(b:DoctorBooking,delayMinutes?:number|null){const s=mins(timeOf(b));return s==null?null:timeLabel(hhmm(Math.max(0,s-15+Math.max(0,delayMinutes||0))));}

export const timeText=(v?:string|null)=>timeLabel(clock(v||null))||null;

export function doctorStatus(live:PatientLiveQueue):{text:string;tone:'idle'|'ok'|'pause'|'late'}{
 const d=live.doctor;if(!d)return{text:'Doctor status unavailable',tone:'idle'};
 const s=String(d.session_state).toUpperCase(),until=timeText(d.break_until);
 if(s==='BREAK'||s==='PAUSED')return{text:until?`On break until ${until}`:s==='PAUSED'?'Consultations paused':'On a break',tone:'pause'};
 if(s==='CLOSED')return{text:'Consultations closed for today',tone:'idle'};
 if(s==='NOT_STARTED')return{text:'Not started yet',tone:'idle'};
 if((d.delay_minutes||0)>0)return{text:`Running ~${d.delay_minutes} min late`,tone:'late'};
 return{text:'Seeing patients',tone:'ok'};
}

export const ordinal=(n:number)=>{const v=n%100;return n+(['th','st','nd','rd'][(v-20)%10]||['th','st','nd','rd'][v]||'th');};

/** Minutes between check-in and consultation start for completed visits (P3); null when not recorded. */
export function waitedMinutes(b:DoctorBooking){if(!b.checkedInAt||!b.consultationStartedAt)return null;const d=(new Date(b.consultationStartedAt).getTime()-new Date(b.checkedInAt).getTime())/60000;return Number.isFinite(d)&&d>=0?Math.round(d):null;}
