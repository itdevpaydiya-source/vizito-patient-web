import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Mic, MicOff, Video, VideoOff, FileText, PhoneOff,
  MoreVertical, Calendar, User, Upload, Wifi, CheckCircle2, ShieldCheck,
  Paperclip, X
} from 'lucide-react';
import { doctorName, type DoctorBooking } from '../bookings/doctorAppointmentsData';
import './VideoConsultation.css';
import { useVideoCall } from './useVideoCall';
import { formatTime } from '../../../utils/dateFormat';

// "2026-11-20" + "12:00" -> "Fri, 20 Nov 2026 | 12:00 PM" (ranges like "9:30 AM – 9:45 AM" pass through).
const niceWhen = (date?: string | null, slot?: string | null, sep = ' | '): string => {
  const d = date && /^\d{4}-\d{2}-\d{2}/.test(date)
    ? new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : date || '';
  const t = slot && /^\d{1,2}:\d{2}(:\d{2})?$/.test(slot) ? formatTime(slot) : slot || '';
  return [d, t].filter(Boolean).join(sep);
};

interface VideoInConsultationProps {
  booking: DoctorBooking;
  roomName: string;
  onEndCall: () => void;
  attachedReports?: { id: string; name: string; size?: string }[];
  onAddReport?: (report: { id: string; name: string; size?: string }) => void;
  onRemoveReport?: (id: string) => void;
}

