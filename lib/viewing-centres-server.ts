// Viewing centres on the server (rules and shapes: lib/viewing-centres.ts; docs/VIEWING_CENTRES.md). Only through /api/election/viewing and
// /api/admin/viewing; firestore.rules keeps browsers out of all of it:
//   viewingCentres/{uid}          one centre, kept by the account that signed it up
//   viewingGuests/{id}            someone who agreed to go on air at a centre: the name they gave, face or voice, and when. The id is their link
//   viewingTurns/{volunteer uid}  who is with the volunteer for the next time on air (read by lib/viewing-turns-server.ts)
//   serverConfig/viewingCentres   the switches, how many full screens at once, and the show's Reporter link
//   serverConfig/viewingScreens   the screens open now
//   viewingCentresLog/{id}        what our team decided, and when
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { CommunityError } from "./community-server";
import { crowdOn, mediaBase } from "./crowd-server";
import { crowdKey } from "./crowd";
import { notifyBell } from "./email";
import { openToGuests } from "./live-guests";
import { iceServers } from "./calls-server";
import { programRelay, programState } from "./program-feed-server";
import { relayClient } from "./rooms-relay-server";
import { noteWide } from "./picture-size-server";
import { onAirOf, type RoomDoc } from "./rooms";
import { cleanUpdateText, type CrewLink } from "./studio-crew";
import { crew, joinCrew, joinLine, liveOf, memberDoc, readInvite, sendUpdate } from "./studio-crew-server";
import { turnOf, turnRef } from "./viewing-turns-server";
import {
  CENTRES_DELETE_AT, CENTRES_PATH, CENTRE_DEFAULTS, CONSENT_VERSION, GUESTS_DELETE_AT, OUT_CODE, TURN_MS, approveProblem, cleanCentreSettings, cleanForm, cleanGuest, cleanTurn, holdScreen,
  onAirPlace, placeOf, quietDay, turnHow,
  type Centre, type CentreSettings, type CentreView, type Guest, type GuestDoc, type OutRow, type ScreenSize, type Turn, type VolunteerView,
} from "./viewing-centres";

export type CentreDeps = { bell: typeof notifyBell; receive: typeof programRelay };
const defaultDeps: CentreDeps = { bell: notifyBell, receive: programRelay };
const centres = (db: Firestore) => db.collection("viewingCentres");
const guests = (db: Firestore) => db.collection("viewingGuests");
const SETTINGS = "serverConfig/viewingCentres", SCREENS = "serverConfig/viewingScreens";
const CENTRES_MAX = 3000;
const okId = (v: unknown) => /^[A-Za-z0-9_-]{1,80}$/.test(String(v ?? ""));

export async function centreSettings(db: Firestore): Promise<CentreSettings> {
  return { ...CENTRE_DEFAULTS, ...((await db.doc(SETTINGS).get()).data() as Partial<CentreSettings> | undefined ?? {}) };
}
const centreDoc = async (db: Firestore, uid: string) => (await centres(db).doc(uid).get()).data() as Centre | undefined;
async function mine(db: Firestore, uid: string): Promise<Centre> {
  const c = await centreDoc(db, uid);
  if (!c) throw new CommunityError(404, "Sign your centre up first.");
  return c;
}
// The show the centres belong to is the one whose Reporter link is in Settings.
async function showHost(db: Firestore, s: CentreSettings): Promise<string> {
  return s.link ? ((await db.doc(`studioCrewLinks/${s.link}`).get()).data() as CrewLink | undefined)?.hostUid ?? "" : "";
}
async function showLive(db: Firestore, s: CentreSettings): Promise<{ id: string; title: string } | null> {
  const host = await showHost(db, s);
  return host ? liveOf(db, host) : null;
}
async function adult(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || u.suspended === true) throw new CommunityError(403, "Your account can't do that right now.");
  if (u.teen === true || u.kid === true) throw new CommunityError(403, "This is for people aged 18 and over.");
  return { name: String(u.displayName ?? "A member"), username: String(u.username ?? "") };
}

