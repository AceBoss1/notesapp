import type { Firestore } from "firebase-admin/firestore";
import {
  ELECTION_ENTRIES_MAX, ELECTION_KIND_LABEL, ELECTION_OFF, cleanDates, groupOnElection, hostOnElection, liveOnElection, readEntry,
  type ElectionCoverage, type ElectionEntry, type ElectionKind,
} from "./election-coverage";
import { cleanLinks, linkList } from "./crowd";
import { DEFAULT_PROMOS, cleanPromos } from "./crowd-promos";
import { cleanTube } from "./crowd-tube";

// Server side of election coverage (lib/election-coverage.ts). serverConfig/electionCoverage holds the switch, the dates and the list
// (server-only in firestore.rules), read through a 30-second cache like the other settings; electionCoverageLog keeps every change.

export class ElectionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const DOC = "serverConfig/electionCoverage";
const TTL_MS = 30_000;
let cache: { at: number; data: ElectionCoverage } | null = null;
export const resetElectionCache = () => { cache = null; };

const asCoverage = (x: unknown): ElectionCoverage => {
  const d = (x ?? {}) as Partial<ElectionCoverage>;
  const dates = cleanDates(d.dates), links = cleanLinks(d.links), promos = cleanPromos(d.promos), tube = cleanTube(d.tube);
  return {
    on: d.on === true, dates: dates.ok ? dates.dates : ELECTION_OFF.dates, entries: Array.isArray(d.entries) ? d.entries : [],
    links: links.ok ? links.links : {}, promos: promos.ok ? promos.promos : DEFAULT_PROMOS, tube: tube.ok ? tube.tube : { on: false, id: "" }, saves: d.saves !== false, ...(d.at ? { at: d.at } : {}), ...(d.byEmail ? { byEmail: d.byEmail } : {}),
  };
};
export async function getElectionCoverage(db: Firestore, now = Date.now()): Promise<ElectionCoverage> {
  if (cache && now >= cache.at && now - cache.at < TTL_MS) return cache.data;
  const data = asCoverage((await db.doc(DOC).get()).data());
  cache = { at: now, data };
  return data;
}

// Whether a live, a host or a group is covered now. Never throws: any trouble reading means the usual limits.
export const isElectionLive = async (db: Firestore, r: { hostUid?: string } | null | undefined, liveId: string | undefined, now = new Date()): Promise<boolean> =>
  !!r && liveOnElection(await getElectionCoverage(db, now.getTime()).catch(() => null), r, liveId, now.getTime());
export const isElectionHost = async (db: Firestore, uid: string, now = new Date()): Promise<boolean> =>
  hostOnElection(await getElectionCoverage(db, now.getTime()).catch(() => null), uid, now.getTime());
export const isElectionGroup = async (db: Firestore, cid: string, now = new Date()): Promise<boolean> =>
  groupOnElection(await getElectionCoverage(db, now.getTime()).catch(() => null), cid, now.getTime());

// ── Changing it: super admins only, and every change is logged ──
export type ElectionCaller = { uid: string; email: string; super: boolean };
export type ElectionLogRow = { id: string; at: string; byUid: string; byEmail: string; what: string };
const mustBeSuper = (c: ElectionCaller) => { if (!c.super) throw new ElectionError(403, "Only super admins can change election coverage."); };

async function change(db: Firestore, c: ElectionCaller, now: Date, edit: (cur: ElectionCoverage) => { next: ElectionCoverage; what: string }): Promise<ElectionCoverage> {
  mustBeSuper(c);
  const at = now.toISOString();
  const next = await db.runTransaction(async (t) => {
    const ref = db.doc(DOC);
    const e = edit(asCoverage((await t.get(ref)).data()));
    const saved: ElectionCoverage = { on: e.next.on, dates: e.next.dates, entries: e.next.entries, links: e.next.links ?? {}, promos: e.next.promos ?? DEFAULT_PROMOS, tube: e.next.tube ?? { on: false, id: "" }, saves: e.next.saves !== false, at, byEmail: c.email };
    t.set(ref, saved);
    t.set(db.collection("electionCoverageLog").doc(), { at, byUid: c.uid, byEmail: c.email, what: e.what });
    return saved;
  });
  cache = { at: now.getTime(), data: next };
  return next;
}

export function saveElection(db: Firestore, c: ElectionCaller, input: { on?: unknown; dates?: unknown }, now = new Date()): Promise<ElectionCoverage> {
  return change(db, c, now, (cur) => {
    const dates = input.dates === undefined ? { ok: true as const, dates: cur.dates } : cleanDates(input.dates);
    if (!dates.ok) throw new ElectionError(400, dates.error);
    const on = input.on === undefined ? cur.on : input.on === true;
    return { next: { ...cur, on, dates: dates.dates }, what: `${on ? "on" : "off"}; ${dates.dates.map((d) => `${d.name}: ${d.from} to ${d.until}`).join("; ")}` };
  });
}

