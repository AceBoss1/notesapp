// The observers' portal (docs/ELECTION_OBSERVERS.md; owner, 30 Dec 2026: "we just have to open a petal for them to enroll, pick the ones with
// qualified equipment, get trained with how to use them ... tag their devices already and have a proposed itinerary if they're on a moving
// track"; samples approved the same day: "Build it"). Accredited election observers enrol, test their phone, and, once our team has chosen
// them, pass an identity check, train, book a practice call, tag their devices and give their planned stops. Then they join the show's team
// through Media Studio Pro's own volunteer link (lib/studio-crew.ts). Pure and client-safe; the server is lib/election-observers-server.ts.
//
// Never asked for or kept: a NIN or any other ID number, a voter's card, a picture or number of the INEC tag, which party someone supports,
// a home address, or a live location. Everything here is deleted 30 days after the last vote (OBSERVERS_DELETE_AT).
import { INEC_GROUPS, type ObserverGroup } from "./inec-observer-groups";
import { NIGERIAN_STATES } from "./merch";
import { LESSONS } from "./election-training";
import type { CrewAccess } from "./studio-crew";
import type { CheckPlan, Watch } from "./election-checkins";

export const OBSERVERS_PATH = "/election/observers";

export type VoteId = "jan" | "feb";
export const VOTES: { id: VoteId; date: string; label: string; what: string }[] = [
  { id: "jan", date: "2027-01-16", label: "January 16", what: "President and National Assembly" },
  { id: "feb", date: "2027-02-06", label: "February 6", what: "Governors and state assemblies" },
];
export const isVote = (v: unknown): v is VoteId => v === "jan" || v === "feb";
export const OBSERVERS_DELETE_AT = "2027-03-08T23:00:00.000Z"; // 30 days after 6 February, midnight in Lagos
// The vote coming up (or on): the January one until the live that covers it has ended.
export const nextVote = (now = Date.now()): VoteId => (now < Date.parse("2027-01-20T17:00:00.000Z") ? "jan" : "feb");

export const LANGUAGES = ["English", "Pidgin", "Hausa", "Yoruba", "Igbo", "Fulfulde", "Kanuri", "Tiv", "Ijaw", "Efik or Ibibio", "Edo", "Nupe"] as const;
export type OnAir = "yes" | "notyet" | "unsure";
export const ON_AIR: { id: OnAir; label: string }[] = [{ id: "yes", label: "Yes" }, { id: "notyet", label: "Not yet" }, { id: "unsure", label: "I don't know" }];

// ── Enrolling ──
export type Enrolment = {
  groupId: string; // an INEC row (lib/inec-observer-groups.ts), "x:<name>" for one the team added, or "other"
  groupName: string; contactName: string; contactEmail: string; phone: string;
  state: string; lga: string; votes: VoteId[]; languages: string[]; moving: boolean; night: boolean; onAir: OnAir;
};
export const CONFIRMS = [
  { id: "adult", label: "I'm 18 or over." },
  { id: "group", label: "My group knows I'm enrolling, and you may ask them about me." },
  { id: "party", label: "I'm not a candidate, party agent or party worker, and I won't campaign while reporting." },
  { id: "data", label: "You may keep these details to choose, train and contact me for this show. I can delete them here at any time, and they're deleted 30 days after the last vote." },
  { id: "shown", label: "What I send may be shown live and in replays. I can ask for my name to be left out." },
] as const;

const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const isEmail = (s: string) => s.length <= 200 && /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(s);
export const isPhone = (s: string) => /^\+?[\d\s()-]{7,20}$/.test(s) && s.replace(/\D/g, "").length >= 7;
export const GROUPS_ADDED_MAX = 50;
export const addedGroups = (names: readonly string[] | undefined): ObserverGroup[] => (names ?? []).map((name) => ({ id: `x:${name}`, name }));
export const allGroups = (added?: readonly string[]): ObserverGroup[] => [...INEC_GROUPS, ...addedGroups(added)];
export const groupListed = (o: Pick<Enrolment, "groupId">, added?: readonly string[]) => o.groupId !== "other" && allGroups(added).some((g) => g.id === o.groupId);
// Typing part of a name, in any order of words.
export function findGroups(q: string, groups: readonly ObserverGroup[], most = 8): ObserverGroup[] {
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set<string>();
  return groups.filter((g) => { const n = g.name.toLowerCase(); if (seen.has(n) || !words.every((w) => n.includes(w))) return false; seen.add(n); return true; }).slice(0, most);
}

