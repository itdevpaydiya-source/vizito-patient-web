import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import HomeCareV2 from './HomeCareV2';
import HomeCareDoctor, { DoctorHomeVisits } from './HomeCareDoctor';
import HomeCareVisits from './HomeCareVisits';
import { DoctorReferrals, referralTab } from './HomeCareCare';
import { TAB_OF, hcCoverageApi, type HcCategory, type HcOrder, type HcReferral } from '../../../services/homecareHelper';

// /home-care router. Every booking runs in the HomeCareV2 wizard shell:
//   ?tab=nursing|physio|caregiver → HomeCareV2,  ?tab=doctor → HomeCareDoctor,  ?tab=mine → the "My care" hub.
// Old ?track=longterm links open the 12h / 24h quote inside HomeCareV2.
export default function HomeCareScreen() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab');
  const [referral, setReferral] = useState<HcReferral | null>(null);
  const [rebookOrder, setRebookOrder] = useState<HcOrder | null>(null);

  // From the header search: open on a care type the chosen agency offers (not always Nursing).
  useEffect(() => {
    const agency = params.get('agency');
    if (!agency || tab) return;
    hcCoverageApi(agency).then((c) => {
      const first = (['NURSING', 'PHYSIOTHERAPY', 'CAREGIVER'] as HcCategory[]).find((x) => c.categories.includes(x));
      if (first) setParams((p) => { const n = new URLSearchParams(p); n.set('tab', TAB_OF[first] as string); return n; }, { replace: true });
    }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const bookAgain = (o: HcOrder) => {
    setReferral(null);
    setRebookOrder(o);
    setParams({ tab: TAB_OF[o.category] || 'nursing' }, { replace: true });
  };

  if (tab === 'mine') return <HomeCareVisits onBookAgain={bookAgain} doctorVisits={<DoctorHomeVisits />} />;
  if (tab === 'doctor') return <HomeCareDoctor />;

  return (
    <>
      {!tab && !referral && (
        <div className="hc2-referrals">
          <DoctorReferrals
            onBook={(r) => {
              setRebookOrder(null);
              setReferral(r);
              setParams({ tab: referralTab(r) }, { replace: true });
            }}
          />
        </div>
      )}
      <HomeCareV2 key={`${referral?.id || ''}-${rebookOrder?.id || ''}`} referral={referral} prefill={rebookOrder} onBookAgain={bookAgain} />
    </>
  );
}
