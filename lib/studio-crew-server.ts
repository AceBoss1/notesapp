// Callers, the waiting line and the reporters' team of a Media Studio Pro show, on the server (rules and shapes: lib/studio-crew.ts;
// docs/MEDIA_STUDIO_PRO.md "Callers"). Only through POST /api/studio/crew; firestore.rules keeps browsers out of all of it:
//   studioCrewLinks/{code}          a private link the host made: what it gives, for how many, until when, and whether it was withdrawn
//   studioCrew/{hostUid}_{uid}      someone in a host's team, or asking to join it
//   studioCrewGroups/{hostUid}      the NotesChat groups linked to the host's shows
//   communityRooms/{id}/line/{uid}  someone waiting to come on, deleted with the live
//   communityRooms/{id}/updates/{x} a situation update to the producers, deleted with the live
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { CommunityError } from "./community-server";
import { ringToken } from "./calls-server";
import type { CallDoc } from "./calls";
import { notifyBell } from "./email";
import { sendGroupMessage } from "./groups-server";
import { groupMembersMaxOn } from "./election-coverage";
import { isElectionGroup, isElectionLive } from "./election-coverage-server";
import { sendPush, type PushPayload } from "./push-server";
import { r2PublicUrl } from "./r2";
import { onAirOf, presentIn, producesShow, roomCan, type RoomDoc } from "./rooms";
import { POSTER_FOLDER } from "./rooms-live";
import { bringFromLine, cameraDown, mayEnterRoom, removeInput, setSpeaker } from "./rooms-server";
import { badgeView, startReporterId, tookPart, wearsBadge } from "./election-badge-server";
import { showSite, type BadgeView } from "./election-badge";
import { answered, cleanSafety, goUp, isHot, safeWant, safetyRank, staysSilent, type Safety, type SafetyRow } from "./studio-safety";
import { setStandby } from "./studio-standby-server";
import { hotOnes, markDanger, mySafetyView, pingProducers, producersOf, quietNote, safetyOf, safetyOn, saveSafety, startHidden, type MySafety } from "./studio-safety-server";
import { ownStudioFile } from "./studio";
import { centreWant } from "./viewing-centres";
import { centreMark, turnRef } from "./viewing-turns-server";
import {
  CREW_CODE, CREW_GROUPS_MAX, CREW_LINKS_MAX, CREW_MAX, LINE_MAX, LINE_PAGE, RECALL_MS, UPDATES_PAGE, calledUp, cleanDevice, cleanLinkInput, cleanPlace,
  cleanLeads, cleanStops, cleanUpdateText, cleanWant, isCrewAccess, isLineOpen, isReady, lineOpenOf, linkProblem, mayJoinLine, memberId, pickedFirst, rangOut,
  type CrewAccess, type CrewGroup, type CrewLink, type CrewLinkView, type CrewMember, type CrewRow, type LeadPick, type LineEntry, type LineOpen, type LineRow, type SituationUpdate, type UpdateRow,
} from "./studio-crew";

export type CrewDeps = { push: (uid: string, p: PushPayload) => Promise<number>; bell: typeof notifyBell; say: typeof sendGroupMessage };
const defaultDeps = (db: Firestore): CrewDeps => ({ push: (uid, p) => sendPush(db, uid, p), bell: notifyBell, say: sendGroupMessage });
const links = (db: Firestore) => db.collection("studioCrewLinks");
export const crew = (db: Firestore) => db.collection("studioCrew");
const groupsRef = (db: Firestore, hostUid: string) => db.doc(`studioCrewGroups/${hostUid}`);
const joinUrl = (code: string) => `${showSite()}/studio/join/${code}`;
const okId = (v: unknown) => /^[A-Za-z0-9_-]{1,80}$/.test(String(v ?? ""));

async function person(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || u.suspended === true) throw new CommunityError(403, "Your account can't do that right now.");
  return { name: String(u.displayName ?? "A member"), username: String(u.username ?? ""), avatar: String(u.avatar ?? ""), teen: u.teen === true };
}
export const memberDoc = async (db: Firestore, hostUid: string, uid: string) => (await crew(db).doc(memberId(hostUid, uid)).get()).data() as CrewMember | undefined;
const accessOf = (m: CrewMember | undefined): CrewAccess | null => (m?.status === "in" ? m.access : null);

// ── The host's team ──
const linkView = (code: string, l: CrewLink, now: Date): CrewLinkView => {
  const why = linkProblem(l, now.getTime());
  const { hostUid: _h, ...rest } = l;
  void _h;
  return { ...rest, code, working: !why, why };
};
export const rowOf = (m: CrewMember, now: Date): CrewRow => {
  const { hostUid: _h, code: _c, ...rest } = m;
  void _h; void _c;
  return { ...rest, ready: isReady(m, now.getTime()) };
};
async function linkedGroups(db: Firestore, hostUid: string): Promise<CrewGroup[]> {
  const cids = (((await groupsRef(db, hostUid).get()).data()?.cids ?? []) as string[]).slice(0, CREW_GROUPS_MAX);
  if (!cids.length) return [];
  const docs = await db.getAll(...cids.map((c) => db.doc(`conversations/${c}`)));
  // A group the host has left, or that is gone, drops off by itself.
  return docs.filter((d) => d.exists && ((d.data()?.participants ?? []) as string[]).includes(hostUid)).map((d) => ({ cid: d.id, title: String(d.data()?.title ?? "Group"), members: ((d.data()?.participants ?? []) as string[]).length }));
}
export type CrewView = { links: CrewLinkView[]; asking: CrewRow[]; team: CrewRow[]; groups: CrewGroup[]; canLink: CrewGroup[]; site: string };
// Everything the host sees: their links, who is asking, the team, the linked groups, and the groups they could link (they're an admin).
export async function crewView(db: Firestore, uid: string, now = new Date()): Promise<CrewView> {
  const [ls, ms, groups, mine] = await Promise.all([
    links(db).where("hostUid", "==", uid).limit(200).get(), crew(db).where("hostUid", "==", uid).limit(CREW_MAX).get(), linkedGroups(db, uid),
    db.collection("conversations").where("adminUids", "array-contains", uid).limit(100).get(),
  ]);
  const people = ms.docs.map((d) => d.data() as CrewMember);
  const on = new Set(groups.map((g) => g.cid));
  return {
    links: ls.docs.map((d) => linkView(d.id, d.data() as CrewLink, now)).filter((l) => !l.off).sort((a, b) => b.at.localeCompare(a.at)).slice(0, CREW_LINKS_MAX),
    asking: people.filter((m) => m.status === "asked").sort((a, b) => a.at.localeCompare(b.at)).map((m) => rowOf(m, now)),
    team: people.filter((m) => m.status === "in").sort((a, b) => a.name.localeCompare(b.name)).map((m) => rowOf(m, now)),
    groups, site: showSite(),
    canLink: mine.docs.filter((d) => d.data().kind === "group" && d.data().scope !== "team" && !on.has(d.id)).map((d) => ({ cid: d.id, title: String(d.data().title ?? "Group"), members: ((d.data().participants ?? []) as string[]).length })),
  };
}

