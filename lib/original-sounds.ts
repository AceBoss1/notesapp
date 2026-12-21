// Original sounds (Adams, 19 Dec 2026): "Can audios posted first by a creator on ClockIt-Na be tagged original and added to NotesApp
// sounds as the first uploaded own with link for claim/removal by whoever actually owns it in future. That way other creators can reuse
// just the audio."
//
// A ready ClockIt-Na (Media) video for everyone, with its own sound (no NotesApp Sound on it) and shares and remixes allowed, gives its
// audio to NotesApp Sounds as "Original sound · @creator", credited to the creator who posted it first. If the same audio is already an
// Original sound (its print matches, lib/sound-print.ts), the new video is linked to that sound instead, so the first creator keeps the
// credit. Other creators can then use just the audio ("Use this sound"), like any song.
// Every Original sound has a claim link (/sounds/<id>/claim): whoever really owns the audio can ask for the credit or for it to be taken
// down; the team decides on Admin → Sounds. Server side: lib/original-sounds-server.ts. The plan: docs/CLOCKIT.md, "Original sounds".
//
// Pure parts only (shared by the browser and the server).

export const ORIGINAL_TITLE = "Original sound";
export const originalArtist = (username: string) => `@${username}`;
export const ORIGINAL_MIN_SECONDS = 3;
// How many Original sounds the pickers list (the most used first); any other one still plays and has its page.
export const ORIGINALS_IN_LIST = 100;
// Waiting for Cloudflare to make the audio file, at most a day; then the video simply has no Original sound.
export const ORIGINAL_GIVE_UP_MS = 86_400_000;

// On a post: what became of its sound. waiting: the video isn't ready yet; extracting: Cloudflare is making the audio file; ready: the
// post made a new Original sound; matched: the audio was already an Original sound (soundId is that one); none: no Original sound
// (silent, not for everyone, remixes off, a teen creator, or the audio couldn't be made: `why`).
export type OriginalState = "waiting" | "extracting" | "ready" | "matched" | "none";
export type PostOriginal = { state: OriginalState; soundId?: string; why?: string; startedAt?: string };

// Who may give their video's sound: a video for everyone with its own sound, shares and remixes allowed, and a creator who isn't a child
// or in teen mode (the same rule as remixing).
export function originalEligible(p: { kind?: string; songId?: string; audience?: string; allowShares?: boolean }, creator: { teen?: boolean; kid?: boolean } | undefined): boolean {
  return p.kind === "video" && !p.songId && p.audience === "everyone" && p.allowShares !== false && !!creator && creator.teen !== true && creator.kid !== true;
}

// ── Claims (/sounds/<id>/claim, Admin → Sounds) ──────────────────────────────────────────────────────────────────────────────────
export type ClaimAsk = "credit" | "remove";
export type ClaimRole = "owner" | "agent";
export type ClaimStatus = "open" | "credited" | "removed" | "rejected";
export const CLAIM_ASK_LABEL: Record<ClaimAsk, string> = { credit: "Credit the sound to me", remove: "Take the sound down" };
export const CLAIM_ROLE_LABEL: Record<ClaimRole, string> = { owner: "I own this audio", agent: "I act for the owner (label, publisher, manager)" };
export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = { open: "Waiting for the team", credited: "Credit moved", removed: "Taken down", rejected: "Not upheld" };
export const CLAIM_LINKS_MAX = 5;
export const CLAIM_NOTE_MAX = 2000;
export const claimPath = (soundId: string) => `/sounds/${encodeURIComponent(soundId)}/claim`;
// Original sound ids start "original-" (lib/original-sounds-server.ts).
export const isOriginalSoundId = (id: string | undefined): boolean => !!id && id.startsWith("original-");
// The notice where an Original sound is picked or used ("Use this sound" and the sound picker; Adams, 21 Dec 2026). The sound page has
// the longer one for whoever owns the audio.
export const ORIGINAL_USE_NOTICE = "Credited to the creator who posted it first. If the real owner claims it, the credit can move to them or the sound can be taken down; your video then keeps its own sound and plays without this one.";

export type ClaimInput = { name: string; email: string; role: ClaimRole; ask: ClaimAsk; links: string[]; note: string };
export class ClaimError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
// The claim form, checked the same way in the browser and on the server.
export function cleanClaim(raw: Record<string, unknown>): ClaimInput {
  const name = String(raw.name ?? "").trim().slice(0, 100);
  if (name.length < 2) throw new ClaimError(400, "Write your name (or your company's).");
  const email = String(raw.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ClaimError(400, "Write an email address we can answer you at.");
  const role = raw.role === "agent" ? "agent" : raw.role === "owner" ? "owner" : null;
  if (!role) throw new ClaimError(400, "Say whether you own the audio or act for the owner.");
  const ask = raw.ask === "remove" ? "remove" : raw.ask === "credit" ? "credit" : null;
  if (!ask) throw new ClaimError(400, "Choose what you'd like us to do.");
  const links = (Array.isArray(raw.links) ? raw.links : []).map((l) => String(l).trim()).filter(Boolean).slice(0, CLAIM_LINKS_MAX);
  if (links.some((l) => !/^https:\/\/[^\s]+\.[^\s]+$/.test(l) || l.length > 500)) throw new ClaimError(400, "Links must start with https://");
  const note = String(raw.note ?? "").trim().slice(0, CLAIM_NOTE_MAX);
  if (!links.length && note.length < 20) throw new ClaimError(400, "Show us it's yours: add a link to where the audio was first published, or tell us more about it.");
  if (raw.truthful !== true) throw new ClaimError(400, "Tick the box to confirm what you wrote is true.");
  return { name, email, role, ask, links, note };
}