// Where else the coverage is live (the crowd page's and the backup page's buttons).
export function saveElectionLinks(db: Firestore, c: ElectionCaller, input: unknown, now = new Date()): Promise<ElectionCoverage> {
  return change(db, c, now, (cur) => {
    const l = cleanLinks(input);
    if (!l.ok) throw new ElectionError(400, l.error);
    return { next: { ...cur, links: l.links }, what: `links: ${linkList(l.links).map((x) => `${x.name} ${x.url}`).join(", ") || "none"}` };
  });
}

export function saveElectionPromos(db: Firestore, c: ElectionCaller, input: unknown, now = new Date()): Promise<ElectionCoverage> {
  return change(db, c, now, (cur) => {
    const p = cleanPromos(input ?? {});
    if (!p.ok) throw new ElectionError(400, p.error);
    return { next: { ...cur, promos: p.promos }, what: `under the picture: ${[p.promos.invite ? "invitation to join" : "", ...p.promos.show, ...p.promos.own.map((o) => o.name)].filter(Boolean).join(", ") || "nothing"}` };
  });
}

// Whether the crowd watches YouTube's player or ours, and which YouTube live.
export function saveElectionTube(db: Firestore, c: ElectionCaller, input: unknown, now = new Date()): Promise<ElectionCoverage> {
  return change(db, c, now, (cur) => {
    const t = cleanTube(input);
    if (!t.ok) throw new ElectionError(400, t.error);
    return { next: { ...cur, tube: t.tube }, what: `the crowd watches ${t.tube.on ? "YouTube's player" : "our own player"}${t.tube.id ? `: youtu.be/${t.tube.id}` : ""}` };
  });
}

// Whether the lives on the list are saved to NotesCube every ELECTION_SAVE_HOURS while they go on (on unless a super admin stops it).
export const saveElectionSaves = (db: Firestore, c: ElectionCaller, on: unknown, now = new Date()): Promise<ElectionCoverage> =>
  change(db, c, now, (cur) => ({ next: { ...cur, saves: on === true }, what: on === true ? "lives are saved to NotesCube while they go on" : "lives aren't saved to NotesCube while they go on" }));

// Finds what was typed: a host by @username, a live by its link while it's on, a member's group by its link.
async function findEntry(db: Firestore, input: unknown): Promise<Pick<ElectionEntry, "kind" | "id" | "label">> {
  const e = readEntry(input);
  if (!e) throw new ElectionError(400, "Type a @username, or paste a live's or a group's link.");
  if (e.kind === "host") {
    const snap = await db.collection("users").where("username", "==", e.id).limit(1).get();
    const u = snap.docs[0];
    if (!u || u.get("suspended") === true) throw new ElectionError(404, `@${e.id} wasn't found.`);
    if (u.get("teen") === true || u.get("kid") === true) throw new ElectionError(400, `@${e.id} can't host lives: hosts are 18 and over.`);
    return { kind: "host", id: u.id, label: `@${e.id}` };
  }
  if (e.kind === "live") {
    const r = (await db.doc(`communityRooms/${e.id}`).get()).data();
    if (!r) throw new ElectionError(404, "That live wasn't found.");
    if (r.status !== "live") throw new ElectionError(400, "That live has ended. Add its host instead, so their next live is covered from the start.");
    return { kind: "live", id: e.id, label: String(r.title || "A live").slice(0, 80) };
  }
  const g = (await db.doc(`conversations/${e.id}`).get()).data();
  if (!g || g.kind !== "group") throw new ElectionError(404, "That group wasn't found.");
  if (g.scope === "team") throw new ElectionError(400, "The team's own rooms have no member limit already.");
  return { kind: "group", id: e.id, label: String(g.title || "A group").slice(0, 80) };
}
export async function addElectionEntry(db: Firestore, c: ElectionCaller, input: unknown, now = new Date()): Promise<ElectionCoverage> {
  mustBeSuper(c);
  const found = await findEntry(db, input);
  return change(db, c, now, (cur) => {
    if (cur.entries.some((x) => x.kind === found.kind && x.id === found.id)) throw new ElectionError(409, `${found.label} is on the list already.`);
    if (cur.entries.length >= ELECTION_ENTRIES_MAX) throw new ElectionError(400, `The list can hold ${ELECTION_ENTRIES_MAX}. Remove some first.`);
    return { next: { ...cur, entries: [...cur.entries, { ...found, addedAt: now.toISOString(), byEmail: c.email }] }, what: `added ${ELECTION_KIND_LABEL[found.kind].toLowerCase()} ${found.label}` };
  });
}
export function removeElectionEntry(db: Firestore, c: ElectionCaller, kind: unknown, id: unknown, now = new Date()): Promise<ElectionCoverage> {
  return change(db, c, now, (cur) => {
    const hit = cur.entries.find((x) => x.kind === (kind as ElectionKind) && x.id === id);
    if (!hit) throw new ElectionError(404, "That isn't on the list.");
    return { next: { ...cur, entries: cur.entries.filter((x) => x !== hit) }, what: `removed ${ELECTION_KIND_LABEL[hit.kind].toLowerCase()} ${hit.label}` };
  });
}
export async function electionLog(db: Firestore, limit = 30): Promise<ElectionLogRow[]> {
  const snap = await db.collection("electionCoverageLog").orderBy("at", "desc").limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ElectionLogRow, "id">) }));
}