// ── The person who runs the centre ──
export async function centreView(db: Firestore, uid: string | null): Promise<CentreView> {
  const [s, c] = await Promise.all([centreSettings(db), uid ? centreDoc(db, uid) : undefined]);
  const vol = c?.volunteer;
  // The show's host may have approved the volunteer since we last looked.
  if (c && vol?.status === "asked") {
    const host = await showHost(db, s), m = host ? await memberDoc(db, host, vol.uid) : undefined;
    if (m?.status === "in") { await centres(db).doc(c.uid).update({ "volunteer.status": "in" }); vol.status = "in"; }
  }
  return { open: s.open, nigeria: s.nigeria, me: c ?? null, ready: !!s.link, live: c?.status === "approved" ? await showLive(db, s) : null };
}
// Signing up, or changing what was sent in. Once approved, a new name, place or runner is looked at again.
export async function saveCentre(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ ok: true }> {
  const [who, s, cur] = await Promise.all([adult(db, uid), centreSettings(db), centreDoc(db, uid)]);
  if (!cur && !s.open) throw new CommunityError(409, "Sign-up for viewing centres isn't open yet.");
  if (cur?.status === "declined") throw new CommunityError(409, "Our team has answered this. Message us if something has changed.");
  const out = cleanForm(b, s.nigeria || cur?.country === "NG");
  if (!out.ok) throw new CommunityError(400, out.error);
  const v = out.value;
  if (!cur) { await centres(db).doc(uid).create({ ...v, ...who, uid, at: now.toISOString(), status: "asked" } satisfies Centre); return { ok: true }; }
  const moved = (["centre", "runBy", "country", "city"] as const).some((k) => v[k] !== cur[k]);
  if (moved && cur.volunteer) await turnRef(db, cur.volunteer.uid).delete(); // nobody comes on from a place we haven't looked at
  await centres(db).doc(uid).update({ ...v, ...who, ...(moved ? { status: "asked", checks: FieldValue.delete(), approvedAt: FieldValue.delete() } : {}) });
  return { ok: true };
}
export async function saveSpeed(db: Firestore, uid: string, mbps: unknown, now = new Date()): Promise<{ ok: true }> {
  await mine(db, uid);
  const n = Number(mbps);
  if (!Number.isFinite(n) || n < 0) throw new CommunityError(400, "The speed test didn't finish. Try again.");
  await centres(db).doc(uid).update({ mbps: Math.round(Math.min(n, 1000) * 10) / 10, testedAt: now.toISOString() });
  return { ok: true };
}
async function approved(db: Firestore, uid: string): Promise<Centre> {
  const c = await mine(db, uid);
  if (c.status !== "approved") throw new CommunityError(403, "This opens once our team approves your centre.");
  return c;
}
// The volunteer's private link. A new one stops the old one, and whoever used it leaves the show's team.
export async function volunteerLink(db: Firestore, uid: string): Promise<{ code: string }> {
  const c = await approved(db, uid);
  await dropVolunteer(db, c);
  const code = randomBytes(15).toString("base64url");
  await centres(db).doc(uid).update({ code, volunteer: FieldValue.delete() });
  return { code };
}
async function dropVolunteer(db: Firestore, c: Centre): Promise<void> {
  if (!c.volunteer) return;
  const host = await showHost(db, await centreSettings(db)), m = host ? await memberDoc(db, host, c.volunteer.uid) : undefined;
  if (m?.centre === c.uid) await crew(db).doc(`${host}_${c.volunteer.uid}`).update({ status: "out", readyAt: FieldValue.delete() });
  await turnRef(db, c.volunteer.uid).delete();
}
// Everything about the centre, gone at once. The people who agreed to go on air keep their own links.
export async function forgetCentre(db: Firestore, uid: string): Promise<{ ok: true }> {
  const c = await centreDoc(db, uid);
  if (c) await dropVolunteer(db, c);
  const logs = await db.collection("viewingCentresLog").where("uid", "==", uid).limit(400).get(), batch = db.batch();
  batch.delete(centres(db).doc(uid));
  logs.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return { ok: true };
}

