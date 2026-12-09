import {useCallback,useEffect,useRef,useState} from 'react';
import {getPatientLiveQueueApi,type PatientLiveQueue} from '../../../services/opdLiveHelper';
import {TERMINAL_STATUSES} from './liveQueue';
import {subscribeLiveQueue,type LiveScope} from './opdSocket';

const POLL_MS=20_000,POLL_SOCKET_MS=60_000;
/** Live queue status: refetched on /opd socket hints (Phase 5), polled every 60 s while the socket is up / 20 s when down, on tab focus and when scrolled back on screen. */
export function useLiveQueue(appointmentId:string|null|undefined,enabled:boolean,target:React.RefObject<HTMLElement|null>,onTerminal?:()=>void,scope?:LiveScope){
 const [live,setLive]=useState<PatientLiveQueue|null>(null),[state,setState]=useState<'loading'|'ready'|'error'|'gone'>('loading'),[updatedAt,setUpdatedAt]=useState<Date|null>(null),[busy,setBusy]=useState(false),[socketUp,setSocketUp]=useState(false);
 const seq=useRef(0),onScreen=useRef(true),stopped=useRef(false),terminalCb=useRef(onTerminal),scopeRef=useRef<LiveScope>(scope||{});
 useEffect(()=>{terminalCb.current=onTerminal;scopeRef.current=scope||{};});
 const load=useCallback(async()=>{
  if(!appointmentId||!enabled||stopped.current)return;const n=++seq.current;setBusy(true);
  try{const r=await getPatientLiveQueueApi(appointmentId);if(n!==seq.current)return;
   setLive(r);setUpdatedAt(new Date());setState(r.in_clinic_queue===false?'gone':'ready');
   if(r.in_clinic_queue===false||TERMINAL_STATUSES.includes(String(r.status).toUpperCase())){stopped.current=true;if(r.in_clinic_queue!==false)terminalCb.current?.();}
  }catch(e){if(n!==seq.current)return;const code=(e as {response?:{status?:number}})?.response?.status;if(code===404){stopped.current=true;setState('gone');}else setState('error');}
  finally{if(n===seq.current)setBusy(false);}
 },[appointmentId,enabled]);
 useEffect(()=>{const s=seq;stopped.current=false;void Promise.resolve().then(load);return()=>{s.current++;};},[load]);
 useEffect(()=>{if(!enabled||!appointmentId)return;return subscribeLiveQueue({scope:()=>scopeRef.current,refetch:()=>void load(),onStatus:setSocketUp});},[enabled,appointmentId,load]);
 useEffect(()=>{
  if(!enabled)return;const el=target.current;let io:IntersectionObserver|null=null;
  if(el&&typeof IntersectionObserver!=='undefined'){io=new IntersectionObserver(([e])=>{const was=onScreen.current;onScreen.current=e.isIntersecting;if(!was&&e.isIntersecting)void load();});io.observe(el);}
  const t=window.setInterval(()=>{if(document.visibilityState==='visible'&&onScreen.current)void load();},socketUp?POLL_SOCKET_MS:POLL_MS);
  const wake=()=>{if(document.visibilityState==='visible')void load();};
  window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
  return()=>{window.clearInterval(t);io?.disconnect();window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);};
 },[enabled,load,target,socketUp]);
 return {live,state,updatedAt,busy,refresh:load};
}
