import { branchAddress } from '../../../services/branchAddress';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import {
  ArrowRight,
  MapPin,
  Star,
  Video,
  Clock,
  Building2,
  Stethoscope,
  FlaskConical,
  Home,
  Pill,
  Package,
  Ambulance,
  Droplet,
  ShieldCheck,
  Calendar,
  Truck,
  AlertCircle,
  type LucideIcon,
} from 'lucide-react';
import {exploreAssets} from '../../../assets/explore';
import {mediaUrl, pickBusinessImage} from '../../../services/businessImage';
import {kindOf,providerRoute,providerDistance,type ProviderKind} from '../../components/ProviderCard';
import FavoriteButton from '../../components/FavoriteButton';
import MediaImage from '../../components/MediaImage';
import {formatDistance,type SearchArea} from '../../../services/location';
import type {ProviderItem} from '../../../services/types';
import {startingFee,providerMeta} from './exploreProviders';

function ExplorePhoto({provider: p}: {provider: ProviderItem}) {
  const kind = kindOf(p);
  const [failed, setFailed] = useState<string | null>(null);
  // Business image rule: a branch photo > uploaded cover > uploaded logo (doctors: their portrait).
  const src = (kind === 'doctor' ? mediaUrl(p.logo) : pickBusinessImage({branch: p.org?.locations?.find(l => l.photo_url)?.photo_url, cover: p.coverUrl, logo: p.logo})) || undefined;
  const real = src && failed !== src;

  const objects = {
    doctor: exploreAssets.fallbacks.doctor,
    hospital: exploreAssets.fallbacks.hospital,
    lab: exploreAssets.fallbacks.lab,
    homecare: exploreAssets.fallbacks.homecare,
    pharmacy: exploreAssets.fallbacks.pharmacy,
    equipment: exploreAssets.fallbacks.equipment,
    ambulance: exploreAssets.fallbacks.ambulance,
    bloodbank: exploreAssets.fallbacks.bloodbank,
  };
  const fallback = objects[kind as keyof typeof objects];
  const absolute = src || '';

  return (
    <div className="explore-card-media">
      {real ? (
        <img
          src={absolute}
          alt={p.name}
          className="explore-media-img"
          loading="lazy"
          onError={() => setFailed(src)}
          onLoad={e => {
            if (e.currentTarget.naturalWidth < 48 || e.currentTarget.naturalHeight < 48) {
              setFailed(src);
            }
          }}
        />
      ) : fallback ? (
        <img
          src={fallback}
          alt={`${providerMeta[kind].label}`}
          className="explore-media-img"
          loading="lazy"
        />
      ) : (
        <MediaImage kind="business" name={p.name} className="explore-initials" />
      )}
    </div>
  );
}

const icons: Record<ProviderKind, LucideIcon> = {
  doctor: Stethoscope,
  hospital: Building2,
  lab: FlaskConical,
  homecare: Home,
  pharmacy: Pill,
  equipment: Package,
  ambulance: Ambulance,
  bloodbank: Droplet,
  other: Building2,
};

interface ServiceChip {
  label: string;
  icon: LucideIcon;
  tone: 'green' | 'blue' | 'teal' | 'red';
}

function getServiceChips(p: ProviderItem, kind: ProviderKind): ServiceChip[] {
  // Only claims the provider's own data supports: a mode/service chip appears when the record says so.
  if (kind === 'doctor') {
    const chips: ServiceChip[] = [];
    if (p.inClinicFee != null) chips.push({label: 'In-clinic', icon: Stethoscope, tone: 'green'});
    if (p.videoFee != null) chips.push({label: 'Online video', icon: Video, tone: 'blue'});
    return chips;
  }
  if (kind === 'lab') {
    // Home collection depends on the patient's PIN, which this card does not know.
    return [{label: 'Lab visit', icon: FlaskConical, tone: 'blue'}];
  }
  if (kind === 'pharmacy') {
    return [
      {label: 'Medicines', icon: Pill, tone: 'green'},
      {label: 'Health products', icon: ShieldCheck, tone: 'blue'},
    ];
  }
  if (kind === 'hospital') {
    return [
      {label: 'OPD', icon: Building2, tone: 'green'},
      ...(p.org?.departments?.length ? [{label: 'Specialist care', icon: Stethoscope, tone: 'blue'} as ServiceChip] : []),
      // Never tell a patient a hospital takes emergencies unless the hospital said so.
      ...(p.hospital?.emergency_24x7 ? [{label: '24×7 Emergency', icon: AlertCircle, tone: 'red'} as ServiceChip] : []),
    ];
  }
  if (kind === 'ambulance') {
    return [
      {label: 'Emergency transport', icon: Ambulance, tone: 'red'},
    ];
  }
  if (kind === 'bloodbank') {
    return [
      {label: 'Blood requests', icon: Droplet, tone: 'red'},
    ];
  }
  if (kind === 'equipment') {
    return [
      {label: 'Equipment rental', icon: Package, tone: 'green'},
    ];
  }
  if (kind === 'homecare') {
    return [
      {label: 'At-home care', icon: Home, tone: 'blue'},
    ];
  }
  return [{label: 'Verified provider', icon: ShieldCheck, tone: 'green'}];
}

