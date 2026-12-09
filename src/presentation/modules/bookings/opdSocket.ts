import {io,type Socket} from 'socket.io-client';

/** OPD QMS Phase 5 — one shared /opd socket for all patient live queue cards. `queue.changed` is a hint only: cards refetch over HTTP. */
export type QueueChanged={scope:string;doctor_id:string|number;facility_id:string|number|null;date:string;version:number;at:string};
export type LiveScope={doctorId?:string|number|null;facilityId?:string|number|null;date?:string|null};
type Card={scope:()=>LiveScope;refetch:()=>void;onStatus:(connected:boolean)=>void};

const API_URL=((import.meta.env.VITE_API_URL as string)||'http://localhost:3000').replace(/\/$/,'');
function sessionToken():string|null{try{const u=JSON.parse(localStorage.getItem('vizito_user')||'{}');return u?.token||localStorage.getItem('vizito_token');}catch{return localStorage.getItem('vizito_token');}}

const s=(v:unknown)=>v==null||v===''?null:String(v);
/** Does this event's scope belong to this card? Unknown card fields don't block a match (facility 0 = no facility). */
export function scopeMatches(e:Pick<QueueChanged,'doctor_id'|'facility_id'|'date'>,c:LiveScope){
 if(!c.date||String(e.date).slice(0,10)!==String(c.date).slice(0,10))return false;
 const ed=s(e.doctor_id),cd=s(c.doctorId);if(ed&&cd&&ed!==cd)return false;
 const ef=s(e.facility_id)==='0'?null:s(e.facility_id),cf=s(c.facilityId)==='0'?null:s(c.facilityId);
 return !(ef&&cf&&ef!==cf);
}
/** Version dedupe per scope: true only for a version newer than any already seen. */
export function createVersionGate(){const seen=new Map<string,number>();return(e:Pick<QueueChanged,'scope'|'version'>)=>{const v=Number(e.version);if(!Number.isFinite(v))return true;const k=String(e.scope),p=seen.get(k);if(p!=null&&v<=p)return false;seen.set(k,v);return true;};}
/** Cards to refetch for an event. The event was addressed to this patient's room, so if no card matches by scope (e.g. visit moved doctor) refetch all. */
export function cardsFor<T extends {scope:()=>LiveScope}>(e:QueueChanged,cards:T[]){const m=cards.filter(c=>scopeMatches(e,c.scope()));return m.length?m:cards;}

let socket:Socket|null=null,connected=false,gate=createVersionGate();
const cards=new Set<Card>();
function open(){
 const token=sessionToken();if(!token)return;
 gate=createVersionGate();
 socket=io(`${API_URL}/opd`,{path:'/socket.io',transports:['websocket'],query:{token},reconnection:true,reconnectionDelay:1000,reconnectionDelayMax:10000});
 socket.io.on('reconnect_attempt',()=>{const t=sessionToken();if(t&&socket)socket.io.opts.query={token:t};});
 const set=(v:boolean)=>{connected=v;cards.forEach(c=>c.onStatus(v));};
 socket.on('connect',()=>{set(true);cards.forEach(c=>c.refetch());}); // refetch on (re)connect: events may have been missed
 socket.on('disconnect',()=>set(false));socket.on('connect_error',()=>set(false));
 socket.on('queue.changed',(e:QueueChanged)=>{if(!e||!gate(e))return;cardsFor(e,[...cards]).forEach(c=>c.refetch());});
}
/** Register a live card; the socket opens with the first card and closes with the last. Returns an unsubscribe. */
export function subscribeLiveQueue(card:Card){
 cards.add(card);if(!socket)open();card.onStatus(connected);
 return()=>{cards.delete(card);if(!cards.size&&socket){socket.removeAllListeners();socket.io.removeAllListeners();socket.disconnect();socket=null;connected=false;}};
}
