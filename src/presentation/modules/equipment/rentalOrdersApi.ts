import apiClient from '../../../services';

export type RentalCategory='OXYGEN'|'BED'|'MOBILITY'|'MONITOR'|'OTHER';
export interface RentalHistory {status:string;title:string;timestamp:string;note?:string}
export interface RentalPayment {amount:number;method:string;paid_at:string|null;transaction_number:string|null;status:string;for:string;refund?:{status:'REFUND_STARTED'|'REFUND_FAILED'|'REFUNDED_TO_WALLET';amount:number;started_at:string}|null}
export interface RentalExtension {from_end:string;to_end:string;extra_days:number;amount:number;payment_status:'INCLUDED'|'DUE'|'PAID';at?:string}
export interface EarlyReturnQuote {original_end_date:string;new_end_date:string;original_days:number;used_days:number;billed_days:number;min_rental_days:number;minimum_applied:boolean;daily_rate:number;quantity:number;new_rental_fee:number;reduction:number;refund_note:string}
export interface RentalOrder {
 id:number;order_number:string;provider_id:string;product_id:number;status:string;order_type:'RENT';category:RentalCategory;
 start_date:string;end_date:string;duration_days:number;quantity:number;daily_rental_price:number|string;created_at:string;
 can_cancel:boolean;cancel_unavailable_reason:string|null;cancel_refund_note:string|null;
 extension_request?:{status:'PENDING'|'APPROVED'|'REJECTED'|'CANCELLED'|'PAID';from_end:string;to_end:string;extra_days:number;amount:number;requested_at:string;decided_at:string|null;reason:string|null}|null;can_pay_extension?:boolean;
 can_schedule_return:boolean;can_return_early?:boolean;return_unavailable_reason:string|null;can_extend:boolean;extend_unavailable_reason:string|null;max_rental_days:number|null;
 product:{id:number;name:string;brand:string|null;model_number?:string|null;primary_image_url:string|null;deposit_amount:number|string;instructions?:string|null};
 provider:{id:string;name:string;phone:string|null;address:string|null};
 bill:{rental_fee:number;delivery_fee:number;discount_amount:number;total_amount:number;deposit_amount:number;deposit_included_in_total:boolean;deposit_paid_online?:boolean;platform_fee?:number;fee_waived?:boolean;amount_due:number};
 payments:RentalPayment[];invoice_number:string|null;extensions:RentalExtension[];
 deposit:{amount:number;status:'NOT_COLLECTED'|'HELD'|'REFUNDED'|'UNDER_REVIEW'|'PARTIALLY_REFUNDED'|'RETAINED';collected_at:string|null;refunded_at:string|null;refund_amount:number|null;deductions:{amount:number;reason:string}[];review_note?:string|null};
 delivered_at:string|null;delivery_code:string|null;return_code:string|null;
 agent?:{name:string;phone?:string|null}|null;
 delivery_method?:'doorstep'|'pickup'|string|null;
 delivery_address:{maintenance?:{damage?:string|null;photos?:string[];repair_cost?:number|null};early_return?:EarlyReturnQuote&{at?:string;reason?:string};fulfilment?:{method?:string;fee?:number;basis?:string;distance_km?:number|null;slab?:{min_km:number;max_km:number;charge:number}|null;store?:{name?:string;address?:string;city?:string;pincode?:string;phone?:string}|null};addressLine?:string;city?:string;pincode?:string;instructions?:string;delivery_status?:string;dispatched_at?:string;status_history?:RentalHistory[];condition_at_delivery?:string;feedback?:{rating:number;review?:string;submitted_at?:string};return_schedule?:{status?:string;scheduled_at?:string;requested_date?:string;collected_at?:string;pickup_address?:string;pickup_window?:string}};
}
export interface RentalProfile {id:string;business_name?:string;address?:string;phone?:string;logo?:string|null}
export interface ExtensionPreview {current_end_date:string;new_end_date:string;extra_days:number;total_days:number;daily_rate:number;quantity:number;additional_rental_fee:number;additional_delivery_fee:number;additional_deposit:number;discount_amount:number;additional_total:number;pay_now?:boolean;pay_when:string}
const base='/rental/patient/orders';
const owned=(id:string|number)=>`${base}/${encodeURIComponent(id)}`;
export const rentalOrdersApi={
 list:async():Promise<RentalOrder[]>=>{const r=await apiClient.get(base+'/mine');if(!Array.isArray(r.data))throw new Error('Invalid rental orders response.');return r.data;},
 page:async(params:{page:number;page_size:10|20;q?:string;status?:string;category?:string;group?:string;date_from?:string;date_to?:string}):Promise<{items:RentalOrder[];page:number;page_size:10|20;total:number;total_pages:number}>=>(await apiClient.get(base+'/mine',{params})).data,
 detail:async(id:string|number):Promise<RentalOrder>=>(await apiClient.get(owned(id))).data,
 profile:async(id:string):Promise<RentalProfile>=>(await apiClient.get(`/rental/patient/providers/${encodeURIComponent(id)}/profile`)).data,
 preview:async(id:string|number,new_end_date:string):Promise<ExtensionPreview>=>(await apiClient.get(owned(id)+'/extend-preview',{params:{new_end_date}})).data,
 extend:async(id:string|number,new_end_date:string,pay:{payment?:unknown;use_wallet?:boolean}={}):Promise<RentalOrder>=>(await apiClient.post(owned(id)+'/extend',{new_end_date,...pay})).data,
 requestExtension:async(id:string|number,new_end_date:string):Promise<RentalOrder>=>(await apiClient.post(owned(id)+'/extend-request',{new_end_date})).data,
 cancelExtensionRequest:async(id:string|number):Promise<RentalOrder>=>(await apiClient.post(owned(id)+'/extend-request/cancel',{})).data,
 cancel:async(id:string|number,reason:string):Promise<RentalOrder>=>(await apiClient.post(owned(id)+'/cancel',{reason})).data,
 rate:async(id:string|number,input:{rating:number;review?:string}):Promise<unknown>=>(await apiClient.post(owned(id)+'/feedback',input)).data,
 returnPreview:async(id:string|number,requested_date:string):Promise<{early_return:EarlyReturnQuote|null}>=>(await apiClient.get(owned(id)+'/return-preview',{params:{requested_date}})).data,
 scheduleReturn:async(id:string|number,input:{requested_date:string;pickup_address:string;pickup_window?:string;condition_notes?:string;early_return_reason?:string}):Promise<RentalOrder>=>(await apiClient.post(owned(id)+'/return',input)).data,
};

/** R11: how the delivery fee was worked out, e.g. "Delivery fee (4.2 km, 0–5 km band)". */
export function deliveryFeeLabel(f?:{method?:string;distance_km?:number|null;slab?:{min_km:number;max_km:number}|null}|null):string{
  if(!f||f.method==='pickup') return 'Delivery fee';
  const km=f.distance_km!=null?`${Number(f.distance_km).toFixed(1)} km`:'';
  const band=f.slab?`${f.slab.min_km}–${f.slab.max_km} km band`:'';
  const parts=[km,band].filter(Boolean).join(', ');
  return parts?`Delivery fee (${parts})`:'Delivery fee';
}
