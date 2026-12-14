import type { Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { createHash } from "crypto";
import { setting } from "@/lib/config";
import { getAdminApp } from "./firebase-admin";

// Device notifications through Firebase Cloud Messaging (FCM, HTTP v1 API), next to the older web push in lib/push-server.ts.
// Switched on by NEXT_PUBLIC_FCM_VAPID_KEY: the public key of the Web Push certificate in the Firebase console (Project settings →
// Cloud Messaging → Web Push certificates). Sending uses the service account already in FIREBASE_SERVICE_ACCOUNT_KEY, so nothing
// else is needed. Without the key nothing changes: devices keep signing up with the VAPID keys and pushes go out as before.
//
// A device's FCM token is kept in fcmTokens/{hash of the token} (server only; firestore.rules). Every web token is also subscribed to
// the "all-members" topic, so a message to every member is one request to FCM however many there are (sendToTopic). Messages to
// particular members go out as multicasts of up to FCM_BATCH tokens. A token FCM says is gone is forgotten.
//
// What we send is data only ({ p: <the payload as JSON> }): public/sw.js shows it the same way as a web push, so calls still ring and
// a push still never carries message text.

export const FCM_BATCH = 500; // FCM's limit for one multicast and one topic (un)subscribe call
export const TOPIC_ALL = "all-members";
const MAX_TOKENS_PER_MEMBER = 10;

const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "");
export function fcmVapidKey(): string | null {
  const k = clean(setting("NEXT_PUBLIC_FCM_VAPID_KEY"));
  const b = /^[A-Za-z0-9_-]+$/.test(k) ? Buffer.from(k, "base64url") : null;
  return b && b.length === 65 && b[0] === 4 ? k : null;
}
export const fcmConfigured = () => !!(fcmVapidKey() && setting("FIREBASE_SERVICE_ACCOUNT_KEY"));
export function fcmProblem(): string | null {
  if (!setting("NEXT_PUBLIC_FCM_VAPID_KEY") || fcmConfigured()) return null;
  if (!fcmVapidKey()) return "NEXT_PUBLIC_FCM_VAPID_KEY is not valid: it must be the Key pair shown under Web Push certificates in the Firebase console (87 characters, nothing else)";
  return "FIREBASE_SERVICE_ACCOUNT_KEY is missing, so Firebase Cloud Messaging can't send";
}

// A topic name FCM accepts, for fan-outs to a group (a city, an interest): topicName("city", "Port Harcourt") → "city-port-harcourt".
export const topicName = (kind: string, value: string) =>
  `${kind}-${value}`.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9-_.~]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 200);

export const fcmTokenId = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 40);
export const validFcmToken = (t: unknown): t is string => typeof t === "string" && t.length >= 100 && t.length <= 4096 && /^[A-Za-z0-9_:.\-]+$/.test(t);

// What we hand FCM, kept small so tests can stand in for it.
export type FcmPayload = { title: string; body: string; url: string; kind?: "call" | "call_end"; callId?: string; token?: string; ttl?: number; urgency?: "high" | "normal" };
export type FcmResult = { ok: boolean; code?: string };
export type FcmDeps = {
  multicast: (tokens: string[], data: Record<string, string>, headers: Record<string, string>) => Promise<FcmResult[]>;
  topic: (topic: string, data: Record<string, string>, headers: Record<string, string>) => Promise<string>;
  subscribe: (tokens: string[], topic: string) => Promise<void>;
  unsubscribe: (tokens: string[], topic: string) => Promise<void>;
};
export const realFcm: FcmDeps = {
  multicast: async (tokens, data, headers) => {
    const r = await getMessaging(getAdminApp()).sendEachForMulticast({ tokens, data, webpush: { headers } });
    return r.responses.map((x) => ({ ok: x.success, code: x.error?.code }));
  },
  topic: async (topic, data, headers) => getMessaging(getAdminApp()).send({ topic, data, webpush: { headers } }),
  subscribe: async (tokens, topic) => { await getMessaging(getAdminApp()).subscribeToTopic(tokens, topic); },
  unsubscribe: async (tokens, topic) => { await getMessaging(getAdminApp()).unsubscribeFromTopic(tokens, topic); },
};

const message = (p: FcmPayload) => ({
  data: { p: JSON.stringify(p) },
  headers: { TTL: String(p.ttl ?? 24 * 3600), Urgency: p.urgency ?? "normal" },
});
// Errors that mean the token will never work again (the app was removed, notifications turned off, or the token is malformed).
const GONE = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

