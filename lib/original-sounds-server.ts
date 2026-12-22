// Original sounds on the server (lib/original-sounds.ts has the idea and the pure parts; docs/CLOCKIT.md, "Original sounds").
//
// The steps for one video post (mediaPosts/{id}.originalSound):
//   1. createMediaPost: an eligible video gets { state: "waiting" }, with the print of its sound read on the device (osPrint, osKeys).
//   2. refreshVideo, once Stream has it ready: startOriginalSound looks the print up in soundPrints. Already an Original sound → "matched"
//      (the post is linked to the first creator's sound). Otherwise Cloudflare is asked for the video's sound as an M4A → "extracting".
//   3. The media cron (sweepProcessingVideos → stepOriginalSound): once the M4A is ready it's copied to our bucket with the poster as its
//      cover, a sounds/{id} song is made (status approved, origin "original", credited to the creator) with its print in soundPrints, and
//      Cloudflare's copy is removed → "ready". Not ready after a day, or no sound → "none".
// Claims: soundClaims/{id} (anyone, from /sounds/<id>/claim), decided on Admin → Sounds (credit moved, taken down or not upheld).
//
// Collections (server only; firestore.rules refuse browsers):
//   soundPrints/{soundId}  { soundId, keys: number[] (frame values, for array-contains-any), print (lib/sound-print.ts), createdAt }
//   soundClaims/{id}       a claim: the sound, who asks (name, email, account if signed in), what they ask, proof, status and decision
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import type { MediaDeps } from "./media-server";
import type { MediaPostDoc } from "./media-rules";
import { streamPoster } from "./media-rules";
import { SOUND_MAX_BYTES, songLabel, sniffSong } from "./songs";
import { countUse, SoundError, type SoundDoc } from "./sounds-server";
import {
  ORIGINAL_GIVE_UP_MS, ORIGINAL_MIN_SECONDS, ORIGINAL_TITLE, cleanClaim, originalArtist, originalEligible,
  type ClaimAsk, type ClaimInput, type ClaimRole, type ClaimStatus, type PostOriginal,
} from "./original-sounds";
import { PRINT_QUERY_KEYS, comparePrints, decodePrint, encodePrint, printKeys, PRINT_MATCH_BER } from "./sound-print";

export type OriginalDeps = Pick<MediaDeps, "stream" | "write" | "remove" | "fetchFile">;
type PostWithOriginal = MediaPostDoc;

const COVER_MAX = 2 * 1024 * 1024;
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "creator";

// What createMediaPost stores on an eligible video (the print is checked here; a bad one is dropped, the video still posts).
export function originalFields(input: { soundPrint?: unknown; soundKeys?: unknown; silent?: unknown }): Partial<PostWithOriginal> {
  const frames = decodePrint(input.soundPrint);
  const keys = frames && Array.isArray(input.soundKeys) ? cleanKeys(input.soundKeys, frames) : [];
  return {
    originalSound: { state: "waiting" },
    ...(input.silent === true ? { osSilent: true } : frames ? { osPrint: String(input.soundPrint), ...(keys.length ? { osKeys: keys } : {}) } : {}),
  };
}
// Lookup keys the device picked: only values that really are frames of the print, distinct, at most PRINT_QUERY_KEYS.
function cleanKeys(raw: unknown[], frames: Uint32Array): number[] {
  const have = new Set(frames);
  return [...new Set(raw.filter((k): k is number => Number.isInteger(k) && have.has(k as number) && (k as number) > 0))].slice(0, PRINT_QUERY_KEYS);
}
// The sound a post plays as its own: the Original sound it made or was linked to.
export const originalSoundOf = (p: { originalSound?: PostOriginal }): string | undefined =>
  p.originalSound && (p.originalSound.state === "ready" || p.originalSound.state === "matched") ? p.originalSound.soundId : undefined;

