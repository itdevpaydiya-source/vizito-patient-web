import type {MyLabOrder} from '../../../services/labHelper';

// Home sample collection as the patient sees it, from the order's real home_status only.
// No times or counts are made up: anything the API does not send is simply not shown.
export type HomeVisitOrder=Pick<MyLabOrder,'status'|'home_status'|'home_visit_code'|'collector_name'|'collector_phone'|'collector_collections'|'home_note'|'report_status'|'recollection_needed'|'payment_status'|'payment_mode'|'cancellation_reason'|'can_cancel'|'can_reschedule'|'cancel_unavailable_reason'|'reschedule_unavailable_reason'>;
export type HomeStepState='done'|'current'|'failed'|'upcoming';
export interface HomeVisitView{
 kind:'active'|'failed'|'cancelled';
 headline:string;detail:string;
 steps:{label:string;state:HomeStepState}[];
 code:string|null;
 collector:{name:string;phone:string|null;initials:string;collections:number|null}|null;
 reason:string|null;
 refundLabel:string;
}

export const HOME_STEPS=['Booked','Collector assigned','On the way','Sample collected','At the lab','Report ready'] as const;
/** Every home_status the backend can send, in patient words (HANDED_OVER and DELIVERED both mean the tubes reached the lab). */
export const HOME_STATUS_LABEL:Record<string,string>={
 REQUESTED:'Waiting for a collector',ASSIGNED:'Collector assigned',ON_THE_WAY:'Collector on the way',ARRIVED:'Collector at your door',
 COLLECTED:'Sample collected',HANDED_OVER:'Tubes handed to the lab',DELIVERED:'Sample received at the lab',FAILED:'Collection could not be done',
};
const STEP_OF:Record<string,number>={REQUESTED:0,ASSIGNED:1,ON_THE_WAY:2,ARRIVED:2,COLLECTED:3,HANDED_OVER:4,DELIVERED:4};
const CODE_UNTIL_COLLECTED=['REQUESTED','ASSIGNED','ON_THE_WAY','ARRIVED','FAILED'];

export const initialsOf=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]!.toUpperCase()).join('');
export const reportReady=(o:Pick<MyLabOrder,'status'|'report_status'>)=>o.status==='REPORTED'||o.report_status==='RELEASED';

export function homeVisitView(o:HomeVisitOrder):HomeVisitView{
 const status=o.home_status||'REQUESTED',name=o.collector_name?.trim()||'';
 const paidOnline=o.payment_status==='PAID'&&['UPI','ONLINE'].includes(o.payment_mode||'');
 const base={code:null,collector:null,reason:null,refundLabel:paidOnline?'Cancel for a full refund':'Cancel booking'};
 if(o.status==='CANCELLED')return {...base,kind:'cancelled',headline:'Home collection cancelled',detail:o.cancellation_reason?`Reason: ${o.cancellation_reason}`:'No collector will come for this booking.',steps:[]};
 const collector=name?{name,phone:o.collector_phone||null,initials:initialsOf(name),collections:typeof o.collector_collections==='number'&&o.collector_collections>0?o.collector_collections:null}:null;
 const code=o.home_visit_code&&CODE_UNTIL_COLLECTED.includes(status)?o.home_visit_code:null;
 if(status==='FAILED'){
  const at=name?2:1;
  return {...base,kind:'failed',headline:'Collection could not be done',detail:'The lab has been told and may call you to arrange another visit. You can also pick a new time or cancel.',
   steps:HOME_STEPS.map((label,i)=>({label:i===at?'Visit not completed':label,state:i<at?'done':i===at?'failed':'upcoming'})),code,collector:null,reason:o.home_note?.trim()||null};
 }
 const ready=reportReady(o),current=ready?5:STEP_OF[status]??0;
 const who=name||'Your collector';
 const copy:Record<string,[string,string]>={
  REQUESTED:o.recollection_needed?['A new sample is needed','The lab needs a fresh sample. A collector will be assigned again and you will be notified with their name and number.']:['Waiting for a collector','The lab will assign a collector. You will be notified with their name and number.'],
  ASSIGNED:[name?`${name} will collect your sample`:'Collector assigned','They will come to your address at the booked time.'],
  ON_THE_WAY:[`${who} is on the way`,'Keep your visit code ready to show at the door.'],
  ARRIVED:[`${who} is at your door`,'Your visit code has been checked.'],
  COLLECTED:['Sample collected','Your sample is on its way to the lab.'],
  HANDED_OVER:['Tubes handed to the lab','The lab will check them in and start testing.'],
  DELIVERED:['Sample received at the lab','Testing has started. You will be notified when the report is ready.'],
 };
 const [headline,detail]=ready?['Report ready','Open it from Reports on this page.']:copy[status]||[HOME_STATUS_LABEL[status]||'Home collection booked',''];
 const live=['ASSIGNED','ON_THE_WAY','ARRIVED'].includes(status)&&!ready;
 return {...base,kind:'active',headline,detail,code:ready?null:code,collector:live?collector:null,
  steps:HOME_STEPS.map((label,i)=>({label:i===2&&status==='ARRIVED'&&!ready?'At your door':label,state:i<current?'done':i===current?'current':'upcoming'}))};
}