// ── The volunteer ──
async function byCode(db: Firestore, code: unknown): Promise<Centre> {
  const k = String(code ?? "");
  const c = OUT_CODE.test(k) ? (await centres(db).where("code", "==", k).limit(1).get()).docs[0]?.data() as Centre | undefined : undefined;
  if (!c) throw new CommunityError(404, "This link doesn't work. Ask the person who runs the centre for a new one.");
  return c;
}
const recent = (g: { at: string }, now: Date) => now.getTime() - Date.parse(g.at) < TURN_MS;
const guestOf = (id: string, g: GuestDoc): Guest => ({ id, name: g.name, how: g.how, at: g.at });
export async function volunteerView(db: Firestore, uid: string | null, code: unknown, now = new Date()): Promise<VolunteerView> {
  const [c, s] = await Promise.all([byCode(db, code), centreSettings(db)]);
  const me = !!uid && c.volunteer?.uid === uid;
  const why = c.status !== "approved" ? "This centre hasn't been approved yet." : c.volunteer && !me ? "This centre has its volunteer. Ask the person who runs it for a new link." : !s.link ? "The show isn't ready for volunteers yet. Look here again soon." : "";
  const base: VolunteerView = { centre: { name: c.centre, place: placeOf(c) }, why, me, status: "none", code: c.code ?? "", live: null, guests: [], turn: null, quiet: quietDay(now.getTime()) };
  if (!me || why) return base;
  const host = await showHost(db, s), m = host ? await memberDoc(db, host, uid!) : undefined, live = await showLive(db, s);
  const status = m?.status === "in" && m.centre === c.uid ? "in" as const : m?.status === "asked" ? "asked" as const : "none" as const;
  if (status !== "in") return { ...base, status };
  const snap = await guests(db).where("volunteer", "==", uid).limit(300).get();
  return { ...base, status, live, turn: live ? await turnOf(db, uid!, live.id, now) : null, guests: snap.docs.map((d) => ({ id: d.id, g: d.data() as GuestDoc })).filter((x) => !x.g.out && recent(x.g, now)).map((x) => guestOf(x.id, x.g)).sort((a, b) => b.at.localeCompare(a.at)) };
}
// Taking the job: into the show's team through its Reporter link, marked as this centre's volunteer.
export async function volunteer(db: Firestore, uid: string, code: unknown, now = new Date()): Promise<{ status: "asked" | "in" }> {
  const [c, s, who] = await Promise.all([byCode(db, code), centreSettings(db), adult(db, uid)]);
  if (c.status !== "approved") throw new CommunityError(409, "This centre hasn't been approved yet.");
  if (c.volunteer && c.volunteer.uid !== uid) throw new CommunityError(409, "This centre has its volunteer. Ask the person who runs it for a new link.");
  const host = await showHost(db, s);
  if (!host) throw new CommunityError(409, "The show isn't ready for volunteers yet. Look here again soon.");
  const m = await memberDoc(db, host, uid);
  // Someone who already reports for the show, or volunteers elsewhere, keeps that: one job each.
  if (m && m.status !== "out" && m.centre !== c.uid) throw new CommunityError(409, m.centre ? "You already volunteer at another centre." : "You're already in this show's team, so someone else has to be this centre's volunteer.");
  const r = await joinCrew(db, uid, { code: s.link, state: "Outside Nigeria", place: onAirPlace(c) }, now), status = r.status === "in" ? "in" as const : "asked" as const;
  await crew(db).doc(`${host}_${uid}`).update({ centre: c.uid });
  await centres(db).doc(c.uid).update({ volunteer: { uid, name: who.name, at: now.toISOString(), status } });
  return { status };
}
async function volunteering(db: Firestore, uid: string, code: unknown): Promise<Centre> {
  const c = await byCode(db, code);
  if (c.volunteer?.uid !== uid) throw new CommunityError(403, "Only this centre's volunteer can do that.");
  if (c.status !== "approved" || c.off) throw new CommunityError(403, "This centre is switched off right now.");
  const host = await showHost(db, await centreSettings(db)), m = host ? await memberDoc(db, host, uid) : undefined;
  if (m?.status !== "in" || m.centre !== c.uid) throw new CommunityError(403, "The show's team hasn't approved you yet.");
  return c;
}
// Someone at the centre said yes, on the volunteer's phone. Only the name they gave and their choice are kept.
export async function addGuest(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<Guest> {
  const c = await volunteering(db, uid, b.code), out = cleanGuest(b);
  if (!out.ok) throw new CommunityError(400, out.error);
  const id = randomBytes(16).toString("base64url"), g: GuestDoc = { id, name: out.name, how: out.how, at: now.toISOString(), centre: c.uid, volunteer: uid, place: onAirPlace(c), version: CONSENT_VERSION };
  await guests(db).doc(id).create(g);
  return guestOf(id, g);
}
// Into the waiting line with the people who agreed.
export async function takeTurn(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ id: string }> {
  await volunteering(db, uid, b.code);
  const live = await showLive(db, await centreSettings(db));
  if (!live) throw new CommunityError(409, "The show isn't live right now.");
  if (b.kind === "words") {
    const text = cleanUpdateText(b.about);
    if (!text) throw new CommunityError(400, "Write the comment first.");
    await sendUpdate(db, uid, live.id, { text });
    return { id: live.id };
  }
  const out = cleanTurn(b);
  if (!out.ok) throw new CommunityError(400, out.error);
  const docs = out.ids.length && out.ids.every((i) => OUT_CODE.test(i)) ? await db.getAll(...out.ids.map((i) => guests(db).doc(i))) : [];
  const people = docs.map((d) => ({ id: d.id, g: d.data() as GuestDoc | undefined }));
  if (people.length !== out.ids.length || people.some((p) => !p.g || p.g.volunteer !== uid || p.g.out || !recent(p.g, now))) throw new CommunityError(409, "Ask them again: someone's yes is missing, or they've changed their mind.");
  const turn: Turn = { kind: out.kind, about: out.about, guests: people.map((p) => guestOf(p.id, p.g!)), at: now.toISOString(), room: live.id };
  await turnRef(db, uid).set(turn);
  // What each was on is written with their yes, so a request to be taken out leads to the right replay.
  await Promise.all(people.map((p) => guests(db).doc(p.id).update({ room: live.id })));
  try { await joinLine(db, uid, live.id, { want: turnHow(turn.guests), place: "" }, now); } catch (e) { await turnRef(db, uid).delete(); throw e; }
  return { id: live.id };
}

// ── Asking to be taken out ── With the link alone: the person may have no account.
async function guestDoc(db: Firestore, id: unknown) {
  const k = String(id ?? ""), ref = OUT_CODE.test(k) ? guests(db).doc(k) : null, g = ref ? (await ref.get()).data() as GuestDoc | undefined : undefined;
  if (!ref || !g) throw new CommunityError(404, "This link doesn't work any more.");
  return { ref, g };
}
export type OutView = { name: string; place: string; at: string; how: Guest["how"]; asked?: string; done?: string };
export async function outView(db: Firestore, id: unknown): Promise<OutView> {
  const { g } = await guestDoc(db, id);
  return { name: g.name, place: g.place, at: g.at, how: g.how, ...(g.out ? { asked: g.out.at } : {}), ...(g.out?.done ? { done: g.out.done } : {}) };
}
export async function askOut(db: Firestore, id: unknown, note: unknown, now = new Date(), deps = defaultDeps): Promise<{ ok: true }> {
  const { ref, g } = await guestDoc(db, id);
  if (g.out) return { ok: true };
  await ref.update({ out: { at: now.toISOString(), note: cleanUpdateText(note) } });
  // Not on air yet: they're out of the volunteer's turn, and its place in the line goes with it.
  const t = (await turnRef(db, g.volunteer).get()).data() as Turn | undefined;
  if (t?.guests.some((x) => x.id === ref.id)) { await turnRef(db, g.volunteer).delete(); await db.doc(`communityRooms/${t.room}/line/${g.volunteer}`).delete(); }
  const host = await showHost(db, await centreSettings(db));
  if (host) await deps.bell({ uid: host, type: "message", linkHref: "/admin/viewing", message: "Someone at a viewing centre asked to be taken out of the replay and clips" }).catch(() => {});
  return { ok: true };
}

// ── The big screen ──
export const screenAs = (uid: string) => `screen_${uid}`;
export type ScreenState = {
  why: string; centre: string; place: string; full: boolean; hush: boolean; light: string; // light: the address of the delayed stream, when there is one
  id: string; show: ReturnType<typeof programState> | null;
};
async function screenRoom(db: Firestore, uid: string) {
  const [c, s] = await Promise.all([approved(db, uid), centreSettings(db)]);
  if (c.off) throw new CommunityError(403, "Our team has switched this centre's screen off. Message us if that's a surprise.");
  const live = await showLive(db, s), ref = live ? db.doc(`communityRooms/${live.id}`) : null, r = ref ? (await ref.get()).data() as RoomDoc | undefined : undefined;
  // Never a paid, followers', subscribers' or community live: a hall is open to anyone who walks in.
  return { c, s, ref, r: r && r.status === "live" && openToGuests(r, { guestsOn: 1 }) ? r : undefined };
}
// Every two seconds from an open screen. want: the picture it's on, so only full ones hold one of the places.
export async function screenState(db: Firestore, uid: string, want: ScreenSize, now = new Date()): Promise<ScreenState> {
  const got = await screenRoom(db, uid).catch(async (e) => {
    // Switched off, or being looked at again: an open screen stops at once and says so, rather than thinking the connection broke.
    if (!(e instanceof CommunityError) || e.status !== 403) throw e;
    const c = await mine(db, uid);
    return { why: e.message, centre: c.centre, place: placeOf(c), id: "", show: null, hush: false, full: false, light: "" };
  });
  if ("why" in got) return got;
  const { c, s, ref, r } = got;
  const base = { centre: c.centre, place: placeOf(c), id: ref?.id ?? "", show: null, hush: false, full: false, light: "" };
  if (!ref || !r) return { ...base, why: "waiting" };
  const open = ((await db.doc(SCREENS).get()).data()?.open ?? {}) as Record<string, string>;
  let full = want === "full" && !!open[uid] && now.getTime() - Date.parse(open[uid]) < 60_000;
  if (want === "full" && !full) {
    full = await db.runTransaction(async (t) => {
      const h = holdScreen(((await t.get(db.doc(SCREENS))).data()?.open ?? {}) as Record<string, string>, uid, s.screens, now.getTime());
      t.set(db.doc(SCREENS), { open: h.open });
      return h.ok;
    });
  }
  if (!c.seen || c.seen.size !== (full ? "full" : "light") || now.getTime() - Date.parse(c.seen.at) > 60_000) await centres(db).doc(uid).update({ seen: { at: now.toISOString(), size: full ? "full" : "light" } });
  // The cameras on air send 1080p only while a screen that shows it is watching (docs/PICTURE_SIZE.md).
  if (full) await noteWide(db, ref.id, r, now);
  const air = onAirOf(r, now.getTime());
  return {
    ...base, why: "", full, show: programState(r, screenAs(uid), now),
    // Our own people are on air from this room: its speakers go quiet, so the hall doesn't echo into the show.
    hush: air.includes(uid) || (!!c.volunteer && air.includes(c.volunteer.uid)),
    light: mediaBase() && (await crowdOn(db, ref.id)) ? `${mediaBase()}/${crowdKey(ref.id, "")}`.replace(/\/$/, "") : "",
  };
}
// The screen's steps with the relay: it can only receive, and only while it holds one of the full screens' places.
export async function screenRelay(db: Firestore, uid: string, body: Record<string, unknown>, now = new Date(), deps = defaultDeps) {
  const { ref, r } = await screenRoom(db, uid);
  if (!ref || !r) throw new CommunityError(410, "The live has ended.");
  const at = (((await db.doc(SCREENS).get()).data()?.open ?? {}) as Record<string, string>)[uid];
  if (!at || now.getTime() - Date.parse(at) > 150_000) throw new CommunityError(409, "All the full screens are in use, so this one shows the lighter picture.");
  if (body.op === "ice") return { iceServers: await iceServers() }; // for a hall whose network needs a way round
  return deps.receive(db, ref, r, { seat: screenAs(uid), most: "full" }, body, relayClient(), now);
}

// ── Our team ──
export type Staff = { uid: string; email: string; super: boolean };
export type CentreLog = { id: string; at: string; byEmail: string; uid?: string; what: string };
const log = (db: Firestore, c: Staff, what: string, now: Date, uid?: string) => db.collection("viewingCentresLog").add({ at: now.toISOString(), byUid: c.uid, byEmail: c.email, what, ...(uid ? { uid } : {}) });
export type CentresPage = { centres: Centre[]; settings: CentreSettings; out: OutRow[]; log: CentreLog[] };
export async function centresPage(db: Firestore): Promise<CentresPage> {
  const [s, snap, out, lines] = await Promise.all([centreSettings(db), centres(db).limit(CENTRES_MAX).get(), guests(db).where("out.at", ">", "").limit(300).get(), db.collection("viewingCentresLog").orderBy("at", "desc").limit(40).get()]);
  return {
    settings: s, centres: snap.docs.map((d) => { const { code: _c, ...c } = d.data() as Centre; void _c; return c as Centre; }).sort((a, b) => a.at.localeCompare(b.at)),
    out: out.docs.map((d) => { const g = d.data() as GuestDoc; return { id: d.id, name: g.name, how: g.how, place: g.place, agreedAt: g.at, at: g.out!.at, note: g.out!.note, ...(g.out!.done ? { done: g.out!.done } : {}), ...(g.room ? { room: g.room } : {}) }; }).sort((a, b) => Number(!!a.done) - Number(!!b.done) || a.at.localeCompare(b.at)),
    log: lines.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CentreLog, "id">) })),
  };
}
export async function saveCentreSettings(db: Firestore, me: Staff, b: Record<string, unknown>, now = new Date()): Promise<CentreSettings> {
  if (!me.super) throw new CommunityError(403, "Only super admins can change these settings.");
  const cur = await centreSettings(db), out = cleanCentreSettings(cur, b);
  if (!out.ok) throw new CommunityError(400, out.error);
  const s = out.settings;
  if (s.link && s.link !== cur.link) {
    const v = await readInvite(db, null, s.link, now).catch(() => null);
    if (!v) throw new CommunityError(400, "That link wasn't found. Copy it again from your show's team page.");
    if (v.access !== "reporter") throw new CommunityError(400, "Volunteers need a Reporter link. That one gives something else.");
  }
  await db.doc(SETTINGS).set(s);
  const said = [s.open !== cur.open && (s.open ? "opened sign-up" : "closed sign-up"), s.nigeria !== cur.nigeria && `centres in Nigeria ${s.nigeria ? "on" : "off"}`, s.screens !== cur.screens && `full screens at once: ${s.screens}`, s.link !== cur.link && "changed the show's link"].filter(Boolean).join(", ");
  if (said) await log(db, me, said, now);
  return s;
}
export async function decideCentre(db: Firestore, me: Staff, b: Record<string, unknown>, now = new Date(), deps = defaultDeps): Promise<{ ok: true }> {
  if (b.do === "taken_out") {
    const { ref, g } = await guestDoc(db, b.id);
    if (!g.out) throw new CommunityError(409, "They haven't asked to be taken out.");
    await ref.update({ "out.done": now.toISOString() });
    await log(db, me, "marked someone as taken out of the replay and clips", now);
    return { ok: true };
  }
  const c = okId(b.uid) ? await centreDoc(db, String(b.uid)) : undefined;
  if (!c) throw new CommunityError(404, "They've taken their sign-up back.");
  const ref = centres(db).doc(c.uid), tell = (message: string) => deps.bell({ uid: c.uid, type: "message", linkHref: CENTRES_PATH, message }).catch(() => {});
  switch (b.do) {
    case "check": {
      if (b.what === "call" || b.what === "venue") await ref.update({ [`checks.${b.what}`]: b.yes === true ? me.email : FieldValue.delete() });
      else if (b.what === "party" && (b.yes === true || b.yes === false)) await ref.update({ "checks.party": b.yes ? "yes" : "no" });
      else throw new CommunityError(400, "Choose what you checked.");
      return { ok: true };
    }
    case "approve": {
      const why = approveProblem(c, await centreSettings(db));
      if (why) throw new CommunityError(409, why);
      if (c.status === "approved") return { ok: true };
      await ref.update({ status: "approved", approvedAt: now.toISOString(), asked: FieldValue.delete(), off: FieldValue.delete() });
      await log(db, me, "approved the centre", now, c.uid);
      await tell("Your viewing centre is approved. Open your page for the big screen and your volunteer's link.");
      return { ok: true };
    }
    case "decline": case "back": {
      await dropVolunteer(db, c);
      await ref.update({ status: b.do === "back" ? "asked" : "declined", approvedAt: FieldValue.delete(), code: FieldValue.delete(), volunteer: FieldValue.delete() });
      await log(db, me, b.do === "back" ? "put it back to look at again" : "turned it down", now, c.uid);
      if (b.do === "decline") await tell("Thank you for offering a viewing centre. We can't take it this time.");
      return { ok: true };
    }
    case "off": case "on": {
      await ref.update({ off: b.do === "off" ? true : FieldValue.delete() });
      if (b.do === "off" && c.volunteer) await turnRef(db, c.volunteer.uid).delete();
      await log(db, me, b.do === "off" ? "switched its screen off" : "switched its screen on", now, c.uid);
      return { ok: true };
    }
    case "ask": {
      const text = cleanUpdateText(b.text);
      if (!text) throw new CommunityError(400, "Write the question first.");
      await ref.update({ asked: { text, at: now.toISOString() } });
      await tell("Our team has a question about your viewing centre.");
      return { ok: true };
    }
    default: throw new CommunityError(400, "Choose what to do.");
  }
}

// ── Deleted after the elections ── (the reminders cron)
export async function sweepCentres(db: Firestore, now = new Date()): Promise<number> {
  let n = 0;
  const due = [...(now.getTime() >= Date.parse(CENTRES_DELETE_AT) ? ["viewingCentres", "viewingCentresLog", "viewingTurns"] : []), ...(now.getTime() >= Date.parse(GUESTS_DELETE_AT) ? ["viewingGuests"] : [])];
  for (const name of due) {
    const snap = await db.collection(name).limit(400).get();
    if (snap.empty) continue;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
  }
  return n;
}
