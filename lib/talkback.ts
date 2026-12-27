// Talkback in Media Studio Pro (Phase 2, docs/MEDIA_STUDIO_PRO.md; owner, 27 Dec 2026: talkback for "host, producers, editors and camera
// handlers that are not on stage, even presenters that are not on stage"). Pure rules; the server side is talkStep in lib/rooms-server.ts.
//
// Two ways to reach a camera, neither of which viewers, the recording or YouTube/Facebook ever get:
//   voice: the talker's own second track on the relay (`talk` in their relay record). Only the people in talk[from].to may pull it, and
//     only while it's there. The producer talks to one camera, a few, or the whole team; anyone else in the team answers the producers.
//   cues: big text on the camera's screen ("Go wider"), for phones on speaker in the hall, where a voice would leak into another microphone.
import type { RoomDoc } from "./rooms";
import { presentIn, producesShow } from "./rooms";

export type TalkEntry = { to: string[]; at: string };
export type TalkState = Record<string, TalkEntry>; // who is talking now → to whom
export type Cue = { text: string; by: string; at: string; ack?: string };
export type CueState = Record<string, Cue>; // the camera → its latest cue

export const CUES = ["Stand by", "You're next", "Go wider", "Get closer", "Hold still", "Follow the speaker", "Find the cake", "Wrap up", "Thank you"] as const;
export const CUE_MAX = 40;
export const CUE_SHOW_MS = 20_000; // a cue nobody acknowledged leaves the screen after this
export const TALK_STALE_MS = 60_000; // a talk that was never let go (a dropped phone) stops counting after this

type R = Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "mods" | "pro">;
// The team: the host, everyone with a seat (on air or backstage) and the team members given a role, on stage or not.
export const teamOf = (r: Pick<RoomDoc, "hostUid" | "speakers" | "mods">) => [...new Set([r.hostUid, ...r.speakers, ...Object.keys(r.mods ?? {})])];
export const producersOf = (r: Pick<RoomDoc, "hostUid" | "speakers" | "mods">) => teamOf(r).filter((u) => producesShow(r, u));
export const inTeam = (r: Pick<RoomDoc, "hostUid" | "speakers" | "mods">, uid: string) => teamOf(r).includes(uid);

// Whom a press of Talk reaches. A producer: "all" (the whole team but them), or the people chosen. Anyone else in the team: the producers.
export function talkTargets(r: R, uid: string, to: unknown): { ok: true; to: string[] } | { ok: false; error: string } {
  if (!r.pro) return { ok: false, error: "Talkback is part of Media Studio Pro." };
  if (!inTeam(r, uid)) return { ok: false, error: "Only the team can use talkback." };
  const team = teamOf(r).filter((u) => u !== uid);
  if (!producesShow(r, uid)) {
    const prods = producersOf(r).filter((u) => u !== uid);
    return prods.length ? { ok: true, to: prods } : { ok: false, error: "No producer is here to answer." };
  }
  if (to === "all") return team.length ? { ok: true, to: team } : { ok: false, error: "Nobody else is in the team yet." };
  const want = (Array.isArray(to) ? to : [to]).map((v) => String(v ?? "")).filter(Boolean);
  const out = [...new Set(want)].filter((u) => team.includes(u)).slice(0, 30);
  if (!out.length) return { ok: false, error: "Choose who to talk to." };
  return { ok: true, to: out };
}

const fresh = (at: string | undefined, now: number, ms: number) => !!at && now - Date.parse(at) < ms;
// Who is talking to me now (newest first).
export function talkingTo(r: Pick<RoomDoc, "talk">, me: string, now = Date.now()): { from: string; to: string[]; at: string }[] {
  return Object.entries(r.talk ?? {}).filter(([from, t]) => from !== me && t.to.includes(me) && fresh(t.at, now, TALK_STALE_MS))
    .map(([from, t]) => ({ from, ...t })).sort((a, b) => b.at.localeCompare(a.at));
}
// May uid receive from's talkback voice: a Pro live, uid here (on stage, or in the room as a team member) and in from's list right now.
export function canPullTalk(r: R & Pick<RoomDoc, "status" | "mode" | "talk">, uid: string, from: string, now = Date.now(), listenerHere = false): boolean {
  const t = r.talk?.[from];
  return !!r.pro && r.status === "live" && r.mode === "relay" && uid !== from && inTeam(r, uid) && (presentIn(r, now).includes(uid) || listenerHere)
    && !!t && t.to.includes(uid) && fresh(t.at, now, TALK_STALE_MS);
}
// What talkback voices I should receive now, keyed so a fresh press is pulled again.
export const talkPullsFor = (r: Pick<RoomDoc, "talk">, me: string, now = Date.now()) => talkingTo(r, me, now).map((t) => ({ uid: t.from, key: `${t.from}@${t.at}` }));

// A cue's words: one of CUES, or the producer's own, short.
export function cleanCue(v: unknown): string | null {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, CUE_MAX);
  return s ? s : null;
}
// The cue on my screen now, if any: until I tap Got it, or CUE_SHOW_MS after it came.
export function cueFor(r: Pick<RoomDoc, "cues">, me: string, now = Date.now()): Cue | null {
  const c = r.cues?.[me];
  return c && !c.ack && fresh(c.at, now, CUE_SHOW_MS) ? c : null;
}
