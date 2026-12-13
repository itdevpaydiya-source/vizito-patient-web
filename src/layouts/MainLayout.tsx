import { LocationPill } from '../presentation/components/location/LocationSheet';
import PortalScrollRestoration from './PortalScrollRestoration';
import HandoverCodeBanner from '../presentation/components/rental/HandoverCodeBanner';
import {SharedMotionLayer} from '../presentation/components/motion/Motion';
import './LayoutTheme.css';
import {BookingActivityProvider} from '../services/BookingActivityContext';
import { useState, useEffect, useRef } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { PharmacyBasketProvider } from '../services/PharmacyBasketContext';
import Sidebar from '../presentation/components/Sidebar';
import {
  Bell, Search, Menu, ChevronDown, User, Settings, Star, LogOut, ArrowLeft, Home,
  X, Loader2, Stethoscope, Building2, ChevronRight, ArrowRight, Pill, FlaskConical, HeartHandshake, Ambulance, LifeBuoy, Package, CreditCard, CalendarDays } from 'lucide-react';
import { useRole } from '../store/role/RoleContext';
import { useLanguage } from '../store/language/LanguageContext';
import { useNotifications } from '../store/notifications/NotificationsContext';
import { getProvidersApi, getPatientProfileApi, photoUrl } from '../services/patientHelper';
import { SERVICE_TILES, serviceRoute } from '../config/serviceTypes';
import { fetchLabTestsApi, type LabTestDef } from '../services/labHelper';
import { kindOf, providerRoute } from '../presentation/components/ProviderCard';
import type { ProviderItem } from '../services/types';
import type { PatientNotification } from '../services/notificationHelper';