// ── Finding the same audio ───────────────────────────────────────────────────────────────────────────────────────────────────────
// The Original sound whose print matches, or null. Up to four lookups of 30 keys; the sounds that share the most keys are compared in
// full (lib/sound-print.ts comparePrints). `blocked`: the match was taken down after its owner's claim, so the audio can't come back
// as someone else's Original sound. Other sounds that aren't live don't count.
export type OriginalMatch = { id: string; blocked: boolean };
export async function findOriginalMatch(db: Firestore, frames: Uint32Array, keys: number[] = []): Promise<OriginalMatch | null> {
  const spread = printKeys(frames, null, PRINT_QUERY_KEYS);
  const ask = [...new Set([...keys, ...spread])].slice(0, 120);
  const hits = new Map<string, number>();
  for (let i = 0; i < ask.length; i += 30) {
    const snap = await db.collection("soundPrints").where("keys", "array-contains-any", ask.slice(i, i + 30)).select("soundId").limit(40).get();
    for (const d of snap.docs) hits.set(d.id, (hits.get(d.id) ?? 0) + 1);
  }
  if (!hits.size) return null;
  const ranked = [...hits.entries()].sort((a, b) => b[1] - a[1]);
  const candidates = (ranked.length > 5 ? ranked.filter(([, n]) => n >= 2) : ranked).slice(0, 5).map(([id]) => id);
  let best: { id: string; ber: number; blocked: boolean } | null = null;
  for (const id of candidates) {
    const [pr, s] = await Promise.all([db.doc(`soundPrints/${id}`).get(), db.doc(`sounds/${id}`).get()]);
    const sound = s.data() as SoundDoc | undefined;
    const blocked = sound?.status === "removed" && sound.claimRemoved === true;
    if (!sound || (sound.status !== "approved" && !blocked)) continue;
    const other = decodePrint(pr.data()?.print);
    const c = other ? comparePrints(frames, other) : null;
    if (c && c.ber <= PRINT_MATCH_BER && (!best || c.ber < best.ber)) best = { id, ber: c.ber, blocked };
  }
  return best ? { id: best.id, blocked: best.blocked } : null;
}

// ── The steps ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function settle(db: Firestore, id: string, p: PostWithOriginal, o: PostOriginal, extra: Record<string, unknown> = {}): Promise<PostWithOriginal> {
  const patch: Record<string, unknown> = { originalSound: o, osPending: FieldValue.delete(), ...extra };
  if (o.state !== "waiting" && o.state !== "extracting") Object.assign(patch, { osPrint: FieldValue.delete(), osKeys: FieldValue.delete(), osSilent: FieldValue.delete() });
  if (o.state === "extracting") patch.osPending = true;
  await db.doc(`mediaPosts/${id}`).update(patch);
  return { ...p, originalSound: o, osPending: o.state === "extracting" ? true : undefined };
}
const none = (why: string): PostOriginal => ({ state: "none", why });
const CLAIMED_AWAY = "This audio was taken down from NotesApp Sounds after a claim by its owner.";

// Linked to an Original sound that already exists: the first creator keeps the credit; the post shows and counts that sound.
async function link(db: Firestore, id: string, p: PostWithOriginal, soundId: string): Promise<PostWithOriginal> {
  const s = (await db.doc(`sounds/${soundId}`).get()).data() as SoundDoc | undefined;
  const next = await settle(db, id, p, { state: "matched", soundId }, s ? { sound: songLabel(s) } : {});
  await countUse(db, soundId, "posts");
  return next;
}

// Step 2: the video is ready (called by refreshVideo). Never throws: an Original sound must not stop a video from showing.
export async function startOriginalSound(db: Firestore, id: string, p: MediaPostDoc, deps: OriginalDeps, now = new Date()): Promise<MediaPostDoc> {
  const q = p as PostWithOriginal;
  if (q.originalSound?.state !== "waiting" || !q.video) return p;
  try {
    const user = (await db.doc(`users/${q.ownerUid}`).get()).data();
    if (!originalEligible(q, user) || user?.suspended === true) return await settle(db, id, q, none("Only videos for everyone, with shares and remixes allowed, add their sound."));
    if (q.osSilent) return await settle(db, id, q, none("The video has no sound to share."));
    if (!(q.video.durationSec >= ORIGINAL_MIN_SECONDS)) return await settle(db, id, q, none("The video is too short."));
    const frames = decodePrint(q.osPrint);
    if (frames) { const match = await findOriginalMatch(db, frames, q.osKeys ?? []); if (match) return match.blocked ? await settle(db, id, q, none(CLAIMED_AWAY)) : await link(db, id, q, match.id); }
    if (!deps.stream.audio) return await settle(db, id, q, none("Cloudflare can't make audio files here."));
    const r = await deps.stream.audio.enable(q.video.streamUid);
    if (r.status === "error") return await settle(db, id, q, none("Cloudflare couldn't take the sound out of the video."));
    const next = await settle(db, id, q, { state: "extracting", startedAt: now.toISOString() });
    return r.status === "ready" && r.url ? await finishOriginal(db, id, next, r.url, deps, now) : next;
  } catch (e) {
    console.error("[original-sounds] couldn't start", id, e);
    return p;
  }
}