export function cleanEnrolment(b: Record<string, unknown>, added?: readonly string[]): { ok: true; value: Enrolment } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const groupId = String(b.groupId ?? "");
  const known = allGroups(added).find((g) => g.id === groupId);
  const typed = line(b.groupName, 160);
  if (!known && groupId !== "other") return no("Pick your observer group from INEC's list.");
  if (!known && !typed) return no("Type your group's name.");
  const contactName = line(b.contactName, 80), contactEmail = line(b.contactEmail, 200).toLowerCase(), phone = line(b.phone, 30);
  if (!contactName) return no("Give the name of your group's contact person.");
  if (!isEmail(contactEmail)) return no("Give your group's contact person's work email.");
  if (!isPhone(phone)) return no("Give a phone number we can reach you on.");
  const state = String(b.state ?? ""), lga = line(b.lga, 60);
  if (!NIGERIAN_STATES.includes(state)) return no("Choose the state you're assigned to.");
  if (!lga) return no("Say which local government you're assigned to.");
  const votes = VOTES.map((v) => v.id).filter((v) => Array.isArray(b.votes) && b.votes.includes(v));
  if (!votes.length) return no("Choose January 16, February 6 or both.");
  const languages = LANGUAGES.filter((l) => Array.isArray(b.languages) && b.languages.includes(l));
  if (!languages.length) return no("Choose at least one language you can report in.");
  const onAir = ON_AIR.find((x) => x.id === b.onAir)?.id;
  if (!onAir) return no("Say whether your group has agreed that you may speak on air.");
  const said = Array.isArray(b.confirms) ? b.confirms : [];
  if (!CONFIRMS.every((c) => said.includes(c.id))) return no("Please confirm each line at the end.");
  return { ok: true, value: { groupId: known?.id ?? "other", groupName: known?.name ?? typed, contactName, contactEmail, phone, state, lga, votes, languages: [...languages], moving: b.moving === true, night: b.night === true, onAir } };
}

// ── The phone's own test ──
export const LIVE_MBPS = 1.5; // live video needs this much upload; one camera sends about 0.6 (lib/rooms.ts), and the rest is room for a bad minute
export const LIVE_HEIGHT = 480; // the show's own picture (its shorter side)
export const SPEED_BYTES = 750_000;
export type Equipment = { at: string; phone: string; camera: number; sound: boolean; mbps: number; power: boolean; sim: boolean }; // camera: the picture's shorter side in pixels, 0 when it didn't open
export function cleanEquipment(b: Record<string, unknown>, now: Date): Equipment {
  const num = (v: unknown, max: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0; };
  return { at: now.toISOString(), phone: line(b.phone, 60), camera: Math.round(num(b.camera, 4320)), sound: b.sound === true, mbps: Math.round(num(b.mbps, 1000) * 10) / 10, power: b.power === true, sim: b.sim === true };
}
export type SendLevel = "video" | "sound" | "photos";
export const LEVEL_LABEL: Record<SendLevel, string> = { video: "Live video", sound: "Sound and photos", photos: "Photos and text" };
export const levelOf = (e: Equipment | null | undefined): SendLevel | null =>
  (!e ? null : e.camera >= LIVE_HEIGHT && e.sound && e.mbps >= LIVE_MBPS ? "video" : e.sound ? "sound" : "photos");

// ── Training ──
export const QUIZ_PASS = 8;
// course: they passed by finishing the course the team set (settings.course), which has its own lessons and quiz.
export type Training = { done: string[]; tries: number; best?: number; passedAt?: string; course?: string };
export const NO_TRAINING: Training = { done: [], tries: 0 };
export const TRAIN_STEPS = LESSONS.length + 1; // the lessons, then the quiz
export const trainedSteps = (t: Training | undefined) => t?.course && t.passedAt ? TRAIN_STEPS : LESSONS.filter((l) => t?.done.includes(l.id)).length + (t?.passedAt ? 1 : 0);
export const trained = (t: Training | undefined) => trainedSteps(t) === TRAIN_STEPS;

