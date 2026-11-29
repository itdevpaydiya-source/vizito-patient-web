import type {HcOrder,HcVisit} from '../../../services/homecareHelper';
import {careReceiptHtml} from './careReceipt';

export type CareGroup='ongoing'|'upcoming'|'completed'|'cancelled';

export const careGroups:CareGroup[]=['ongoing','upcoming','completed','cancelled'];

export const careGroupLabels={ongoing:'Ongoing',upcoming:'Upcoming',completed:'Completed',cancelled:'Cancelled'};

export function nextCareVisit(o:HcOrder):HcVisit|undefined{return o.visits.find(v=>['ON_THE_WAY','ARRIVED','IN_PROGRESS'].includes(v.status))||o.visits.find(v=>v.id===o.next_visit?.id)||o.visits.find(v=>!['COMPLETED','CANCELLED','FAILED','NO_SHOW','PROVIDER_MISSED'].includes(v.status))||o.visits.at(-1);}

export function careGroup(o:HcOrder):CareGroup {if(o.status==='CANCELLED')return 'cancelled';if(o.status==='COMPLETED')return 'completed';return o.status==='IN_PROGRESS'||o.visits.some(v=>['ON_THE_WAY','ARRIVED','IN_PROGRESS'].includes(v.status))?'ongoing':'upcoming';}

export function carePlan(o:HcOrder){if(o.kind==='SHIFT')return `${o.shift_hours}-hour care`;if(o.sessions>1)return `Course visit ${nextCareVisit(o)?.seq||1} of ${o.sessions}`;return 'Single visit';}

export function carePayment(o:HcOrder){return o.payment_status==='REFUNDED'?'Refunded':o.payment_status==='PAID'?'Paid':o.payment_mode==='CASH'?'Cash at visit':'Payment pending';}

export function careStamp(value:string){return new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true});}

export function printCareDocument(o:HcOrder){
 const popup=window.open('','_blank');if(!popup)throw new Error('Allow pop-ups to open this document.');
 popup.document.write(careReceiptHtml(o));popup.document.close();
}


/** The current visit drives both the list card and the detail header. Terminal order states win. */
export function careStatus(o:HcOrder):string {if(['CANCELLED','COMPLETED'].includes(o.status))return o.status;return nextCareVisit(o)?.status||o.status;}

/** Lab / medicine requests from the care team that still wait for the patient. */
export const openCareRequests=(o:HcOrder)=>(o.care?.lab_requests||[]).filter(r=>r.status==='OPEN').length+(o.care?.medicine_requests||[]).filter(r=>r.status==='OPEN').length;
