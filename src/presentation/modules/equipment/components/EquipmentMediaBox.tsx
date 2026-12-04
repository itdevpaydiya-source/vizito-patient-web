import React from 'react';
import MediaImage, { type MediaKind } from '../../../components/MediaImage';

interface EquipmentMediaBoxProps {
  src?: string | null;
  name: string;
  category?: string | null;
  kind?: MediaKind;
  businessType?: string;
  fit?: 'cover' | 'contain';
  className?: string;
}

/**
 * Consistent warm-toned visual frame across catalogue, detail, checkout, and tracking.
 */
export const EquipmentMediaBox: React.FC<EquipmentMediaBoxProps> = ({
  src,
  name,
  category,
  kind = 'equipment',
  businessType,
  fit = 'cover',
  className = 'w-20 h-20',
}) => {
  return (
    <div
      className={`overflow-hidden rounded-xl border border-[#EFE6DD] bg-[#FAF7F4] flex items-center justify-center shrink-0 ${className}`}
    >
      <MediaImage
        kind={kind}
        businessType={businessType}
        category={category}
        src={src}
        name={name}
        className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
      />
    </div>
  );
};
