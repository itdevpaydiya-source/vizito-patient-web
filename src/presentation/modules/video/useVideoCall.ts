import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

/**
 * Vizito in-app 1:1 video call (WebRTC, peer to peer). The booking service's /video socket namespace only relays
 * the call setup between the treating doctor and the patient of one appointment. The doctor's side always makes
 * the offer; the patient's side answers. Same file in vizito-patient-web and vizito-partner-main — keep in sync.
 *
 * TURN: networks that block direct connections need a relay; set VITE_TURN_URL / VITE_TURN_USERNAME /
 * VITE_TURN_CREDENTIAL to add one. Without it, Google's public STUN is used (works on most home / mobile networks).
 */
export type CallStatus = "preparing" | "waiting" | "connecting" | "connected" | "reconnecting" | "not-started" | "ended" | "error";

const API_URL = ((import.meta.env.VITE_API_URL as string) || "http://localhost:3000").replace(/\/$/, "");
const env = import.meta.env as Record<string, string | undefined>;
const ICE: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ...(env.VITE_TURN_URL ? [{ urls: env.VITE_TURN_URL.split(","), username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL }] : []),
];

function sessionToken(): string | null {
  try {
    const u = JSON.parse(localStorage.getItem("vizito_user") || "{}");
    return u?.token || u?.accessToken || u?.access_token || u?.jwt || localStorage.getItem("vizito_token");
  } catch { return localStorage.getItem("vizito_token"); }
}

