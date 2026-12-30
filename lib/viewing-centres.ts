// Viewing centres (docs/VIEWING_CENTRES.md; owner, 30 Dec 2026: "allow viewing centres volunteer ... world over and allow such connections direct
// 1080p access ... they can decide to produce a volunteer for feedback and interviews of people in that viewing center ... on audio or video
// that joins the main live with their permissions", then "mostly for outside Nigeria"). Samples approved the same day ("Build it"). Pure and
// client-safe; the server side is lib/viewing-centres-server.ts.
//
// A centre is a hall, church, restaurant or community group that shows the live to people who come together. It asks, our team approves it, and
// then its own computer opens the big screen. One person there, its volunteer, brings people on air: each reads what it means on the
// volunteer's phone and chooses for themselves. A centre is never a polling place, an observer or part of INEC, and never wears the
// reporters' badge. Never asked for: which party anyone supports, an ID number, or the centre's street address.
import { COUNTRIES } from "./countries";
import { MORE_COUNTRIES } from "./viewing-countries";
import type { CallerWant } from "./studio-crew";
import { PARTY_QUIET_DAYS, lagosDay } from "./studio-standby";

export const CENTRES_PATH = "/election/viewing";
export const CENTRE_NAME = "#NotesApp viewing centre";
export const NOT_INEC = "Not a polling place, and not part of INEC";
export const CENTRES_DELETE_AT = "2027-03-08T23:00:00.000Z"; // sign-ups: 30 days after 6 February, midnight in Lagos
export const GUESTS_DELETE_AT = "2027-08-06T23:00:00.000Z"; // who agreed to go on air: six months, so they can still ask to be taken out
const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// ── Signing up ──
export type CentreStatus = "asked" | "approved" | "declined";
export const SHOWS_ON = [{ id: "projector", label: "Projector" }, { id: "tv", label: "Large TV" }, { id: "led", label: "LED wall" }] as const;
export type ShowsOn = (typeof SHOWS_ON)[number]["id"];
// The centre's own promises, each ticked by the person who runs it.
export const PROMISES = [
  { id: "venue", text: "The venue said yes, and we checked what our city or country asks for" },
  { id: "open", text: "Free entry, open to every side, with no party's campaign and no vote or poll taken" },
  { id: "camera", text: "A sign at the door says people may be filmed, and some seats are never on camera" },
] as const;
export const HOLDS_MAX = 5000;
export type CentreForm = { centre: string; runBy: string; country: string; city: string; holds: number; screen: ShowsOn; speakers: boolean; contact: string; promises: string[] };
export type Centre = CentreForm & {
  uid: string; name: string; username: string; at: string; status: CentreStatus;
  mbps?: number; testedAt?: string;
  checks?: { call?: string; venue?: string; party?: "no" | "yes" }; // who on our team saw the room by video, and the venue's yes
  asked?: { text: string; at: string }; // what our team asked them
  approvedAt?: string; off?: boolean; // off: approved, with its screen switched off
  code?: string; volunteer?: { uid: string; name: string; at: string; status: "asked" | "in" }; // the volunteer's private link, and who used it
  seen?: { at: string; size: ScreenSize };
};
// The countries on the form. Nigeria is there only while a super admin allows it (movement is limited there on voting days).
const WORLD: { code: string; name: string }[] = [...COUNTRIES.map((c) => ({ code: c.code, name: c.name })), ...MORE_COUNTRIES];
export const countryName = (code: string) => WORLD.find((c) => c.code === code)?.name ?? "";
export const countriesFor = (nigeria: boolean) => WORLD.filter((c) => nigeria || c.code !== "NG").sort((a, b) => a.name.localeCompare(b.name));
// What we know a country may ask for, read at its source on 30 December 2026. Everywhere else the centre finds out for itself.
const NOTES: Record<string, string> = {
  GB: "In the UK, showing a live news stream in public may need a TV Licence, and the hall may need its own licence. Ask TV Licensing and your council.",
  AE: "In the UAE, public meetings need a permit from the authorities, and so may filming.",
  SA: "In Saudi Arabia, public demonstrations are illegal and filming for media needs permission. Get a clear yes from the authorities first.",
  NG: "In Nigeria, movement is limited on voting day, and meetings near a polling unit or collation centre are an offence while people vote.",
};
export const countryNote = (code: string) => NOTES[code] ?? "Ask your city or the venue whether a public showing needs a permit or a licence.";