// ── Devices and planned stops ──
export const DEVICES_MAX = 3;
export type Device = { letter: string; name: string; use: SendLevel };
const LETTERS = ["A", "B", "C"];
export const deviceTag = (tag: string, d: Pick<Device, "letter">) => `${tag}-${d.letter}`;
export function cleanDevices(v: unknown): Device[] {
  return (Array.isArray(v) ? v : []).slice(0, DEVICES_MAX).map((x) => ({ name: line((x as Device)?.name, 40), use: (["video", "sound", "photos"] as const).find((u) => u === (x as Device)?.use) ?? "video" }))
    .filter((d) => d.name).map((d, i) => ({ letter: LETTERS[i], ...d }));
}
export const STOPS_EACH_MAX = 8;
export type Stop = { vote: VoteId; time: string; place: string; what: string };
export function cleanPlannedStops(v: unknown): { ok: true; stops: Stop[] } | { ok: false; error: string } {
  const stops: Stop[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, 40) as Record<string, unknown>[]) {
    const time = String(x?.time ?? ""), place = line(x?.place, 60), what = line(x?.what, 40);
    if (!time && !place) continue;
    if (!isVote(x?.vote)) return { ok: false, error: "Choose which vote each stop is for." };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: "Give each stop a time." };
    if (!place) return { ok: false, error: "Say where each stop is, like Unit 019, Mushin." };
    stops.push({ vote: x.vote, time, place, what });
  }
  for (const v2 of VOTES) if (stops.filter((s) => s.vote === v2.id).length > STOPS_EACH_MAX) return { ok: false, error: `Up to ${STOPS_EACH_MAX} stops for each vote.` };
  return { ok: true, stops: stops.sort((a, b) => a.vote.localeCompare(b.vote) * -1 || a.time.localeCompare(b.time)) };
}
export const timeText = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const stopsText = (stops: readonly Stop[] | undefined, vote: VoteId) => (stops ?? []).filter((s) => s.vote === vote).map((s) => `${s.time} ${s.place}`).join("; ").slice(0, 200);
// The stop someone is heading for: on the day, the next one by Lagos time (or the last); before it, the first.
export function nextStop(stops: readonly Stop[] | undefined, vote: VoteId, now = Date.now()): Stop | null {
  const mine = (stops ?? []).filter((s) => s.vote === vote);
  if (!mine.length) return null;
  const lagos = new Date(now + 3_600_000).toISOString(), day = VOTES.find((v) => v.id === vote)!.date;
  if (lagos.slice(0, 10) !== day) return mine[0];
  return mine.find((s) => s.time >= lagos.slice(11, 16)) ?? mine[mine.length - 1];
}

// A tag before the day: the state's two letters, a number, and a letter for each phone (LA-014-A). INEC's own letters aren't used, so nobody
// takes a tag for an INEC number.
export const STATE_CODE: Record<string, string> = {
  Abia: "AB", Adamawa: "AD", "Akwa Ibom": "AK", Anambra: "AN", Bauchi: "BA", Bayelsa: "BY", Benue: "BN", Borno: "BO", "Cross River": "CR", Delta: "DT", Ebonyi: "EB", Edo: "ED",
  Ekiti: "EK", Enugu: "EN", "FCT (Abuja)": "FC", Gombe: "GM", Imo: "IM", Jigawa: "JG", Kaduna: "KD", Kano: "KN", Katsina: "KT", Kebbi: "KB", Kogi: "KG", Kwara: "KW", Lagos: "LA",
  Nasarawa: "NS", Niger: "NG", Ogun: "OG", Ondo: "OD", Osun: "OS", Oyo: "OY", Plateau: "PL", Rivers: "RV", Sokoto: "SO", Taraba: "TR", Yobe: "YB", Zamfara: "ZM",
};
export const makeTag = (state: string, n: number) => `${STATE_CODE[state] ?? "NA"}-${String(n).padStart(3, "0")}`;

