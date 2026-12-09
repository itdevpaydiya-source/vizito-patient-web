import React from 'react';

export interface FilterChipOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface FilterChipsProps<T extends string = string> {
  items: FilterChipOption<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  scrollable?: boolean;
  className?: string;
}

/** Accessible single-select filter chip group with counts and gentle transitions. */
export function FilterChips<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = 'Filter options',
  scrollable = false,
  className = '',
}: FilterChipsProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`vz-chips ${scrollable ? 'vz-chips--scroll' : ''} ${className}`}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            className={`vz-chip vz-pressable ${active ? 'is-active' : ''}`}
          >
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === 'number' && <span className="vz-chip__count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
