import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

vi.mock('leaflet', () => ({ default: { divIcon: () => ({}) }, divIcon: () => ({}) }));
import type { HcService } from '../../../services/homecareHelper';
import {
  agencyCountOfPackage, buildPackages, otherAgenciesForCategory, packageKeyOf, resolveExplicitSelection,
} from './homeCareV2Data';
import { AgencyStep, ReviewPage, SchedulePage, ServiceStep, type Draft } from './HomeCareV2';
import LongTermEnquiryModal from './components/LongTermEnquiryModal';

const makeService = (overrides: Partial<HcService> & { agencyId: string; agencyName: string }): HcService => {
  const { agencyId, agencyName, agency: agencyOver, ...rest } = overrides;
  return {
    id: rest.id || `${agencyId}-svc`,
    category: 'NURSING',
    category_label: 'Nursing care',
    kind: 'VISIT',
    name: 'Nursing visit',
    description: 'Post-surgery dressing and vitals check',
    includes: 'Sterile dressing and vitals check',
    duration_minutes: 60,
    shift_hours: null,
    price: 700,
    required_role: 'NURSE',
    professionals: 4,
    avg_experience: 6,
    earliest_start: { date: '2026-12-03', time: '09:00' },
    team: { available_genders: ['FEMALE', 'MALE'], languages: ['English', 'Telugu'], qualifications: ['B.Sc Nursing'] },
    agency: {
      id: agencyId,
      name: agencyName,
      registration_number: null,
      vizito_verified: true,
      about: null,
      hours: '6:00 AM–10:00 PM',
      day_open: '06:00',
      day_close: '22:00',
      rating: 4.7,
      ratings: 18,
      logo_url: null,
      on_vizito_since: '2025-05-01',
      distance_km: 2.3,
      ...agencyOver,
    },
    ...rest,
  };
};

const s1 = makeService({ id: 'svc-a-60', agencyId: 'ag-a', agencyName: 'CareFirst Home Health', price: 799, earliest_start: { date: '2026-12-03', time: '09:00' } });
const s2 = makeService({ id: 'svc-b-60', agencyId: 'ag-b', agencyName: 'Apollo HomeCare', price: 649, earliest_start: { date: '2026-12-03', time: '11:00' } });
const s3OtherDuration = makeService({ id: 'svc-c-45', agencyId: 'ag-c', agencyName: 'MedReach Nursing', duration_minutes: 45, price: 549 });
const allServices = [s1, s2, s3OtherDuration];

const sampleDraft: Draft = {
  who: '',
  reason: 'Wound dressing',
  condition: 'Left knee surgical dressing',
  mobility: 'Walks independently',
  notes: '',
  sessions: 2,
  date: '2026-12-03',
  time: '10:00',
  gender: 'FEMALE',
  address: { line: 'Flat 201, Green View', area: 'Kondapur', city: 'Hyderabad', pincode: '500084', landmark: '' },
  homePin: null,
  referralDoc: null,
  referralType: 'PRESCRIPTION',
  addressOpen: false,
};

const noop = () => undefined;

describe('homeCareV2Data explicit agency selection', () => {
  it('never resolves a service silently when agencyId is missing or invalid', () => {
    const key = packageKeyOf(s1);
    expect(resolveExplicitSelection(allServices, 'NURSING', key, null, null).service).toBeNull();
    expect(resolveExplicitSelection(allServices, 'NURSING', key, 'unknown-agency', null).service).toBeNull();
    expect(resolveExplicitSelection(allServices, 'NURSING', key, 'ag-b', 'svc-b-60').service?.id).toBe('svc-b-60');
  });

  it('discovers agencies in the same category offering different package durations', () => {
    const pkgs = buildPackages(allServices, 'NURSING');
    const sixtyMinPkg = pkgs.find(p => p.key === packageKeyOf(s1))!;
    expect(agencyCountOfPackage(sixtyMinPkg)).toBe(2);
    const others = otherAgenciesForCategory(allServices, 'NURSING', sixtyMinPkg);
    expect(others).toHaveLength(1);
    expect(others[0].agency.name).toBe('MedReach Nursing');
    expect(others[0].services[0].id).toBe('svc-c-45');
  });
});

