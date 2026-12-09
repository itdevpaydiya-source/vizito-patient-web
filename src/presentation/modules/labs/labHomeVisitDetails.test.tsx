import {describe,expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {HOME_STATUS_LABEL,homeVisitView,type HomeVisitOrder} from './labHomeVisitDetails';
import LabHomeVisit from './LabHomeVisit';
import type {MyLabOrder} from '../../../services/labHelper';

const order=(o:Partial<HomeVisitOrder>):HomeVisitOrder=>({status:'BOOKED',home_status:'REQUESTED',home_visit_code:'5448',payment_status:'PAID',payment_mode:'UPI',can_cancel:true,can_reschedule:true,...o});
const current=(o:Partial<HomeVisitOrder>)=>homeVisitView(order(o)).steps.find(s=>s.state==='current'||s.state==='failed')?.label;

describe('home visit view',()=>{
 it('maps every home status to one step, with HANDED_OVER and DELIVERED both at the lab',()=>{
  expect(current({home_status:'REQUESTED'})).toBe('Booked');
  expect(current({home_status:'ASSIGNED',collector_name:'Anitha K'})).toBe('Collector assigned');
  expect(current({home_status:'ON_THE_WAY',collector_name:'Anitha K'})).toBe('On the way');
  expect(current({home_status:'ARRIVED',collector_name:'Anitha K'})).toBe('At your door');
  expect(current({home_status:'COLLECTED'})).toBe('Sample collected');
  expect(current({home_status:'HANDED_OVER'})).toBe('At the lab');
  expect(current({home_status:'DELIVERED'})).toBe('At the lab');
  expect(current({home_status:'DELIVERED',status:'REPORTED'})).toBe('Report ready');
  expect(homeVisitView(order({home_status:'HANDED_OVER'})).headline).toBe('Tubes handed to the lab');
  expect(HOME_STATUS_LABEL.HANDED_OVER).toBe('Tubes handed to the lab');
 });
 it('shows the code until the sample is collected, and never after',()=>{
  for(const s of ['REQUESTED','ASSIGNED','ON_THE_WAY','ARRIVED','FAILED'])expect(homeVisitView(order({home_status:s,collector_name:'A'})).code).toBe('5448');
  for(const s of ['COLLECTED','HANDED_OVER','DELIVERED'])expect(homeVisitView(order({home_status:s})).code).toBeNull();
  expect(homeVisitView(order({status:'CANCELLED'})).code).toBeNull();
  expect(homeVisitView(order({home_visit_code:null})).code).toBeNull();
 });
 it('shows the collector only while the visit is live, and a count only when the API sends one',()=>{
  const v=homeVisitView(order({home_status:'ON_THE_WAY',collector_name:'Anitha Kumari',collector_phone:'9876543210'}));
  expect(v.collector).toEqual({name:'Anitha Kumari',phone:'9876543210',initials:'AK',collections:null});
  expect(homeVisitView(order({home_status:'ASSIGNED',collector_name:'Anitha',collector_collections:12})).collector?.collections).toBe(12);
  expect(homeVisitView(order({home_status:'ASSIGNED',collector_name:'Anitha',collector_collections:0})).collector?.collections).toBeNull();
  expect(homeVisitView(order({home_status:'COLLECTED',collector_name:'Anitha'})).collector).toBeNull();
 });
 it('turns a failed visit into a problem state with the lab reason and an honest cancel label',()=>{
  const v=homeVisitView(order({home_status:'FAILED',collector_name:'Anitha',home_note:'Patient not at home'}));
  expect(v.kind).toBe('failed');expect(v.reason).toBe('Patient not at home');expect(v.refundLabel).toBe('Cancel for a full refund');
  expect(v.steps.map(s=>s.state)).toEqual(['done','done','failed','upcoming','upcoming','upcoming']);
  expect(homeVisitView(order({home_status:'FAILED',payment_status:'PENDING',payment_mode:'CASH'})).refundLabel).toBe('Cancel booking');
 });
 it('renders the failed actions only when the backend allows them',()=>{
  const base={id:'o1',order_number:'LAB-1',lab_name:'Lab',location_name:null,location_address:null,visit_date:'2026-12-02',visit_time:'10:00',fasting_hours:0,total_amount:470,items:[]};
  const html=renderToStaticMarkup(<MemoryRouter><LabHomeVisit o={{...base,...order({home_status:'FAILED',home_note:'Gate locked'})} as MyLabOrder}/></MemoryRouter>);
  expect(html).toContain('Pick a new time');expect(html).toContain('Cancel for a full refund');expect(html).toContain('Gate locked');expect(html).toContain('5448');
  const blocked=renderToStaticMarkup(<MemoryRouter><LabHomeVisit o={{...base,...order({home_status:'FAILED',can_reschedule:false,reschedule_unavailable_reason:'Moved twice already.'})} as MyLabOrder}/></MemoryRouter>);
  expect(blocked).not.toContain('Pick a new time');expect(blocked).toContain('Moved twice already.');
  const cancelled=renderToStaticMarkup(<MemoryRouter><LabHomeVisit o={{...base,...order({status:'CANCELLED',cancellation_reason:'Travelling'})} as MyLabOrder}/></MemoryRouter>);
  expect(cancelled).toContain('Home collection cancelled');expect(cancelled).not.toContain('5448');expect(cancelled).not.toContain('Home collection progress');
 });
});