// Step 3: the cron asks Cloudflare once. Returns the post's originalSound as it is now.
export async function stepOriginalSound(db: Firestore, id: string, deps: OriginalDeps, now = new Date()): Promise<PostOriginal | undefined> {
  const p = (await db.doc(`mediaPosts/${id}`).get()).data() as PostWithOriginal | undefined;
  if (!p?.video || p.originalSound?.state !== "extracting") return p?.originalSound;
  if (p.status !== "ready") return (await settle(db, id, p, none("The video isn't showing."))).originalSound;
  const r = await deps.stream.audio?.status(p.video.streamUid).catch(() => null);
  const old = now.getTime() - Date.parse(p.originalSound.startedAt ?? p.createdAt) > ORIGINAL_GIVE_UP_MS;
  if (r?.status === "ready" && r.url) return (await finishOriginal(db, id, p, r.url, deps, now)).originalSound;
  if (!r || r.status === "error" || old) {
    if (p.video) await deps.stream.audio?.disable(p.video.streamUid).catch(() => {});
    return (await settle(db, id, p, none("Cloudflare couldn't take the sound out of the video."))).originalSound;
  }
  return p.originalSound;
}

// The M4A is ready: copied to our bucket, made a song, the post marked "ready" (or linked, if the same audio became a sound meanwhile).
async function finishOriginal(db: Firestore, id: string, p: PostWithOriginal, url: string, deps: OriginalDeps, now: Date): Promise<PostWithOriginal> {
  const v = p.video!;
  const frames = decodePrint(p.osPrint);
  if (frames) {
    const match = await findOriginalMatch(db, frames, p.osKeys ?? []);
    if (match) { await deps.stream.audio?.disable(v.streamUid).catch(() => {}); return match.blocked ? settle(db, id, p, none(CLAIMED_AWAY)) : link(db, id, p, match.id); }
  }
  const file = deps.fetchFile ? await deps.fetchFile(url, SOUND_MAX_BYTES) : null;
  if (!file || !sniffSong(new Uint8Array(file.bytes.subarray(0, 32)))) {
    await deps.stream.audio?.disable(v.streamUid).catch(() => {});
    return settle(db, id, p, none("The video's sound couldn't be copied."));
  }
  const soundId = `original-${slug(p.ownerUsername)}-${randomBytes(3).toString("hex")}`;
  const key = `sounds/${p.ownerUid}/${soundId}.m4a`;
  await deps.write(key, file.bytes, "audio/mp4");
  let coverKey = "";
  const poster = deps.fetchFile ? await deps.fetchFile(streamPoster(v.streamUid), COVER_MAX).catch(() => null) : null;
  if (poster && /^image\//.test(poster.type || "image/jpeg")) { coverKey = `sounds/${p.ownerUid}/${soundId}-cover.jpg`; await deps.write(coverKey, poster.bytes, "image/jpeg").catch(() => { coverKey = ""; }); }
  const doc: SoundDoc = {
    title: ORIGINAL_TITLE, artist: originalArtist(p.ownerUsername), ownerUid: p.ownerUid, ownerUsername: p.ownerUsername,
    key, coverKey, durationSec: Math.max(1, Math.round(v.durationSec)), hook: 0, size: file.bytes.length, contentType: "audio/mp4",
    status: "approved", createdAt: now.toISOString(), origin: "original", fromPost: id, firstAt: p.createdAt,
  };
  const batch = db.batch();
  batch.set(db.doc(`sounds/${soundId}`), doc);
  if (frames) batch.set(db.doc(`soundPrints/${soundId}`), { soundId, keys: [...new Set(frames)].filter((k) => k > 0), print: encodePrint(frames), createdAt: now.toISOString() });
  await batch.commit();
  await deps.stream.audio?.disable(v.streamUid).catch(() => {});
  const next = await settle(db, id, p, { state: "ready", soundId }, { sound: songLabel(doc) });
  await countUse(db, soundId, "posts");
  return next;
}

// A post is deleted: it no longer counts as made with its Original sound (the sound itself stays: others may use it; its creator can take
// it down in Your sounds). An audio file still being made is dropped.
export async function originalPostGone(db: Firestore, p: MediaPostDoc, deps: Pick<OriginalDeps, "stream">): Promise<void> {
  const q = p as PostWithOriginal;
  const sid = originalSoundOf(q);
  if (sid) await countUse(db, sid, "posts", -1);
  if (q.originalSound?.state === "extracting" && q.video) await deps.stream.audio?.disable(q.video.streamUid).catch(() => {});
}

// ── Claims ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type SoundClaim = ClaimInput & {
  id: string; soundId: string; soundTitle: string; soundArtist: string; ownerUid: string; ownerUsername: string; fromPost?: string;
  uid?: string; username?: string; status: ClaimStatus; createdAt: string; decidedAt?: string; decidedBy?: string; decision?: string;
};
export type ClaimTell = {
  email: (to: string, subject: string, text: string) => Promise<unknown>;
  bell: (uid: string, message: string, href: string) => Promise<unknown>;
  team: (subject: string, text: string) => Promise<unknown>;
};
const OPEN_CLAIMS_PER_EMAIL = 3;