describe('HomeCareV2 explicit agency UX flow', () => {
  it('Step 1 shows packages across all agencies and never silently pre-selects an agency', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ServiceStep
          tab="nursing"
          pin="500084"
          services={allServices}
          agencyId={null}
          serviceId={null}
          packageKey={null}
          deepLinkCoverage={null}
          loading={false}
          error=""
          hasPin
          onRetry={noop}
          onTab={noop}
          onDoctor={noop}
          onPickPackage={noop}
          onPickDirectService={noop}
          onClearAgency={noop}
          onChooseAgency={noop}
          onContinueDirect={noop}
          onQuote={noop}
        />
      </MemoryRouter>,
    );
    expect(html).not.toContain('Recommended agency for your area');
    expect(html).toContain('Step 2 · Choose your agency');
    expect(html).toContain('Choose agency');
    expect(html).toContain('3 agencies in PIN 500084');
    expect(html).toContain('2 agencies');
    expect(html).toContain('₹549');
  });

  it('Step 1 warns explicitly when a deep-linked ?agency= does not cover the PIN/category', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ServiceStep
          tab="nursing"
          pin="500084"
          services={allServices}
          agencyId="ag-unavailable"
          serviceId={null}
          packageKey={null}
          deepLinkCoverage={{ id: 'ag-unavailable', name: 'Metro Care Clinic', pincodes: ['500032'], categories: ['NURSING'] }}
          loading={false}
          error=""
          hasPin
          onRetry={noop}
          onTab={noop}
          onDoctor={noop}
          onPickPackage={noop}
          onPickDirectService={noop}
          onClearAgency={noop}
          onChooseAgency={noop}
          onContinueDirect={noop}
          onQuote={noop}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Metro Care Clinic');
    expect(html).toContain('500032');
    expect(html).not.toContain('Recommended agency for your area');
  });

  it('Step 2 (AgencyStep) renders all matching agencies unselected plus other-duration agencies', () => {
    const pkg = buildPackages(allServices, 'NURSING').find(p => p.key === packageKeyOf(s1))!;
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AgencyStep
          tab="nursing"
          pin="500084"
          pkg={pkg}
          services={allServices}
          selectedAgencyId={null}
          loading={false}
          error=""
          onRetry={noop}
          onBack={noop}
          onSelect={noop}
          onQuote={noop}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Choose an agency');
    expect(html).toContain('No agency is pre-selected');
    expect(html).toContain('CareFirst Home Health');
    expect(html).toContain('Apollo HomeCare');
    expect(html).toContain('MedReach Nursing');
    expect(html).not.toContain('Currently selected');
    expect(html).toContain('Select &amp; continue');
  });

  it('Step 3 (SchedulePage) and Step 4 (ReviewPage) keep the chosen agency prominent everywhere', () => {
    const pkg = buildPackages(allServices, 'NURSING').find(p => p.key === packageKeyOf(s1))!;
    const scheduleHtml = renderToStaticMarkup(
      <MemoryRouter>
        <SchedulePage
          tab="nursing"
          pkg={pkg}
          service={s2}
          draft={sampleDraft}
          setDraft={noop}
          family={[]}
          familyError=""
          savedAddresses={[]}
          onBack={noop}
          onChangeAgency={noop}
          onChangePackage={noop}
          onContinue={noop}
        />
      </MemoryRouter>,
    );
    expect(scheduleHtml).toContain('Booking with');
    expect(scheduleHtml).toContain('Apollo HomeCare');
    expect(scheduleHtml).toContain('Change agency');

    const reviewHtml = renderToStaticMarkup(
      <MemoryRouter>
        <ReviewPage
          tab="nursing"
          pkg={pkg}
          service={s2}
          draft={sampleDraft}
          family={[]}
          total={1298}
          onEdit={noop}
          onBack={noop}
          onBooked={noop}
        />
      </MemoryRouter>,
    );
    expect(reviewHtml).toContain('Your care provider');
    expect(reviewHtml).toContain('Booking with <b>Apollo HomeCare</b>');
  });

  it('LongTermEnquiryModal leaves agency unselected by default and blocks continuation until chosen', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <LongTermEnquiryModal
          isOpen
          inline
          onClose={noop}
          onSuccess={noop}
          agencies={[
            { id: 'ag-a', name: 'CareFirst Home Health' },
            { id: 'ag-b', name: 'Apollo HomeCare' },
          ]}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('No agency is pre-selected');
    expect(html).toContain('Choose an agency to receive your enquiry');
    expect(html).not.toContain('aria-checked="true"');
  });
});
