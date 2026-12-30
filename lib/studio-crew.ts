// Media Studio Pro: callers, the waiting line and the reporters' team (docs/MEDIA_STUDIO_PRO.md "Callers"; owner, 30 Dec 2026: "host need
// to be able to allow call ins ... the reserve waiting line should be able to queue even more people and gradually bring them to the
// backstage and finally stage ... could easily drop situation update to the producer so they decide whether to call up or not"; "host can
// create a group with producers and intending reporters so they can easily be added into a call from there"; "chosen volunteers are given
// noteschat link"). The samples were approved the same day ("Build it"). Pure and client-safe; the server side is lib/studio-crew-server.ts.
//
// - The waiting line: people in a live who asked to call in, each with sound, video or both. It holds far more than backstage (LINE_MAX);
//   a producer brings them backstage one at a time, and TAKE puts them on air as for any camera.
// - Situation updates: a short text and one picture to the producers, from anyone waiting, backstage or on air, and from the team.
// - The team: people the host chose, through a private link they approve, each with an access. Their NotesChat groups can be linked, so
//   producers call them up from there (it rings like a NotesChat call).
// - Input feeds: an extra seat for a device of the producer's own: a WhatsApp call in a browser tab, a drone's screen (cropped), a phone
//   that carries calls on loudspeaker, or this computer's sound.
import { NIGERIAN_STATES } from "./merch";

// ── Who may join the line ──
export type LineOpen = "off" | "team" | "everyone";
export const LINE_OPENS: { id: LineOpen; label: string; hint: string }[] = [
  { id: "off", label: "Closed", hint: "Nobody new joins. You can still call up your team." },
  { id: "team", label: "My team", hint: "Only reporters you approved can join the line." },
  { id: "everyone", label: "Anyone watching", hint: "Every viewer with an account sees Call in." },
];
export const isLineOpen = (v: unknown): v is LineOpen => v === "off" || v === "team" || v === "everyone";
export const lineOpenOf = (r: { line?: { open?: unknown } | null }): LineOpen => (isLineOpen(r.line?.open) ? r.line!.open as LineOpen : "team");

// ── How a caller comes in ──
export type CallerWant = "both" | "video" | "audio";
export const CALLER_WANTS: { id: CallerWant; label: string; hint: string }[] = [
  { id: "both", label: "Video and sound", hint: "Your camera and your microphone" },
  { id: "audio", label: "Sound only", hint: "Like a phone call. Uses the least data" },
  { id: "video", label: "Video only", hint: "Show what's happening. Your microphone stays off" },
];
export const cleanWant = (v: unknown): CallerWant => (v === "audio" || v === "video" ? v : "both");
export const wantsMic = (w: CallerWant | undefined) => w !== "video";
export const wantsCam = (w: CallerWant | undefined) => w !== "audio";

export const LINE_MAX = 500; // people waiting at once
export const LINE_PAGE = 60; // shown to the producer, longest waiting first
export const UPDATES_PAGE = 40;
export const UPDATE_TEXT_MAX = 280;
export const PLACE_MAX = 60;
export const STOPS_MAX = 200;
export const DEVICE_MAX = 40;
export const RING_MS = 45_000; // a call-up nobody answers stops ringing after this (lib/calls.ts CALL_RING_MS)
export const ANSWER_MS = 10 * 60_000; // once called up, this long to come in without waiting again
export const RECALL_MS = 50_000; // the same person isn't rung again sooner than this

export type LineState = "waiting" | "called" | "declined";
// communityRooms/{id}/line/{uid}, server-only.
export type LineEntry = {
  name: string; avatar: string; want: CallerWant; place: string; at: string; state: LineState;
  team?: boolean; device?: string; stops?: string; calledAt?: string; callId?: string;
  // region: their state, for "Reporter in Kano". safety: a copy of their answers (lib/studio-safety.ts). quiet: called without a ring.
  region?: string; safety?: import("./studio-safety").Safety; quiet?: boolean;
  // A state lead (below) put them forward, and picked says so for the producers' list; viaLead: the lead rang them, so they come to the line.
  pick?: LeadPick; picked?: boolean; viaLead?: boolean;
  centre?: import("./viewing-centres").CentreMark; // a viewing centre's volunteer: the people with them, and what it's about
};
export type LeadPick = { by: string; name: string; state: string; note: string; at: string };
export type LineRow = LineEntry & { uid: string; noAnswer?: boolean };
// communityRooms/{id}/updates/{id}, server-only.
export type SituationUpdate = { uid: string; name: string; place: string; text: string; photo?: string; at: string; from: "line" | "backstage" | "air" | "team"; done?: string; screen?: string; shown?: string; region?: string; pick?: LeadPick };
// region: their state, for that state's lead. pick: the lead asked the producers to look at it first.
// screen: the place viewers may be told, when the exact one stays with the producers (someone hidden or near trouble). shown: when it went on screen.
export type UpdateRow = SituationUpdate & { id: string };
// On the room doc: a caller with a seat (how they came in), and an input feed's owner.
export type RoomCaller = { want: CallerWant; place: string; at: string; badge?: boolean; standby?: import("./studio-standby").StandbyInfo; centre?: import("./viewing-centres").CentreMark }; // badge: a checked election reporter (lib/election-badge.ts); standby: their part (lib/studio-standby.ts)