// A device turning notifications on: saved for the member signed in on it (a token belongs to one browser, so a new sign-in there
// takes it over) and put on the all-members topic.
export async function saveFcmToken(db: Firestore, uid: string, token: string, userAgent: string, now = new Date(), fcm: FcmDeps = realFcm): Promise<void> {
  const ref = db.doc(`fcmTokens/${fcmTokenId(token)}`);
  const had = (await ref.get()).data() as { topics?: string[] } | undefined;
  await ref.set({ uid, token, platform: "web", userAgent: userAgent.slice(0, 200), topics: had?.topics ?? [], updatedAt: now.toISOString(), ...(had ? {} : { createdAt: now.toISOString() }) }, { merge: true });
  if (!had?.topics?.includes(TOPIC_ALL)) {
    await fcm.subscribe([token], TOPIC_ALL);
    await ref.update({ topics: [...(had?.topics ?? []), TOPIC_ALL] });
  }
}

// Turning them off on a device: forgotten, and off every topic. Only the member it belongs to can do it.
export async function removeFcmToken(db: Firestore, uid: string, token: string, fcm: FcmDeps = realFcm): Promise<void> {
  const ref = db.doc(`fcmTokens/${fcmTokenId(token)}`);
  const d = (await ref.get()).data() as { uid?: string; topics?: string[] } | undefined;
  if (d?.uid !== uid) return;
  for (const t of d.topics ?? []) await fcm.unsubscribe([token], t).catch(() => {});
  await ref.delete();
}

// Puts every device of these members on a topic (or takes them off), FCM_BATCH tokens a call, for fan-outs to a city or an interest.
export async function setTopic(db: Firestore, uids: string[], topic: string, on: boolean, fcm: FcmDeps = realFcm): Promise<number> {
  const docs = await tokenDocs(db, uids);
  let n = 0;
  for (let i = 0; i < docs.length; i += FCM_BATCH) {
    const chunk = docs.slice(i, i + FCM_BATCH);
    await (on ? fcm.subscribe : fcm.unsubscribe)(chunk.map((d) => d.data().token as string), topic);
    const batch = db.batch();
    for (const d of chunk) {
      const topics = new Set<string>((d.data().topics as string[] | undefined) ?? []);
      if (on) topics.add(topic); else topics.delete(topic);
      batch.update(d.ref, { topics: Array.from(topics) });
    }
    await batch.commit();
    n += chunk.length;
  }
  return n;
}

async function tokenDocs(db: Firestore, uids: string[]) {
  const unique = Array.from(new Set(uids.filter(Boolean)));
  const out: QueryDocumentSnapshot[] = [];
  for (let i = 0; i < unique.length; i += 30) { // Firestore's limit for "in"
    const snap = await db.collection("fcmTokens").where("uid", "in", unique.slice(i, i + 30)).get();
    const per = new Map<string, number>();
    for (const d of snap.docs) {
      const u = String(d.data().uid);
      const c = per.get(u) ?? 0;
      if (c < MAX_TOKENS_PER_MEMBER) { out.push(d); per.set(u, c + 1); }
    }
  }
  return out;
}

// The same notification to every device of these members, FCM_BATCH tokens a request. Returns how many devices FCM accepted it for.
export async function sendFcmToMembers(db: Firestore, uids: string[], p: FcmPayload, fcm: FcmDeps = realFcm): Promise<number> {
  const docs = await tokenDocs(db, uids);
  if (!docs.length) return 0;
  const { data, headers } = message(p);
  let sent = 0;
  for (let i = 0; i < docs.length; i += FCM_BATCH) {
    const chunk = docs.slice(i, i + FCM_BATCH);
    const results = await fcm.multicast(chunk.map((d) => d.data().token as string), data, headers);
    await Promise.all(results.map(async (r, j) => {
      if (r.ok) sent++;
      else if (r.code && GONE.has(r.code)) await chunk[j].ref.delete().catch(() => {});
    }));
  }
  return sent;
}

// One request to FCM for everyone on a topic (TOPIC_ALL, or a topicName()). Nothing calls this for all members yet: today nothing
// notifies every member, and a fan-out like that is a decision for the team (it reaches people whatever their per-feature choices).
export async function sendToTopic(topic: string, p: FcmPayload, fcm: FcmDeps = realFcm): Promise<string | null> {
  if (fcm === realFcm && !fcmConfigured()) return null;
  const { data, headers } = message(p);
  return fcm.topic(topic, data, headers);
}