async function hostsGroup(db: Firestore, uid: string, cid: unknown): Promise<{ cid: string; title: string; members: string[]; banned: string[] }> {
  if (!okId(cid)) throw new CommunityError(400, "Choose a group.");
  const c = (await db.doc(`conversations/${cid}`).get()).data();
  if (!c || c.kind !== "group" || c.scope === "team" || !((c.participants ?? []) as string[]).includes(uid)) throw new CommunityError(404, "That group wasn't found.");
  if (!((c.adminUids ?? []) as string[]).includes(uid)) throw new CommunityError(403, "Only an admin of the group can link it to a show.");
  return { cid: String(cid), title: String(c.title ?? "Group"), members: c.participants as string[], banned: (c.bannedUids ?? []) as string[] };
}

export async function makeLink(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ link: CrewLinkView; url: string }> {
  await person(db, uid);
  const out = cleanLinkInput(b, now);
  if (!out.ok) throw new CommunityError(400, out.error);
  const mine = await links(db).where("hostUid", "==", uid).limit(500).get();
  if (mine.docs.filter((d) => !linkProblem(d.data() as CrewLink, now.getTime())).length >= CREW_LINKS_MAX) throw new CommunityError(400, `You have ${CREW_LINKS_MAX} working links. Withdraw one first.`);
  const group = b.cid ? await hostsGroup(db, uid, b.cid) : null;
  const code = randomBytes(12).toString("base64url");
  const l: CrewLink = { hostUid: uid, ...out.link, used: 0, at: now.toISOString(), ...(group ? { cid: group.cid } : {}) };
  await links(db).doc(code).set(l);
  return { link: linkView(code, l, now), url: joinUrl(code) };
}

// Withdrawing stops the link at once. out: the people who joined with it leave the team too.
export async function withdrawLink(db: Firestore, uid: string, code: unknown, out: unknown, now = new Date()): Promise<{ removed: number }> {
  if (!CREW_CODE.test(String(code ?? ""))) throw new CommunityError(404, "That link wasn't found.");
  const ref = links(db).doc(String(code));
  const l = (await ref.get()).data() as CrewLink | undefined;
  if (!l || l.hostUid !== uid) throw new CommunityError(404, "That link wasn't found.");
  await ref.update({ off: now.toISOString() });
  const snap = await crew(db).where("hostUid", "==", uid).where("code", "==", String(code)).limit(CREW_MAX).get();
  let removed = 0;
  for (const d of snap.docs) {
    const m = d.data() as CrewMember;
    // Someone still asking came only by this link, so their request goes with it.
    if (m.status === "asked" || (out === true && m.status === "in")) { await d.ref.update({ status: "out" }); if (m.status === "in") removed++; }
  }
  return { removed };
}

// Into the NotesChat group the link is for. They asked to join by using the link, so the follow rule doesn't apply; bans and the size do.
async function intoGroup(db: Firestore, hostUid: string, cid: string, uid: string): Promise<string> {
  const ref = db.doc(`conversations/${cid}`), most = groupMembersMaxOn(await isElectionGroup(db, cid));
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data();
    if (!c || c.kind !== "group" || !((c.adminUids ?? []) as string[]).includes(hostUid)) return "They're in your team, but the group wasn't found.";
    const inIt = (c.participants ?? []) as string[];
    if (inIt.includes(uid)) return "";
    if (((c.bannedUids ?? []) as string[]).includes(uid)) return "They're in your team, but banned from the group.";
    if (inIt.length >= most) return `They're in your team, but the group is full (${most} people). Make another group for this place.`;
    t.update(ref, { participants: FieldValue.arrayUnion(uid), [`unread.${uid}`]: 0 });
    return "";
  });
}

// What the host does with someone: approve or turn down a request, change their access or details, or take them out.
export async function setMember(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date(), deps = defaultDeps(db)): Promise<{ note?: string }> {
  const target = String(b.uid ?? "");
  const ref = crew(db).doc(memberId(uid, target));
  const m = target && okId(target) ? (await ref.get()).data() as CrewMember | undefined : undefined;
  if (!m) throw new CommunityError(404, "They're not in your team.");
  switch (b.do) {
    case "approve": {
      if (m.status !== "asked") return {};
      await ref.update({ status: "in", at: now.toISOString() });
      const note = m.cid ? await intoGroup(db, uid, m.cid, target) : "";
      const me = await person(db, uid);
      await deps.bell({ uid: target, type: "message", linkHref: `/studio/join/${m.code}`, message: `${me.name} approved you for their show's team` }).catch(() => {});
      return note ? { note } : {};
    }
    case "no": case "out": {
      await ref.update({ status: "out", readyAt: FieldValue.delete() });
      return {};
    }
    case "access": {
      if (!isCrewAccess(b.access)) throw new CommunityError(400, "Choose what they can do.");
      const leads = b.access === "lead" ? cleanLeads(b.leads) : "";
      if (b.access === "lead" && !leads) throw new CommunityError(400, "Choose the state they'll lead.");
      await ref.update({ access: b.access, leads: leads || FieldValue.delete() });
      return {};
    }
    case "details": {
      await ref.update({ ...("place" in b ? { place: cleanPlace(b.place) } : {}), ...("device" in b ? { device: cleanDevice(b.device) } : {}), ...("stops" in b ? { stops: cleanStops(b.stops) } : {}), ...("state" in b ? { state: cleanPlace(b.state) } : {}) });
      return {};
    }
    case "standby": { await setStandby(db, uid, ref, target, b); return {}; }
    default: throw new CommunityError(400, "Choose what to do.");
  }
}

