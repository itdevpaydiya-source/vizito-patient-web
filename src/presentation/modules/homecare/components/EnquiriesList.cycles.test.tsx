import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HcEnquiry, HcQuote } from '../../../../services/homecareHelper';
import { MemoryRouter } from 'react-router-dom';
import QuoteReviewModal from './QuoteReviewModal';
import EnquiryTrackerModal from './EnquiryTrackerModal';

vi.mock('../../../../services/razorpayCheckout', () => ({
  payOnline: vi.fn(),
  PaymentCancelled: class extends Error {},
}));

vi.mock('../../../components/dialogs/VizitoDialog', () => ({
  default: ({ children }: { children: any }) => <div data-testid="vizito-dialog">{children}</div>,
}));

const cycle2Quote: HcQuote = {
  id: 'q-2',
  quote_number: 'HCQ-20261203-00002',
  version: 2,
  cycle_no: 2,
  total_cycles: 3,
  day_from: 15,
  day_to: 28,
  status: 'SENT',
  service: { id: 'svc-1', name: '12h Elder Care', shift_hours: 12 },
  start_date: '2026-12-18',
  start_time: '08:00',
  shifts_per_cycle: 14,
  cycle_days: 14,
  rate_per_shift: 1200,
  tax: { sac: '9985', rate: 18, reason: 'Attendant / caregiver services — GST 18%', cgst: 1512, sgst: 1512 },
  subtotal: 16800,
  gst_amount: 3024,
  total: 19824,
  advance: 19824,
  includes: 'Bathing & feeding',
  notes: 'Cycle 2 renewal',
  valid_until: new Date(Date.now() + 7 * 86400000).toISOString(),
  created_at: new Date().toISOString(),
};

const enquiry: HcEnquiry = {
  id: 'e-1',
  enquiry_number: 'HCE-20261203-00030',
  status: 'ACCEPTED',
  status_label: 'Care confirmed',
  agency: { id: 'ag-1', name: 'Sri Sai Home Care' },
  patient: { name: 'Ramesh Rao', phone: '9876543210', gender: 'MALE', dob: null },
  care_type: 'ELDER_CARE',
  care_type_label: 'Elder care',
  shift_pattern: 'DAY_12',
  shift_label: '12 h day (8 AM – 8 PM)',
  start_date: '2026-12-04',
  duration_days: 30,
  coverage: {
    total_days: 30,
    covered_days: 14,
    remaining_days: 16,
    accepted_cycles: 1,
    total_cycles: 3,
    next_cycle_no: 2,
    last_shift_date: '2026-12-17',
    next_start_date: '2026-12-18',
    open_next_quote_id: 'q-2',
    renewal_ended: false,
    renewal_end_reason: null,
    summary: 'Days 1–14 of 30 paid · 16 days left',
  },
  quotes: [cycle2Quote],
};

describe('Long-term patient quotes & coverage UI', () => {
  it('labels next-cycle QuoteReviewModal with Cycle 2 of 3 and Days 15–28', () => {
    const html = renderToStaticMarkup(
      // The modal links to the wallet, so it renders inside a router like in the app.
      <MemoryRouter><QuoteReviewModal isOpen quote={cycle2Quote} onClose={() => undefined} onAccepted={() => undefined} onDeclined={() => undefined} /></MemoryRouter>,
    );
    expect(html).toContain('Cycle 2 of 3');
    expect(html).toContain('Days 15–28');
    expect(html).toContain('Payment for cycle 2');
  });

  it('displays coverage summary and Cycle 2 of 3 badge in EnquiryTrackerModal', () => {
    const html = renderToStaticMarkup(
      <EnquiryTrackerModal isOpen enquiry={enquiry} onClose={() => undefined} onOpenQuote={() => undefined} />,
    );
    expect(html).toContain('Days 1–14 of 30 paid · 16 days left');
    expect(html).toContain('14/30 days');
    expect(html).toContain('Cycle 2 of 3');
  });
});
