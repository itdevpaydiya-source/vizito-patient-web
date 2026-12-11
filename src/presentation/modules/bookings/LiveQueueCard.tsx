import {useEffect,useRef} from 'react';
import {AlertTriangle,BellRing,Clock,DoorOpen,RefreshCw,Stethoscope,WifiOff} from 'lucide-react';
import {useLiveQueue} from './useLiveQueue';
import {doctorStatus,isLiveCandidate,ordinal,reachBy,timeText} from './liveQueue';
import type {DoctorBooking} from './doctorAppointmentsData';
import './LiveQueueCard.css';

/** OPD QMS Phase 4 — patient's live queue status for today's in-clinic appointment (P1 before arrival, P2 checked in). */
export default function LiveQueueCard({booking:b,compact=false,onTerminal,onStale}:{booking:DoctorBooking;compact?:boolean;onTerminal?:()=>void;onStale?:()=>void}){
 const ref=useRef<HTMLElement|null>(null),enabled=isLiveCandidate(b);
 const {live,state,updatedAt,busy,refresh}=useLiveQueue(b.appointmentId,enabled,ref,onTerminal,{doctorId:b.providerId,facilityId:b.facilityId,date:b.appointmentDate});
 // Bug #5: the list row was loaded earlier; when the live status moves on (checked in, called…), let the list refetch.
 const liveStatus=live?String(live.status).toUpperCase():null,staleFor=useRef<string|null>(null);
 useEffect(()=>{if(!liveStatus||!onStale||liveStatus===String(b.appointmentStatus||'').toUpperCase()||staleFor.current===liveStatus)return;staleFor.current=liveStatus;onStale();},[liveStatus,b.appointmentStatus,onStale]);
 if(!enabled||state==='gone')return null;
 const stop=(e:React.MouseEvent)=>e.stopPropagation();
 const footer=<div className="lq-foot">
  {state==='error'?<span className="lq-reconnect" role="status"><WifiOff aria-hidden="true"/>Reconnecting…{updatedAt?` Showing ${updatedAt.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})} status.`:''}</span>
   :<span className="lq-updated">{updatedAt?`Last updated ${updatedAt.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})}`:'Checking live status…'}</span>}
  <button type="button" className="lq-refresh" onClick={e=>{stop(e);void refresh();}} disabled={busy} aria-label="Refresh live queue status"><RefreshCw aria-hidden="true" className={busy?'lq-spin':''}/>Refresh</button>
 </div>;
 if(!live)return <section ref={ref} className={`lq lq-loading ${compact?'lq-compact':''}`} aria-label="Live queue status" aria-busy={state==='loading'} onClick={stop}>
  {state==='error'?<p className="lq-line">Live queue status is unavailable right now.</p>:<p className="lq-line">Checking the clinic queue…</p>}{footer}</section>;
 const status=String(live.status).toUpperCase(),qs=String(live.queue_state||status).toUpperCase(),dr=doctorStatus(live),rawRoom=String(live.doctor?.room||'').trim(),room=rawRoom?(/^room/i.test(rawRoom)?rawRoom:`Room ${rawRoom}`):null;
 const chip=<span className={`lq-chip lq-chip-${dr.tone}`}><Stethoscope aria-hidden="true"/>{live.doctor?.name?`${live.doctor.name}: `:'Doctor: '}{dr.text}</span>;
 let body:React.ReactNode,tone='wait';
 if(status==='SCHEDULED'||status==='CONFIRMED'){
  tone='before';const by=reachBy(b,live.doctor?.delay_minutes);
  body=<>{chip}{by&&<p className="lq-reach"><Clock aria-hidden="true"/><span>Reach the clinic by <strong>{by}</strong></span></p>}{(live.doctor?.delay_minutes||0)>0&&<p className="lq-line">Your reach-by time includes the doctor's delay.</p>}<p className="lq-line">Your token is given when you check in at reception.</p></>;
 }else if(status==='IN_PROGRESS'){
  tone='in';body=<><p className="lq-banner lq-banner-in" role="status"><Stethoscope aria-hidden="true"/>You are with the doctor now{room?` in ${room}`:''}.</p>{live.token&&<p className="lq-line">Token {live.token}</p>}</>;
 }else if(qs==='CALLED'){
  tone='called';body=<><p className="lq-banner lq-banner-called" role="alert"><BellRing aria-hidden="true"/>It's your turn — go to {room||'the doctor’s room'}</p>{live.token&&<p className="lq-line">Token <strong>{live.token}</strong>{live.called_at?` · called at ${timeText(live.called_at)}`:''}</p>}</>;
 }else if(qs==='MISSED'){
  tone='missed';const left=Math.max(0,(live.max_recalls??0)-(live.recall_count??0));
  body=<><p className="lq-banner lq-banner-missed" role="alert"><AlertTriangle aria-hidden="true"/>You were called but not found — go to reception to rejoin.</p><p className="lq-line">{left>0?`${left} ${left===1?'rejoin':'rejoins'} left today.`:'No rejoins left — please speak to reception.'}</p>{live.token&&<p className="lq-line">Token {live.token}</p>}</>;
 }else{
  const paused=dr.tone==='pause',ahead=live.ahead,pos=live.position,range=live.eta_range;
  const pct=pos!=null&&pos>0?Math.max(6,Math.round(100/pos)):null;
  body=<>
   <div className="lq-token-row"><div className="lq-token"><small>Your token</small><strong>{live.token||'—'}</strong></div>
    <div className="lq-now"><small>Now serving</small><strong>{live.now_serving_token||'None yet'}</strong></div></div>
   <div aria-live="polite" aria-atomic="true" className="lq-pos">
    {qs==='ON_HOLD'?<p className="lq-ahead">Your turn is on hold. Reception will put you back in line.</p>
     :ahead!=null&&<p className="lq-ahead"><span className="sr-only">{pos!=null?`You are ${ordinal(pos)} in line. `:''}</span><strong>{ahead===0?'You are next':`${ahead} ahead of you`}</strong></p>}
    {paused?<p className="lq-line lq-pause">{dr.text.startsWith('On break until')?`Doctor on break till ${timeText(live.doctor?.break_until)}`:dr.text}. Waiting time will update when the doctor is back.</p>
     :range&&qs!=='ON_HOLD'&&<p className="lq-line">Estimated wait <strong>~{range.min}–{range.max} min</strong></p>}
   </div>
   {pct!=null&&qs!=='ON_HOLD'&&<div className="lq-bar" aria-hidden="true"><i style={{width:`${pct}%`}}/></div>}
   {ahead===2&&<p className="lq-line lq-near">Please stay near {room||'the doctor’s room'}.</p>}
   {chip}{room&&<p className="lq-room"><DoorOpen aria-hidden="true"/>{room}</p>}
  </>;
 }
 return <section ref={ref} className={`lq lq-${tone} ${compact?'lq-compact':''}`} aria-label="Live queue status" onClick={stop}>
  <header className="lq-head"><span className="lq-dot" aria-hidden="true"/><h3>Live queue</h3></header>{body}{footer}</section>;
}