// ── The volunteer's side of a link ──
export type InviteView = {
  host: { name: string; username: string; avatar: string }; access: CrewAccess; label: string; approve: boolean; why: string;
  me: { status: CrewMember["status"]; access: CrewAccess; state: string; place: string; device: string; stops: string; ready: boolean } | null; live: { id: string; title: string } | null;
  leads: string; // the state this link, or this person, leads
  badge?: BadgeView | null; // the election reporter's badge, on a listed host's team (lib/election-badge.ts)
};
async function linkOf(db: Firestore, code: unknown): Promise<{ code: string; l: CrewLink }> {
  const c = String(code ?? "");
  const l = CREW_CODE.test(c) ? (await links(db).doc(c).get()).data() as CrewLink | undefined : undefined;
  if (!l) throw new CommunityError(404, "This link doesn't work. Ask the person who sent it for a new one.");
  return { code: c, l };
}
export async function liveOf(db: Firestore, hostUid: string): Promise<{ id: string; title: string } | null> {
  const snap = await db.collection("communityRooms").where("hostUid", "==", hostUid).where("status", "==", "live").limit(5).get();
  const d = snap.docs.find((x) => x.data().pro === true);
  return d ? { id: d.id, title: String(d.data().title ?? "Live") } : null;
}
export async function readInvite(db: Firestore, uid: string | null, code: unknown, now = new Date()): Promise<InviteView> {
  const { l } = await linkOf(db, code);
  const [h, m] = await Promise.all([db.doc(`users/${l.hostUid}`).get(), uid ? memberDoc(db, l.hostUid, uid) : undefined]);
  const u = h.data() ?? {};
  const inTeam = m?.status === "in";
  return {
    host: { name: String(u.displayName ?? "A member"), username: String(u.username ?? ""), avatar: String(u.avatar ?? "") },
    access: l.access, leads: (m && m.status !== "out" ? m.leads : l.leads) ?? "", label: l.label, approve: l.approve, why: m && m.status !== "out" ? "" : linkProblem(l, now.getTime()),
    me: m ? { status: m.status, access: m.access, state: m.state, place: m.place, device: m.device, stops: m.stops, ready: isReady(m, now.getTime()) } : null,
    live: inTeam ? await liveOf(db, l.hostUid) : null, // where the show is, only for people in it
    ...(inTeam && uid ? { badge: await badgeView(db, l.hostUid, uid, now.getTime()) } : {}),
  };
}
export async function joinCrew(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date(), deps = defaultDeps(db)): Promise<{ status: CrewMember["status"] }> {
  const { code, l } = await linkOf(db, b.code);
  if (uid === l.hostUid) throw new CommunityError(400, "This is your own link. Send it to the people you chose.");
  const me = await person(db, uid);
  // A show may be watched by people without an account, so its reporters aren't in teen mode (as for coming on stage).
  if (me.teen) throw new CommunityError(403, "Reporting on a show isn't open to accounts in teen mode.");
  if ((await db.doc(`dmBlocks/${l.hostUid}_${uid}`).get()).exists) throw new CommunityError(404, "This link doesn't work. Ask the person who sent it for a new one.");
  if (l.group && l.cid && !(((await db.doc(`conversations/${l.cid}`).get()).data()?.participants ?? []) as string[]).includes(uid)) throw new CommunityError(403, "This link is only for the people in its NotesChat group.");
  const state = cleanPlace(b.state), place = cleanPlace(b.place);
  if (l.access !== "producer" && l.access !== "lead" && !place) throw new CommunityError(400, "Say where you'll be, like your polling unit or town.");
  const mref = crew(db).doc(memberId(l.hostUid, uid)), lref = links(db).doc(code);
  const details = { state, place, device: cleanDevice(b.device), stops: cleanStops(b.stops), name: me.name, username: me.username, avatar: me.avatar };
  const status = await db.runTransaction(async (t) => {
    const [ms, ls] = [await t.get(mref), await t.get(lref)];
    const cur = ms.data() as CrewMember | undefined, link = ls.data() as CrewLink;
    if (cur?.status === "in" || cur?.status === "asked") { t.update(mref, details); return cur.status; } // already there: their details, never a new access
    const why = linkProblem(link, now.getTime());
    if (why) throw new CommunityError(410, why);
    // Someone the host took out before always waits for the host again.
    const next: CrewMember["status"] = link.approve || cur?.status === "out" ? "asked" : "in";
    t.set(mref, { hostUid: l.hostUid, uid, ...details, access: link.access, status: next, code, at: now.toISOString(), ...(link.cid ? { cid: link.cid } : {}), ...(link.leads ? { leads: link.leads } : {}), ...(next === "in" ? { readyAt: now.toISOString() } : {}) } satisfies CrewMember);
    t.update(lref, { used: FieldValue.increment(1) });
    return next;
  });
  if (status === "in" && l.cid && !l.group) await intoGroup(db, l.hostUid, l.cid, uid).catch(() => "");
  if (status === "asked") await deps.bell({ uid: l.hostUid, type: "message", linkHref: "/studio/team", message: `${me.name} asked to join your show's team` }).catch(() => {});
  return { status };
}
// The identity check behind the election reporter's badge, from their team page.
export async function reporterId(db: Firestore, uid: string, code: unknown, now = new Date()) {
  const { l } = await linkOf(db, code);
  return startReporterId(db, l.hostUid, uid, now);
}
// "I'm ready to report" (for a day), or not after all.
export async function setReady(db: Firestore, uid: string, code: unknown, on: unknown, now = new Date()): Promise<{ ready: boolean }> {
  const { l } = await linkOf(db, code);
  const m = await memberDoc(db, l.hostUid, uid);
  if (m?.status !== "in") throw new CommunityError(403, "The host hasn't approved you yet.");
  await crew(db).doc(memberId(l.hostUid, uid)).update({ readyAt: on === false ? FieldValue.delete() : now.toISOString() });
  return { ready: on !== false };
}