export function useVideoCall(opts: { appointmentId?: string | null; bookingId?: string | null; enabled: boolean }) {
  const { appointmentId, bookingId, enabled } = opts;
  const [status, setStatus] = useState<CallStatus>("preparing");
  const [message, setMessage] = useState("");
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [peerMedia, setPeerMedia] = useState<{ mic: boolean; cam: boolean }>({ mic: true, cam: true });
  const [quality, setQuality] = useState<"good" | "fair" | "poor" | null>(null);
  const sock = useRef<Socket | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const role = useRef<"doctor" | "patient" | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const localRef = useRef<MediaStream | null>(null);
  const endedRef = useRef(false);

  const send = (type: string, data?: unknown) => sock.current?.emit("signal", { type, data });

  const closePeer = useCallback(() => {
    pc.current?.getSenders().forEach((s) => { try { pc.current?.removeTrack(s); } catch { /* closed */ } });
    pc.current?.close(); pc.current = null; pendingIce.current = []; setRemote(null); setQuality(null);
  }, []);

  const newPeer = useCallback(() => {
    closePeer();
    const p = new RTCPeerConnection({ iceServers: ICE });
    pc.current = p;
    localRef.current?.getTracks().forEach((t) => p.addTrack(t, localRef.current!));
    p.onicecandidate = (e) => { if (e.candidate) send("ice", e.candidate.toJSON()); };
    p.ontrack = (e) => setRemote(e.streams[0] || new MediaStream([e.track]));
    p.onconnectionstatechange = () => {
      const s = p.connectionState;
      if (s === "connected") setStatus("connected");
      else if (s === "disconnected") setStatus("reconnecting");
      else if (s === "failed") {
        setStatus("reconnecting");
        if (role.current === "doctor") void offer(true); // ICE restart
      }
    };
    return p;
  }, [closePeer]); // eslint-disable-line react-hooks/exhaustive-deps

  const offer = useCallback(async (restart = false) => {
    const p = restart && pc.current ? pc.current : newPeer();
    setStatus((s) => (s === "connected" ? s : "connecting"));
    const o = await p.createOffer({ iceRestart: restart });
    await p.setLocalDescription(o);
    send("offer", p.localDescription);
    send("media", { mic: localRef.current?.getAudioTracks().some((t) => t.enabled) ?? false, cam: localRef.current?.getVideoTracks().some((t) => t.enabled) ?? false });
  }, [newPeer]); // eslint-disable-line react-hooks/exhaustive-deps

  // 1) camera + microphone (falls back to audio only)
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    (async () => {
      setStatus("preparing");
      try {
        let s: MediaStream;
        try { s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true }); }
        catch { s = await navigator.mediaDevices.getUserMedia({ audio: true }); setCamOn(false); }
        if (!alive) { s.getTracks().forEach((t) => t.stop()); return; }
        localRef.current = s; setLocal(s);
      } catch {
        if (alive) { setStatus("error"); setMessage("Allow camera and microphone for this site (lock icon next to the address), then press Try again."); }
      }
    })();
    return () => { alive = false; };
  }, [enabled]);

  // 2) signalling socket, once media is ready
  useEffect(() => {
    if (!enabled || !local) return;
    const token = sessionToken();
    if (!token) { setStatus("error"); setMessage("Please sign in again to join the call."); return; }
    const s = io(`${API_URL}/video`, { transports: ["websocket"], query: { token }, reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 8000 });
    sock.current = s;
    s.io.on("reconnect_attempt", () => { const t = sessionToken(); if (t) s.io.opts.query = { token: t }; });
    const join = () => s.emit("join", { appointmentId, bookingId }, (r: any) => {
      if (!r?.ok) {
        setStatus(r?.ended ? "ended" : r?.waiting ? "not-started" : "error");
        setMessage(r?.message || "Could not join the call.");
        return;
      }
      role.current = r.role;
      setMessage("");
      if (r.peers?.length) { if (r.role === "doctor") void offer(); else setStatus("connecting"); }
      else setStatus("waiting");
    });
    s.on("connect", join);
    s.on("connect_error", () => setStatus((x) => (x === "connected" ? "reconnecting" : x)));
    s.on("peer-joined", () => { setMessage(""); if (role.current === "doctor") void offer(); else setStatus("connecting"); });
    s.on("peer-left", (p: { role?: string }) => {
      closePeer();
      if (endedRef.current) return;
      setStatus("waiting");
      // Tell the doctor plainly that the patient left (not a silent "waiting" that looks like the call is still on).
      if (role.current === "doctor" && p?.role === "patient") setMessage("The patient left the call. They can rejoin from their appointment, or press End call.");
    });
    // The doctor started or restarted the call while this (patient) screen was waiting or ended: join again.
    s.on("call-started", () => { endedRef.current = false; setMessage(""); join(); });
    s.on("replaced", () => { closePeer(); setStatus("error"); setMessage("You joined this call in another tab or device."); });
    s.on("call-ended", () => { endedRef.current = true; closePeer(); setStatus("ended"); setMessage("The doctor ended the call."); });
    s.on("signal", async (m: { type: string; data: any }) => {
      try {
        if (m.type === "offer") {
          const p = pc.current && role.current === "patient" && pc.current.signalingState !== "closed" ? pc.current : newPeer();
          await p.setRemoteDescription(m.data);
          for (const c of pendingIce.current.splice(0)) await p.addIceCandidate(c).catch(() => undefined);
          const a = await p.createAnswer(); await p.setLocalDescription(a);
          send("answer", p.localDescription);
          send("media", { mic: localRef.current?.getAudioTracks().some((t) => t.enabled) ?? false, cam: localRef.current?.getVideoTracks().some((t) => t.enabled) ?? false });
        } else if (m.type === "answer" && pc.current) {
          await pc.current.setRemoteDescription(m.data);
          for (const c of pendingIce.current.splice(0)) await pc.current.addIceCandidate(c).catch(() => undefined);
        } else if (m.type === "ice") {
          if (pc.current?.remoteDescription) await pc.current.addIceCandidate(m.data).catch(() => undefined);
          else pendingIce.current.push(m.data);
        } else if (m.type === "hangup") {
          closePeer();
          if (role.current === "doctor") { setStatus("waiting"); setMessage("The patient left the call. They can rejoin from their appointment, or press End call."); }
        } else if (m.type === "media") setPeerMedia({ mic: !!m.data?.mic, cam: !!m.data?.cam });
      } catch { /* a stale offer/answer during reconnect: the next offer fixes it */ }
    });
    return () => { s.emit("leave"); s.removeAllListeners(); s.disconnect(); sock.current = null; closePeer(); };
  }, [enabled, local, appointmentId, bookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop camera/mic when the screen closes.
  useEffect(() => () => { localRef.current?.getTracks().forEach((t) => t.stop()); }, []);

  // 3) connection quality (round-trip time + packet loss on the active pair)
  useEffect(() => {
    if (status !== "connected") return;
    const id = window.setInterval(async () => {
      const st = await pc.current?.getStats().catch(() => null);
      if (!st) return;
      let rtt: number | null = null, lost = 0, recv = 0;
      st.forEach((r: any) => {
        if (r.type === "candidate-pair" && r.state === "succeeded" && r.nominated && typeof r.currentRoundTripTime === "number") rtt = r.currentRoundTripTime;
        if (r.type === "inbound-rtp" && r.kind === "video") { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
      });
      const loss = recv + lost > 0 ? lost / (recv + lost) : 0;
      setQuality(rtt == null ? null : rtt < 0.25 && loss < 0.03 ? "good" : rtt < 0.6 && loss < 0.08 ? "fair" : "poor");
    }, 3000);
    return () => window.clearInterval(id);
  }, [status]);

  const toggleMic = () => { const on = !micOn; localRef.current?.getAudioTracks().forEach((t) => (t.enabled = on)); setMicOn(on); send("media", { mic: on, cam: camOn }); };
  const toggleCam = () => { const on = !camOn; localRef.current?.getVideoTracks().forEach((t) => (t.enabled = on)); setCamOn(on); send("media", { mic: micOn, cam: on }); };
  /** Leave this screen (the call itself is ended by the doctor through the API). */
  const hangUp = () => { endedRef.current = true; send("hangup"); sock.current?.emit("leave"); closePeer(); localRef.current?.getTracks().forEach((t) => t.stop()); setLocal(null); };
  const retry = () => { endedRef.current = false; setMessage(""); setLocal(null); setStatus("preparing"); localRef.current?.getTracks().forEach((t) => t.stop()); localRef.current = null;
    navigator.mediaDevices.getUserMedia({ video: true, audio: true }).catch(() => navigator.mediaDevices.getUserMedia({ audio: true }))
      .then((s) => { localRef.current = s; setLocal(s); setCamOn(s.getVideoTracks().length > 0); }).catch(() => { setStatus("error"); setMessage("Allow camera and microphone for this site, then press Try again."); }); };

  return { status, message, local, remote, micOn, camOn, peerMedia, quality, toggleMic, toggleCam, hangUp, retry };
}