// Anyone (signed in or not) asks for an Original sound's credit or for it to be taken down. The team hears about it by email.
export async function createClaim(db: Firestore, soundId: unknown, raw: Record<string, unknown>, who: { uid: string; username: string } | null, tell: Pick<ClaimTell, "team"> | null, siteUrl: string, now = new Date()): Promise<{ id: string }> {
  const input = cleanClaim(raw);
  if (typeof soundId !== "string" || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(soundId)) throw new SoundError(404, "That sound wasn't found.");
  const s = (await db.doc(`sounds/${soundId}`).get()).data() as SoundDoc | undefined;
  if (!s || s.origin !== "original") throw new SoundError(404, "That sound wasn't found.");
  if (s.status === "removed") throw new SoundError(409, "That sound has already been taken down.");
  if (who && who.uid === s.ownerUid && input.ask === "credit") throw new SoundError(400, "The sound is already credited to you.");
  const mine = await db.collection("soundClaims").where("email", "==", input.email).where("status", "==", "open").get();
  if (mine.docs.some((d) => d.data().soundId === soundId)) throw new SoundError(409, "You already have a claim on this sound with the team. We'll email you.");
  if (mine.size >= OPEN_CLAIMS_PER_EMAIL) throw new SoundError(429, `You have ${OPEN_CLAIMS_PER_EMAIL} claims with the team. Send more once they're decided.`);
  const ref = db.collection("soundClaims").doc();
  const claim: SoundClaim = {
    id: ref.id, soundId, soundTitle: s.title, soundArtist: s.artist, ownerUid: s.ownerUid, ownerUsername: s.ownerUsername, ...(s.fromPost ? { fromPost: s.fromPost } : {}),
    ...input, ...(who ? { uid: who.uid, username: who.username } : {}), status: "open", createdAt: now.toISOString(),
  };
  await ref.set(claim);
  await db.doc(`sounds/${soundId}`).update({ openClaims: FieldValue.increment(1) });
  await tell?.team(
    `Sound claim: ${input.ask === "remove" ? "take down" : "credit"} "${s.title} · ${s.artist}"`,
    [
      `${input.name} <${input.email}>${who ? ` (@${who.username} on NotesApp)` : " (not signed in)"} asks: ${input.ask === "remove" ? "take the sound down" : "credit the sound to them"}.`,
      `They say: ${input.role === "agent" ? "they act for the owner" : "they own the audio"}.`,
      input.links.length ? `Links:\n${input.links.join("\n")}` : "", input.note ? `Note:\n${input.note}` : "",
      `Sound: ${siteUrl}/sounds/${soundId} (first posted by @${s.ownerUsername})`, `Decide on ${siteUrl}/admin/sounds`,
    ].filter(Boolean).join("\n\n"),
  ).catch(() => {});
  return { id: ref.id };
}

