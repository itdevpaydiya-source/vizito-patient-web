import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,CalendarDays,Check,Clock,MapPin,Search,ShieldCheck,Stethoscope} from 'lucide-react';
import type {AvailableSlot,Branch,BranchDepartment,BranchDoctor,NextAvailableSlot} from '../../../services/bookingHelper';
import {formatSlotTime} from '../../../services/bookingHelper';
import type {HospitalFacts,ProviderItem} from '../../../services/types';
import MediaImage from '../../components/MediaImage';
import CancellationRefundPolicy from '../../components/CancellationRefundPolicy';
import {HospitalImage,Rating,verifiedNabh,address,money} from './hospitalJourneyData';
import './HospitalBooking.css';

export type HospitalDoctorPreview={slot:NextAvailableSlot|null;minutes:number|null;rating:ProviderItem['rating']};
function OpdHours({facts}:{facts:HospitalFacts|null}){
 if(!facts?.opd_hours.length)return null;
 const groups:{first:string;last:string;hours:string}[]=[];
 for(const h of facts.opd_hours){const label=h.day.slice(0,1).toUpperCase()+h.day.slice(1,3).toLowerCase(),hours=h.is_closed?'Closed':h.open&&h.close?`${formatSlotTime(h.open)} – ${formatSlotTime(h.close)}`:'';if(!hours)continue;const previous=groups[groups.length-1];if(previous?.hours===hours)previous.last=label;else groups.push({first:label,last:label,hours});}
 return <div className="hb-hours"><Clock/><div><strong>OPD hours</strong>{groups.map(g=><p key={g.first}>{g.first}{g.first!==g.last?` – ${g.last}`:''} · {g.hours}</p>)}</div></div>;
}
type Props={provider:ProviderItem;facts:HospitalFacts|null;branches:Branch[];branchId:string;departments:BranchDepartment[];departmentId:string;doctors:BranchDoctor[];doctor:BranchDoctor|null;previews:Record<string,HospitalDoctorPreview>;loading:boolean;previewLoading:boolean;error:string;patientName:string;selectedSlot:AvailableSlot|null;selectedDate:string;onBranch:(id:string)=>void;onDepartment:(id:string)=>void;onDoctor:(doctor:BranchDoctor)=>void};
export default function HospitalBookingStepOne({provider:p,facts,branches,branchId,departments,departmentId,doctors,doctor,previews,loading,previewLoading,error,patientName,selectedSlot,selectedDate,onBranch,onDepartment,onDoctor}:Props){
 const [query,setQuery]=useState('');
 const branch=branches.find(b=>String(b.facility_id)===branchId),department=departments.find(d=>String(d.facility_department_id)===departmentId),preview=doctor?previews[doctor.doctor_partner_id]:null;
 const fee=selectedSlot?.fee??preview?.slot?.fee??doctor?.in_person_fee;
 const rows=departments.filter(d=>d.name.toLowerCase().includes(query.trim().toLowerCase()));
 return <div className="hb-step-one"><div className="hb-main">
  <section className="hb-hospital"><HospitalImage provider={p}/><div><h2>{p.name}</h2>{verifiedNabh(facts)&&<span className="hb-verified"><ShieldCheck/>NABH accredited</span>}{address(branch)&&<p><MapPin/>{address(branch)}</p>}<OpdHours facts={facts}/><Link to={{search:`?provider=${encodeURIComponent(p.id)}`}}>View hospital details <ArrowRight/></Link></div></section>
  {branches.length>1&&<section className="hb-panel"><h2>Choose a branch</h2><div className="hb-branches" role="radiogroup" aria-label="Booking branch">{branches.map(b=><button key={b.facility_id} role="radio" aria-checked={branchId===String(b.facility_id)} onClick={()=>onBranch(String(b.facility_id))}><strong>{b.name}</strong><span>{address(b)}</span></button>)}</div></section>}
  <section className="hb-panel"><header><h2>Choose a department</h2><label className="hb-search"><Search/><input aria-label="Search departments" placeholder="Search departments" value={query} onChange={e=>setQuery(e.target.value)}/></label></header>
   {loading&&!departments.length?<p role="status">Loading departments…</p>:!departments.length&&!error?<div className="hb-empty"><Stethoscope/><h3>No departments listed at this branch</h3><p>Choose another branch or check again later.</p></div>:<><div className="hb-departments" role="radiogroup" aria-label="Department">{rows.map(d=><button key={d.facility_department_id} role="radio" aria-checked={departmentId===String(d.facility_department_id)} onClick={()=>onDepartment(String(d.facility_department_id))}><Stethoscope/><span><strong>{d.name}</strong><small>{d.doctor_count} {d.doctor_count===1?'doctor':'doctors'}</small></span>{departmentId===String(d.facility_department_id)?<Check/>:<ArrowRight/>}</button>)}</div>{!rows.length&&<p>No departments match your search.</p>}</>}
  </section>
  <section className="hb-panel"><h2>Choose a doctor</h2>{loading?<p role="status">Loading doctors…</p>:!departmentId?<p>Select a department to see its doctors.</p>:!doctors.length&&!error?<div className="hb-empty"><Stethoscope/><h3>No doctors in this department yet</h3><p>Choose another department or check again later.</p></div>:<div className="hb-doctors" role="radiogroup" aria-label="Doctor">{doctors.map(d=>{const item=previews[d.doctor_partner_id],selected=doctor?.doctor_partner_id===d.doctor_partner_id,noSlots=!previewLoading&&!!item&&!item.slot;return <button className="hb-doctor" key={d.doctor_partner_id} role="radio" aria-checked={selected} disabled={noSlots} aria-disabled={noSlots} onClick={()=>{if(!noSlots)onDoctor(d);}}><span className="hb-radio">{selected&&<span/>}</span><div className="hb-doctor-identity"><MediaImage name={d.name} kind="doctor"/><div><strong>{d.name}</strong>{d.qualification&&<p>{d.qualification}</p>}{d.experience_years!=null&&d.experience_years>0&&<p>{d.experience_years} years experience</p>}<p>{d.department||d.specialization}</p></div></div><div className="hb-trust"><Rating rating={item?.rating}/>{d.registration_verified===true&&<span className="hb-verified"><ShieldCheck/>Registration verified</span>}</div><div className="hb-next"><small>Next available</small>{item?.slot?<strong>{new Date(item.slot.date+'T12:00:00Z').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'})}, {formatSlotTime(item.slot.start_time)}</strong>:<span>{previewLoading?'Checking availability…':item?'No slots in the next 60 days':'Availability unavailable'}</span>}</div><div className="hb-fee"><small>Consultation fee</small><strong>{(item?.slot?.fee??d.in_person_fee)!=null?money((item?.slot?.fee??d.in_person_fee)!):'Not listed'}</strong>{item?.minutes!=null&&item.minutes>0&&<small>({item.minutes} minutes)</small>}</div>{!noSlots&&<ArrowRight/>}</button>;})}</div>}{previewLoading&&doctors.length>0&&<p className="hb-preview-status" role="status">Checking doctors' next available appointments…</p>}</section>
 </div></div>;
}
