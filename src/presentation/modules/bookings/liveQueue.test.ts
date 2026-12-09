import {describe,expect,it} from 'vitest';
import {doctorStatus,isLiveCandidate,ordinal,reachBy,waitedMinutes} from './liveQueue';
import type {DoctorBooking} from './doctorAppointmentsData';
import type {PatientLiveQueue} from '../../../services/opdLiveHelper';

const now=new Date('2026-12-07T05:00:00Z'); // 10:30 IST
const bk=(o:Partial<DoctorBooking>={})=>({id:'b1',appointmentId:'a1',kind:'DOCTOR_VISIT',appointmentDate:'2026-12-07',appointmentStatus:'CONFIRMED',timeSlot:'11:00',visit:{video:null},...o}) as unknown as DoctorBooking;
const lv=(d:Partial<NonNullable<PatientLiveQueue['doctor']>>)=>({appointment_id:'a1',in_clinic_queue:true,status:'CHECKED_IN',doctor:{session_state:'ACTIVE',...d}}) as PatientLiveQueue;

describe('live queue helpers',()=>{
 it('only today, in-clinic, active appointments get the live card',()=>{
  expect(isLiveCandidate(bk(),now)).toBe(true);
  expect(isLiveCandidate(bk({appointmentDate:'2026-12-08'}),now)).toBe(false);
  expect(isLiveCandidate(bk({kind:'VIDEO_CONSULT'}),now)).toBe(false);
  expect(isLiveCandidate(bk({kind:'HOME_VISIT'}),now)).toBe(false);
  expect(isLiveCandidate(bk({appointmentStatus:'COMPLETED'}),now)).toBe(false);
  expect(isLiveCandidate(bk({appointmentId:null}),now)).toBe(false);
 });
 it('reach by is slot minus 15 min, shifted later by the delay (D4)',()=>{
  expect(reachBy(bk())).toBe('10:45 AM');
  expect(reachBy(bk(),30)).toBe('11:15 AM');
  expect(reachBy(bk({timeSlot:null}))).toBeNull();
 });
 it('doctor status chip text',()=>{
  expect(doctorStatus(lv({session_state:'NOT_STARTED'})).text).toBe('Not started yet');
  expect(doctorStatus(lv({})).text).toBe('Seeing patients');
  expect(doctorStatus(lv({delay_minutes:20})).text).toBe('Running ~20 min late');
  expect(doctorStatus(lv({session_state:'BREAK',break_until:'13:30'})).text).toBe('On break until 1:30 PM');
  expect(doctorStatus(lv({session_state:'PAUSED'})).tone).toBe('pause');
 });
 it('ordinal + waited minutes',()=>{
  expect([1,2,3,4,11,12,13,21,22].map(ordinal)).toEqual(['1st','2nd','3rd','4th','11th','12th','13th','21st','22nd']);
  expect(waitedMinutes(bk({checkedInAt:'2026-12-07T05:00:00Z',consultationStartedAt:'2026-12-07T05:27:00Z'}))).toBe(27);
  expect(waitedMinutes(bk())).toBeNull();
 });
});