// The claims for Admin → Sounds: open ones first, then the newest.
export async function adminClaims(db: Firestore): Promise<SoundClaim[]> {
  const snap = await db.collection("soundClaims").orderBy("createdAt", "desc").limit(200).get();
  return snap.docs.map((d) => d.data() as SoundClaim).sort((a, b) => Number(b.status === "open") - Number(a.status === "open"));
}

// The team decides. credit: the sound moves to the claimant's NotesApp account (they must have claimed signed in), with the name and
// title the team writes (defaults: theirs, and "Original sound"); royalty: whether its plays now earn a royalty (verified owners).
// remove: the sound is taken down (posts keep the name; it no longer plays). reject: nothing changes. The claimant gets an email, and the
// creator who posted it first a bell when the credit moves or the sound comes down.
export async function decideClaim(
  db: Firestore, claimId: unknown, input: { action?: unknown; note?: unknown; title?: unknown; artist?: unknown; royalty?: unknown },
  by: string, tell: Omit<ClaimTell, "team"> | null, now = new Date(),
): Promise<SoundClaim> {
  if (typeof claimId !== "string" || !/^[A-Za-z0-9]{10,40}$/.test(claimId)) throw new SoundError(404, "Claim not found.");
  const ref = db.doc(`soundClaims/${claimId}`);
  const c = (await ref.get()).data() as SoundClaim | undefined;
  if (!c) throw new SoundError(404, "Claim not found.");
  if (c.status !== "open") throw new SoundError(409, "That claim is already decided.");
  const action = input.action;
  if (action !== "credit" && action !== "remove" && action !== "reject") throw new SoundError(400, "Move the credit, take it down or don't uphold it.");
  const note = String(input.note ?? "").trim().slice(0, 500);
  const sref = db.doc(`sounds/${c.soundId}`);
  const s = (await sref.get()).data() as SoundDoc | undefined;
  if (!s) throw new SoundError(404, "The sound is gone.");
  const at = now.toISOString();
  let status: ClaimStatus = "rejected";
  if (action === "credit") {
    if (!c.uid || !c.username) throw new SoundError(400, "They claimed without a NotesApp account, so the credit can't move. Ask them to sign in and claim again, or take the sound down.");
    const artist = String(input.artist ?? "").trim().slice(0, 60) || c.name;
    const title = String(input.title ?? "").trim().slice(0, 80) || s.title;
    await sref.update({
      ownerUid: c.uid, ownerUsername: c.username, artist, title, royalty: input.royalty === true,
      claimedFrom: { uid: s.ownerUid, username: s.ownerUsername, at, claim: claimId }, decidedAt: at, decidedBy: by, note: note || `Credit moved after a claim by ${c.name}`,
    });
    status = "credited";
  } else if (action === "remove") {
    await sref.update({ status: "removed", claimRemoved: true, decidedAt: at, decidedBy: by, note: note || `Taken down after a claim by ${c.name}` });
    status = "removed";
  }
  await sref.update({ openClaims: FieldValue.increment(-1) });
  const decided: SoundClaim = { ...c, status, decidedAt: at, decidedBy: by, ...(note ? { decision: note } : {}) };
  await ref.set(decided);
  const label = `${s.title} · ${s.artist}`;
  const answer = status === "credited" ? `We've moved the credit for "${label}" to your NotesApp account (@${c.username}).`
    : status === "removed" ? `We've taken "${label}" down from NotesApp Sounds.`
    : `We looked at your claim on "${label}" and didn't uphold it.`;
  await tell?.email(c.email, `Your claim on "${label}"`, [`Hello ${c.name},`, answer, note ? `From the team: ${note}` : "", "Thank you for letting us know. Reply to this email if you have more to add."].filter(Boolean).join("\n\n")).catch(() => {});
  if (status !== "rejected") {
    await tell?.bell(s.ownerUid, status === "credited" ? `The sound from your video ("${label}") was claimed by its owner, so it's now credited to them.` : `The sound from your video ("${label}") was taken down from NotesApp Sounds after a claim by its owner.`, s.fromPost ? `/clockit?v=${s.fromPost}` : "/profile/sounds").catch(() => {});
  }
  return decided;
}
export type { ClaimAsk, ClaimRole };