// ── The record ── electionObservers/{uid}, server-only.
export type ObserverStatus = "enrolled" | "chosen" | "declined";
export type ObserverAccess = Exclude<CrewAccess, "producer" | "lead">;
export type Observer = Enrolment & {
  uid: string; name: string; username: string; avatar: string; at: string; status: ObserverStatus;
  equipment?: Equipment;
  groupYes?: { at: string; onAir: boolean }; // the group's own answer, written down by our team
  asked?: { what: AskId; at: string };
  access?: ObserverAccess; chosenAt?: string; tag?: string;
  idStartedAt?: string; idPassedAt?: string; idFailedAt?: string;
  training?: Training; practice?: { at: string; doneAt?: string };
  devices?: Device[]; stops?: Stop[]; emergency?: { name: string; phone: string };
  joined?: { at: string; status: "asked" | "in" };
  watch?: Watch; // checking in on the day (lib/election-checkins.ts)
};
// What our team can ask someone for with one press.
export const ASKS = [
  { id: "group", label: "Their group's yes", say: "We're still waiting for your observer group to confirm you. Please ask your contact person to answer us." },
  { id: "equipment", label: "The phone test", say: "Please test your phone's camera, sound and speed on the observers' page." },
  { id: "id", label: "The identity check", say: "Please finish your identity check on the observers' page." },
  { id: "training", label: "The training", say: "Please finish your training and the quiz on the observers' page." },
  { id: "practice", label: "A practice call time", say: "Please choose a time for your practice call on the observers' page." },
  { id: "devices", label: "Devices and stops", say: "Please add your devices and any planned stops on the observers' page." },
] as const;
export type AskId = (typeof ASKS)[number]["id"];

// Why someone can't be chosen yet, or "".
export function chooseProblem(o: Pick<Observer, "groupId" | "groupYes" | "equipment" | "status">, access: ObserverAccess, added?: readonly string[]): string {
  if (!groupListed(o, added)) return "Their group isn't on INEC's list, so they can't be chosen.";
  if (!o.groupYes) return "Their group hasn't confirmed them yet.";
  if (!o.equipment) return "They haven't tested their phone yet.";
  if (access === "reporter" && !o.groupYes.onAir) return "Their group hasn't agreed that they may speak on air. Choose Updates only.";
  return "";
}
export type StepId = "enrol" | "equipment" | "chosen" | "id" | "training" | "practice" | "devices" | "join";
export const STEPS: { id: StepId; label: string }[] = [
  { id: "enrol", label: "Enrol" }, { id: "equipment", label: "Test your phone" }, { id: "chosen", label: "Wait to be chosen" }, { id: "id", label: "Identity check" },
  { id: "training", label: "Training" }, { id: "practice", label: "Practice call" }, { id: "devices", label: "Devices and stops" }, { id: "join", label: "Join the team" },
];
export function stepsDone(o: Observer | null): Record<StepId, boolean> {
  return {
    enrol: !!o, equipment: !!o?.equipment, chosen: o?.status === "chosen", id: !!o?.idPassedAt, training: trained(o?.training), practice: !!o?.practice?.doneAt,
    devices: !!o?.devices?.length && (!o.moving || !!o.stops?.length), join: !!o?.joined,
  };
}
// What they still have to do before they can join the show's team.
export const missingToJoin = (o: Observer): string[] => {
  const d = stepsDone(o);
  return ([["equipment", "test your phone"], ["id", "pass the identity check"], ["training", "finish the training"], ["practice", "have your practice call"], ["devices", o.moving ? "add your devices and stops" : "add your devices"]] as [StepId, string][]).filter(([k]) => !d[k]).map(([, t]) => t);
};