const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const cleanPlace = (v: unknown) => line(v, PLACE_MAX);
export const cleanStops = (v: unknown) => line(v, STOPS_MAX);
export const cleanDevice = (v: unknown) => line(v, DEVICE_MAX);
export const cleanUpdateText = (v: unknown) => line(v, UPDATE_TEXT_MAX);

// Whether someone was rung and hasn't answered in time.
export const rangOut = (e: Pick<LineEntry, "state" | "calledAt">, now = Date.now()) => e.state === "called" && !!e.calledAt && now - Date.parse(e.calledAt) >= RING_MS;
// Someone a producer called up comes straight backstage for a while; everyone else waits, also the people a state lead rang.
export const calledUp = (e: Pick<LineEntry, "calledAt" | "viaLead"> | null | undefined, now = Date.now()) => !!e?.calledAt && !e.viaLead && now - Date.parse(e.calledAt) < ANSWER_MS;
// May this person join the line? access: their place in the host's team, if any. Updates-only people never come on.
export function mayJoinLine(open: LineOpen, access: CrewAccess | null, called: boolean): { ok: true } | { ok: false; why: string } {
  if (access === "updates") return { ok: false, why: "Your access is for sending updates. Ask the host if you should come on air." };
  if (called || access === "producer") return { ok: true };
  if (open === "everyone") return { ok: true };
  if (open === "team") return access ? { ok: true } : { ok: false, why: "Only the show's own reporters can call in right now." };
  return { ok: false, why: "The show isn't taking callers right now." };
}
// The strap an update makes when a producer puts it on screen: always marked as provisional, with where it came from.
export const updateStrap = (u: Pick<SituationUpdate, "text" | "place" | "screen">) => ({ kicker: `PROVISIONAL${u.screen ?? u.place ? ` · ${u.screen ?? u.place}` : ""}`.slice(0, 40), head: u.text.slice(0, 110) });

// ── The team ──
// Every access is a step up from the one before. A state lead looks after one state's reporters (below): they see only that state's people,
// ring them into the waiting line and put them forward. Only producers bring anyone backstage or put them on air.
export type CrewAccess = "updates" | "reporter" | "lead" | "producer";
export const CREW_ACCESS: { id: CrewAccess; label: string; hint: string }[] = [
  { id: "updates", label: "Updates only", hint: "Sends text and photos, and never goes on air" },
  { id: "reporter", label: "Reporter", hint: "Joins the waiting line, sends updates, can be called up" },
  { id: "lead", label: "State lead", hint: "Looks after one state's reporters: rings them, and puts them forward to the producers" },
  { id: "producer", label: "Producer", hint: "Everything you can do except end the live. One person to a link" },
];
export const isCrewAccess = (v: unknown): v is CrewAccess => CREW_ACCESS.some((a) => a.id === v);
// leads: the state a lead looks after, so they read as "Lagos lead".
export const accessLabel = (a: CrewAccess, leads?: string) => (a === "lead" && leads ? `${leads} lead` : CREW_ACCESS.find((x) => x.id === a)!.label);
export const onePerson = (a: CrewAccess) => a === "producer" || a === "lead"; // a link for this is for one person, and always approved
export const cleanLeads = (v: unknown): string => (NIGERIAN_STATES.includes(String(v)) ? String(v) : "");
export const LEAD_NOTE_MAX = 100;
export const LEAD_LINE_MAX = 200; // people of one state shown to its lead
export const cleanLeadNote = (v: unknown) => line(v, LEAD_NOTE_MAX);

export const CREW_LINKS_MAX = 60; // working links a host keeps at once
export const CREW_LINK_PEOPLE_MAX = 500;
export const CREW_LINK_DAYS_MAX = 60;
export const CREW_GROUPS_MAX = 40; // one for each state and the capital, with room for a few more
export const CREW_MAX = 2000;
export const READY_MS = 24 * 3600_000; // "I'm ready to report" lasts a day