export function cleanForm(b: Record<string, unknown>, nigeria: boolean): { ok: true; value: CentreForm } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const centre = line(b.centre, 60), runBy = line(b.runBy, 80), city = line(b.city, 40), contact = line(b.contact, 80), country = String(b.country ?? "").toUpperCase();
  if (!centre) return no("Write the centre's name.");
  if (!runBy) return no("Write who runs it.");
  if (!countryName(country)) return no("Choose your country.");
  if (country === "NG" && !nigeria) return no("Viewing centres are for places outside Nigeria for now.");
  if (!city) return no("Write your city or town.");
  const holds = Math.floor(Number(b.holds));
  if (!Number.isFinite(holds) || holds < 2 || holds > HOLDS_MAX) return no(`Say how many people it holds, from 2 to ${HOLDS_MAX.toLocaleString("en-GB")}.`);
  if (!SHOWS_ON.some((s) => s.id === b.screen)) return no("Choose what the picture is shown on.");
  if (contact.length < 5) return no("Give a phone number or an email our team can reach you on.");
  const got = Array.isArray(b.promises) ? b.promises.map(String) : [], promises = PROMISES.map((p) => p.id as string).filter((p) => got.includes(p));
  if (promises.length < PROMISES.length) return no("Tick all three lines to go on.");
  return { ok: true, value: { centre, runBy, country, city, holds, screen: b.screen as ShowsOn, speakers: b.speakers === true, contact, promises } };
}

// ── Our team ──
export type CentreSettings = { open: boolean; nigeria: boolean; screens: number; link: string };
export const CENTRE_DEFAULTS: CentreSettings = { open: false, nigeria: false, screens: 100, link: "" };
export const SCREENS_MAX = 1000;
export function cleanCentreSettings(cur: CentreSettings, b: Record<string, unknown>): { ok: true; settings: CentreSettings } | { ok: false; error: string } {
  const s = { ...cur };
  if (typeof b.open === "boolean") s.open = b.open;
  if (typeof b.nigeria === "boolean") s.nigeria = b.nigeria;
  if ("screens" in b) {
    const n = Math.floor(Number(b.screens));
    if (!Number.isFinite(n) || n < 0 || n > SCREENS_MAX) return { ok: false, error: `Choose from 0 to ${SCREENS_MAX.toLocaleString("en-GB")} screens.` };
    s.screens = n;
  }
  if ("link" in b) {
    const raw = String(b.link ?? "").trim(), code = raw.match(/(?:^|\/studio\/join\/)([A-Za-z0-9_-]{12,32})\/?$/)?.[1] ?? "";
    if (raw && !code) return { ok: false, error: "Paste the Reporter link from your show's team page." };
    s.link = code;
  }
  return { ok: true, settings: s };
}
// Why a centre can't be approved yet, or "".
export function approveProblem(c: Pick<Centre, "checks" | "country">, s: Pick<CentreSettings, "nigeria">): string {
  if (c.country === "NG" && !s.nigeria) return "Centres in Nigeria are switched off in Settings.";
  if (c.checks?.party === "yes") return "It's run by a party or a campaign, so it can't be a viewing centre.";
  const left = [!c.checks?.call && "see the room on a video call", !c.checks?.venue && "see the venue's yes", !c.checks?.party && "ask whether a party runs it"].filter(Boolean);
  return left.length ? `First, ${left.join(", then ")}.` : "";
}
export const placeOf = (c: Pick<Centre, "city" | "country">) => `${c.city}, ${countryName(c.country)}`;
export const onAirPlace = (c: Pick<Centre, "city">) => `Viewing centre, ${c.city}`.slice(0, 60); // what viewers see: the city, never the address

