import React from 'react';
import {
  CheckCircle2,
  Clock,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';

export type BadgeTone = 'copper' | 'amber' | 'emerald' | 'slate' | 'rose';

const TONE_CLASSES: Record<BadgeTone, string> = {
  copper: 'bg-[#FDF7F1] text-[#93491D] border-[#F3DEC9]',
  amber: 'bg-amber-50 text-amber-900 border-amber-200',
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  slate: 'bg-slate-100 text-slate-800 border-slate-200',
  rose: 'bg-rose-50 text-rose-800 border-rose-200',
};

const TONE_ICONS: Record<BadgeTone, React.ReactNode> = {
  copper: <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  amber: <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  emerald: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  slate: <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  rose: <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
};

interface RentalStatusBadgeProps {
  label: string;
  tone: BadgeTone;
  icon?: 'truck' | 'default';
}

/** Accessible status badge combining semantic icon + >=4.5:1 contrast text + border. */
export const RentalStatusBadge: React.FC<RentalStatusBadgeProps> = ({
  label,
  tone,
  icon = 'default',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {icon === 'truck' ? <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : TONE_ICONS[tone]}
      <span>{label}</span>
    </span>
  );
};