// studioCrewLinks/{code}, server-only. approve: the host lets each person in. cid: the NotesChat group they're put in; group: the link
// was posted in that group, so only its members can use it.
export type CrewLink = {
  hostUid: string; access: CrewAccess; label: string; max: number; used: number; approve: boolean; endsAt: string; at: string;
  cid?: string; group?: boolean; off?: string;
  leads?: string; // a state lead's state
};
export type CrewLinkView = Omit<CrewLink, "hostUid"> & { code: string; working: boolean; why: string };
export type CrewStatus = "asked" | "in" | "out";
// studioCrew/{hostUid}_{uid}, server-only.
export type CrewMember = {
  hostUid: string; uid: string; name: string; username: string; avatar: string; access: CrewAccess; status: CrewStatus;
  state: string; place: string; device: string; stops: string; code: string; cid?: string; at: string; readyAt?: string;
  standby?: import("./studio-standby").StandbyInfo; // presenter, commentator or party representative
  centre?: string; // the viewing centre they volunteer at (lib/viewing-centres.ts): they come on only with people who agreed
  leads?: string; // the state they lead (access "lead"); state above is where they are themselves
};
export type CrewRow = Omit<CrewMember, "hostUid" | "code"> & { ready: boolean };
export type CrewGroup = { cid: string; title: string; members: number };

export const memberId = (hostUid: string, uid: string) => `${hostUid}_${uid}`;
export const isReady = (m: Pick<CrewMember, "readyAt" | "status">, now = Date.now()) => m.status === "in" && !!m.readyAt && now - Date.parse(m.readyAt) < READY_MS;
export const CREW_CODE = /^[A-Za-z0-9_-]{12,32}$/;

// Why a link can't be used now, or "" when it can.
export function linkProblem(l: Pick<CrewLink, "off" | "endsAt" | "used" | "max"> | null | undefined, now = Date.now()): string {
  if (!l || l.off) return "This link has been withdrawn. Ask the person who sent it for a new one.";
  if (now >= Date.parse(l.endsAt)) return "This link has ended. Ask the person who sent it for a new one.";
  if (l.used >= l.max) return "Everyone this link was for has joined. Ask the person who sent it for a new one.";
  return "";
}
// What the host asked for, made safe: a producer's or a state lead's link is always for one person, and always approved by the host.
export function cleanLinkInput(b: Record<string, unknown>, now = new Date()): { ok: true; link: Pick<CrewLink, "access" | "label" | "max" | "approve" | "endsAt" | "leads"> } | { ok: false; error: string } {
  if (!isCrewAccess(b.access)) return { ok: false, error: "Choose what they can do." };
  const days = Math.floor(Number(b.days ?? 14));
  if (!Number.isFinite(days) || days < 1 || days > CREW_LINK_DAYS_MAX) return { ok: false, error: `A link can last from 1 to ${CREW_LINK_DAYS_MAX} days.` };
  const leads = b.access === "lead" ? cleanLeads(b.leads) : "";
  if (b.access === "lead" && !leads) return { ok: false, error: "Choose the state they'll lead." };
  const one = onePerson(b.access), max = one ? 1 : Math.floor(Number(b.max ?? 40));
  if (!Number.isFinite(max) || max < 1 || max > CREW_LINK_PEOPLE_MAX) return { ok: false, error: `A link can be for 1 to ${CREW_LINK_PEOPLE_MAX} people.` };
  return { ok: true, link: {
    access: b.access, max, approve: one || b.approve !== false, ...(leads ? { leads } : {}),
    label: line(b.label, 60) || accessLabel(b.access, leads), endsAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
  } };
}