// ── NotesChat groups ──
// Linking a group posts a link in it that only its members can use: each says once that they'll report, so nobody is called up who
// didn't agree to it.
export async function linkGroup(db: Firestore, uid: string, cid: unknown, now = new Date(), deps = defaultDeps(db)): Promise<{ url: string }> {
  const g = await hostsGroup(db, uid, cid);
  const cur = ((await groupsRef(db, uid).get()).data()?.cids ?? []) as string[];
  if (!cur.includes(g.cid) && cur.length >= CREW_GROUPS_MAX) throw new CommunityError(400, `You can link up to ${CREW_GROUPS_MAX} groups. Take one off first.`);
  const code = randomBytes(12).toString("base64url");
  const l: CrewLink = { hostUid: uid, access: "reporter", label: g.title, max: groupMembersMaxOn(await isElectionGroup(db, g.cid, now)) * 2, used: 0, approve: false, endsAt: new Date(now.getTime() + 60 * 86_400_000).toISOString(), at: now.toISOString(), cid: g.cid, group: true };
  await links(db).doc(code).set(l);
  await deps.say(db, uid, g.cid, { text: `Will you report for our show? Tap the link, say where you'll be, and the producers can call you up during the live.\n${joinUrl(code)}` }, now);
  await groupsRef(db, uid).set({ cids: FieldValue.arrayUnion(g.cid), at: now.toISOString() }, { merge: true });
  return { url: joinUrl(code) };
}
export async function unlinkGroup(db: Firestore, uid: string, cid: unknown, now = new Date()): Promise<{ ok: true }> {
  if (!okId(cid)) throw new CommunityError(400, "Choose a group.");
  await groupsRef(db, uid).set({ cids: FieldValue.arrayRemove(String(cid)) }, { merge: true });
  const snap = await links(db).where("hostUid", "==", uid).where("cid", "==", String(cid)).limit(50).get();
  for (const d of snap.docs) if ((d.data() as CrewLink).group && !d.data().off) await d.ref.update({ off: now.toISOString() });
  return { ok: true };
}