// ── The big screen ──
// full: the studio's own picture, drawn on the centre's computer at its full size, with the cameras straight from our relay. light: the delayed
// stream everyone watches, for a slow connection.
export type ScreenSize = "full" | "light";
export const FULL_MBPS = 10, HD_MBPS = 5;
export const speedText = (mbps: number) => (mbps >= FULL_MBPS ? "Good enough for the full 1080p screen" : mbps >= HD_MBPS ? "Enough for a clear picture. 1080p needs 10 Mbps" : "Slow: you'll get the lighter picture everyone sees");
export const SPEED_CHUNK = 2_000_000;
// Which picture to show next, from how the last checks went (one every five seconds). Two bad ones in a row, or four of the last eight, and the
// screen moves to the light picture; it tries the full one again after three minutes, and waits twice as long each time that fails.
export type Health = { bad: number[]; size: ScreenSize; since: number; wait: number };
export const RETRY_MS = 180_000, RETRY_MAX_MS = 1_800_000;
export const freshHealth = (now: number, size: ScreenSize = "full"): Health => ({ bad: [], size, since: now, wait: RETRY_MS });
export function nextHealth(h: Health, bad: boolean, now: number): Health {
  if (h.size === "light") return now - h.since >= h.wait ? { bad: [], size: "full", since: now, wait: h.wait } : h;
  const last = [...h.bad, bad ? 1 : 0].slice(-8), worn = last.reduce((a, b) => a + b, 0);
  if ((last.length >= 2 && last.at(-1) && last.at(-2)) || worn >= 4) return { bad: [], size: "light", since: now, wait: now - h.since < RETRY_MS ? Math.min(RETRY_MAX_MS, h.wait * 2) : RETRY_MS };
  return { ...h, bad: last };
}
export const SCREEN_BEAT_MS = 60_000; // an open screen says so this often
export const SCREEN_LOST_MS = 150_000; // one that went quiet this long gives its place back
export const LOST_MS = 12_000; // nothing heard from us for this long: "We'll be right back"
// Whether this screen may have the full picture: a place it holds already, or a free one.
export function holdScreen(open: Record<string, string>, uid: string, most: number, now: number): { ok: boolean; open: Record<string, string> } {
  const live = Object.fromEntries(Object.entries(open).filter(([, at]) => now - Date.parse(at) < SCREEN_LOST_MS));
  if (!live[uid] && Object.keys(live).length >= most) return { ok: false, open: live };
  return { ok: true, open: { ...live, [uid]: new Date(now).toISOString() } };
}

