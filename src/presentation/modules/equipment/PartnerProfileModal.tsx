import React, { useState, useEffect } from 'react';
import {
  MapPin,
  Phone,
  Mail,
  Star,
  ShieldCheck,
  Building2,
  Sparkles,
  Globe,
  ExternalLink,
  Award,
  CheckCircle2,
} from 'lucide-react';
import VizitoDialog from '../../components/dialogs/VizitoDialog';
import MediaImage from '../../components/MediaImage';
import type { RentalProviderProfile } from './types';
import { equipmentService } from './equipmentService';

const SocialFacebookIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
  </svg>
);

const SocialInstagramIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
  </svg>
);

const SocialTwitterIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const SocialLinkedInIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
  </svg>
);

const SocialYouTubeIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

export interface InitialPartnerInfo {
  providerId?: string;
  name?: string;
  logo?: string;
  banner?: string;
  address?: string;
  location?: string;
  phone?: string;
  email?: string;
  rating?: number;
  reviewCount?: number;
  rentalPrice?: number;
  verified?: boolean;
}

interface PartnerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  partner: InitialPartnerInfo | null;
  onSelectRental?: () => void;
}

interface ProfileFetchState {
  providerId: string;
  data: RentalProviderProfile | null;
  settled: boolean;
}

/**
 * Displays verified partner details, contact links, and rental policies cleanly inside VizitoDialog.
 */
