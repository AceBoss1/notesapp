import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { setting } from "./config";
import { accountCryptoConfigured, decryptSecret, encryptSecret } from "./account-crypto";
import { CommunityError } from "./community-server";
import { STREAM_KINDS, cleanStreamKey, cleanStreamUrl, maskKey, streamTarget, type StreamKind, type StreamsView } from "./stream-destinations";

// Server-only. A host's saved stream keys for Facebook, YouTube and another stream address (lib/stream-destinations.ts,
// docs/MEDIA_STUDIO_PRO.md). Kept in streamKeys/{uid}, which no browser can read (firestore.rules), each key encrypted with
// ACCOUNT_DATA_KEY (lib/account-crypto.ts). The browser only ever sees the last four characters.
type SavedRow = { key: string; last4: string; url?: string; host?: string; savedAt: string };
type StreamKeysDoc = Partial<Record<StreamKind, SavedRow>>;
const ref = (db: Firestore, uid: string) => db.doc(`streamKeys/${uid}`);

const recorderSet = () => !!(setting("RECORDER_URL") || "").trim() && !!(setting("RECORDER_SECRET") || "").trim();
// Ready only when the recorder (which sends the picture) and the key store are set up; never claims more than that.
export function streamsReady(): { ready: boolean; why?: string } {
  if (!recorderSet()) return { ready: false, why: "Going live on Facebook, YouTube and other channels switches on once #NotesApp's room recorder is running." };
  if (!accountCryptoConfigured()) return { ready: false, why: "Going live on Facebook, YouTube and other channels switches on once #NotesApp can keep stream keys safely." };
  return { ready: true };
}

const hostOf = (url?: string) => (url ? url.replace(/^rtmps?:\/\//i, "").split(/[/:]/)[0] : undefined);

export async function streamsView(db: Firestore, uid: string): Promise<StreamsView> {
  const d = ((await ref(db, uid).get()).data() ?? {}) as StreamKeysDoc;
  const channels = Object.fromEntries(STREAM_KINDS.map((k) => {
    const r = d[k];
    return [k, r?.key ? { saved: true, masked: `••••${r.last4}`, savedAt: r.savedAt, ...(k === "custom" && r.host ? { host: r.host } : {}) } : { saved: false }];
  })) as StreamsView["channels"];
  return { ...streamsReady(), channels };
}

// Save (or replace) one channel's key. "custom" needs its stream address too.
export async function saveStreamKey(db: Firestore, uid: string, input: { kind?: unknown; key?: unknown; url?: unknown }, now = new Date()): Promise<StreamsView> {
  const kind = input.kind as StreamKind;
  if (!STREAM_KINDS.includes(kind)) throw new CommunityError(400, "Choose Facebook, YouTube or another stream address.");
  if (!accountCryptoConfigured()) throw new CommunityError(503, streamsReady().why ?? "Stream keys can't be saved yet.");
  const key = cleanStreamKey(input.key);
  if (!key) throw new CommunityError(400, "That doesn't look like a stream key. Copy it again from the channel's live settings.");
  const url = kind === "custom" ? cleanStreamUrl(input.url) : undefined;
  if (kind === "custom" && !url) throw new CommunityError(400, "Paste the stream address, starting rtmp:// or rtmps://, on a public server.");
  if (!streamTarget(kind, key, url ?? undefined)) throw new CommunityError(400, "That stream address and key don't fit together.");
  const row: SavedRow = { key: encryptSecret(key), last4: maskKey(key).slice(-4), savedAt: now.toISOString(), ...(url ? { url: encryptSecret(url), host: hostOf(url) } : {}) };
  // The address is kept encrypted too (some services put the key in it); only its host is kept readable, to show back.
  await ref(db, uid).set({ [kind]: row }, { merge: true });
  return streamsView(db, uid);
}

export async function removeStreamKey(db: Firestore, uid: string, kind: unknown): Promise<StreamsView> {
  if (!STREAM_KINDS.includes(kind as StreamKind)) throw new CommunityError(400, "Choose Facebook, YouTube or another stream address.");
  await ref(db, uid).set({ [kind as StreamKind]: FieldValue.delete() }, { merge: true });
  return streamsView(db, uid);
}

// Which channels a host has a key for (for cleaning the setup's choices).
export async function savedStreams(db: Firestore, uid: string): Promise<Partial<Record<StreamKind, boolean>>> {
  const d = ((await ref(db, uid).get()).data() ?? {}) as StreamKeysDoc;
  return Object.fromEntries(STREAM_KINDS.map((k) => [k, !!d[k]?.key]));
}

// The full addresses the recorder sends to, for the channels the host chose for this live. Only ever sent to the recorder, signed. A key
// that can't be read (the key store changed) is skipped rather than failing the live.
export async function streamTargetsFor(db: Firestore, uid: string, kinds: StreamKind[] | undefined): Promise<string[]> {
  if (!kinds?.length || !streamsReady().ready) return [];
  const d = ((await ref(db, uid).get()).data() ?? {}) as StreamKeysDoc;
  const out: string[] = [];
  for (const k of kinds) {
    const r = d[k];
    if (!r?.key) continue;
    try {
      const t = streamTarget(k, decryptSecret(r.key), r.url ? decryptSecret(r.url) : undefined);
      if (t) out.push(t);
    } catch (e) { console.warn("[streams] a saved key couldn't be read:", k, e instanceof Error ? e.message : e); }
  }
  return out;
}