// ── What our team sees ──
export type Tone = "good" | "wait" | "bad" | "info" | "plain";
export function markers(o: Observer, added?: readonly string[], course = false): { text: string; tone: Tone }[] {
  if (!groupListed(o, added)) return [{ text: "Not on INEC's list", tone: "bad" }];
  if (o.status === "declined") return [{ text: "Not this time", tone: "plain" }];
  if (o.status === "enrolled") {
    const out: { text: string; tone: Tone }[] = [];
    if (!o.groupYes) out.push({ text: "Group's yes missing", tone: "wait" });
    if (!o.equipment) out.push({ text: "Phone not tested", tone: "wait" });
    return out.length ? out : [{ text: "Ready", tone: "good" }];
  }
  const out: { text: string; tone: Tone }[] = [{ text: "Chosen", tone: "info" }];
  if (o.joined) return [...out, o.joined.status === "in" ? { text: "In the team", tone: "good" } : { text: "Asked to join the team", tone: "wait" }];
  if (!o.idPassedAt) return [...out, o.idFailedAt ? { text: "ID check not passed", tone: "wait" } : { text: "ID check next", tone: "plain" }];
  out.push({ text: "ID checked", tone: "good" });
  if (!trained(o.training)) out.push({ text: course ? "Course next" : `Training ${trainedSteps(o.training)} of ${TRAIN_STEPS}`, tone: "plain" });
  else if (!o.practice?.doneAt) out.push({ text: "Practice call next", tone: "plain" });
  else if (!stepsDone(o).devices) out.push({ text: "Devices next", tone: "plain" });
  return out;
}
export const isReadyToChoose = (o: Observer, added?: readonly string[]) => o.status === "enrolled" && !chooseProblem(o, "updates", added);
export type FilterId = "all" | "ready" | "group" | "chosen" | "video" | "moving" | "night";
export const FILTERS: { id: FilterId; label: string }[] = [
  { id: "all", label: "Everyone" }, { id: "ready", label: "Ready" }, { id: "group", label: "Group's yes missing" }, { id: "chosen", label: "Chosen" }, { id: "video", label: "Live video" }, { id: "moving", label: "On the move" }, { id: "night", label: "Nights" },
];
export function inFilter(o: Observer, f: FilterId, added?: readonly string[]): boolean {
  switch (f) {
    case "ready": return isReadyToChoose(o, added);
    case "group": return o.status === "enrolled" && groupListed(o, added) && !o.groupYes;
    case "chosen": return o.status === "chosen";
    case "video": return levelOf(o.equipment) === "video";
    case "moving": return o.moving;
    case "night": return o.night;
    default: return true;
  }
}
// Chosen people in each state for one vote, against how many the team wants there. The emptiest first.
export type StateCover = { state: string; have: number; want: number };
export function coverage(people: readonly Pick<Observer, "state" | "status" | "votes">[], s: Pick<ObserverSettings, "perState" | "states">, vote: VoteId): StateCover[] {
  return NIGERIAN_STATES.map((state) => ({ state, want: s.states[state] ?? s.perState, have: people.filter((o) => o.state === state && o.status === "chosen" && o.votes.includes(vote)).length }))
    .sort((a, b) => a.have / Math.max(1, a.want) - b.have / Math.max(1, b.want) || a.state.localeCompare(b.state));
}