// ── The live: the waiting line ──
export type Live = { ref: FirebaseFirestore.DocumentReference; r: RoomDoc };
export async function liveRoom(db: Firestore, id: unknown): Promise<Live> {
  const ref = okId(id) ? db.doc(`communityRooms/${id}`) : null;
  const r = ref ? (await ref.get()).data() as RoomDoc | undefined : undefined;
  if (!ref || !r) throw new CommunityError(404, "That live wasn't found.");
  if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
  if (!r.pro) throw new CommunityError(409, "Callers are part of Media Studio Pro. Go live with Media Studio Pro to take them.");
  return { ref, r };
}
const needProducer = (r: RoomDoc, uid: string) => { if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and the show's producers see this."); };
const needStage = (r: RoomDoc, uid: string) => { if (!roomCan(r, uid, "approve")) throw new CommunityError(403, "Only the host or a producer brings callers up."); };
export const lineRef = (l: Live) => l.ref.collection("line");

// The number waiting, for the tab's badge and the callers' own place in the line. Counted, never guessed.
async function countLine(l: Live, now: Date): Promise<number> {
  const n = (await lineRef(l).count().get()).data().count;
  if (n !== (l.r.line?.n ?? -1)) await l.ref.update({ "line.n": n, "line.at": now.toISOString(), ...(l.r.line?.open ? {} : { "line.open": lineOpenOf(l.r) }) });
  return n;
}

export async function setLineOpen(db: Firestore, uid: string, id: unknown, open: unknown, now = new Date()): Promise<{ open: LineOpen }> {
  const l = await liveRoom(db, id);
  needStage(l.r, uid);
  if (!isLineOpen(open)) throw new CommunityError(400, "Choose who can call in.");
  await l.ref.update({ "line.open": open, "line.n": l.r.line?.n ?? 0, "line.at": now.toISOString() });
  return { open };
}
// The safety questions (lib/studio-safety.ts), on or off for this live.
export async function setSafety(db: Firestore, uid: string, id: unknown, on: unknown, now = new Date()): Promise<{ on: boolean }> {
  const l = await liveRoom(db, id);
  needStage(l.r, uid);
  await l.ref.update({ "line.safety": on === true, "line.open": lineOpenOf(l.r), "line.n": l.r.line?.n ?? 0, "line.at": now.toISOString() });
  return { on: on === true };
}

// hot: people near trouble, in danger, or on air hidden (only producers are told whose the hidden seats are).
export type LineView = { open: LineOpen; n: number; line: LineRow[]; updates: UpdateRow[]; safety: boolean; hot: SafetyRow[] };
export async function lineView(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<LineView> {
  const l = await liveRoom(db, id);
  needProducer(l.r, uid);
  const [line, updates, n] = await Promise.all([lineRef(l).orderBy("at").limit(LINE_PAGE).get(), l.ref.collection("updates").orderBy("at", "desc").limit(UPDATES_PAGE).get(), countLine(l, now)]);
  const rows = line.docs.map((d) => ({ uid: d.id, ...(d.data() as LineEntry) })), safety = safetyOn(l.r);
  const hot = safety ? await hotOnes(db, l.ref.id) : [];
  // Someone near trouble, or put forward by a state's lead, is shown even from far down the line. The worst places come first, then the picks.
  const picks = n > rows.length ? (await lineRef(l).where("picked", "==", true).limit(100).get()).docs.map((d) => d.id) : [];
  const far = [...new Set([...hot.map((h) => h.uid), ...picks])].filter((u) => !rows.some((e) => e.uid === u)).slice(0, 100);
  if (far.length) (await db.getAll(...far.map((u) => lineRef(l).doc(u)))).forEach((d) => { if (d.exists) rows.push({ uid: d.id, ...(d.data() as LineEntry) }); });
  rows.sort((a, b) => (safety ? safetyRank(a.safety) - safetyRank(b.safety) : 0) || pickedFirst(a, b));
  // A call-up nobody answered: the ringing is settled so it doesn't wait on their phone, and the row says so.
  await Promise.all(rows.filter((e) => rangOut(e, now.getTime()) && e.callId).map((e) => settleCall(db, e.callId!, "missed", now).catch(() => {})));
  return { open: lineOpenOf(l.r), n, line: rows.map((e) => ({ ...e, ...(rangOut(e, now.getTime()) ? { noAnswer: true } : {}) })), updates: updates.docs.map((d) => ({ id: d.id, ...(d.data() as SituationUpdate) })), safety, hot: hot.map((h) => ({ ...h, ...(h.seat && !l.r.inputs?.[h.seat] ? { seat: undefined } : {}) })) };
}

// The team, for the producers of a live: who is ready, and in which group (the host's links and requests stay the host's).
export async function reportersFor(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ people: CrewRow[]; groups: CrewGroup[] }> {
  const l = await liveRoom(db, id);
  needProducer(l.r, uid);
  const [snap, groups] = await Promise.all([crew(db).where("hostUid", "==", l.r.hostUid).where("status", "==", "in").limit(CREW_MAX).get(), linkedGroups(db, l.r.hostUid)]);
  const people = snap.docs.map((d) => rowOf(d.data() as CrewMember, now)).filter((m) => m.access !== "producer");
  return { people: people.sort((a, b) => Number(b.ready) - Number(a.ready) || a.state.localeCompare(b.state) || a.name.localeCompare(b.name)), groups };
}

// What a person's own screen needs: whether they may call in, their place in the line, and their access.
const CENTRE_FIRST = "Start from your viewing centre's page, so the people with you can say yes first.";
export type MyLine = { open: LineOpen; access: CrewAccess | null; may: boolean; why: string; entry: (LineEntry & { ahead: number }) | null; place: string; safety: MySafety };
export async function myLine(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<MyLine> {
  const l = await liveRoom(db, id);
  const [m, d, s] = await Promise.all([memberDoc(db, l.r.hostUid, uid), lineRef(l).doc(uid).get(), safetyOn(l.r) ? safetyOf(db, l.ref.id, uid) : undefined]);
  const e = d.data() as LineEntry | undefined, safety = mySafetyView(l.r, s);
  const access = accessOf(m), gate = mayJoinLine(lineOpenOf(l.r), access, calledUp(e, now.getTime()));
  const ahead = e ? (await lineRef(l).where("at", "<", e.at).count().get()).data().count : 0;
  const alone = gate.ok && (await centreMark(db, m, l.ref.id, e?.centre, now)).gone; // a viewing centre's volunteer with nobody's yes yet
  return { open: lineOpenOf(l.r), access, may: gate.ok && !alone && uid !== l.r.hostUid, why: alone ? CENTRE_FIRST : gate.ok ? "" : gate.why, entry: e ? { ...e, ahead } : null, place: m?.place ?? "", safety: { ...safety, state: safety.state || m?.state || e?.region || "" } };
}

// Into the waiting line; someone a producer called up goes straight backstage. Joining again changes how they come in and keeps their place.
export async function joinLine(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date()): Promise<{ state: "waiting" | "backstage" | "hidden" }> {
  const l = await liveRoom(db, id);
  if (uid === l.r.hostUid) throw new CommunityError(400, "You're the host.");
  if (l.r.speakers.includes(uid)) return { state: "backstage" };
  if (!(await mayEnterRoom(db, l.r, uid))) throw new CommunityError(403, "You can't call in to this show.");
  const [me, m, d] = await Promise.all([person(db, uid), memberDoc(db, l.r.hostUid, uid), lineRef(l).doc(uid).get()]);
  const cur = d.data() as LineEntry | undefined;
  const called = calledUp(cur, now.getTime());
  const gate = mayJoinLine(lineOpenOf(l.r), accessOf(m), called);
  if (!gate.ok) throw new CommunityError(403, gate.why);
  if (me.teen) throw new CommunityError(403, "Accounts in teen mode can't call in to a show.");
  const inTeam = m?.status === "in";
  // A viewing centre's volunteer comes on only with a turn: the people beside them have each agreed (lib/viewing-centres.ts).
  const centre = await centreMark(db, m, l.ref.id, cur?.centre, now);
  if (centre.gone) throw new CommunityError(409, CENTRE_FIRST);
  const place = centre.mark?.place || cleanPlace(b.place) || (inTeam ? m!.place : "");
  // A live on the election list has no limit on its line (lib/election-coverage.ts).
  if (!cur && ((await lineRef(l).count().get()).data().count) >= LINE_MAX && !(await isElectionLive(db, l.r, l.ref.id, now))) throw new CommunityError(409, "The waiting line is full right now. Try again in a few minutes.");
  const s = safetyOn(l.r) ? await safetyOf(db, l.ref.id, uid) : undefined;
  if (called && safetyOn(l.r) && !answered(s)) throw new CommunityError(409, "Say how it is where you are first.");
  const asked = centre.mark ? centreWant(centre.mark, cleanWant(b.want)) : cleanWant(b.want), want = safeWant(asked, s);
  if (called && !want) throw new CommunityError(409, "You said camera and sound aren't safe. Send the producers an update instead.");
  const region = s?.state || (inTeam ? m!.state : "");
  const e: LineEntry = {
    name: me.name, avatar: me.avatar, want: want ?? asked, place, ...(centre.mark ? { centre: centre.mark } : {}), ...(region ? { region } : {}), ...(answered(s) ? { safety: plain(s) } : {}), at: cur?.at ?? now.toISOString(), state: "waiting", ...(cur?.pick ? { pick: cur.pick, picked: true } : {}),
    ...(inTeam ? { team: true, ...(m!.device ? { device: m!.device } : {}), ...(m!.stops ? { stops: m!.stops } : {}) } : {}),
  };
  // Hidden: their own seat, made when they press the button (goHidden); until then they keep their place and the call.
  if (called && s?.camera === "hidden") return { state: "hidden" };
  if (called) {
    // Their seat first: the entry goes only once they're really backstage.
    await bringFromLine(db, uid, l.ref.id, uid, { want: e.want, place, device: m?.device, called: true, badge: await wearsBadge(db, l.r.hostUid, uid), standby: m?.standby, centre: e.centre }, now);
    if (e.centre) await turnRef(db, uid).delete();
    await lineRef(l).doc(uid).delete();
    await countLine(l, now);
    return { state: "backstage" };
  }
  await lineRef(l).doc(uid).set(e);
  await countLine(l, now);
  return { state: "waiting" };
}
export async function leaveLine(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  await lineRef(l).doc(uid).delete();
  await countLine(l, now);
  return { ok: true };
}

// A producer: someone from the line to backstage, out of the line, or from backstage back to the line (they keep a place at its front).
export async function lineStep(db: Firestore, uid: string, id: unknown, who: unknown, step: "up" | "drop" | "back", now = new Date()): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  needStage(l.r, uid);
  const target = String(who ?? "");
  if (!okId(target)) throw new CommunityError(400, "Choose someone.");
  const ref = lineRef(l).doc(target);
  if (step === "drop") { await ref.delete(); await countLine(l, now); return { ok: true }; }
  if (step === "back") {
    const c = l.r.callers?.[target], j = l.r.joined?.[target];
    if (!c || !l.r.speakers.includes(target)) throw new CommunityError(409, "They're not backstage any more.");
    const first = (await lineRef(l).orderBy("at").limit(1).get()).docs[0]?.data() as LineEntry | undefined;
    const at = first && first.at <= now.toISOString() ? new Date(Date.parse(first.at) - 1).toISOString() : now.toISOString();
    await setSpeaker(db, uid, l.ref.id, target, false, now);
    await ref.set({ name: j?.name ?? "A caller", avatar: j?.avatar ?? "", want: c.want, place: c.place, at, state: "waiting", ...(c.centre ? { centre: c.centre, team: true } : {}) } satisfies LineEntry);
    await countLine(l, now);
    return { ok: true };
  }
  const e = (await ref.get()).data() as LineEntry | undefined;
  if (!e) throw new CommunityError(409, "They've left the line.");
  if (e.state === "called") throw new CommunityError(409, "They're being called up. They come backstage when they answer.");
  let want: LineEntry["want"] = e.want;
  if (safetyOn(l.r)) {
    const s = await safetyOf(db, l.ref.id, target), go = goUp(s), w = safeWant(e.want, s);
    if (go === "ask") throw new CommunityError(409, "They haven't said how it is where they are. Ask them first.");
    if (!w) throw new CommunityError(409, "They said camera and sound aren't safe. Send them a silent message instead.");
    // Hidden: nothing is opened for them. Their screen offers the way up, and their hidden seat is made when they take it.
    if (go === "hidden") { await ref.update({ state: "called", calledAt: now.toISOString(), quiet: true }); await countLine(l, now); return { ok: true }; }
    want = w;
  }
  await bringFromLine(db, uid, l.ref.id, target, { want, place: e.place, device: e.device, called: false, badge: await wearsBadge(db, l.r.hostUid, target), standby: (await memberDoc(db, l.r.hostUid, target))?.standby, centre: e.centre }, now);
  // Their turn is used: the next people they bring say yes for themselves.
  if (e.centre) await turnRef(db, target).delete();
  await ref.delete();
  await countLine(l, now);
  return { ok: true };
}

// ── Calling someone up: it rings like a NotesChat call (calls/{id} with `show`), and answering opens the live ──
async function settleCall(db: Firestore, callId: string, outcome: "ended" | "declined" | "missed", now: Date): Promise<CallDoc | null> {
  const ref = db.doc(`calls/${callId}`);
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as CallDoc | undefined;
    if (!c?.show || c.status !== "ringing") return null;
    t.update(ref, { status: outcome, endedAt: now.toISOString(), seconds: 0 });
    return c;
  });
}
// lead: a state lead ringing one of their own people (lib/studio-lead-server.ts, which checks that): they come to the waiting line, put forward.
export async function callUp(db: Firestore, uid: string, id: unknown, who: unknown, now = new Date(), deps = defaultDeps(db), lead?: LeadPick): Promise<{ ok: true; quiet?: boolean }> {
  const l = await liveRoom(db, id);
  if (!lead) needStage(l.r, uid);
  const target = String(who ?? "");
  if (!okId(target) || target === l.r.hostUid) throw new CommunityError(400, "Choose someone.");
  if (l.r.speakers.includes(target) && presentIn(l.r, now.getTime()).includes(target)) throw new CommunityError(409, "They're already backstage or on air.");
  const [m, d, blocked, u] = await Promise.all([memberDoc(db, l.r.hostUid, target), lineRef(l).doc(target).get(), db.doc(`dmBlocks/${target}_${l.r.hostUid}`).get(), db.doc(`users/${target}`).get()]);
  const cur = d.data() as LineEntry | undefined;
  const access = accessOf(m);
  // Only people who agreed to it: the host's own reporters, or someone who is waiting in this line.
  if ((!access || access === "updates") && !cur) throw new CommunityError(403, access ? "Their access is for updates only." : "You can call up people in your team, or in the waiting line.");
  if (blocked.exists || !u.exists || u.data()?.suspended === true) throw new CommunityError(404, "They can't be reached.");
  if (cur?.calledAt && now.getTime() - Date.parse(cur.calledAt) < RECALL_MS) throw new CommunityError(429, "They were just called. Give them a moment.");
  // Near violence nothing rings: a sound could give someone away. Their screen says a producer wants them, if they look.
  const s = safetyOn(l.r) ? await safetyOf(db, l.ref.id, target) : undefined, quiet = staysSilent(s);
  if (s?.danger) throw new CommunityError(409, "They said they're in danger. Send them a silent message, and don't call.");
  const callId = quiet ? "" : `${now.getTime()}_${randomBytes(5).toString("hex")}`;
  const name = cur?.name ?? m?.name ?? String(u.data()?.displayName ?? "A member"), avatar = cur?.avatar ?? m?.avatar ?? "";
  const call: CallDoc = {
    callerUid: l.r.hostUid, calleeUid: target, kind: "video", status: "ringing", cid: "", callerName: l.r.title, callerAvatar: l.r.poster || l.r.joined?.[l.r.hostUid]?.avatar || "",
    calleeName: name, calleeAvatar: avatar, createdAt: now.toISOString(), show: l.ref.id,
  };
  if (!quiet) await db.doc(`calls/${callId}`).set(call);
  await lineRef(l).doc(target).set({
    name, avatar, want: cur?.want ?? "both", place: cur?.place || m?.place || "", at: cur?.at ?? now.toISOString(), state: "called", calledAt: now.toISOString(), ...(quiet ? { quiet: true } : { callId }), ...(lead || cur?.pick ? { pick: lead ?? cur!.pick!, picked: true } : {}), ...(lead ? { viaLead: true } : {}),
    ...(s?.state || m?.state ? { region: s?.state || m!.state } : {}), ...(answered(s) ? { safety: plain(s) } : {}),
    ...(access ? { team: true, ...(m!.device ? { device: m!.device } : {}), ...(m!.stops ? { stops: m!.stops } : {}) } : {}),
  } satisfies LineEntry);
  await countLine(l, now);
  if (quiet) return { ok: true, quiet: true };
  await deps.push(target, { title: "Your show is calling", body: l.r.title, url: `/live/${l.ref.id}?up=${callId}`, kind: "call", callId, token: ringToken(callId), ttl: 45, urgency: "high" }).catch(() => 0);
  await deps.bell({ uid: target, type: "message", linkHref: `/live/${l.ref.id}?up=${callId}`, message: `${l.r.title} called you up` }).catch(() => {});
  return { ok: true };
}
// The person called: answering stops the ringing (they pick sound or video next, joinLine); declining tells the producer.
export async function answerCallUp(db: Firestore, uid: string, callId: unknown, yes: boolean, now = new Date()): Promise<{ room: string }> {
  const id = String(callId ?? "");
  const c = /^[0-9]+_[0-9a-f]{10}$/.test(id) ? (await db.doc(`calls/${id}`).get()).data() as CallDoc | undefined : undefined;
  if (!c?.show || c.calleeUid !== uid) throw new CommunityError(404, "That call wasn't found.");
  await settleCall(db, id, yes ? "ended" : "declined", now);
  if (!yes) await declinedCallUp(db, uid, c.show);
  return { room: c.show };
}
export async function declinedCallUp(db: Firestore, uid: string, roomId: string): Promise<void> {
  const ref = db.doc(`communityRooms/${roomId}/line/${uid}`);
  if ((await ref.get()).exists) await ref.update({ state: "declined", calledAt: FieldValue.delete(), callId: FieldValue.delete() });
}

