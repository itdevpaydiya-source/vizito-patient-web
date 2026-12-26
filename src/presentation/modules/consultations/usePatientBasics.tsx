import {useEffect,useRef,useState} from 'react';
import ThemedSelect from '../../components/forms/ThemedSelect';
import {updateProfileApi} from '../../../services/patientHelper';
import {ageFromDob,type PatientFamilyMember} from '../../../services/familyHelper';
import {familyError,familyJourneyApi} from '../../../services/familyJourneyHelper';
import {validateDob} from '../../../utils/validators/india';
import {missingBasics,type Basics} from './patientBasics';

export type SavedBasics={dateOfBirth:string;gender:string;age:number|null};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());

/**
 * A prescription cannot be issued without the patient's age and sex. The doctor used to find that out at the
 * last step, so a patient who never gave them is asked here, before paying, and it is saved to their profile.
 */
export function usePatientBasics({userId,self,member,onSaved}:{userId?:number;self:Basics;member?:PatientFamilyMember|null;onSaved:(saved:SavedBasics)=>void}){
 const person=member?String(member.memberUserId):'self',known:Basics=member||self,missing=missingBasics(known);
 const [typed,setTyped]=useState<{person:string;dob?:string;gender?:string}>({person}),[tried,setTried]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 // A relative with a Vizito account of their own: only they can change it, so the booking is not held up.
 const [own,setOwn]=useState<Record<string,boolean>>({});
 const box=useRef<HTMLDivElement>(null),associationId=member?.associationId,ask=missing.length>0;
 useEffect(()=>{if(!ask||!userId||!associationId)return;let active=true;
  familyJourneyApi.detail(userId,associationId).then(d=>{if(active)setOwn(o=>({...o,[person]:!d.can_edit_details}));}).catch(()=>{/* saving says why */});
  return()=>{active=false;};},[ask,userId,associationId,person]);
 const mine=typed.person===person?typed:{person},dob=mine.dob??known.dateOfBirth??'',gender=mine.gender??known.gender??'';
 const theirs=!!own[person],show=tried===person;
 const errs={dob:validateDob(dob).ok?'':dob?'Enter a valid date of birth in the past':'Enter the date of birth',gender:gender?'':'Choose a gender'};
 const change=(next:{dob?:string;gender?:string})=>{setError('');setTyped({...mine,...next,person});};
 /** True when the booking can go on: nothing was missing, or it is saved now. */
 const save=async()=>{
  if(!ask||theirs)return true;
  setTried(person);setError('');
  if(errs.dob||errs.gender){setTimeout(()=>box.current?.querySelector<HTMLElement>('[aria-invalid=true],.vz-basics-gender[data-invalid] button')?.focus(),0);return false;}
  setSaving(true);
  try{
   if(member)await familyJourneyApi.update(userId!,member.associationId,{date_of_birth:dob,gender} as Parameters<typeof familyJourneyApi.update>[2]);
   else await updateProfileApi({dateOfBirth:dob,gender});
   onSaved({dateOfBirth:dob,gender,age:ageFromDob(dob)});return true;
  }catch(e){setError(familyError(e));return false;}finally{setSaving(false);}
 };
 const form=!ask?null:theirs?<p className="dj-hint" role="note">{member?.name} has their own Vizito account and has not added {missing.join(' and ')} yet. You can continue, the doctor will ask at the visit</p>
 :<div className="dj-basics" ref={box} role="group" aria-label="Details the doctor needs"><p>The doctor needs this to write the prescription. We save it to {member?`${member.name}’s`:'your'} profile, so you add it only once</p>
  {missing.includes('date of birth')&&<label>Date of birth *<input type="date" max={today()} value={dob} autoComplete={member?'off':'bday'} aria-invalid={show&&!!errs.dob} disabled={saving} onChange={e=>change({dob:e.target.value})}/>{show&&errs.dob&&<small className="dj-field-error" role="alert">{errs.dob}</small>}</label>}
  {missing.includes('gender')&&<div className="vz-basics-gender" data-invalid={show&&errs.gender?'':undefined}><span aria-hidden="true">Gender *</span><ThemedSelect aria-label="Gender" value={gender} disabled={saving} onChange={e=>change({gender:e.target.value})}><option value="">Not added</option>{['Male','Female','Other'].map(g=><option key={g}>{g}</option>)}</ThemedSelect>{show&&errs.gender&&<small className="dj-field-error" role="alert">{errs.gender}</small>}</div>}
  {error&&<p className="dj-error" role="alert">{error}</p>}
 </div>;
 return {form,save,saving,ask:ask&&!theirs};
}