// ── Input feeds ──
export type InputKind = "whatsapp" | "screen" | "phone" | "dji" | "call" | "sound";
export const INPUT_KINDS: { id: InputKind; label: string; hint: string; name: string; where: "computer" | "phone" }[] = [
  { id: "whatsapp", label: "A WhatsApp call", hint: "Answer it in WhatsApp Web, then share that tab with its sound", name: "WhatsApp call", where: "computer" },
  { id: "screen", label: "A drone or a phone's screen", hint: "Show the flying phone on this computer, share it, and trim the marks off the edges", name: "Drone", where: "computer" },
  { id: "phone", label: "A drone or a phone's screen, no laptop", hint: "An app on the flying phone sends its screen straight here", name: "Drone", where: "phone" },
  { id: "dji", label: "A DJI drone, straight from DJI Fly", hint: "DJI Fly sends the picture itself, with no other app", name: "DJI drone", where: "phone" },
  { id: "sound", label: "Sound from this computer", hint: "A call through Phone Link, or a phone on a cable or podcast box", name: "Phone line", where: "computer" },
  { id: "call", label: "A phone that carries calls", hint: "This phone sits beside the one taking the call on loudspeaker", name: "Phone line", where: "phone" },
];
export const isInputKind = (v: unknown): v is InputKind => INPUT_KINDS.some((k) => k.id === v);
export const INPUTS_MAX = 6; // extra feeds in one live
export const INPUT_LOST_MS = 180_000; // a feed whose device went quiet this long gives its seat back
// Feeds sent by another app on a phone (lib/studio-feeds-server.ts), not by a page of ours: nothing beats for them, so the producers' studios
// ask after them. Their seat waits much longer, since the app may stop and start again.
export const APP_KINDS: readonly string[] = ["phone", "dji"];
export const sendsItself = (k: unknown) => APP_KINDS.includes(String(k));
export const APP_LOST_MS = 30 * 60_000;
export const lostAfter = (k: unknown) => (sendsItself(k) ? APP_LOST_MS : INPUT_LOST_MS);
// kind "hidden": not a device but a person who asked to stay hidden (lib/studio-safety.ts); owner is empty, so nothing here says who.
// up: when an app's feed first arrived. crop: the part of it to show, set by a producer (lib/rooms.ts readers draw it: components/studio/CutVideo.tsx).
export type RoomInput = { owner: string; kind: InputKind | "hidden"; label: string; at: string; up?: string; crop?: Crop };
type FeedRoom = { inputs?: Record<string, RoomInput>; videoOn?: Record<string, string> };
export const feedState = (r: FeedRoom, seat: string): "waiting" | "on" | "lost" => (r.videoOn?.[seat] ? "on" : r.inputs?.[seat]?.up ? "lost" : "waiting");
export const cropsOf = (r: FeedRoom | null | undefined): Record<string, Crop> => Object.fromEntries(Object.entries(r?.inputs ?? {}).flatMap(([k, f]) => (f.crop ? [[k, f.crop]] : [])));
export const inputSeat = (owner: string, n: string) => `${owner}-${n}`; // a seat id: never a member's uid (those have no hyphen)

// ── Trimming a shared picture ──
// The part of the picture that goes out, as fractions of it. DJI and other drone apps keep their numbers and buttons round the edges.
export type Crop = { x: number; y: number; w: number; h: number };
export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 };
export const CROP_MIN = 0.1;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export function cleanCrop(c: Partial<Crop> | null | undefined): Crop {
  const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v) : d);
  const w = clamp(num(c?.w, 1), CROP_MIN, 1), h = clamp(num(c?.h, 1), CROP_MIN, 1);
  return { w, h, x: clamp(num(c?.x, 0), 0, 1 - w), y: clamp(num(c?.y, 0), 0, 1 - h) };
}
export const isFullCrop = (c: Crop) => c.x <= 0.002 && c.y <= 0.002 && c.w >= 0.996 && c.h >= 0.996;
// The crop in whole, even pixels of a frame (video frames store colour for pairs of pixels, so odd edges are refused by browsers).
export function cropPixels(c: Crop, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const even = (n: number) => Math.floor(n / 2) * 2;
  const x = even(clamp(c.x * width, 0, Math.max(0, width - 2))), y = even(clamp(c.y * height, 0, Math.max(0, height - 2)));
  return { x, y, width: Math.max(2, even(Math.min(c.w * width, width - x))), height: Math.max(2, even(Math.min(c.h * height, height - y))) };
}
// Moving the frame, or one of its corners, by a drag of (dx, dy).
export type CropGrip = "move" | "nw" | "ne" | "sw" | "se";
export function dragCrop(c: Crop, grip: CropGrip, dx: number, dy: number): Crop {
  if (grip === "move") return cleanCrop({ ...c, x: clamp(c.x + dx, 0, 1 - c.w), y: clamp(c.y + dy, 0, 1 - c.h) });
  let l = c.x, t = c.y, r = c.x + c.w, b = c.y + c.h;
  if (grip === "nw" || grip === "sw") l = clamp(l + dx, 0, r - CROP_MIN); else r = clamp(r + dx, l + CROP_MIN, 1);
  if (grip === "nw" || grip === "ne") t = clamp(t + dy, 0, b - CROP_MIN); else b = clamp(b + dy, t + CROP_MIN, 1);
  return cleanCrop({ x: l, y: t, w: r - l, h: b - t });
}

// ── State leads (owner, 30 Dec 2026: "state leads"; first planned with "We just need to have a wide range of volunteers with different access
// everywhere") ──
// Are these the lead's people? By the state they joined with, or the one they gave with their safety answers.
export const inState = (state: string, x: { region?: string; state?: string } | null | undefined) => !!state && (x?.region || x?.state || "") === state;
// In the line, the people put forward come first, then the longest waiting. (Safety still sorts above both: lineView.)
export const pickedFirst = (a: Pick<LineEntry, "picked" | "at">, b: Pick<LineEntry, "picked" | "at">) => Number(!!b.picked) - Number(!!a.picked) || a.at.localeCompare(b.at);
export const pickText = (p: LeadPick) => `Put forward by ${p.name}, ${p.state} lead${p.note ? `: ${p.note}` : ""}`;
