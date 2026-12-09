import React from 'react';
import { Check } from 'lucide-react';

export interface StepItem {
  id?: string;
  label: string;
  caption?: string;
}

export interface StepperProps {
  steps: (string | StepItem)[];
  currentStep: number; // 0-indexed active step
  ariaLabel?: string;
  className?: string;
}

/** Multi-step progress bar for doctor, lab, pharmacy, and hospital booking flows. */
export function Stepper({
  steps,
  currentStep,
  ariaLabel = 'Booking progress',
  className = '',
}: StepperProps) {
  return (
    <ol className={`vz-stepper ${className}`} aria-label={ariaLabel}>
      {steps.map((raw, idx) => {
        const item = typeof raw === 'string' ? { label: raw } : raw;
        const done = idx < currentStep;
        const active = idx === currentStep;
        return (
          <li
            key={item.id || item.label}
            aria-current={active ? 'step' : undefined}
            className={`vz-stepper__step ${done ? 'is-done' : active ? 'is-active' : ''}`}
          >
            <span className="vz-stepper__dot" aria-hidden="true">
              {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
            </span>
            <span className="leading-snug">{item.label}</span>
            {item.caption && <span className="text-xs text-slate-500">{item.caption}</span>}
          </li>
        );
      })}
    </ol>
  );
}
