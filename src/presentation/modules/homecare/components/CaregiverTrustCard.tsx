import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { hcStaffCardApi, type HcStaffCard } from '../../../../services/homecareHelper';

interface CaregiverTrustCardProps {
  staff: HcStaffCard | any;
  className?: string;
}

export default function CaregiverTrustCard({ staff, className = '' }: CaregiverTrustCardProps) {
  const [loadedStaff, setLoadedStaff] = useState<any>(null);

  useEffect(() => {
    if (staff?.id && staff?.credentials_checked === undefined) {
      hcStaffCardApi(staff.id)
        .then((res) => {
          if (res) setLoadedStaff(res);
        })
        .catch(() => {});
    }
  }, [staff?.id]);

  const current = loadedStaff || staff;
  if (!current) return null;

  const displayName = current.full_name || current.name || 'Care Professional';
  const initials = displayName
    ? displayName.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase()
    : 'HC';


  return (
    <div className={`bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4 ${className}`} data-testid="caregiver-trust-card">
      <div className="flex items-start gap-4">
        {/* Avatar */}
        <div className="w-14 h-14 rounded-2xl bg-teal-700 text-white font-black text-lg flex items-center justify-center shrink-0 shadow-sm border-2 border-teal-600/20">
          {initials}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-base font-black text-slate-900 truncate">{displayName}</h4>
            {current.credentials_checked && (
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-full">
                <CheckCircle2 className="w-3 h-3 text-teal-600" /> Verified by agency
              </span>
            )}
          </div>

          <div className="text-xs text-slate-600 font-semibold mt-0.5">
            {current.qualification || current.role_label || 'Certified Attendant'}
            {current.experience_years ? ` · ${current.experience_years} yrs experience` : ''}
          </div>

          {current.languages && current.languages.length > 0 && (
            <div className="text-[11px] text-slate-500 mt-0.5 font-medium">
              Speaks: {Array.isArray(current.languages) ? current.languages.join(', ') : current.languages}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