// ── Situation updates ──
// From anyone waiting, backstage or on air, and from the team. A picture is one they just uploaded to their own folder.
export async function sendUpdate(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date()): Promise<{ id: string }> {
  const l = await liveRoom(db, id);
  const [m, d, s] = await Promise.all([memberDoc(db, l.r.hostUid, uid), lineRef(l).doc(uid).get(), safetyOn(l.r) ? safetyOf(db, l.ref.id, uid) : undefined]);
  const hiddenUp = !!s?.seat && !!l.r.inputs?.[s.seat];
  const e = d.data() as LineEntry | undefined, seated = l.r.speakers.includes(uid) || uid === l.r.hostUid || hiddenUp;
  if (!seated && !e && !accessOf(m)) throw new CommunityError(403, "Join the waiting line to send the producers an update.");
  const text = cleanUpdateText(b.text);
  let photo = "";
  if (b.photo) {
    let base = "";
    try { base = r2PublicUrl(""); } catch { /* no storage set up: refused below */ }
    photo = ownStudioFile(b.photo, base, uid, [POSTER_FOLDER]) ?? "";
    if (!photo) throw new CommunityError(400, "Upload the picture again.");
  }
  if (!text && !photo) throw new CommunityError(400, "Write what's happening, or add a picture.");
  const me = await person(db, uid);
  const u: SituationUpdate = {
    uid, name: me.name, place: cleanPlace(b.place) || e?.place || l.r.callers?.[uid]?.place || (accessOf(m) ? m!.place : ""), text, ...(photo ? { photo } : {}), at: now.toISOString(),
    // Hidden, or near trouble: viewers are told the state at most, never the exact place.
    ...(s && (s.camera === "hidden" || isHot(s)) ? { screen: s.state } : {}),
    ...((x) => (x ? { region: x } : {}))(s?.state || e?.region || (accessOf(m) ? m!.state : "")),
    from: seated ? (onAirOf(l.r, now.getTime()).includes(hiddenUp ? s!.seat! : uid) ? "air" : "backstage") : e ? "line" : "team",
  };
  const ref = l.ref.collection("updates").doc();
  await ref.set(u);
  if (!l.r.line) await l.ref.update({ line: { open: lineOpenOf(l.r), n: 0, at: now.toISOString() } }); // so the updates are cleared with the live
  return { id: ref.id };
}
export async function updateDone(db: Firestore, uid: string, id: unknown, updateId: unknown, done: unknown, now = new Date()): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  needProducer(l.r, uid);
  if (!okId(updateId)) throw new CommunityError(404, "That update wasn't found.");
  const ref = l.ref.collection("updates").doc(String(updateId));
  if (!(await ref.get()).exists) throw new CommunityError(404, "That update wasn't found.");
  await ref.update({ done: done === false ? FieldValue.delete() : now.toISOString() });
  return { ok: true };
}
// A producer put it on screen: its writer took part in the show (lib/election-badge.ts).
export async function updateShown(db: Firestore, uid: string, id: unknown, updateId: unknown, now = new Date()): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  needProducer(l.r, uid);
  const ref = okId(updateId) ? l.ref.collection("updates").doc(String(updateId)) : null, u = ref ? (await ref.get()).data() as SituationUpdate | undefined : undefined;
  if (!ref || !u) throw new CommunityError(404, "That update wasn't found.");
  await ref.update({ shown: now.toISOString(), done: now.toISOString() });
  await tookPart(db, u.uid, now);
  return { ok: true };
}

