// Media Studio Pro: safety first, for callers and reporters (docs/MEDIA_STUDIO_PRO.md "Safety"; owner, 30 Dec 2026: "Elections in Nigeria do
// have violence so easy prompt on the backstage and reserve to make producers know where is heavy violence, whether they are safe to open
// camera openly or disguise, whether they can patch in audio"). Sample approved the same day. Pure and client-safe; the server side is
// lib/studio-safety-server.ts.
//
// - The host switches the questions on for a live (room.line.safety). Anyone waiting, backstage or in the team answers with three taps.
// - Only producers ever see an answer. Nothing about it is written on the room's document, which viewers' apps read.
// - "Keep me hidden": they go on through a seat with no link to their account (an input feed of kind "hidden"), so not even the room's
//   data says who they are. Viewers see "Reporter in Kano".
// - "I'm in danger": off air at once, and the producers are told. Nothing ever rings or makes a sound on the phone of someone near violence.
import type { CallerWant } from "./studio-crew";

export type Around = "calm" | "tense" | "violence";
export type SafeCamera = "open" | "hidden" | "no";
export type SafeSound = "talk" | "whisper" | "around" | "no";
export type Safety = { around: Around; camera: SafeCamera; sound: SafeSound };
export const AROUND: { id: Around; label: string }[] = [{ id: "calm", label: "Calm" }, { id: "tense", label: "Tense" }, { id: "violence", label: "Violence nearby" }];
export const CAMERA_SAFE: { id: SafeCamera; label: string; short: string }[] = [
  { id: "open", label: "Safe to show openly", short: "camera open" }, { id: "hidden", label: "Keep me hidden", short: "keep hidden" }, { id: "no", label: "Not safe", short: "camera not safe" },
];
export const SOUND_SAFE: { id: SafeSound; label: string; short: string }[] = [
  { id: "talk", label: "I can talk", short: "can talk" }, { id: "whisper", label: "I can only whisper", short: "whisper only" }, { id: "around", label: "Sound around me only", short: "sound around them only" }, { id: "no", label: "Not safe", short: "sound not safe" },
];
const has = <T extends string>(l: { id: T }[], v: unknown): v is T => l.some((x) => x.id === v);
export function cleanSafety(b: Record<string, unknown>): Safety | null {
  return has(AROUND, b.around) && has(CAMERA_SAFE, b.camera) && has(SOUND_SAFE, b.sound) ? { around: b.around, camera: b.camera, sound: b.sound } : null;
}
export const safetyText = (s: Safety) => `${CAMERA_SAFE.find((c) => c.id === s.camera)!.short} · ${SOUND_SAFE.find((c) => c.id === s.sound)!.short}`;

// communityRooms/{id}/safety/{uid}, server-only. hot: worth a producer's eye without asking (near trouble, in danger, or on air hidden).
export type SafetyDoc = Partial<Safety> & {
  name: string; place: string; state: string; at: string; hot: boolean;
  danger?: string; seenBy?: string; wasOn?: boolean; // in danger since; the producer who saw it; whether they were taken off air
  ask?: string; msg?: { text: string; at: string }; // a producer's question, or silent message
  seat?: string; // their hidden seat
};
export type SafetyRow = SafetyDoc & { uid: string };
export const answered = (d: Partial<Safety> | null | undefined): d is Safety => !!d && !!d.around && !!d.camera && !!d.sound;
export const isHot = (d: Partial<SafetyDoc>) => !!d.seat || (!!d.danger && !d.seenBy) || d.around === "violence" || d.around === "tense";
export const QUIET_TEXT_MAX = 140;

// What a producer may do with someone in the line. "ask": they haven't answered yet.
export type GoUp = "open" | "hidden" | "sound" | "no" | "ask";
export const GO_LABEL: Record<GoUp, string> = { open: "Bring backstage", hidden: "Bring hidden", sound: "Sound only", no: "Not safe", ask: "Ask first" };
export function goUp(s: Partial<Safety> | null | undefined): GoUp {
  if (!answered(s)) return "ask";
  if (s.camera === "no") return s.sound === "no" ? "no" : "sound";
  return s.camera === "hidden" ? "hidden" : "open";
}
// How they may come in: never with a camera or a microphone they said isn't safe. null: neither is.
export function safeWant(want: CallerWant, s: Partial<Safety> | null | undefined): CallerWant | null {
  if (!answered(s)) return want;
  const cam = s.camera !== "no", mic = s.sound !== "no";
  if (!cam && !mic) return null;
  if (!cam) return "audio";
  return mic ? want : "video";
}
// Nothing rings on this person's phone.
export const staysSilent = (d: Partial<SafetyDoc> | null | undefined) => !!d && (d.around === "violence" || d.sound === "no" || !!d.danger);
// Worst first.
export const safetyRank = (d: Partial<SafetyDoc> | null | undefined) => (d?.danger ? 0 : d?.around === "violence" ? 1 : d?.around === "tense" ? 2 : 3);
export const hiddenName = (state: string) => (state ? `Reporter in ${state}` : "Reporter in the field");

export type Heat = { state: string; violence: number; tense: number };
export function heatOf(rows: Pick<SafetyDoc, "around" | "state" | "danger">[]): Heat[] {
  const by = new Map<string, Heat>();
  for (const r of rows) {
    const bad = r.around === "violence" || !!r.danger;
    if (!bad && r.around !== "tense") continue;
    const k = r.state || "No state given", h = by.get(k) ?? { state: k, violence: 0, tense: 0 };
    if (bad) h.violence++; else h.tense++;
    by.set(k, h);
  }
  return [...by.values()].sort((a, b) => b.violence - a.violence || b.tense - a.tense || a.state.localeCompare(b.state));
}
export const heatText = (h: Heat) => `${h.state}: ${[h.violence ? `${h.violence} near violence` : "", h.tense ? `${h.tense} tense` : ""].filter(Boolean).join(", ")}`;