export const PartnerProfileModal: React.FC<PartnerProfileModalProps> = ({
  isOpen,
  onClose,
  partner,
  onSelectRental,
}) => {
  const [fetchState, setFetchState] = useState<ProfileFetchState | null>(null);
  const targetProviderId = isOpen && partner?.providerId ? partner.providerId : '';

  useEffect(() => {
    if (!targetProviderId) return;
    let active = true;
    equipmentService
      .getProviderProfile(targetProviderId)
      .then((data) => {
        if (active) setFetchState({ providerId: targetProviderId, data, settled: true });
      })
      .catch(() => {
        if (active) setFetchState({ providerId: targetProviderId, data: null, settled: true });
      });
    return () => {
      active = false;
    };
  }, [targetProviderId]);

  if (!isOpen || !partner) return null;

  const profileData =
    fetchState && fetchState.providerId === partner.providerId ? fetchState.data : null;
  const loading = Boolean(
    partner.providerId && (!fetchState || fetchState.providerId !== partner.providerId || !fetchState.settled)
  );

  const bannerUrl = profileData?.banner || partner.banner || '';
  const logoUrl = profileData?.logo || partner.logo || '';
  const businessName =
    profileData?.displayName ||
    profileData?.businessName ||
    profileData?.business_name ||
    partner.name ||
    'Equipment Rental Provider';

  const isVerified = Boolean(profileData?.verified ?? partner.verified);
  const specialization = profileData?.specialization || '';
  const address = profileData?.address || partner.address || partner.location || '';
  const phone = profileData?.phone || partner.phone || '';
  const email = profileData?.email || partner.email || '';
  const website =
    profileData?.website ||
    profileData?.socialLinks?.website ||
    profileData?.social_links?.website ||
    '';

  const hasRatings = Boolean(
    partner.rating && partner.rating > 0 && partner.reviewCount && partner.reviewCount > 0
  );
  const rating = hasRatings ? partner.rating : null;
  const reviewCount = hasRatings ? partner.reviewCount ?? 0 : 0;

  const establishedYear = profileData?.establishedYear || profileData?.established_year || null;
  const deliveryRadius = profileData?.serviceAreaRadius || profileData?.service_area_radius || null;
  const aboutText =
    profileData?.about ||
    (profileData as (RentalProviderProfile & { overview?: string }) | null)?.overview ||
    '';
  const hygieneText = profileData?.hygieneStandards || profileData?.hygiene_standards || '';
  const depositText =
    profileData?.securityDepositPolicy || profileData?.security_deposit_policy || '';
  const links = (profileData?.socialLinks || profileData?.social_links || {}) as Record<
    string,
    string | undefined
  >;

  const hasWebsite = Boolean(website.trim());
  const hasInstagram = Boolean(links.instagram?.trim());
  const hasFacebook = Boolean(links.facebook?.trim());
  const hasLinkedIn = Boolean(links.linkedin?.trim());
  const hasTwitter = Boolean(links.twitter?.trim());
  const hasYouTube = Boolean(links.youtube?.trim());
  const hasAnySocial =
    hasWebsite || hasInstagram || hasFacebook || hasLinkedIn || hasTwitter || hasYouTube;

  const modalFooter = (
    <div className="grid grid-cols-1 sm:flex sm:items-center sm:justify-end gap-2.5 w-full">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold transition-colors cursor-pointer"
      >
        Close
      </button>
      {onSelectRental && partner.rentalPrice && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onSelectRental();
          }}
          className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B45F28] hover:bg-[#93491D] text-white text-sm font-bold transition-colors cursor-pointer"
        >
          Select This Rental (₹{partner.rentalPrice}/day)
        </button>
      )}
    </div>
  );

  return (
    <VizitoDialog
      title={businessName}
      onClose={onClose}
      footer={modalFooter}
      className="portal-migrated [&_.vizito-dialog-close]:!w-11 [&_.vizito-dialog-close]:!h-11"
    >
      <div className="space-y-5">
        {/* Banner + Identity */}
        <div className="relative h-32 sm:h-40 w-full rounded-2xl overflow-hidden bg-gradient-to-r from-[#8B421A] via-[#B45F28] to-[#6B4530]">
          {bannerUrl ? (
            <MediaImage
              kind="business"
              businessType="equipment"
              src={bannerUrl}
              name={`${businessName} Banner`}
              className="w-full h-full object-cover opacity-90"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center opacity-80">
              <Building2 className="w-14 h-14 text-white/25" aria-hidden="true" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-black/20" />
          {isVerified && (
            <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-white/95 text-slate-800 shadow-xs">
              <Award className="w-3.5 h-3.5 text-[#9C4119]" aria-hidden="true" />
              <span>Verified Rental Partner</span>
            </div>
          )}
        </div>

        {/* Identity Row */}
        <div className="flex items-start gap-3.5 -mt-10 px-2 relative z-10">
          <div className="w-20 h-20 rounded-2xl bg-white p-1.5 shadow-md border border-[#E7DDD3] shrink-0 overflow-hidden flex items-center justify-center">
            <MediaImage
              kind="business"
              businessType="equipment"
              src={logoUrl}
              name={`${businessName} Logo`}
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div className="pt-8 min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-extrabold text-slate-900 leading-snug break-words">
                {businessName}
              </h3>
              {isVerified && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  Verified
                </span>
              )}
            </div>
            {specialization && <p className="text-xs text-slate-600 font-medium">{specialization}</p>}
          </div>
        </div>

        {loading && (
          <p role="status" className="py-2 px-3 bg-[#FDF7F1] border border-[#F0DFCF] rounded-xl text-[#93491D] text-xs font-semibold">
            Loading latest business details...
          </p>
        )}

        {/* Quick Metrics */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 bg-[#FDFCFB] rounded-xl border border-[#E7DDD3] text-center">
            <span className="text-[11px] text-slate-500 block uppercase font-bold tracking-wider">
              Rating
            </span>
            {hasRatings ? (
              <>
                <div className="flex items-center justify-center gap-1 font-extrabold text-slate-900 text-sm mt-1">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" aria-hidden="true" />
                  <span>{rating}</span>
                </div>
                <span className="text-[11px] text-slate-500 block">
                  {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                </span>
              </>
            ) : (
              <span className="font-bold text-slate-700 text-xs mt-1.5 block">No reviews yet</span>
            )}
          </div>

          <div className="p-3 bg-[#FDFCFB] rounded-xl border border-[#E7DDD3] text-center">
            <span className="text-[11px] text-slate-500 block uppercase font-bold tracking-wider">
              {establishedYear ? 'Established' : 'Partner Status'}
            </span>
            <span className="font-extrabold text-slate-900 text-sm mt-1 block">
              {establishedYear || 'Active'}
            </span>
            {isVerified && (
              <span className="text-[11px] text-emerald-700 font-semibold block">Verified Hub</span>
            )}
          </div>

          <div className="p-3 bg-[#FDFCFB] rounded-xl border border-[#E7DDD3] text-center">
            <span className="text-[11px] text-slate-500 block uppercase font-bold tracking-wider">
              Delivery
            </span>
            <span className="font-extrabold text-slate-900 text-sm mt-1 block">
              {deliveryRadius ? `${deliveryRadius} km` : 'Doorstep'}
            </span>
            <span className="text-[11px] text-slate-500 block">Direct Delivery</span>
          </div>
        </div>

        {aboutText && (
          <div className="space-y-1.5">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#9C4119]" aria-hidden="true" />
              About Provider
            </h4>
            <p className="text-sm text-slate-600 leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              {aboutText}
            </p>
          </div>
        )}

        {((address && address !== 'Address on file') || phone || email) && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#9C4119]" aria-hidden="true" />
              Contact Details
            </h4>
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5 text-sm">
              {address && address !== 'Address on file' && (
                <div className="flex items-start gap-2.5 text-slate-700">
                  <MapPin className="w-4 h-4 text-[#9C4119] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-bold block text-slate-900 text-xs">Address</span>
                    <p className="text-slate-600 text-xs leading-relaxed">{address}</p>
                  </div>
                </div>
              )}
              {phone && (
                <div className="flex items-center gap-2.5 text-slate-700">
                  <Phone className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <a
                    href={`tel:${phone}`}
                    className="inline-flex items-center min-h-[44px] text-xs font-bold text-[#9C4119] hover:underline"
                  >
                    Support Helpline: {phone}
                  </a>
                </div>
              )}
              {email && (
                <div className="flex items-center gap-2.5 text-slate-700">
                  <Mail className="w-4 h-4 text-[#9C4119] shrink-0" aria-hidden="true" />
                  <a
                    href={`mailto:${email}`}
                    className="inline-flex items-center min-h-[44px] text-xs font-bold text-slate-800 hover:underline break-all"
                  >
                    {email}
                  </a>
                </div>
              )}
            </div>
          </div>
        )}

        {hasAnySocial && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#9C4119]" aria-hidden="true" />
              Website &amp; Social
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {hasWebsite && (
                <a
                  href={website.startsWith('http') ? website : `https://${website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><Globe className="w-4 h-4 text-[#9C4119]" />Website</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
              {hasFacebook && links.facebook && (
                <a
                  href={links.facebook.startsWith('http') ? links.facebook : `https://facebook.com/${links.facebook.replace(/^facebook\.com\/?/, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><SocialFacebookIcon className="w-4 h-4 text-blue-700" />Facebook</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
              {hasInstagram && links.instagram && (
                <a
                  href={links.instagram.startsWith('http') ? links.instagram : `https://instagram.com/${links.instagram.replace('@', '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><SocialInstagramIcon className="w-4 h-4 text-pink-700" />Instagram</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
              {hasLinkedIn && links.linkedin && (
                <a
                  href={links.linkedin.startsWith('http') ? links.linkedin : `https://linkedin.com/in/${links.linkedin}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><SocialLinkedInIcon className="w-4 h-4 text-sky-700" />LinkedIn</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
              {hasTwitter && links.twitter && (
                <a
                  href={links.twitter.startsWith('http') ? links.twitter : `https://x.com/${links.twitter.replace('@', '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><SocialTwitterIcon className="w-4 h-4 text-slate-900" />Twitter</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
              {hasYouTube && links.youtube && (
                <a
                  href={links.youtube.startsWith('http') ? links.youtube : `https://youtube.com/@${links.youtube}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] p-2.5 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-800"
                >
                  <span className="flex items-center gap-2"><SocialYouTubeIcon className="w-4 h-4 text-rose-700" />YouTube</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        )}

        {(hygieneText || depositText) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {hygieneText && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1">
                <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  Hygiene &amp; Sanitization
                </span>
                <p className="text-emerald-800 leading-relaxed">{hygieneText}</p>
              </div>
            )}
            {depositText && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                <span className="font-bold text-amber-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                  Deposit Policy
                </span>
                <p className="text-amber-900 leading-relaxed">{depositText}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </VizitoDialog>
  );
};

export default PartnerProfileModal;
