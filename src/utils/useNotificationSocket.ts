import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";

// One live socket per tab (namespace /notifications). The server sends content-free signals only:
//  - "notification:new"  a notification was saved for this login (bell)
//  - "live:change"       this account's data changed (a write by this business / another tab / a colleague)
// Screens then reload through the normal API, so every access rule still applies. Replaces timers that polled.
const API_URL = ((import.meta.env.VITE_API_URL as string) || "http://localhost:3000").replace(/\/$/, "");
type Kind = "notification" | "live" | "reconnect";
type Listener = (kind: Kind) => void;

function sessionToken(): string | null {
  try {
    const u = JSON.parse(localStorage.getItem("vizito_user") || "{}");
    return u?.token || u?.accessToken || u?.access_token || u?.jwt || localStorage.getItem("vizito_token");
  } catch { return localStorage.getItem("vizito_token"); }
}

const listeners = new Set<Listener>();
let socket: Socket | null = null;
let token: string | null = null;
let started = false;
// S8: how many mounted screens reload themselves (useLiveRefresh). If none, the layout re-mounts the page instead.
let liveScreens = 0;
export const hasLiveScreen = () => liveScreens > 0;
/** True when re-mounting the page now would not lose anything the person is doing (typing, an open dialog). */
export function safeToRemount(): boolean {
  const a = document.activeElement as HTMLElement | null;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return false;
  return !document.querySelector('[role="dialog"], [aria-modal="true"]');
}
/** S8: ask the layout to re-mount the open page (it listens for this event). */
export const requestPageRefresh = () => window.dispatchEvent(new Event('vizito:page-refresh'));
const emit = (k: Kind) => listeners.forEach((l) => { try { l(k); } catch { /* one screen must not break others */ } });

function connect() {
  const next = sessionToken();
  if (next === token && socket) return;
  socket?.disconnect();
  socket = null;
  token = next;
  if (!token) return;
  const s = io(`${API_URL}/notifications`, { transports: ["websocket"], query: { token }, reconnection: true, reconnectionDelay: 2000, reconnectionDelayMax: 30000 });
  s.io.on("reconnect_attempt", () => { const t = sessionToken(); if (t) s.io.opts.query = { token: t }; });
  s.io.on("reconnect", () => emit("reconnect"));
  s.on("notification:new", () => emit("notification"));
  s.on("live:change", () => emit("live"));
  socket = s;
}

function subscribe(l: Listener) {
  if (!started) {
    started = true;
    window.addEventListener("vizito-auth-changed", connect);
    window.addEventListener("storage", (e) => { if (!e.key || e.key === "vizito_user" || e.key === "vizito_token") connect(); });
  }
  listeners.add(l);
  connect();
  return () => { listeners.delete(l); };
}

/** Bell: calls onPing (debounced) on every new notification, and after a reconnect (to catch anything missed). */
export function useNotificationSocket(onPing: () => void) {
  const cb = useRef(onPing);
  cb.current = onPing;
  useEffect(() => {
    let timer: number | undefined;
    const off = subscribe((k) => { if (k === "live") return; window.clearTimeout(timer); timer = window.setTimeout(() => cb.current(), 300); });
    return () => { off(); window.clearTimeout(timer); };
  }, []);
}

/**
 * Screens: reload when this account's data changes (socket), when a notification arrives (another party acted),
 * after a reconnect, and when the tab becomes visible again. No repeated polling; one slow safety reload
 * (default 5 min, visible tab only) in case a signal was lost. Pass enabled=false to pause (e.g. final states).
 */
export function useLiveRefresh(load: () => unknown, opts: { enabled?: boolean; fallbackMs?: number } = {}) {
  const cb = useRef(load);
  cb.current = load;
  const enabled = opts.enabled !== false;
  const fallbackMs = opts.fallbackMs ?? 300000;
  useEffect(() => {
    if (!enabled) return;
    liveScreens += 1;
    let timer: number | undefined;
    let pending = false;
    const run = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (document.visibilityState === "visible") void cb.current(); else pending = true; }, 400); };
    const onVisible = () => { if (document.visibilityState === "visible" && pending) { pending = false; void cb.current(); } };
    const off = subscribe(run);
    const onFocus = () => run();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const safety = fallbackMs > 0 ? window.setInterval(() => { if (document.visibilityState === "visible") void cb.current(); }, fallbackMs) : undefined;
    return () => { liveScreens -= 1; off(); window.clearTimeout(timer); window.clearInterval(safety); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisible); };
  }, [enabled, fallbackMs]);
}