// ── Settings ── serverConfig/electionObservers. Starts closed: nothing can be sent in until a super admin opens it.
export type Slot = { at: string; most: number };
export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const isDay = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00.000Z`));
export const DRILLS_MAX = 20;
export const WATCHERS_MAX = 10;
export type CourseLink = { id: string; slug: string; title: string };
export type ObserverSettings = CheckPlan & {
  course: CourseLink | null; // a Notes Academy course that takes the place of the five lessons and the quiz here
  watchers: { uid: string; username: string }[]; // who is told when someone is late to check in; nobody here: the show's host
  open: boolean; closesAt: string; idCheck: boolean; perState: number; states: Record<string, number>; slots: Slot[]; added: string[];
  links: Partial<Record<ObserverAccess, string>>; // the show team's volunteer links (lib/studio-crew.ts), by access
};
export const OBSERVER_DEFAULTS: ObserverSettings = { open: false, closesAt: "2027-01-08T22:59:00.000Z", idCheck: false, perState: 4, states: {}, slots: [], added: [], links: {}, arriveBy: "08:00", drills: [], course: null, watchers: [] };
export const SLOTS_MAX = 200;
export const SLOT_PEOPLE_MAX = 30;
export function cleanSettings(cur: ObserverSettings, b: Record<string, unknown>): { ok: true; settings: ObserverSettings } | { ok: false; error: string } {
  const s: ObserverSettings = { ...cur };
  const no = (error: string) => ({ ok: false as const, error });
  if ("open" in b) s.open = b.open === true;
  if ("idCheck" in b) s.idCheck = b.idCheck === true;
  if ("closesAt" in b) { const t = Date.parse(String(b.closesAt)); if (!Number.isFinite(t)) return no("Choose when enrolment closes."); s.closesAt = new Date(t).toISOString(); }
  if ("perState" in b) { const n = Number(b.perState); if (!Number.isInteger(n) || n < 0 || n > 200) return no("People wanted in each state: a whole number from 0 to 200."); s.perState = n; }
  if ("states" in b) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries((b.states ?? {}) as Record<string, unknown>)) {
      const n = Number(v);
      if (!NIGERIAN_STATES.includes(k)) return no(`${line(k, 40)} isn't a state.`);
      if (!Number.isInteger(n) || n < 0 || n > 200) return no(`${k}: a whole number from 0 to 200.`);
      out[k] = n;
    }
    s.states = out;
  }
  if ("slots" in b) {
    const seen = new Map<string, Slot>();
    for (const x of (Array.isArray(b.slots) ? b.slots : []).slice(0, SLOTS_MAX) as Record<string, unknown>[]) {
      const t = Date.parse(String(x?.at)), most = Number(x?.most);
      if (!Number.isFinite(t)) return no("Each practice call needs a day and a time.");
      if (!Number.isInteger(most) || most < 1 || most > SLOT_PEOPLE_MAX) return no(`Each practice call can take 1 to ${SLOT_PEOPLE_MAX} people.`);
      const at = new Date(t).toISOString();
      seen.set(at, { at, most });
    }
    s.slots = Array.from(seen.values()).sort((a, z) => a.at.localeCompare(z.at));
  }
  if ("arriveBy" in b) { if (!isTime(b.arriveBy)) return no("Give the time everyone should have arrived by."); s.arriveBy = b.arriveBy; }
  if ("drills" in b) {
    const days = (Array.isArray(b.drills) ? b.drills : []).filter(Boolean);
    if (!days.every(isDay)) return no("Choose a day for each rehearsal.");
    s.drills = Array.from(new Set(days as string[])).sort().slice(0, DRILLS_MAX);
  }
  if ("added" in b) s.added = Array.from(new Set((Array.isArray(b.added) ? b.added : []).map((x) => line(x, 160)).filter(Boolean))).slice(0, GROUPS_ADDED_MAX);
  if ("links" in b) {
    const l: ObserverSettings["links"] = {};
    for (const a of ["reporter", "updates"] as const) {
      const typed = String((b.links as Record<string, unknown> | null)?.[a] ?? "").trim();
      if (!typed) continue;
      const code = /^(?:https?:\/\/[^\s/]+)?(?:\/studio\/join\/)?([A-Za-z0-9_-]{12,32})(?:[?#]\S*)?$/.exec(typed)?.[1];
      if (!code) return no("Paste the whole link from your show's team page.");
      l[a] = code;
    }
    s.links = l;
  }
  return { ok: true, settings: s };
}
export const enrolmentOpen = (s: Pick<ObserverSettings, "open" | "closesAt">, now = Date.now()) => s.open && now < Date.parse(s.closesAt);
// Written out by hand: servers and browsers word the same date differently ("8 Jan, 11:59 pm" or "8 Jan at 11:59 PM"), and the page must match.
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function lagosTime(iso: string, long = false): string {
  const d = new Date(Date.parse(iso) + 3_600_000), short = (w: string) => (long ? w : w.slice(0, 3));
  return `${short(DAYS[d.getUTCDay()])} ${d.getUTCDate()} ${short(MONTHS[d.getUTCMonth()])}, ${timeText(d.toISOString().slice(11, 16))}`;
}

// What the observer's own page gets.
export type SlotView = Slot & { left: number };
export type ObserverView = { open: boolean; opened: boolean; closesAt: string; idCheck: boolean; added: string[]; me: Observer | null; slots: SlotView[]; canJoin: boolean; crewCode?: string; plan: CheckPlan; course: CourseLink | null };
