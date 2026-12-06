import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {AlertTriangle,CalendarClock,Check,Home,Phone,X,XCircle} from 'lucide-react';
import {myLabOrdersApi,type MyLabOrder} from '../../../services/labHelper';
import {homeVisitView} from './labHomeVisitDetails';
import './LabHomeVisit.css';

/** The visit code, large, for the patient to read out at the door. */
export function HomeVisitCode({code}:{code?:string|null}){
 if(!code)return null;
 return <div className="lab-home-code" role="group" aria-label="Visit code"><span className="lab-home-code-digits" aria-hidden>{code}</span><span className="sr-only">{code.split('').join(' ')}</span><div><strong>Your visit code</strong><p>Share only with your collector, at your door. Never share it on a call.</p></div></div>;
}

// Home sample collection: where the visit is, who is coming, the code that proves it is really them,
// and what to do if the visit could not happen. Reschedule and cancel reuse the booking's own flows.
export default function LabHomeVisit({o,onReschedule,onCancel,hero=false}:{o:MyLabOrder;onReschedule?:()=>void;onCancel?:()=>void;hero?:boolean}){
 const [collections,setCollections]=useState<number|null|undefined>(o.collector_collections);
 const v=homeVisitView({...o,collector_collections:collections??null});
 const needsCount=!!v.collector&&o.collector_collections===undefined;
 // GET /lab-orders/:id does not carry the collector's count; /mine does, so read it from there.
 useEffect(()=>{setCollections(o.collector_collections);if(!needsCount)return;let live=true;myLabOrdersApi().then(rows=>{if(live)setCollections(rows.find(r=>r.id===o.id)?.collector_collections??null);}).catch(()=>undefined);return()=>{live=false;};},[o.id,o.collector_collections,o.collector_name,needsCount]);
 const manage=(action:string)=>`/lab-bookings?open=${encodeURIComponent(o.id)}&action=${action}`;
 const action=(label:string,kind:'reschedule'|'cancel',handler?:()=>void)=>{
  const cls=`booking-button ${kind==='reschedule'?'primary':'danger'}`,icon=kind==='reschedule'?<CalendarClock/>:<XCircle/>;
  return handler?<button type="button" className={cls} onClick={handler}>{icon}{label}</button>:<Link className={cls} to={manage(kind)}>{icon}{label}</Link>;
 };
 return <section className={`lab-home-visit lab-home-${v.kind}${hero?' is-hero':''}`} aria-labelledby={`home-visit-${o.id}`}>
  <h2 id={`home-visit-${o.id}`}><Home aria-hidden/>Home sample collection</h2>
  <div className="lab-home-status" role="status" aria-live="polite"><strong>{v.headline}</strong>{v.detail&&<p>{v.detail}</p>}</div>
  {v.steps.length>0&&<>
   <ol className="lab-home-steps" aria-label="Home collection progress">{v.steps.map((s,i)=><li key={s.label} className={`is-${s.state}`} aria-current={s.state==='current'||s.state==='failed'?'step':undefined}>
    <span className="lab-home-dot" aria-hidden>{s.state==='done'||(s.state==='current'&&i===v.steps.length-1)?<Check/>:s.state==='failed'?<X/>:null}</span>
    <span className="lab-home-label">{s.label}<span className="sr-only">{s.state==='done'?' (done)':s.state==='current'?' (current)':s.state==='failed'?' (problem)':''}</span></span></li>)}</ol>
   <p className="lab-home-stepcount" aria-hidden>{(()=>{const i=v.steps.findIndex(s=>s.state==='current'||s.state==='failed');return i<0?null:`Step ${i+1} of ${v.steps.length}: ${v.steps[i]!.label}`;})()}</p>
  </>}
  {v.kind==='failed'&&<>
   {v.reason&&<p className="lab-home-reason"><AlertTriangle aria-hidden/><span><b>Reason from the lab</b>{v.reason}</span></p>}
   <div className="lab-home-actions">
    {o.can_reschedule===true?action('Pick a new time','reschedule',onReschedule):o.reschedule_unavailable_reason&&<p className="lab-home-note">{o.reschedule_unavailable_reason}</p>}
    {o.can_cancel===true?action(v.refundLabel,'cancel',onCancel):o.cancel_unavailable_reason&&<p className="lab-home-note">{o.cancel_unavailable_reason}</p>}
   </div>
  </>}
  {v.collector&&<div className="lab-home-collector">
   <span className="lab-home-avatar" aria-hidden>{v.collector.initials}</span>
   <div><strong>{v.collector.name}</strong><span>{v.collector.collections?`${v.collector.collections} collection${v.collector.collections===1?'':'s'} done`:'Your collector'}</span></div>
   {v.collector.phone&&<a className="booking-button" href={`tel:${v.collector.phone}`} aria-label={`Call ${v.collector.name}`}><Phone aria-hidden/>Call</a>}
  </div>}
  <HomeVisitCode code={v.code}/>
 </section>;
}
