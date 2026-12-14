// @vitest-environment jsdom
import {it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import ReviewOrder from './ReviewOrder';
import type {BasketLine} from './medicineBasket';
import type {PharmacyRequestItem} from '../../../services/types';
const lines=[{medicine:{id:'m',medicine_name:'Actual tablet',requires_prescription:true,mrp:15},quantity:2}] as BasketLine[];
const props={pharmacy:{id:'p',serviceId:'pharmacy',name:'Actual pharmacy',address:'Actual street'},lines,busy:false,onEdit:()=>{},onChange:()=>{},onContinue:()=>{},patientName:'Actual patient'};
it('separates sending a request from creating an order and taking payment',()=>{const html=renderToStaticMarkup(<ReviewOrder {...props} mode="request"/>);expect(html).toContain('Send to pharmacist');expect(html).toContain('No payment now');expect(html).not.toContain('name="pharmacy-payment"');expect(html).toContain('Actual patient');expect(html).toContain('Actual tablet');});
it('uses quoted total and names items excluded by the pharmacist quote',()=>{const request={status:'Accepted',quote_items:JSON.stringify([{prescribed_name:'Actual tablet',item_name:'Quoted tablet',medicine_id:'other',available:true,quantity:3,unit_price:5,amount:15}]),quote_total:'15'} as PharmacyRequestItem;const html=renderToStaticMarkup(<ReviewOrder {...props} request={request} mode="order" pay="CASH"/>);expect(html).toContain('Quoted tablet');expect(html).toContain('Not included in this pharmacist quote: Actual tablet');expect(html).toContain('Pharmacist quoted total');expect(html).toContain('Confirm &amp; continue to payment');expect(html).not.toContain('Home delivery');});
it('blocks a server-expired quote',()=>{const request={status:'Accepted',quote_valid_until:'2000-01-01T00:00:00Z',quote_items:'[]',quote_total:'0'} as PharmacyRequestItem;expect(renderToStaticMarkup(<ReviewOrder {...props} request={request}/>)).toContain('disabled');});