const bellTime = (value: string) => {
  const date = new Date(value), now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const difference = Math.floor((today.getTime() - day.getTime()) / 86400000);
  if (difference === 0) return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (difference === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const BellRow = ({ item, open }: { item: PatientNotification; open: (item: PatientNotification) => Promise<void> }) => {
  const T = item.type.includes('ambulance') ? Ambulance : item.type.includes('lab') ? FlaskConical : item.type.includes('support') ? LifeBuoy : item.type.includes('payment') ? CreditCard : item.type.includes('pharmacy') ? Package : CalendarDays;
  return <button disabled={!item.target_path} onClick={() => void open(item)} className={`w-full min-h-[70px] px-3 py-2.5 text-left grid grid-cols-[40px_1fr_auto] gap-3 items-center disabled:cursor-default ${item.unread ? 'bg-teal-50/70' : 'bg-white'}`}>
    <span className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 grid place-items-center"><T className="w-5 h-5" /></span>
    <span className="min-w-0"><strong className="block text-xs text-slate-900 truncate">{item.title}</strong><small className="block text-[11px] text-slate-500 mt-1 truncate">{item.message}</small></span>
    <span className="flex items-center gap-2"><time className="text-[10px] text-slate-500 whitespace-nowrap" dateTime={item.created_at}>{bellTime(item.created_at)}</time>{item.unread && <i className="w-2 h-2 rounded-full bg-orange-500" aria-label="Unread" />}</span>
  </button>;
};

const MainLayout = () => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const { role } = useRole();
  const navigate = useNavigate();
  const location = useLocation();
  // S8: re-mount the page on a new notification (screens without live reload) or when a notification opens it.
  const [pageKey, setPageKey] = useState(0);
  useEffect(() => { const on = () => setPageKey((k) => k + 1); window.addEventListener('vizito:page-refresh', on); return () => window.removeEventListener('vizito:page-refresh', on); }, []);
  const notifMark = String((location.state as { fromNotification?: number } | null)?.fromNotification || '');
  const { t } = useLanguage();
  const { unreadCount, bellItems, loading: notificationsLoading, markAllRead, markRead } = useNotifications();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const isDashboard = location.pathname === '/dashboard' || location.pathname === '/';

  // Global Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ProviderItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  // Lab tests are searchable too ("CBC", "thyroid"): loaded once, matched as the patient types.
  const [labTests, setLabTests] = useState<LabTestDef[]>([]);
  useEffect(() => { fetchLabTestsApi().then(setLabTests).catch(() => setLabTests([])); }, []);
  const testResults = searchQuery.trim().length >= 2
    ? labTests.filter((x) => `${x.name} ${x.short_name || ''} ${x.code}`.toLowerCase().includes(searchQuery.trim().toLowerCase())).slice(0, 4)
    : [];

  const userString = localStorage.getItem('vizito_user');
  let loggedInUserName = '';
  if (userString) {
    try {
      const user = JSON.parse(userString);
      loggedInUserName = user?.fullName || user?.full_name || '';
    } catch (e) {
      console.error(e);
    }
  }

  // Neutral fallback only — never a fabricated person's name. The real name comes from the session
  // (set at login and refreshed from /patients/me by the dashboard/profile screens).
  const displayName = loggedInUserName || 'Patient';
  // The patient's own photo in the top bar; refreshed when it changes on the profile page (NEW-07).
  const [topPhoto, setTopPhoto] = useState('');
  useEffect(() => {
    let live = true;
    const load = () => { getPatientProfileApi().then((p) => { if (live) setTopPhoto(photoUrl(p?.profilePicture)); }).catch(() => { /* initials stay */ }); };
    load();
    window.addEventListener('vizito-profile-changed', load);
    window.addEventListener('vizito-auth-changed', load);
    return () => { live = false; window.removeEventListener('vizito-profile-changed', load); window.removeEventListener('vizito-auth-changed', load); };
  }, []);

  const getInitials = (name: string) => {
    if (!name) return 'VI';
    const parts = name.split(' ');
    if (parts.length >= 2) {
      return (parts[0][0] + (parts[1][0] || '')).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  // Live search debounced query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const list = await getProvidersApi(undefined, searchQuery.trim());
        setSearchResults(list);
      } catch (err) {
        console.error('Search failed:', err);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Close search dropdown on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(e.target as Node)) setIsNotificationsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setIsSearchOpen(false); setIsNotificationsOpen(false); }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (searchQuery.trim()) {
      setIsSearchOpen(false);
      navigate(`/healthcare-services?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const matchingServices = searchQuery.trim()
    ? SERVICE_TILES.filter(
        (s) =>
          s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.shortDesc.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : [];

  const doctorResults = searchResults.filter(
    (p) => p.serviceId === 'doctor' || (p.specialtyOrType || '').toLowerCase().includes('physician') || (p.specialtyOrType || '').toLowerCase().includes('doctor') || (p.subtitle || '').toLowerCase().includes('speciali') || !(p.subtitle || '').toLowerCase().includes('hospital')
  );
  const hospitalResults = searchResults.filter(
    (p) => p.serviceId === 'hospital' || (p.specialtyOrType || '').toLowerCase().includes('hospital') || (p.specialtyOrType || '').toLowerCase().includes('clinic') || (p.subtitle || '').toLowerCase().includes('hospital') || (p.subtitle || '').toLowerCase().includes('clinic')
  );

  return (
    <BookingActivityProvider><div className="patient-app-layout flex h-dvh overflow-hidden relative" style={{ fontFamily: "var(--font-sans)" }}>
      <a href="#main-content" className="vz-skip-link">Skip to main content</a>

      <PortalScrollRestoration/><SharedMotionLayer/>
      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <Sidebar isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />

      {/* Main Content Area */}
      <div className="patient-content flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <header className="patient-header min-h-16 bg-white border-b border-slate-200 flex items-center justify-between px-3 sm:px-6 relative z-30 shrink-0">

          <div className="flex items-center gap-1.5 sm:gap-3 flex-1 min-w-0">
            {/* Hamburger - mobile only */}
            <button
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] p-2 -ml-1 text-slate-600 hover:bg-slate-100 rounded-xl lg:hidden transition-colors shrink-0"
              aria-label="Open navigation"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Back */}
            {!isDashboard && (
              <button
                onClick={() => {
                  if (window.history.state && window.history.state.idx > 0) navigate(-1);
                  else navigate('/dashboard');
                }}
                data-tooltip="Go back"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer shrink-0"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}

            {/* Home (desktop/tablet; mobile uses sidebar drawer + logo) */}
            {!isDashboard && (
              <button
                onClick={() => navigate('/dashboard')}
                data-tooltip="Go to Dashboard"
                className="hidden sm:inline-flex items-center justify-center min-w-[44px] min-h-[44px] p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                aria-label="Home"
              >
                <Home className="w-5 h-5" />
              </button>
            )}

            {/* Mobile Search Shortcut */}
            <button
              type="button"
              onClick={() => navigate('/healthcare-services')}
              className="md:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer shrink-0"
              aria-label="Search care services"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Location (Swiggy-style pill): area + city/PIN, opens the location sheet */}
            <LocationPill />

            {/* Search Bar */}
            <div ref={searchContainerRef} className="relative max-w-md w-full hidden md:block">
              <form onSubmit={handleSearchSubmit} className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onFocus={() => setIsSearchOpen(true)}
                  aria-label="Search Vizito"
                  placeholder="Search doctors, hospitals, labs, tests (e.g. CBC), pharmacies…"
                  className="w-full pl-9 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition-all shadow-2xs"
                />
                {isSearching ? (
                  <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-teal-600 animate-spin" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </form>

              {/* Search Live Results Dropdown */}
              {isSearchOpen && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 mt-2 bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150 max-h-[460px] overflow-y-auto">
                  {isSearching && searchResults.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-600" /> Searching healthcare database...
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {/* Services matches */}
                      {matchingServices.length > 0 && (
                        <div className="p-2">
                          <p className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">Services</p>
                          {matchingServices.map((svc) => (
                            <button
                              key={svc.id}
                              onClick={() => {
                                setIsSearchOpen(false);
                                navigate(serviceRoute(svc.id));
                              }}
                              className="w-full text-left px-3 py-2 rounded-xl hover:bg-teal-50/60 flex items-center justify-between group transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-lg">{svc.emoji}</span>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-800 group-hover:text-teal-700 truncate">{svc.name}</p>
                                  <p className="text-[10px] text-slate-400 truncate">{svc.shortDesc}</p>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold text-teal-600 opacity-0 group-hover:opacity-100 transition-opacity">Book &rarr;</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Lab tests */}
                      {testResults.length > 0 && (
                        <div className="p-2">
                          <p className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">Lab tests</p>
                          {testResults.map((tt) => (
                            <button key={tt.code} onClick={() => { setIsSearchOpen(false); navigate(`/lab-tests?test=${encodeURIComponent(tt.code)}`); }}
                              className="w-full text-left px-3 py-2 rounded-xl hover:bg-teal-50/60 flex items-center gap-2.5 group transition-colors">
                              <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 border border-teal-100"><FlaskConical className="w-4 h-4" /></span>
                              <span className="min-w-0"><span className="block text-xs font-bold text-slate-800 group-hover:text-teal-700 truncate">{tt.name}</span>
                                <span className="block text-[10px] text-slate-400 truncate">{[tt.specimen_type, tt.fasting_hours ? `${tt.fasting_hours} h fasting` : null].filter(Boolean).join(' · ')}</span></span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Providers (Doctors & Hospitals) */}
                      {searchResults.length > 0 ? (
                        <div className="p-2">
                          <p className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                            Doctors & Healthcare Providers ({searchResults.length})
                          </p>
                          {searchResults.map((p) => {
                            // serviceId is the search scope (empty here); the provider's own type is specialtyOrType.
                            // What kind of business this is decides where "Book" goes (a lab is not a doctor).
                            const kind = kindOf(p);
                            const isPharmacy = kind === 'pharmacy';
                            const isDoctor = kind === 'doctor';
                            return (
                              <button
                                key={p.id}
                                onClick={() => {
                                  setIsSearchOpen(false);
                                  // A pharmacy is ordered from, not booked.
                                  navigate(providerRoute(p));
                                }}
                                className="w-full text-left px-3 py-2 rounded-xl hover:bg-teal-50/60 flex items-center justify-between group transition-colors"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 border border-teal-100 font-black text-xs">
                                    {isPharmacy ? <Pill className="w-4 h-4" /> : kind === 'lab' ? <FlaskConical className="w-4 h-4" /> : kind === 'homecare' ? <HeartHandshake className="w-4 h-4" /> : isDoctor ? <Stethoscope className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-800 group-hover:text-teal-700 truncate">{p.name}</p>
                                    <p className="text-[10px] text-slate-400 capitalize truncate">
                                      {p.specialtyOrType || (isDoctor ? 'Doctor' : 'Hospital')}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold text-teal-600 opacity-0 group-hover:opacity-100 transition-opacity">
                                  {isPharmacy ? 'Order' : kind === 'lab' ? 'Book tests' : kind === 'homecare' ? 'Book care' : 'Book slot'} &rarr;
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : null}

                      {/* No Results at all */}
                      {matchingServices.length === 0 && searchResults.length === 0 && testResults.length === 0 && !isSearching && (
                        <div className="p-6 text-center">
                          <p className="text-xs font-bold text-slate-700">No matching providers or services</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">Try searching with a doctor name, hospital, or specialty.</p>
                        </div>
                      )}

                      {/* View All Footer */}
                      <div className="p-2 bg-slate-50/80">
                        <button
                          onClick={() => handleSearchSubmit()}
                          className="w-full py-2 text-center text-xs font-bold text-teal-700 hover:text-teal-800 hover:bg-white rounded-xl transition-all flex items-center justify-center gap-1.5 border border-transparent hover:border-slate-200"
                        >
                          <span>View all results for &ldquo;{searchQuery}&rdquo;</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Notification Bell — badge is the real unread count from the backend feed. */}
            <div className="relative" ref={notificationsRef}>
              <button data-tooltip="Notifications" onClick={() => setIsNotificationsOpen(v => !v)} className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-full transition-colors cursor-pointer" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={isNotificationsOpen} aria-haspopup="dialog">
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && <span className="absolute top-0.5 right-0.5 min-w-[20px] h-[20px] px-1 bg-rose-600 rounded-full border-2 border-white flex items-center justify-center shadow-sm"><span className="text-xs font-bold text-white leading-none">{unreadCount > 99 ? '99+' : unreadCount}</span></span>}
              </button>
              {isNotificationsOpen&&<section role="dialog" aria-label="Recent notifications" className="vz-dialog-popover absolute right-0 mt-2 w-[min(380px,calc(100vw-24px))] max-sm:fixed max-sm:left-3 max-sm:right-3 max-sm:top-16 max-sm:mt-0 max-sm:w-auto max-sm:max-h-[75vh] max-sm:overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden">
                <header className="flex items-center justify-between px-4 py-3 border-b border-slate-100"><strong className="text-sm text-slate-900">Notifications {unreadCount>0&&<span className="text-orange-700 font-semibold">({unreadCount} unread)</span>}</strong><button disabled={!unreadCount} onClick={()=>void markAllRead()} className="min-h-11 px-2 text-xs font-bold text-teal-700 disabled:opacity-40">Mark all as read</button></header>
                <div className="max-h-[410px] overflow-y-auto divide-y divide-slate-100">{notificationsLoading&&!bellItems.length?<p className="p-6 text-center text-sm text-slate-500">Loading notifications…</p>:bellItems.length?bellItems.map(n=><BellRow key={n.id} item={n} open={async item=>{if(item.unread)await markRead(item.id);if(item.target_path){setIsNotificationsOpen(false);navigate(item.target_path,{state:{fromNotification:Date.now()}});}}}/>):<p className="p-7 text-center text-sm text-slate-500">No notifications yet.</p>}</div>
                <button onClick={()=>{setIsNotificationsOpen(false);navigate('/notifications');}} className="w-full min-h-12 bg-slate-50 text-sm font-bold text-slate-800 hover:bg-teal-50">View all notifications &rarr;</button>
              </section>}
            </div>

            <div className="w-px h-6 bg-slate-200 hidden sm:block" />

            {/* Patient Profile Dropdown Trigger */}
            <div className="relative">
              <button type="button" data-tooltip="Account menu" aria-label="Patient profile menu" aria-expanded={isProfileMenuOpen}
                onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                className="flex items-center gap-2 min-h-[44px] cursor-pointer group hover:bg-slate-50 p-1 sm:p-1.5 rounded-xl transition-all"
              >
                <div className="w-9 h-9 rounded-full bg-slate-200 overflow-hidden shrink-0 ring-2 ring-white shadow-sm">
                  {topPhoto ? (
                    <img src={topPhoto} alt="" className="w-full h-full object-cover" onError={() => setTopPhoto('')} />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-teal-600 to-teal-800 flex items-center justify-center">
                      <span className="text-white text-xs font-bold">
                        {getInitials(displayName)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="hidden sm:block text-right select-none">
                  <p className="text-sm font-bold text-slate-800 leading-none">
                    {displayName}
                  </p>
                  <p className="text-xs text-teal-700 leading-none mt-1 font-semibold">
                    Patient Profile
                  </p>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-500 hidden sm:block" />
              </button>

              {isProfileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30 cursor-default"
                    onClick={() => setIsProfileMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="vz-dialog-popover absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 z-40"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => { setIsProfileMenuOpen(false); navigate('/profile'); }}
                      className="w-full min-h-11 text-left px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <User className="w-4 h-4 text-slate-500" /> Profile &amp; Account
                    </button>

                    <button
                      onClick={() => { setIsProfileMenuOpen(false); navigate('/settings'); }}
                      className="w-full min-h-11 text-left px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <Settings className="w-4 h-4 text-slate-500" /> {t("Settings")}
                    </button>

                    <button onClick={()=>{setIsProfileMenuOpen(false);navigate('/reviews');}} className="w-full min-h-11 text-left px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer transition-colors"><Star className="w-4 h-4 text-slate-500"/>Ratings &amp; Reviews</button>
                    <div className="border-t border-slate-100 my-1" />

                    <button
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        localStorage.removeItem('vizito_user');
                        localStorage.removeItem('vizito_token');
                        navigate('/auth/login');
                      }}
                      className="w-full min-h-11 text-left px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-4 h-4 text-rose-600" /> {t("Sign Out")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Page Content */}
        <main id="main-content" tabIndex={-1} className="vz-main flex-1 overflow-y-auto overflow-x-hidden">
          <div key={location.pathname} className="w-full min-w-0 vz-route-stage">
            <HandoverCodeBanner />
            <PharmacyBasketProvider><Outlet key={`${pageKey}:${notifMark}`} /></PharmacyBasketProvider>
          </div>
        </main>
      </div>
    </div></BookingActivityProvider>
  );
};

export default MainLayout;