function getPriceInfo(p: ProviderItem, kind: ProviderKind, fee: number | null) {
  if (kind === 'doctor') {
    const val = fee || p.inClinicFee || p.videoFee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}` : 'See fees',
      label: 'Consultation fee',
    };
  }
  if (kind === 'lab') {
    const val = fee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}` : 'See tests',
      label: val ? 'Tests start from' : 'Prices per test',
    };
  }
  if (kind === 'pharmacy') {
    return {
      price: 'Order',
      label: 'Prices shown per medicine',
    };
  }
  if (kind === 'hospital') {
    const val = fee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}` : 'Ask for price',
      label: val ? 'Consultation starts from' : 'Confirmed before you book',
    };
  }
  if (kind === 'ambulance') {
    const val = fee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}` : 'Ask for price',
      label: val ? 'Emergency dispatch' : 'Confirmed before you book',
    };
  }
  if (kind === 'bloodbank') {
    return {
      price: 'Request',
      label: 'Charges confirmed by the blood bank',
    };
  }
  if (kind === 'equipment') {
    const val = fee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}/mo` : 'Ask for price',
      label: val ? 'Rental starts from' : 'Confirmed before you book',
    };
  }
  if (kind === 'homecare') {
    const val = fee || 0;
    return {
      price: val ? `₹${val.toLocaleString('en-IN')}` : 'Ask for price',
      label: val ? 'Daily care starts from' : 'Confirmed before you book',
    };
  }
  return {
    price: fee ? `₹${fee.toLocaleString('en-IN')}` : 'Consultation',
    label: 'Starts from',
  };
}

function getAvailability(kind: ProviderKind) {
  if (kind === 'doctor') {
    return {icon: Calendar, text: 'Pick a time when you book'};
  }
  if (kind === 'lab') {
    return {icon: Calendar, text: 'Collection options shown when you book'};
  }
  if (kind === 'pharmacy') {
    return {icon: Truck, text: 'Pickup or delivery shown at checkout'};
  }
  if (kind === 'hospital') {
    return {icon: Calendar, text: 'See OPD days and times'};
  }
  if (kind === 'ambulance') {
    return {icon: Clock, text: 'Request and track the ambulance'};
  }
  if (kind === 'equipment') {
    return {icon: Package, text: 'Delivery options shown when you rent'};
  }
  if (kind === 'bloodbank') {
    return {icon: Droplet, text: 'Request blood from this bank'};
  }
  if (kind === 'homecare') {
    return {icon: Calendar, text: 'Choose a visit date when you book'};
  }
  return {icon: Calendar, text: 'Available today'};
}

function getActionLabel(kind: ProviderKind, defaultAction: string) {
  if (kind === 'doctor') return 'Book appointment';
  if (kind === 'lab') return 'Book test';
  if (kind === 'pharmacy') return 'Order medicines';
  if (kind === 'hospital') return 'View details';
  if (kind === 'ambulance') return 'Book ambulance';
  if (kind === 'bloodbank') return 'Request blood';
  if (kind === 'equipment') return 'Rent equipment';
  if (kind === 'homecare') return 'Request care';
  return defaultAction;
}

export default function ExploreProviderCard({
  provider: p,
  area,
}: {
  provider: ProviderItem;
  area: SearchArea | null;
}) {
  const kind = kindOf(p);
  const meta = providerMeta[kind];
  const Icon = icons[kind] || Building2;
  const rawFee = startingFee(p);
  const distance = providerDistance(p, area);

  // Distance calculation
  const distanceMetres = distance?.metres ?? (p.nearestKm != null ? p.nearestKm * 1000 : null);
  const distFormatted = distanceMetres != null ? formatDistance(distanceMetres) : null;

  // Nearest branch/clinic address; any part the business filled (area, street, city, PIN), else the profile city.
  const location = p.org?.locations[0];
  const locWhere = branchAddress(location);
  const where = locWhere || p.address || p.city;

  const friendly: Record<string, string> = {
    pharmacy: 'Pharmacy and wellness products',
    ambulance: 'Ambulance & emergency transport',
    equipment: 'Medical equipment & surgical rental',
    rental: 'Medical equipment rental',
    bloodbank: 'Blood bank & donor registry',
    homecare: 'Home healthcare & nursing care',
    hospitaladmin: 'Multi-speciality hospital',
    clinicowner: 'Healthcare clinic',
    diagnostics: 'Diagnostic laboratory',
    doctor: 'Doctor',
  };

  const type = p.specialization || p.specialtyOrType || p.subtitle || p.partnerType;
  const friendlyType = type
    ? friendly[type.toLowerCase().replace(/[\s_-]+/g, '')] ||
      type.replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase())
    : meta.label;

  const subtitle =
    kind === 'doctor'
      ? [p.specialization || friendlyType, p.qualification, p.experienceYears ? `${p.experienceYears} yrs exp` : null]
          .filter(Boolean)
          .join(' · ')
      : kind === 'hospital'
      ? p.org?.departments.map(d => d.name).slice(0, 2).join(', ') || 'Multi-speciality hospital'
      : friendlyType;

  // Consistent rating format (e.g. 4.6 (120 reviews))
  const hasRating = !!(p.rating && p.rating.count > 0);
  const ratingAverage = hasRating ? p.rating!.average.toFixed(1) : '';
  const reviewCount = hasRating ? p.rating!.count : 0;

  const chips = getServiceChips(p, kind);
  const priceInfo = getPriceInfo(p, kind, rawFee);
  const availability = getAvailability(kind);
  const AvailIcon = availability.icon;
  const actionLabel = getActionLabel(kind, meta.action);

  return (
    <article
      className={`explore-provider-card explore-type-${kind} motion-hover-card`}
      aria-label={`${p.name}, ${meta.label}`}
    >
      {/* Clean Photo Banner - NO bottom clutter overlays on image */}
      <div className="explore-card-banner">
        <ExplorePhoto key={`${p.id}:${p.logo || ''}`} provider={p} />

        {/* Floating overlays: Category tag top-left & Heart button top-right */}
        <div className="explore-banner-overlay-top">
          <span className="explore-card-type-tag">
            <Icon />
            <span>{meta.label}</span>
          </span>
          <div className="explore-fav-wrap">
            <FavoriteButton partnerId={p.id} name={p.name} />
          </div>
        </div>
      </div>

      {/* Structured Card Content */}
      <div className="explore-card-content">
        <div className="explore-card-main-info">
          <h2 className="explore-card-title" title={p.name}>{p.name}</h2>
          {subtitle && <p className="explore-card-subtitle" title={subtitle}>{subtitle}</p>}

          {/* Rating and Distance placed cleanly below name & subtitle */}
          <div className="explore-card-metrics">
            <span className="explore-metric-rating">
              {hasRating ? <><Star className="explore-star-gold" />
              <strong>{ratingAverage}</strong>
              <span className="explore-review-count">({reviewCount} review{reviewCount === 1 ? '' : 's'})</span></> : <span className="explore-review-count">New on Vizito</span>}
            </span>

            {where && (
              <span className="explore-metric-location" title={where}>
                <MapPin />
                <span>{where}{distFormatted ? ` · ${distFormatted}` : ''}</span>
              </span>
            )}
          </div>
        </div>

        {/* Service / Consultation Mode Chips */}
        {chips.length > 0 && (
          <div className="explore-service-chips" aria-label="Service options">
            {chips.map(chip => {
              const ChipIcon = chip.icon;
              return (
                <span className={`explore-service-chip chip-${chip.tone}`} key={chip.label}>
                  <ChipIcon />
                  {chip.label}
                </span>
              );
            })}
          </div>
        )}

        {/* Pricing and Single Clear Call-To-Action */}
        <div className="explore-card-pricing-row">
          <div className="explore-pricing-box">
            <strong className="explore-price-amount">{priceInfo.price}</strong>
            <span className="explore-price-description">{priceInfo.label}</span>
          </div>

          <div className="explore-cta-box">
            {p.pause ? (
              <button className="explore-primary explore-btn-paused" disabled>
                Bookings paused
              </button>
            ) : (
              <Link className="explore-cta-btn" to={providerRoute(p)}>
                {actionLabel}
                <ArrowRight />
              </Link>
            )}
          </div>
        </div>

        {/* Availability / Next slot bottom row */}
        <div className="explore-availability-row">
          <AvailIcon />
          <span>{availability.text}</span>
        </div>
      </div>
    </article>
  );
}
