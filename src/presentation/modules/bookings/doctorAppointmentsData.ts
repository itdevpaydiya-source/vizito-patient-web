import {useCallback,useEffect,useRef,useState} from 'react';
import {getDashboardApi,type DashboardBooking} from '../../../services/dashboardHelper';
import {getPrescriptionsApi,type PatientPrescription} from '../../../services/patientHelper';
import {getMyReviewsApi,type PatientReview} from '../../../services/reviewHelper';
import {dashboardBookings} from './bookingOverviewData';
import {typeOf,withHomeVisits,statusText as bookingStatusText,statusClass as bookingStatusClass,type Booking} from './bookingsPresentation';
import {myHomeVisitsApi} from '../../../services/labHelper';
import {formatDoctorName} from '../../../utils/doctorLabel';
export type DoctorBooking=Booking & DashboardBooking;
export function useDoctorAppointments(type:'Doctor'|'Hospital'='Doctor'){
 const [rows,setRows]=useState<DoctorBooking[]>([]),[prescriptions,setPrescriptions]=useState<PatientPrescription[]>([]),[reviews,setReviews]=useState<Record<string,PatientReview>>({}),[state,setState]=useState<'loading'|'ready'|'error'>('loading');
 const version=useRef(0);
 const reload=useCallback((silent=false)=>{const current=++version.current;if(!silent)setState('loading');Promise.all([getDashboardApi(),getPrescriptionsApi(),getMyReviewsApi(),type==='Doctor'?myHomeVisitsApi().catch(()=>[]):Promise.resolve([])]).then(([dashboard,rx,ratings,homeVisits])=>{if(current!==version.current)return;const bookings=withHomeVisits(dashboardBookings(dashboard).filter(b=>typeOf(b)===type) as DoctorBooking[],homeVisits);if(bookings.some(b=>!b.visit||typeof b.visit.can_cancel!=='boolean'||typeof b.visit.can_reschedule!=='boolean'||!Array.isArray(b.visit.timeline)))throw new Error('Appointment details unavailable');setRows(bookings);setPrescriptions(rx);setReviews(ratings);setState('ready');}).catch(()=>{if(current===version.current)setState('error');});},[type]);
 useEffect(()=>{reload();return()=>{version.current++;};},[reload]);return {rows,prescriptions,reviews,state,reload};
}
export const appointmentTimestamp=(value:string)=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true});
export const clinicName=(b:DoctorBooking)=>b.provider?.place?.name||b.branchName||b.business?.name;
export const doctorName=(b:DoctorBooking)=>formatDoctorName(b.provider?.doctor?.name||b.doctorName)||undefined;
export const visitLabel=(b:DoctorBooking)=>b.visit?.video?'Video consultation':b.kind==='HOME_VISIT'?'Home visit':'In-clinic visit';
export const doctorPaymentLabel=(b:DoctorBooking)=>String(b.paymentStatus).toUpperCase()==='REFUNDED'?'Refunded':b.kind==='HOME_VISIT'?(b.provider?.payment||String(b.paymentStatus).toUpperCase()==='PAID'?'Paid':b.section==='cancelled'?'Not charged':'Pay the doctor'):b.provider?.payment?'Paid':String(b.paymentStatus).toUpperCase()==='WAIVED'?'Fee waived':b.business?.type==='Hospital'?'Pay at hospital':'Pay at clinic';
// N35: a follow-up opens the normal doctor booking on the follow-up date, same visit type and clinic.
export const followupRoute=(b:DoctorBooking,date?:string|null)=>b.business?.type==='Hospital'?`/booking?service=hospital&provider=${encodeURIComponent(b.hospitalPartnerId||b.business.id||'')}&doctor=${encodeURIComponent(b.providerId||'')}${b.department?`&department=${encodeURIComponent(b.department)}`:''}${b.facilityId?`&facility=${b.facilityId}`:''}`:`/find-doctors?${new URLSearchParams({doctor:String(b.providerId||''),book:'1',...(date&&date>=new Date().toISOString().slice(0,10)?{date:String(date).slice(0,10)}:{}),...(b.visit?.video?{mode:'video'}:{}),...(b.facilityId?{clinic:String(b.facilityId)}:{})}).toString()}`;
export function clinicPin(b:DoctorBooking){const p=b.provider?.place;return p?.pin_confirmed&&p.latitude!=null&&p.longitude!=null?`${p.latitude},${p.longitude}`:null;}
export const directionsFor=(b:DoctorBooking)=>`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(clinicPin(b)||'')}`;

export function issuedToken(b:DoctorBooking){const token=b.visit?.token_number?.trim();return token&&!/^(?:n\/?a|not issued)$/i.test(token)?token:null;}

/** A no-show sits in the past-visits group but must never read "Completed": the patient did not attend. */
export const isNoShow=(b:DoctorBooking)=>/NO_SHOW/i.test(String(b.appointmentStatus||b.status||''));
export const statusText=(b:DoctorBooking)=>isNoShow(b)?'Missed (no-show)':bookingStatusText(b);
export const statusClass=(b:DoctorBooking)=>isNoShow(b)?'cancelled':bookingStatusClass(b);
