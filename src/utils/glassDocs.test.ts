import { describe, expect, it } from 'vitest';
import { bookingReceiptPage, invoicePage, invoicePages, renderDocHtml } from './glassDocs';
import { careReceiptHtml } from '../presentation/modules/homecare/careReceipt';
import { pharmacyInvoiceToDoc, pharmacyOrderToInvoiceDoc } from '../presentation/modules/pharmacy/pharmacyInvoiceDoc';
import { homeCareInvoiceToDoc } from '../presentation/modules/homecare/components/HomeCareInvoiceModal';
import type { HcOrder } from '../services/homecareHelper';

describe('glassDocs new document pages', () => {
  it('escapes HTML payloads and omits missing fields in pharmacy invoices', () => {
    const doc = pharmacyInvoiceToDoc({
      kind: 'INVOICE',
      order_id: 'fcaeded7-3951-4467-a12b-f02a9ccad5cd',
      invoice_number: 'SSM/26-27/57<script>',
      invoice_date: '2026-11-27T15:08:31.209Z',
      pharmacy: {
        name: 'Sri Sai & <Medicals>',
        branch_name: null,
        address: 'Shop 1 "Main"',
        pincode: null,
        phone: null,
        logo_url: null,
        gstin: null,
        drug_licence_20: null,
        drug_licence_21: null,
        pharmacist: null,
      },
      patient: { name: 'Lakshmi <Devi>', age: null, gender: null, mobile_masked: null },
      delivery: { type: 'PICKUP', address: null, pincode: null, delivered_at: null },
      payment: { method: 'CARD', status: 'PAID', reference: 'VZT-SIM-12345', paid_at: '2026-11-27T14:53:31.000Z' },
      prescriber: null,
      items: [{
        name: 'Azithromycin <500>',
        strength: null,
        form: null,
        manufacturer: null,
        rx: true,
        hsn: null,
        batch: null,
        expiry: null,
        pack: null,
        qty: 2,
        mrp: null,
        unit_price: 12,
        taxable: null,
        gst_rate: null,
        cgst: null,
        sgst: null,
        total: 24,
      }],
      totals: { subtotal: 24, discount: 0, taxable: 0, cgst: 0, sgst: 0, delivery_fee: 0, total: 24 },
      refund: null,
    });
    const html = invoicePage(doc);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<Medicals>');
    expect(html).not.toContain('<Devi>');
    expect(html).not.toContain('<500>');
    expect(html).not.toContain('VZT-SIM-12345');
    expect(html).not.toContain('GSTIN');
    expect(html).not.toContain('Form 20');
    expect(html).not.toContain('Pharmacist');
    expect(html).not.toMatch(/\b(null|undefined|NaN)\b/);
    expect(html).toContain('class="page inv-page"');
    const fullDoc = renderDocHtml('Invoice', [html]);
    expect(fullDoc).toContain('@page{size:A4;margin:0}');
    expect(fullDoc).toContain('print-color-adjust:exact');
  });

  it('paginates large invoices without dropping items', () => {
    const doc = pharmacyOrderToInvoiceDoc({
      id: '11111111-2222-3333-4444-555555555555',
      pharmacy_partner_id: 'p1',
      pharmacy_request_id: null,
      fulfillment_type: 'PICKUP',
      delivery_address_id: null,
      status: 'COMPLETED',
      payment_method: 'UPI',
      payment_status: 'PAID',
      payment_reference: null,
      subtotal_amount: 100,
      total_amount: 100,
      sale_id: null,
      created_at: '2026-11-27T10:00:00Z',
      items: Array.from({ length: 10 }, (_, i) => ({
        id: `it-${i}`,
        medicine_id: `m-${i}`,
        medicine: { id: `m-${i}`, medicine_name: `Med ${i + 1}`, requires_prescription: false, mrp: 10 },
        quantity: 1,
        unit_price: 10,
        subtotal: 10,
      })),
    }, null);
    const pages = invoicePages(doc);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('Page 1 of 2');
    expect(pages[1]).toContain('Page 2 of 2');
    expect(pages[1]).toContain('Med 10');
  });

  it('escapes and formats home care receipt, home care invoice, and booking receipt', () => {
    const hcOrder = {
      id: 'hc1',
      order_number: 'HC-001',
      agency_id: 'ag1',
      agency_name: 'Care <Plus> & Co',
      agency_phone: null,
      service_name: 'Nursing "Visit"',
      category: 'NURSING',
      category_label: 'Nursing',
      kind: 'VISIT',
      duration_minutes: 60,
      shift_hours: null,
      unit_price: 500,
      sessions: 1,
      schedule_text: null,
      patient_name: 'Lakshmi <Test>',
      address: 'Road 1',
      pincode: '500081',
      landmark: null,
      care_needs: null,
      preferred_gender: null,
      status: 'CONFIRMED',
      total_amount: 500,
      payment_mode: 'UPI',
      payment_status: 'PAID',
      cancelled_by: null,
      cancellation_reason: null,
      created_at: '2026-11-27T10:00:00Z',
      visits: [{ id: 'v1', seq: 1, date: '2026-11-28', start_time: '09:00', end_time: '10:00', ends_next_day: false, status: 'SCHEDULED', assignment: 'CONFIRMED', professional: null, on_the_way_at: null, arrived_at: null, started_at: null, completed_at: null, record: null, outcome_note: null, patient_rating: null, patient_feedback: null }],
      payments: [{ amount: 500, method: 'UPI', transaction_number: 'TXN123', payment_reference: 'VZT-SIM-99', receipt_number: 'RCPT-1', paid_at: '2026-11-27T10:01:00Z', status: 'PAID' }],
      timeline: [],
    } as HcOrder;

    const hcHtml = careReceiptHtml(hcOrder);
    expect(hcHtml).toContain('@page{size:A4;margin:0}');
    expect(hcHtml).toContain('print-color-adjust:exact');
    expect(hcHtml).toContain('TXN123');
    expect(hcHtml).not.toContain('VZT-SIM-99');
    expect(hcHtml).not.toContain('<Plus>');
    expect(hcHtml).not.toContain('<Test>');
    expect(hcHtml).not.toMatch(/\b(null|undefined|NaN)\b/);
    expect(hcHtml).toContain('<th>Service</th>');
    expect(hcHtml).not.toContain('<th>Medicine</th>');

    const hcInvHtml = invoicePage(homeCareInvoiceToDoc({
      invoice_number: 'INV-HC-1',
      date: '2026-11-27',
      order_number: 'HC-001',
      supplier: { name: 'Care <Agency>', gstin: null, clinical_establishment_reg: null },
      billed_to: { name: 'Patient <One>', address: 'Addr', pincode: '500081' },
      lines: [{ description: 'Wound <Care>', sac: '999312', quantity: 1, rate: 500, taxable_value: 500 }],
      gst: { rate: 0, cgst: 0, sgst: 0, total: 0, note: 'Exempt' },
      total: 500,
      payment: { mode: 'UPI', status: 'PAID' },
    }));
    expect(hcInvHtml).not.toContain('<Agency>');
    expect(hcInvHtml).not.toContain('<One>');
    expect(hcInvHtml).not.toContain('<Care>');
    expect(hcInvHtml).not.toContain('GSTIN');
    expect(hcInvHtml).toContain('999312');

    const brHtml = bookingReceiptPage({
      reference: 'BK-1<img src=x>',
      doctor: 'Dr. Rao',
      place: null,
      address: null,
      date: '2026-11-29',
      time: null,
      patient: 'Lakshmi',
      paymentMode: 'Pay at clinic',
      amount: 600,
      paid: false,
    });
    expect(brHtml).not.toContain('<img src=x>');
    expect(brHtml).toContain('Pay at clinic');
    expect(brHtml).not.toContain('Clinic / Hospital');
    expect(brHtml).not.toMatch(/\b(null|undefined|NaN)\b/);
  });
});