// ── Safety (lib/studio-safety.ts) ──
const plain = (s: Safety): Safety => ({ around: s.around, camera: s.camera, sound: s.sound });
async function whoIs(db: Firestore, l: Live, uid: string, state?: unknown) {
  const [m, d, cur] = await Promise.all([memberDoc(db, l.r.hostUid, uid), lineRef(l).doc(uid).get(), safetyOf(db, l.ref.id, uid)]);
  const e = d.data() as LineEntry | undefined, seated = l.r.speakers.includes(uid);
  if (!accessOf(m) && !e && !seated && !cur) throw new CommunityError(403, "Join the waiting line first.");
  const name = e?.name ?? l.r.joined?.[uid]?.name ?? cur?.name ?? m?.name ?? (await person(db, uid)).name;
  return { e, seated, cur, who: { name, place: e?.place || l.r.callers?.[uid]?.place || cur?.place || m?.place || "", state: cleanPlace(state) || cur?.state || m?.state || "" } };
}
// Off the stage and back to the front of the line, for the producers to bring up again the safe way.
async function toLine(db: Firestore, l: Live, uid: string, s: Safety, region: string, now: Date) {
  const c = l.r.callers?.[uid], j = l.r.joined?.[uid];
  await setSpeaker(db, uid, l.ref.id, uid, false, now);
  await lineRef(l).doc(uid).set({ name: j?.name ?? "A caller", avatar: j?.avatar ?? "", want: c?.want ?? "both", place: c?.place ?? "", at: now.toISOString(), state: "waiting", safety: plain(s), ...(region ? { region } : {}) } satisfies LineEntry);
}
export async function answerSafety(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date()): Promise<{ moved: boolean }> {
  const l = await liveRoom(db, id), a = cleanSafety(b);
  if (!a) throw new CommunityError(400, "Answer all three.");
  const { e, seated, who } = await whoIs(db, l, uid, b.state);
  const s = await saveSafety(db, l.ref.id, uid, who, a, now);
  let moved = false;
  if (e) await lineRef(l).doc(uid).update({ safety: plain(a), ...(who.state ? { region: who.state } : {}) });
  if (seated && uid !== l.r.hostUid) {
    const c = l.r.callers?.[uid], want = safeWant(c?.want ?? "both", a);
    // Viewers and the room's data already say who they are here, so going hidden, or silent and unseen, means coming off first.
    if (!want || a.camera === "hidden") { await toLine(db, l, uid, a, who.state, now); moved = true; }
    else if (c && want !== c.want) {
      await l.ref.update({ [`callers.${uid}.want`]: want });
      if (a.camera === "no") await cameraDown(db, l.ref.id, uid, now);
    }
  }
  if (s.seat && l.r.inputs?.[s.seat]) {
    if (a.camera === "no" && a.sound === "no") { await removeInput(db, uid, l.ref.id, s.seat, now); moved = true; }
    else if (a.camera === "no") await cameraDown(db, l.ref.id, s.seat, now);
  }
  await countLine(l, now); await pingProducers(db, l.ref.id, now);
  return { moved };
}
// "I'm in danger": off air first, then the producers are told. A call that was ringing for them stops.
export async function inDanger(db: Firestore, uid: string, id: unknown, now = new Date(), deps = defaultDeps(db)): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  const { e, seated, cur, who } = await whoIs(db, l, uid);
  const seat = cur?.seat && l.r.inputs?.[cur.seat] ? cur.seat : "", air = onAirOf(l.r, now.getTime());
  // Whatever fails on the way down, the producers must still hear of it.
  if (seated && uid !== l.r.hostUid) await setSpeaker(db, uid, l.ref.id, uid, false, now).catch((x) => console.error("[safety] off air", x));
  if (seat) await removeInput(db, uid, l.ref.id, seat, now).catch((x) => console.error("[safety] off air", x));
  if (e?.callId) await settleCall(db, e.callId, "missed", now).catch(() => null);
  await markDanger(db, l.ref.id, uid, who, air.includes(uid) || (!!seat && air.includes(seat)), now);
  await lineRef(l).doc(uid).delete().catch(() => {});
  await countLine(l, now).catch(() => 0); await pingProducers(db, l.ref.id, now);
  // The words on a producer's lock screen say neither who nor where.
  await Promise.all(producersOf(l.r).map((p) => deps.push(p, { title: "A reporter says they're in danger", body: "Open the studio now.", url: `/live/${l.ref.id}`, urgency: "high" }).catch(() => 0)));
  // Their state's lead is nearest, so they're told too.
  const leads = who.state ? await leadsOf(db, l.r.hostUid, who.state).catch(() => []) : [];
  await Promise.all(leads.filter((p) => p !== uid).map((p) => deps.push(p, { title: "A reporter in your state says they're in danger", body: "Open your desk now.", url: `/studio/state/${l.ref.id}`, urgency: "high" }).catch(() => 0)));
  return { ok: true };
}
// A producer: a silent message, "how is it where you are?", or having seen a danger call.
export async function quietly(db: Firestore, uid: string, id: unknown, who: unknown, o: { text?: unknown; ask?: boolean; seen?: boolean }, now = new Date(), leads = ""): Promise<{ ok: true }> {
  const l = await liveRoom(db, id);
  if (!leads) needProducer(l.r, uid);
  const target = String(who ?? "");
  if (!okId(target)) throw new CommunityError(400, "Choose someone.");
  const w = await whoIs(db, l, target).catch(() => { throw new CommunityError(409, "They've left the show."); });
  if (leads && w.who.state !== leads) throw new CommunityError(403, "They're not in your state.");
  await quietNote(db, l.ref.id, target, w.who, { text: o.text, ask: o.ask, ...(o.seen ? { seen: uid } : {}) }, now);
  await pingProducers(db, l.ref.id, now);
  return { ok: true };
}
// Taking a hidden seat, once a producer is ready for them.
export async function goHidden(db: Firestore, uid: string, id: unknown, want: unknown, now = new Date()): Promise<{ seat: string; label: string; want: LineEntry["want"] }> {
  const l = await liveRoom(db, id), ref = lineRef(l).doc(uid);
  if (l.r.speakers.includes(uid)) throw new CommunityError(409, "You're already up. Change your answer to come back hidden.");
  if (!(await mayEnterRoom(db, l.r, uid))) throw new CommunityError(403, "You can't call in to this show.");
  const e = (await ref.get()).data() as LineEntry | undefined, cur = await safetyOf(db, l.ref.id, uid);
  if (!calledUp(e, now.getTime()) && !(cur?.seat && l.r.inputs?.[cur.seat])) throw new CommunityError(409, "Wait for a producer to bring you up.");
  const out = await startHidden(db, uid, l.ref.id, want ?? e?.want, now);
  if (e?.callId) await settleCall(db, e.callId, "ended", now).catch(() => null);
  await ref.delete();
  await countLine(l, now); await pingProducers(db, l.ref.id, now);
  return out;
}
// Asking the linked groups for updates: a message in each group the asker is in, with the way to answer.
export async function askGroups(db: Firestore, uid: string, id: unknown, text: unknown, cid: unknown, now = new Date(), deps = defaultDeps(db)): Promise<{ sent: number }> {
  const l = await liveRoom(db, id);
  needStage(l.r, uid);
  const ask = cleanUpdateText(text);
  if (!ask) throw new CommunityError(400, "Write what you want to know.");
  const groups = (await linkedGroups(db, l.r.hostUid)).filter((g) => !cid || g.cid === cid);
  let sent = 0;
  for (const g of groups) {
    try { await deps.say(db, uid, g.cid, { text: `${ask}\nSend an update or join the line: ${showSite()}/live/${l.ref.id}?line=1` }, now); sent++; } catch { /* not a member of that group: skipped */ }
  }
  if (!sent) throw new CommunityError(409, groups.length ? "You're not in the groups linked to this show, so the message can't go out from you." : "Link a NotesChat group first.");
  return { sent };
}

// The people who lead a state for this host.
export async function leadsOf(db: Firestore, hostUid: string, state: string): Promise<string[]> {
  const snap = await crew(db).where("hostUid", "==", hostUid).where("leads", "==", state).limit(20).get();
  return snap.docs.map((d) => d.data() as CrewMember).filter((m) => m.status === "in" && m.access === "lead").map((m) => m.uid);
}

// The producers in the team join each new show's crew by themselves (lib/live-shows-server.ts airShow).
export async function crewProducers(db: Firestore, hostUid: string): Promise<string[]> {
  const snap = await crew(db).where("hostUid", "==", hostUid).where("access", "==", "producer").limit(20).get();
  return snap.docs.map((d) => d.data() as CrewMember).filter((m) => m.status === "in").map((m) => m.uid);
}