// ── The volunteer brings people on ──
export type TurnKind = "interview" | "room";
export const TURNS: { id: TurnKind | "words"; label: string; hint: string }[] = [
  { id: "interview", label: "Someone to interview", hint: "Up to three people, one after another" },
  { id: "room", label: "The room's reaction", hint: "A wide picture of the hall, from the front" },
  { id: "words", label: "A written comment", hint: "For the producers to read out" },
];
export const TURN_GUESTS_MAX = 3, ABOUT_MAX = 140, GUEST_NAME_MAX = 30;
export const TURN_MS = 6 * 3600_000; // a turn that was never taken is forgotten after this
export type GuestHow = "both" | "audio";
// What each person reads before they choose. A change here is a new version, so we always know what someone agreed to.
export const CONSENT_VERSION = 1;
export const CONSENT_TEXT = "You may be shown live on #NotesApp, YouTube and Facebook, in Nigeria and everywhere else. It's recorded, and we can't call back what people have already seen.";
export const CONSENT_TICK = "I'm 18 or older, and I agree";
export type Guest = { id: string; name: string; how: GuestHow; at: string };
export type Turn = { kind: TurnKind; about: string; guests: Guest[]; at: string; room: string };
// Beside the volunteer's name on the picture, and in the producers' line.
export type CentreMark = { place: string; kind: TurnKind; about?: string; guests: string[]; how: GuestHow };
// One voice-only person in a turn makes the whole turn sound only: the camera is never up beside someone who said no to it.
export const turnHow = (guests: Pick<Guest, "how">[]): GuestHow => (guests.some((g) => g.how === "audio") ? "audio" : "both");
export const markOf = (t: Pick<Turn, "kind" | "about" | "guests">, place: string): CentreMark => ({ place, kind: t.kind, ...(t.about ? { about: t.about } : {}), guests: t.guests.map((g) => g.name), how: turnHow(t.guests) });
export const centreTitle = (m: Pick<CentreMark, "place" | "guests"> | null | undefined) => (!m ? "" : m.guests.length ? `With ${m.guests.join(", ")} · ${m.place}` : m.place);
export const centreWant = (m: Pick<CentreMark, "how">, want: CallerWant): CallerWant => (m.how === "audio" ? "audio" : want);
export function cleanGuest(b: Record<string, unknown>): { ok: true; name: string; how: GuestHow } | { ok: false; error: string } {
  const name = line(b.name, GUEST_NAME_MAX);
  if (!name) return { ok: false, error: "Write the name to show. A first name is enough." };
  if (b.how !== "both" && b.how !== "audio") return { ok: false, error: "Choose your face and voice, or your voice only." };
  // The tick is the person's own; without it nothing is kept.
  if (b.agree !== true || b.version !== CONSENT_VERSION) return { ok: false, error: "Read the words above, then tick the box to agree." };
  return { ok: true, name, how: b.how };
}
export function cleanTurn(b: Record<string, unknown>): { ok: true; kind: TurnKind; about: string; ids: string[] } | { ok: false; error: string } {
  if (b.kind !== "interview" && b.kind !== "room") return { ok: false, error: "Choose what you have." };
  const about = line(b.about, ABOUT_MAX), ids = [...new Set((Array.isArray(b.guests) ? b.guests : []).map(String))];
  if (!about) return { ok: false, error: "Tell the producers what it's about." };
  if (b.kind === "room") return b.signs === true ? { ok: true, kind: "room", about, ids: [] } : { ok: false, error: "Tick that the sign is up, and no children or no-camera seats are in the picture." };
  if (!ids.length) return { ok: false, error: "Hand the phone to the person first, so they can say yes." };
  if (ids.length > TURN_GUESTS_MAX) return { ok: false, error: `Up to ${TURN_GUESTS_MAX} people in one turn.` };
  return { ok: true, kind: "interview", about, ids };
}
// Nigeria's Electoral Act 2026, section 100: nothing for or against a party or a candidate goes out in the 24 hours before voting or on the day.
export const quietDay = (now = Date.now()) => PARTY_QUIET_DAYS.includes(lagosDay(now));
export const QUIET_TEXT = "Voting day rules are on: say nothing for or against a party or a candidate until the day is over.";

// ── Asking to be taken out ──
export const OUT_CODE = /^[A-Za-z0-9_-]{16,40}$/;
export const outPath = (id: string) => `${CENTRES_PATH}/out/${id}`;
export type GuestDoc = Guest & { centre: string; volunteer: string; place: string; version: number; room?: string; out?: { at: string; note: string; done?: string } };
export type OutRow = { id: string; name: string; how: GuestHow; place: string; agreedAt: string; at: string; note: string; done?: string; room?: string };

// ── What each page gets ──
export type CentreView = { open: boolean; nigeria: boolean; me: Centre | null; live: { id: string; title: string } | null; ready: boolean }; // ready: the team's link is set
export type VolunteerView = {
  centre: { name: string; place: string } | null; why: string; me: boolean; status: "none" | "asked" | "in"; code: string;
  live: { id: string; title: string } | null; guests: Guest[]; turn: Turn | null; quiet: boolean;
};
export const CENTRE_FILTERS = [{ id: "asked", label: "Waiting for you" }, { id: "approved", label: "Approved" }, { id: "declined", label: "Turned down" }] as const;