export const VideoInConsultation: React.FC<VideoInConsultationProps> = ({
  booking: b,
  onEndCall,
}) => {
  const d = b.provider?.doctor;

  // Tabs in right panel
  const [activeTab, setActiveTab] = useState<'details' | 'notes'>('details');
  // Personal notes stay in this browser only (nothing is sent to the doctor).
  const notesKey = `vizito_video_notes_${b.id}`;
  const [notesText, setNotesText] = useState<string>(() => { try { return localStorage.getItem(notesKey) || ''; } catch { return ''; } });
  const [notesSaved, setNotesSaved] = useState<string>('');

  // Built-in 1:1 call (WebRTC); the doctor's side places it.
  const call = useVideoCall({ bookingId: b.id, enabled: true });
  const remoteRef = useRef<HTMLVideoElement>(null);
  const pipVideoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (remoteRef.current) remoteRef.current.srcObject = call.remote; }, [call.remote]);
  useEffect(() => { if (pipVideoRef.current) pipVideoRef.current.srcObject = call.local; }, [call.local]);
  useEffect(() => { if (call.status === 'ended') { const t = window.setTimeout(onEndCall, 2500); return () => window.clearTimeout(t); } }, [call.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Call timer: counts only while connected.
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  useEffect(() => {
    if (call.status !== 'connected') return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [call.status]);
  const formatTimer = (t: number) => [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':');
  const [confirmEndOpen, setConfirmEndOpen] = useState<boolean>(false);
  const statusText: Record<string, string> = {
    preparing: 'Starting your camera…', waiting: 'Waiting for the doctor to connect…', connecting: 'Connecting to the doctor…',
    reconnecting: 'Connection dropped. Reconnecting…', 'not-started': 'The doctor has not started the call yet.', ended: 'The call has ended.', error: '',
  };

  const patientName = b.patientName || 'You';
  const docDisplayName = doctorName(b) || 'Your doctor';
  const docRating = d?.rating != null && Number(d.review_count) > 0 ? `${d.rating.toFixed(1)} (${d.review_count} reviews)` : null;


  return (
    <div className="video-consult-page">
      {/* Breadcrumb */}
      <nav className="video-breadcrumb" aria-label="Breadcrumb">
        <Link to="/dashboard">Home</Link>
        <span className="sep">›</span>
        <Link to="/find-doctors">Doctors</Link>
        <span className="sep">›</span>
        <span>Video consultation</span>
        <span className="sep">›</span>
        <span>{docDisplayName}</span>
        <span className="sep">›</span>
        <span className="current">In consultation</span>
      </nav>

      {/* Main 2-column In-Call Layout */}
      <div className="video-in-call-layout">
        {/* Left: Video Stage Area */}
        <div className="video-stage-container">
          {/* Top Overlays */}
          <div className="video-overlay-top">
            {/* Top Left: Doctor Info Badge */}
            <div className="video-overlay-doctor-badge">
              {d?.photo_url && <img
                src={d?.photo_url || undefined}
                alt={docDisplayName}
              />}
              <div>
                <div className="name">{docDisplayName}</div>
                <div className="sub">{b.timeSlot || 'Video consultation'}</div>
              </div>
            </div>

            {/* Top Right: Connection & Call Timer */}
            <div className="video-overlay-stats">
              {call.quality && <div className="video-timer-pill"><Wifi className="w-3.5 h-3.5" /><span>{call.quality === 'good' ? 'Good' : call.quality === 'fair' ? 'Fair' : 'Poor'} connection</span></div>}
              <div className="video-timer-pill">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>{formatTimer(elapsedSeconds)}</span>
              </div>
            </div>
          </div>

          {/* Doctor's video */}
          <video ref={remoteRef} autoPlay playsInline className="video-iframe-embed" style={{ objectFit: 'cover', background: '#0f172a', display: call.remote ? 'block' : 'none' }} />
          {(!call.remote || call.status !== 'connected') && (
            <div className="video-iframe-embed" role="status" style={{ display: 'grid', placeItems: 'center', background: '#0f172a', color: '#e2e8f0', textAlign: 'center', padding: 24 }}>
              <div>
                <p style={{ fontSize: 16, fontWeight: 700 }}>{call.status === 'error' ? 'Could not join the call' : statusText[call.status]}</p>
                {call.message && <p style={{ fontSize: 13, marginTop: 6, color: '#cbd5e1' }}>{call.message}</p>}
                {call.status === 'error' && <button type="button" onClick={call.retry} style={{ marginTop: 12, padding: '8px 16px', borderRadius: 10, background: '#ea580c', color: '#fff', fontWeight: 700 }}>Try again</button>}
              </div>
            </div>
          )}
          {call.status === 'connected' && !call.peerMedia.cam && <div className="video-overlay-note" style={{ position: 'absolute', top: '50%', left: 0, right: 0, textAlign: 'center', color: '#e2e8f0', fontWeight: 700 }}>The doctor’s camera is off</div>}

          {/* Your camera */}
          <div className="video-pip-preview">
            <video ref={pipVideoRef} autoPlay playsInline muted style={{ visibility: call.camOn ? 'visible' : 'hidden' }} />
            <div className="video-pip-label"><span>{patientName}{call.micOn ? '' : ' · muted'}</span></div>
          </div>

          {/* Controls */}
          <div className="video-bottom-controls-bar">
            <button type="button" className="video-ctrl-btn" aria-pressed={!call.micOn} onClick={call.toggleMic} title={call.micOn ? 'Mute' : 'Unmute'}>
              {call.micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}<span>{call.micOn ? 'Mute' : 'Unmute'}</span>
            </button>
            <button type="button" className="video-ctrl-btn" aria-pressed={!call.camOn} onClick={call.toggleCam} title={call.camOn ? 'Turn camera off' : 'Turn camera on'}>
              {call.camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}<span>Camera</span>
            </button>
            <button type="button" onClick={() => setConfirmEndOpen(true)} className="video-ctrl-btn end" title="Leave the call">
              <PhoneOff className="w-4 h-4 mr-1 inline" /><span>Leave call</span>
            </button>
          </div>
        </div>

        {/* Right: Side Panel with Tabs */}
        <aside className="video-sidebar-panel">
          <div className="video-sidebar-tabs">
            <button
              type="button"
              className={`video-sidebar-tab ${activeTab === 'details' ? 'active' : ''}`}
              onClick={() => setActiveTab('details')}
            >
              Appointment details
            </button>
            <button
              type="button"
              className={`video-sidebar-tab ${activeTab === 'notes' ? 'active' : ''}`}
              onClick={() => setActiveTab('notes')}
            >
              Shared notes
            </button>
          </div>

          <div className="video-sidebar-content">
            {activeTab === 'details' ? (
              <>
                {/* Doctor Mini Card */}
                <div className="video-doctor-profile" style={{ marginBottom: '10px', paddingBottom: '12px' }}>
                  {d?.photo_url && <img
                    src={d?.photo_url || undefined}
                    alt={docDisplayName}
                    className="video-doctor-avatar"
                    style={{ width: '60px', height: '60px' }}
                  />}
                  <div className="video-doctor-meta">
                    <h2 style={{ fontSize: '15px' }}>{docDisplayName}</h2>
                    <p className="quals">{d?.qualification || ''}</p>
                    <p className="spec">{d?.speciality || ''}</p>
                    {docRating && (
                      <span className="video-rating-pill">
                        ★ {docRating}
                      </span>
                    )}
                  </div>
                </div>

                {/* Details List */}
                <div className="video-details-list">
                  <div className="video-detail-item">
                    <Calendar className="icon" />
                    <div>
                      <div className="label">Scheduled time</div>
                      <div className="value">
                        {niceWhen(b.appointmentDate, b.timeSlot)}
                      </div>
                    </div>
                  </div>

                  <div className="video-detail-item">
                    <User className="icon" />
                    <div>
                      <div className="label">Patient</div>
                      <div className="value">{patientName}</div>
                    </div>
                  </div>

                  <div className="video-detail-item">
                    <Video className="icon" />
                    <div>
                      <div className="label">Consultation type</div>
                      <div className="value">Video consultation{b.totalAmount ? ` (₹${b.totalAmount.toLocaleString('en-IN')})` : ''}</div>
                    </div>
                  </div>
                </div>

                <div className="video-callout-share-report">
                  <div className="text-row">
                    <div className="icon-box">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="title">Showing a report to the doctor</div>
                      <p className="desc">Reports you attached while booking are already with the doctor. To show another one, hold it up to your camera or upload it in Medical Records.</p>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              /* Tab 2: Shared Notes */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
                <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                  Private notes for yourself. They are saved on this device only and are not sent to the doctor.
                </p>
                <textarea
                  value={notesText}
                  onChange={(e) => { setNotesText(e.target.value); setNotesSaved(''); }}
                  placeholder="e.g. Doctor recommended taking medicine after meals, return for follow-up in 10 days..."
                  style={{
                    flex: 1,
                    minHeight: '220px',
                    padding: '12px',
                    borderRadius: '12px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    lineHeight: '1.5',
                    fontFamily: 'inherit',
                    resize: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => { try { localStorage.setItem(notesKey, notesText); setNotesSaved('Saved on this device.'); } catch { setNotesSaved('Could not save. Copy your notes before leaving.'); } }}
                  className="video-btn-outline blue"
                  style={{ width: '100%' }}
                >
                  Save notes
                </button>
                {notesSaved && <p role="status" style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>{notesSaved}</p>}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Confirm End Call Modal */}
      {confirmEndOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          padding: '16px',
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '20px',
            maxWidth: '420px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
          }}>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: '0 0 8px 0' }}>
              Leave consultation?
            </h3>
            <p style={{ fontSize: '13px', color: '#64748b', margin: '0 0 20px 0', lineHeight: 1.5 }}>
              Are you sure you want to end this video call with {docDisplayName}? You will return to your consultations dashboard.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                Stay in call
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEndOpen(false);
                  call.hangUp();
                  onEndCall();
                }}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#e11d48',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Yes, end call
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoInConsultation;
