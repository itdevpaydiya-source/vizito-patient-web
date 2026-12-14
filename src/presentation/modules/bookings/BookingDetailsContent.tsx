import {paymentMethodLabel,shortOrderId} from '../../../utils/paymentLabels';
import ProviderImage, {type ProviderImageType} from './ProviderImage';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, CalendarDays, ClipboardList, Clock3, CreditCard, FlaskConical, Home, MapPin, Pill, ShieldCheck, Star, Stethoscope, FileText, Navigation, BadgeInfo } from 'lucide-react';
import { labPublicApi, labReceiptApi, type LabPublic } from '../../../services/labHelper';
import { getPharmacyCatalogueApi } from '../../../services/pharmacyOrderHelper';
import { usePharmacyBaskets } from '../../../services/PharmacyBasketContext';
import { addBasketMedicine } from '../pharmacy/medicineBasket';
import { labDocumentLabel, receiptFilename, saveLabDocumentFile as saveConfirmationFile } from '../labs/labConfirmationDetails';
import { getPharmacyRequestsApi } from '../../../services/pharmacyOrderHelper';
import { formatDoctorName } from '../../../utils/doctorLabel';
import { bookingReceiptPage, invoicePages, openDocWindow, renderDocWindow, showAppointmentDocuments } from '../../../utils/glassDocs';
import { pharmacyInvoiceToDoc, pharmacyOrderToInvoiceDoc, type PharmacyInvoice } from '../pharmacy/pharmacyInvoiceDoc';
import apiClient from '../../../services/index';
import { getPatientProfileApi } from '../../../services/patientHelper';
import { getDashboardApi, type VisitMoney } from '../../../services/dashboardHelper';
import ShareBooking from '../../components/ShareBooking';
import { homeVisitView, FIND_ANOTHER_DOCTOR, VISIT_CODE_HINT } from '../consultations/homeVisitStatus';
import { addressOf, canCancel, canReschedule, dateLabel, dateOf, permissionsOf, placeOf, refOf, statusClass, statusText, timeRange, typeOf, type Booking } from './bookingsPresentation';

function WheelchairIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="13" cy="3" r="1.5" fill="currentColor"/><path d="M13 6v7h6l2 6M13 9h5M9 8a7 7 0 1 0 7 11"/></svg>; }
export function KindIcon({ booking }: { booking: Booking }) {
  const type = typeOf(booking);
  const [Icon, cls] = type === 'Lab Test' ? [FlaskConical, 'lab'] as const : type === 'Home Care' ? [Home, 'care'] as const : type === 'Hospital' ? [Building2, 'hospital'] as const : type === 'Pharmacy' ? [Pill, 'pharmacy'] as const : type === 'Equipment' ? [WheelchairIcon, 'equipment'] as const : [Stethoscope, 'doctor'] as const;
  return <span aria-hidden="true" className={`bk-kind bk-${cls}`}><Icon /></span>;
}
export function Status({ booking }: { booking: Booking }) {
  return <span className={`bk-status bk-${statusClass(booking)}`}>{statusText(booking)}</span>;
}
const money = (value: number | string | null | undefined) => value != null && Number.isFinite(Number(value)) ? `₹${Number(value).toFixed(2)}` : null;
export function paymentOf(b: Booking) {
  // A home visit is never paid at the clinic: report its own payment status (online, refunded, or after the visit).
  if (b.homeVisit) {
    const s = String(b.homeVisit.payment_status || '').toUpperCase(), fee = money(b.homeVisit.fee);
    if (s === 'REFUNDED') return { paid: false, text: fee ? `Refunded (${fee})` : 'Refunded' };
    if (s === 'PAID') return { paid: true, text: fee ? `Paid online (${fee})` : 'Paid online' };
    if (b.section === 'cancelled' || ['EXPIRED', 'DECLINED', 'CANCELLED'].includes(String(b.homeVisit.status))) return { paid: false, text: 'Nothing to pay (cancelled)' };
    return { paid: false, text: 'To be paid after visit' };
  }
  if (!b.pharmacy && !b.rental && !b.labOrder && !b.homeCare) {
    // Wallet-paid visits have no gateway payment record: read the booking's own payment status too.
    const s = String(b.provider?.payment_status || b.paymentStatus || '').toUpperCase();
    const total = money(b.provider?.payment?.amount ?? b.provider?.total_amount ?? b.totalAmount);
    if (s === 'REFUNDED') return { paid: false, text: total ? `Refunded to your Vizito wallet (${total})` : 'Refunded to your Vizito wallet' };
    if (b.provider?.payment || s === 'PAID') return { paid: true, text: total ? `Paid (${total})` : 'Paid' };
    if (b.section === 'cancelled') return { paid: false, text: 'Nothing to pay (cancelled)' };
    return { paid: false, text: 'To be paid at clinic' };
  }
  const status = b.pharmacy?.payment_status || b.rental?.delivery_address?.settlement?.payment_status || b.rental?.payment_status || b.rental?.delivery_address?.payment_status || b.provider?.payment_status || b.lab?.payment_status || b.care?.payment_status || b.paymentStatus;
  const amount = b.pharmacy?.total_amount ?? b.rental?.total_amount ?? b.provider?.total_amount ?? b.lab?.total_amount ?? b.care?.total_amount ?? b.totalAmount;
  if (status === 'PAID') return { paid: true, text: money(amount) ? `Paid (${money(amount)})` : 'Paid' };
  if (status && !['PENDING','UNPAID'].includes(status)) return { paid: false, text: status.replaceAll('_', ' ').toLowerCase() };
  // A cancelled booking that was never paid owes nothing; don't ask the patient to pay for it.
  if (b.section === 'cancelled') return { paid: false, text: 'Nothing to pay (cancelled)' };
  return { paid: false, text: b.rental || b.pharmacy?.fulfillment_type === 'DELIVERY' ? 'To be paid on delivery' : b.pharmacy ? 'To be paid at pharmacy' : b.homeCare ? 'To be paid after visit' : 'To be paid at centre' };
}
function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  if (children == null || children === '') return null;
  return <div className="bk-fact">{icon}<span>{label}</span><div>{children}</div></div>;
}
/** Documents contain only the patient-owned API response. Text nodes prevent HTML injection. */
/** Doctor / hospital visits: glass A4 confirmation page, plus a payment receipt page when paid. */
// Status of the visit itself, so a cancelled or finished booking never prints as confirmed.
const apptState = (b: Booking): 'confirmed' | 'completed' | 'cancelled' => {
  const s = [(b as { appointmentStatus?: string | null }).appointmentStatus, b.status].filter(Boolean).join(' ').toUpperCase();
  return /CANCEL|DECLIN|REJECT/.test(s) ? 'cancelled' : /COMPLETED|NO_SHOW/.test(s) ? 'completed' : 'confirmed';
};
export function printAppointmentDocument(b: Booking, w: Window = openDocWindow()) {
  const payment = b.provider?.payment, doc = b.provider?.doctor, place = b.provider?.place, hospital = typeOf(b) === 'Hospital';
  const ref = refOf(b) || b.id, doctorName = formatDoctorName(doc?.name || b.doctorName) || 'Doctor', date = dateLabel(dateOf(b)), time = timeRange(b);
  const type = b.kind === 'VIDEO_CONSULT' ? 'Video consultation' : b.kind === 'HOME_VISIT' ? 'Home visit' : hospital ? 'Hospital OPD visit' : 'In-clinic consultation';
  const address = b.kind === 'VIDEO_CONSULT' ? null : addressOf(b);
  const directionsUrl = place?.pin_confirmed && place.latitude != null && place.longitude != null ? `https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}` : address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;
  const fee = payment?.amount ?? b.totalAmount;
  const payLabel = payment ? `Paid${payment.method ? ` · ${paymentMethodLabel(payment.method)}` : ''}` : /refund|waiv/i.test(b.paymentStatus || '') ? String(b.paymentStatus).replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : b.kind === 'VIDEO_CONSULT' ? 'Payment pending' : 'Pay at clinic';
  // Patient extras only for the account holder's own booking; family bookings show the name alone.
  void getPatientProfileApi().catch(() => null).then(me => {
    const self = !!me && !!b.patientName && me.fullName?.trim().toLowerCase() === b.patientName.trim().toLowerCase();
    showAppointmentDocuments(w, {
      bookingId: ref, state: apptState(b), doctor: { name: doctorName, photo: doc?.photo_url, qualification: doc?.qualification, speciality: doc?.speciality || b.department, experienceYears: doc?.experience_years },
      date, time, consultationType: type, fee: fee != null ? Number(fee) : null,
      clinic: { name: b.kind === 'VIDEO_CONSULT' ? 'Video consultation on Vizito' : place?.name || b.business?.name, address, directionsUrl: b.kind === 'VIDEO_CONSULT' ? null : directionsUrl },
      patient: { name: b.patientName || me?.fullName || 'Patient', ...(self ? { gender: me!.gender, dateOfBirth: me!.dateOfBirth, phone: me!.phone, email: me!.email } : {}) },
      reason: b.reasonForVisit, payment: { amount: fee != null ? Number(fee) : null, label: payLabel, paid: !!payment },
      tips: b.kind === 'VIDEO_CONSULT' ? ['Join 5 minutes early from My bookings.', 'Use a quiet place with good internet.', 'Keep previous reports ready.'] : undefined,
    }, payment ? {
      receiptNumber: payment.receipt_number, bookingId: ref, transactionId: payment.transaction_number || payment.payment_reference, paidAt: payment.paid_at, mode: paymentMethodLabel(payment.method),
      amount: Number(payment.amount), statusLabel: 'Paid', doctor: doctorName, speciality: doc?.speciality || b.department, clinic: b.kind === 'VIDEO_CONSULT' ? 'Video consultation' : place?.name || b.business?.name,
      date, time, lines: receiptLines(b, Number(payment.amount)),
      patient: b.patientName || me?.fullName || null, bookingType: type, clinicAddress: address,
    } : null);
  });
}
/** H11: consultation fee, ₹10 platform fee, wallet part and any refund, from the visit's money record. */
function receiptLines(b: Booking, paid: number) {
  const m = (b as { visit?: { money?: VisitMoney | null } }).visit?.money;
  if (!m) return [{ label: 'Consultation Fee', amount: paid }];
  const lines = [{ label: 'Consultation Fee', amount: Number(m.price) }];
  if (Number(m.platform_fee) > 0) lines.push({ label: 'Platform Fee', amount: Number(m.platform_fee) });
  if ((m.paid_via?.wallet ?? 0) > 0) lines.push({ label: 'Paid from Vizito wallet', amount: Number(m.paid_via!.wallet) });
  if (m.refund && Number(m.refund.amount) > 0) lines.push({ label: `Refunded to ${m.refund.to === 'BANK' ? 'bank' : 'Vizito wallet'}`, amount: -Number(m.refund.amount) });
  return lines;
}
/** From a just-made booking id (confirmation screens): open the window now, load the saved booking, render it. */
export function printAppointmentById(id: string) {
  const w = openDocWindow();
  void getDashboardApi().then(d => {
    const b = [...d.active, ...d.upcoming, ...d.history].find(x => x.id === String(id));
    if (!b) throw new Error('missing');
    printAppointmentDocument({ ...b, section: 'upcoming' }, w);
  }).catch(() => { w.document.body.innerHTML = '<p style="font:16px system-ui;padding:40px">Could not load this booking. Close this tab and try again from My bookings.</p>'; });
}
export function printBookingDocument(b: Booking) {
  const t = typeOf(b);
  if (!b.pharmacy && (t === 'Doctor' || t === 'Hospital')) return printAppointmentDocument(b);
  if (b.pharmacy) {
    const order = b.pharmacy;
    const w = openDocWindow();
    void Promise.all([
      apiClient.get(`/orders/${encodeURIComponent(order.id)}/mine/invoice`).then(r => r.data as PharmacyInvoice).catch(() => null),
      getPatientProfileApi().catch(() => null),
    ]).then(([inv, me]) => {
      const doc = inv?.order_id
        ? pharmacyInvoiceToDoc(inv)
        : pharmacyOrderToInvoiceDoc(order, b.pharmacyProvider || null, b.deliveryAddress, b.patientName || me?.fullName);
      renderDocWindow(w, `Vizito ${doc.docType.toLowerCase()} — ${order.invoice_number || shortOrderId(order.id)}`, invoicePages(doc));
    }).catch(() => {
      w.document.body.innerHTML = '<p style="font:16px system-ui;padding:40px">Could not load this invoice. Close this tab and try again from My bookings.</p>';
    });
    return;
  }
  const payment = b.provider?.payment;
  const w = openDocWindow();
  const ref = refOf(b) || b.id;
  const amount = Number(payment?.amount ?? b.totalAmount ?? 0);
  renderDocWindow(w, `Vizito ${payment ? 'receipt' : 'booking slip'} — ${ref}`, [bookingReceiptPage({
    reference: ref,
    doctor: formatDoctorName(b.provider?.doctor?.name || b.doctorName) || placeOf(b) || 'Provider',
    place: b.provider?.place?.name || b.business?.name || null,
    address: addressOf(b),
    date: dateOf(b) || '',
    time: timeRange(b) || null,
    patient: b.patientName || null,
    paymentMode: payment?.method ? paymentMethodLabel(payment.method) : null,
    amount,
    paid: !!payment,
  })]);
}
export default function BookingDetailsContent({ booking: b, hideActions, onReschedule, onCancel, onError, children }: { booking: Booking; hideActions: boolean; onReschedule: () => void; onCancel: () => void; onError: (text: string) => void; children?: ReactNode }) {
  const type = typeOf(b), doctor = type === 'Doctor', hospital = type === 'Hospital', pharmacy = !!b.pharmacy;
  const navigate = useNavigate(), baskets = usePharmacyBaskets();
  const [instructions, setInstructions] = useState(false), [prep, setPrep] = useState<LabPublic | null>(null), [prepBusy, setPrepBusy] = useState(false), [prepError, setPrepError] = useState(''), [ordering, setOrdering] = useState(false), [documentBusy,setDocumentBusy] = useState(false);
  const provider = b.provider, place = provider?.place, payment = paymentOf(b), permissions = permissionsOf(b), hv = b.homeVisit ? homeVisitView(b.homeVisit) : null;
  const doctorName = formatDoctorName(provider?.doctor?.name || b.doctorName);
  const name = doctor ? doctorName : hospital ? b.business?.name : pharmacy ? b.pharmacyProvider?.business_name : b.rental ? b.rental.product?.name : b.homeCare ? (b.homeCare.agency_name || b.homeCare.service_name) : b.labOrder?.lab_name;
  const image = doctor ? provider?.doctor?.photo_url : pharmacy ? b.pharmacyProvider?.image_url : b.rental ? b.rental.product?.primary_image_url : provider?.image_url;
  const tests = provider?.items || b.lab?.items.filter(i => i.status !== 'CANCELLED').map(i => ({ name: i.test_name, price: i.price }));
  const items = b.pharmacy?.items;
  const total = b.pharmacy?.total_amount ?? provider?.total_amount ?? b.lab?.total_amount;
  const prepCodes = b.lab?.items.map(i => i.test_code) || [];
  const openInstructions = async () => {
    setInstructions(v => !v);
    const lab = b.lab;
    if (!b.labOrder || instructions || prep || !lab || !('lab_partner_id' in lab) || !lab.lab_partner_id) return;
    setPrepBusy(true);setPrepError('');
    try { setPrep(await labPublicApi(lab.lab_partner_id)); } catch { setPrepError('Could not load preparation instructions. Close and try again.'); } finally {setPrepBusy(false);}
  };
  const orderAgain = async () => {
    if (!b.pharmacy || ordering || baskets.loading || baskets.saving) return;
    setOrdering(true);
    try {
      if (b.pharmacy.items.some(item => item.medicine?.requires_prescription)) {
        const requests = await getPharmacyRequestsApi();
        const prescription = requests.find(r => r.id === b.pharmacy!.pharmacy_request_id)?.prescription_id;
        navigate(prescription ? `/my-records?resend=${encodeURIComponent(prescription)}` : '/my-records');
        return;
      }
      if (baskets.error) throw new Error(baskets.error);
      let lines = [...(baskets.baskets[b.pharmacy.pharmacy_partner_id]?.lines || [])];
      // Resolve each line against today's real catalogue, never reuse a historic price as today's MRP.
      for (const item of b.pharmacy.items) {
        if (!item.medicine) throw new Error('An item is no longer in the catalogue. Choose medicines from the pharmacy.');
        let page = 1, seen = 0, match;
        do {
          const result = await getPharmacyCatalogueApi(b.pharmacy.pharmacy_partner_id, item.medicine.medicine_name, page);
          match = result.items.find(m => m.id === item.medicine_id);
          seen += result.items.length;
          if (match || !result.items.length || seen >= result.total) break;
          page++;
        } while (true);
        if (!match) throw new Error(`${item.medicine.medicine_name} is no longer available from this pharmacy.`);
        const added = addBasketMedicine(lines, match, item.quantity);
        if (added.error) throw new Error(`${item.medicine.medicine_name}: ${added.error}`);
        lines = added.lines;
      }
      if (!baskets.update(b.pharmacy.pharmacy_partner_id, lines)) throw new Error('Could not update the basket. Reload saved baskets and try again.');
      await baskets.flush();
      if (!baskets.isPersisted(b.pharmacy.pharmacy_partner_id)) throw new Error('The basket could not be saved. Reload saved baskets and try again.');
      navigate(`/pharmacy-orders/new?pharmacy=${encodeURIComponent(b.pharmacy.pharmacy_partner_id)}`);
    } catch (error) {onError(error instanceof Error ? error.message : 'Could not add these items to your basket.');} finally {setOrdering(false);}
  };
  const directions = () => {
    const dest = place?.pin_confirmed && place.latitude != null && place.longitude != null ? `${place.latitude},${place.longitude}` : [place?.name || placeOf(b), addressOf(b)].filter(Boolean).join(', ');
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  };
  const prepTexts = Array.from(new Set(prep?.tests?.filter(t => prepCodes.includes(t.code)).flatMap(t => [t.instructions, t.fasting_hours > 0 ? `Fast for ${t.fasting_hours} hours before this test.` : null]).filter((v): v is string => !!v) || []));
  return <>
    <div className="bk-detail-type"><KindIcon booking={b}/><h3>{({Doctor:'Doctor appointment', 'Lab Test':'Lab test booking','Home Care':'Home care visit',Hospital:'Hospital appointment',Pharmacy:'Pharmacy order',Equipment:'Equipment rental'})[type]}</h3><Status booking={b}/></div>
    <div className="bk-provider-block"><ProviderImage category={type==='Equipment'?b.rental?.category:undefined} url={image} name={name} type={({Doctor:'doctor','Lab Test':'lab','Home Care':'homecare',Hospital:'hospital',Pharmacy:'pharmacy',Equipment:'equipment'} as Record<string,ProviderImageType>)[type]}/><div><h3>{name}</h3>
      {doctor && provider?.doctor?.speciality && <p>{provider.doctor.speciality}</p>}
      {doctor && provider?.doctor?.rating != null && <p className="bk-rating"><Star fill="var(--vz-cta)" stroke="var(--vz-cta)"/>{Number(provider.doctor.rating).toFixed(1)}{provider.doctor.review_count != null && ` (${provider.doctor.review_count} reviews)`}</p>}
      {hospital && b.business?.type && <p>{b.business.type}</p>}
      {b.labOrder && provider?.nabl?.current && <span className="bk-accredited"><ShieldCheck/>NABL accredited</span>}
      {pharmacy && b.pharmacy?.status === 'COMPLETED' && <span className="bk-accredited"><ShieldCheck/>Order delivered</span>}
      {doctor && (place?.name || placeOf(b)) && <p className="bk-clinic"><Building2/>{place?.name || placeOf(b)}</p>}
      {!b.homeCare && addressOf(b) && <p className="bk-provider-address"><MapPin/>{pharmacy ? b.pharmacyProvider?.pharmacy?.address : addressOf(b)}</p>}
    </div></div>
    {tests && <div className="bk-item-table"><h4>Tests ({tests.length})</h4><table><tbody>{tests.map((t,i)=><tr key={`${t.name}-${i}`}><td><i>{i+1}</i>{t.name}</td><td>{money(t.price)}</td></tr>)}</tbody></table>{total != null && <div className="bk-total"><strong>Total</strong><strong>{money(total)}</strong></div>}</div>}
    {items && <div className="bk-item-table"><h4>Items ({items.length})</h4><table><tbody>{items.map((item,i)=><tr key={item.id}><td><i>{i+1}</i>{item.medicine?.medicine_name || item.medicine_id}</td><td>{item.quantity}</td><td>{money(item.subtotal)}</td></tr>)}</tbody></table><div className="bk-total"><strong>Total</strong><strong>{money(total)}</strong></div></div>}
    {b.homeCare && <div className="bk-service-facts"><h4>Service details</h4><Fact icon={<Stethoscope/>} label="Service type">{b.homeCare.service_name}</Fact><Fact icon={<Clock3/>} label="Duration">{(provider?.duration_minutes ?? b.care?.duration_minutes) != null ? ((provider?.duration_minutes ?? b.care?.duration_minutes)! % 60 === 0 ? `${(provider?.duration_minutes ?? b.care?.duration_minutes)! / 60} ${(provider?.duration_minutes ?? b.care?.duration_minutes) === 60 ? 'hour' : 'hours'}` : `${provider?.duration_minutes ?? b.care?.duration_minutes} minutes`) : null}</Fact><Fact icon={<MapPin/>} label="Address">{addressOf(b)}</Fact></div>}
    <div className="bk-new-facts">
      {hospital && <><Fact icon={<Building2/>} label="Department">{b.department}</Fact><Fact icon={<Stethoscope/>} label="Doctor">{doctorName}</Fact></>}
      <Fact icon={<CalendarDays/>} label={pharmacy ? 'Order date' : b.rental ? 'Rental dates' : 'Date & time'}>{b.rental ? <>{dateLabel(b.rental.start_date)}<br/>– {dateLabel(b.rental.end_date)}</> : <>{dateLabel(dateOf(b))}{timeRange(b) && <><br/>{timeRange(b)}</>}</>}</Fact>
      {doctor && <Fact icon={<ClipboardList/>} label="Consultation type">{b.appointmentType === 'VIDEO_CALL' ? 'Video consultation' : b.appointmentType === 'HOME_VISIT' ? 'Home visit' : b.appointmentType ? 'In-clinic visit' : null}</Fact>}
      {hv && <Fact icon={<ClipboardList/>} label="Request status">{hv.label}{hv.detail && <><br/>{b.homeVisit?.status === 'DECLINED' ? `Reason: ${hv.detail}` : hv.detail}</>}</Fact>}
      {hv?.code && <Fact icon={<ShieldCheck/>} label="Visit code"><strong>{hv.code}</strong><br/>{VISIT_CODE_HINT}</Fact>}
      {hv?.money && <Fact icon={<CreditCard/>} label="Payment">{hv.money}</Fact>}
      {b.labOrder && <Fact icon={<ClipboardList/>} label="Collection type">{b.labOrder.visit_type === 'HOME' ? 'Home collection' : 'Visit centre'}</Fact>}
      <Fact icon={<ClipboardList/>} label={pharmacy || b.rental ? 'Order ID' : 'Booking ID'}>{refOf(b)}</Fact>
      {pharmacy && b.pharmacy?.fulfillment_type === 'DELIVERY' && <Fact icon={<MapPin/>} label="Delivery address">{b.deliveryAddress}</Fact>}
      {b.rental && <Fact icon={<MapPin/>} label="Delivery address">{addressOf(b)}</Fact>}
      {b.rental && <Fact icon={<Pill/>} label="Item">{b.rental.product?.name}{b.rental.quantity != null && ` × ${b.rental.quantity}`}</Fact>}
      {b.rental && <Fact icon={<CreditCard/>} label="Total">{money(b.rental.total_amount)}</Fact>}
      <Fact icon={<CreditCard/>} label="Payment status"><span className={`bk-payment ${payment.paid ? 'is-paid' : ''}`}>{payment.text}</span></Fact>
    </div>
    {!hideActions && <>
      <ShareBooking title="My booking on Vizito" lines={[`Booking ID: ${refOf(b)}`,placeOf(b),[dateLabel(dateOf(b)),timeRange(b)].filter(Boolean).join(', ')].filter(Boolean) as string[]}/>
      <div className="bk-detail-actions">
        {hv?.findAnother && <Link className="bk-button" to={FIND_ANOTHER_DOCTOR}>Find another doctor</Link>}
        {canReschedule(b) && <button className="bk-button" onClick={onReschedule}>Reschedule</button>}
        {canCancel(b) && <button className="bk-button bk-danger" onClick={onCancel}>Cancel</button>}
        {(doctor || hospital) && b.provider?.payment && <button className="bk-button" onClick={()=>{try{printBookingDocument(b);}catch(e){onError((e as Error).message);}}}>View receipt</button>}
        {hospital && b.section === 'completed' && b.providerId && <Link className="bk-button bk-solid-blue" to={`/booking?service=hospital&provider=${encodeURIComponent(b.hospitalPartnerId || b.business?.id || b.providerId)}&doctor=${encodeURIComponent(b.providerId)}${b.department ? `&department=${encodeURIComponent(b.department)}` : ''}${b.facilityId ? `&facility=${b.facilityId}` : ''}`}>Book again</Link>}
        {pharmacy && b.section === 'completed' && <><button className="bk-button" onClick={()=>{try{printBookingDocument(b);}catch(e){onError((e as Error).message);}}}>View invoice</button><button className="bk-button bk-solid-blue" disabled={ordering || baskets.loading || baskets.saving} onClick={()=>void orderAgain()}>{ordering ? 'Adding…' : 'Order again'}</button></>}
      </div>
      {permissions?.can_reschedule === false && permissions.reschedule_unavailable_reason && <p className="bk-unavailable">{permissions.reschedule_unavailable_reason}</p>}
      {permissions?.can_cancel === false && permissions.cancel_unavailable_reason && permissions.cancel_unavailable_reason !== permissions.reschedule_unavailable_reason && <p className="bk-unavailable">{permissions.cancel_unavailable_reason}</p>}
      {doctor && (addressOf(b) || (place?.pin_confirmed && place.latitude != null && place.longitude != null)) && <a className="bk-detail-link" href={directions()} target="_blank" rel="noopener noreferrer"><Navigation/>Get directions</a>}
      {(b.labOrder || b.homeCare) && <><button className="bk-detail-link" aria-expanded={instructions} onClick={()=>void openInstructions()}><BadgeInfo/>{b.labOrder ? 'View preparation instructions' : 'View service instructions'}</button>{instructions && <div className="bk-instructions">{b.labOrder ? prepBusy ? <p role="status">Loading instructions…</p> : prepError ? <p role="alert">{prepError}</p> : prepTexts.length ? prepTexts.map(text=><p key={text}>{text}</p>) : <p>No preparation instructions provided by the lab.</p> : <>{b.care?.care_needs && <p>{b.care.care_needs}</p>}{b.care?.referral?.instructions && <p>{b.care.referral.instructions}</p>}{!b.care?.care_needs && !b.care?.referral?.instructions && <p>No service instructions provided.</p>}</>}</div>}</>}
      {b.labOrder && <button className="bk-detail-link" disabled={documentBusy} onClick={()=>{setDocumentBusy(true);void labReceiptApi(b.labOrder!.id).then(file=>saveConfirmationFile(file.blob,receiptFilename(file.disposition,b.labOrder!.order_number,b.lab?.payment_status || b.provider?.payment_status || b.paymentStatus))).catch(()=>onError('Could not download this document. Please try again.')).finally(()=>setDocumentBusy(false));}}><FileText/>{documentBusy ? 'Downloading…' : labDocumentLabel(b.lab?.payment_status || b.provider?.payment_status || b.paymentStatus)}</button>}
      {children}
    </>}
  </>;
}
