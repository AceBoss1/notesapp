import { api } from "./moments-client";
import { setting } from "./config";

// Browser side of web push: register the service worker, ask permission, subscribe, and tell the server.
const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

// Which way this site signs devices up: through Firebase Cloud Messaging when fcmVapidKey is set (lib/fcm-server.ts), otherwise web push
// with the VAPID keys. /api/messages/prefs gives both.
export type PushKeys = { vapidKey: string | null; fcmVapidKey?: string | null };

export async function enablePush(keys: PushKeys | string): Promise<void> {
  const k: PushKeys = typeof keys === "string" ? { vapidKey: keys } : keys;
  if (!pushSupported()) throw new Error("This browser can't receive notifications.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site in your browser settings.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (k.fcmVapidKey && (await fcmSupported())) return signUpWithFcm(reg, k.fcmVapidKey);
  if (!k.vapidKey) throw new Error("This browser can't receive notifications.");
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(k.vapidKey) }));
  await api("/api/push", { body: { subscription: sub.toJSON() } });
}

export async function disablePush(): Promise<void> {
  const fcm = savedFcm();
  if (fcm) {
    await api("/api/push", { method: "DELETE", body: { fcmToken: fcm.token } }).catch(() => {});
    try { const m = await messaging(); if (m) await m.mod.deleteToken(m.messaging); } catch { /* unsubscribed below */ }
    saveFcm(null);
  }
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/api/push", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}

// ── Firebase Cloud Messaging ──
// Firebase's getToken() reuses whatever push sign-up the browser already has, even one made with the old VAPID key that FCM can't send to.
// So a device moving over first drops its web push sign-up here and on the server (else it would get each notification twice), then
// asks Firebase for a token and hands it to /api/push. The token (and who it was saved for) is remembered on the device, so it is sent
// again only when it changes or someone else signs in here.
const FCM_KEY = "notesapp-fcm";
type SavedFcm = { uid: string; token: string; at: number };
function savedFcm(): SavedFcm | null {
  try { const v = JSON.parse(localStorage.getItem(FCM_KEY) || "null"); return v && typeof v.token === "string" ? v : null; } catch { return null; }
}
function saveFcm(v: SavedFcm | null) {
  try { if (v) localStorage.setItem(FCM_KEY, JSON.stringify(v)); else localStorage.removeItem(FCM_KEY); } catch { /* ignore */ }
}
async function messaging() {
  const mod = await import("firebase/messaging");
  if (!(await mod.isSupported())) return null;
  const { app } = await import("./firebase");
  return { mod, messaging: mod.getMessaging(app) };
}
const fcmSupported = () => import("firebase/messaging").then((m) => m.isSupported()).catch(() => false);
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

async function signUpWithFcm(reg: ServiceWorkerRegistration, fcmVapidKey: string): Promise<void> {
  const old = await reg.pushManager.getSubscription();
  if (old && !savedFcm()) {
    await api("/api/push", { method: "DELETE", body: { endpoint: old.endpoint } }).catch(() => {});
    if (!sameKey(old.options.applicationServerKey, toKey(fcmVapidKey))) await old.unsubscribe();
  }
  const m = await messaging();
  if (!m) throw new Error("This browser can't receive notifications.");
  const token = await m.mod.getToken(m.messaging, { vapidKey: fcmVapidKey, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Couldn't turn notifications on.");
  await api("/api/push", { body: { fcmToken: token } });
  const { auth } = await import("./firebase");
  saveFcm({ uid: auth.currentUser?.uid ?? "", token, at: Date.now() });
}

// Called once a signed-in member's page opens, on a device that already allowed notifications: moves it to Firebase if it isn't there
// yet, and about once a day checks its token is still the one the server has (Firebase renews them). Nothing is asked of the member.
export async function refreshFcm(uid: string, fcmVapidKey: string, now = Date.now()): Promise<void> {
  if (!pushSupported() || Notification.permission !== "granted" || !(await fcmSupported())) return;
  const saved = savedFcm();
  if (saved && saved.uid === uid && now - saved.at < 24 * 3600 * 1000) return;
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (saved && saved.uid === uid) {
    const m = await messaging();
    const token = m ? await m.mod.getToken(m.messaging, { vapidKey: fcmVapidKey, serviceWorkerRegistration: reg }) : "";
    if (token && token !== saved.token) await api("/api/push", { body: { fcmToken: token } });
    saveFcm({ uid, token: token || saved.token, at: now });
    return;
  }
  // Moving over drops the web push sign-up, so first make sure the server can send through Firebase (once per device).
  const prefs = await api<{ fcmVapidKey?: string | null }>("/api/messages/prefs");
  if (prefs.fcmVapidKey) await signUpWithFcm(reg, prefs.fcmVapidKey);
}

// The Firebase key built into the pages (lib/config.ts), so a device that is already signed up needs no server request to know it.
export const builtInFcmKey = () => (setting("NEXT_PUBLIC_FCM_VAPID_KEY") ?? "").trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "") || null;

// What this device's owner chose, remembered on the device (a subscription belongs to one browser): "off" once they turn notifications off
// themselves, so we never turn them back on; "later:<time>" when they dismissed the offer, which comes back after a week.
const CHOICE_KEY = "notesapp-push-choice";
const WEEK_MS = 7 * 24 * 3600 * 1000;
export function pushChoiceBlocks(now = Date.now()): boolean {
  try {
    const v = localStorage.getItem(CHOICE_KEY);
    if (v === "off") return true;
    if (v?.startsWith("later:")) return now - Number(v.slice(6)) < WEEK_MS;
  } catch { /* storage unavailable: treat as no choice */ }
  return false;
}
export function setPushChoice(v: "off" | "later" | null): void {
  try {
    if (v === null) localStorage.removeItem(CHOICE_KEY);
    else localStorage.setItem(CHOICE_KEY, v === "off" ? "off" : `later:${Date.now()}`);
  } catch { /* ignore */ }
}
