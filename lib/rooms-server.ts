import { centreWant, type CentreMark } from "./viewing-centres";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { acceptedSource, onClockit } from "./live-destinations";
import { activityMarks } from "./live-highlights";
import { randomBytes } from "crypto";
import { can } from "./community";
import { CommunityError, activeRole, memberOf, readCommunity, type Member } from "./community-server";
import {
  PRO_SEATS_MAX, camCodeOk, cleanProgram, seatsMax, ROOM_CHAT_MAX, ROOM_GONE_MS, ROOM_PEOPLE_PAGE, awaySince, hostAwayLeft, hostHere, ROOM_SPEAKERS_MAX, canPull, canPush, chatSlowFor, chatWait, chooseRoomMode, cleanRoomOverrides, cleanRoomTitle, countDue, headcount, listenerCount,
  isFresh, listenerCap, listenerPresent, edgeFresh, presentIn, roomFigures, roomFullText, roomIsFull, roomRole, roomSettings,
  ROOM_MODS_MAX, COMMUNITY_MOD_PERMS, cleanPerms, inviteFor, isMemberLive, isMicMuted, isRoomMod, isStageMode, mayActOn, permsOf, requestsOpen, roomCan, runsStage, stageModeOf,
  type ModLogEntry, type ModPerm, type RoomPin, type RoomChat, type RoomDoc, type RoomFigures, type RoomInvite, type RoomMode, type RoomModInfo, type RoomPersonDoc, type RoomRelayRecord, type RoomSettings, type StageMode,
} from "./rooms";
import { canPullTalk, cleanCue, inTeam, talkTargets } from "./talkback";
import { producesShow } from "./rooms";
import { mayReach } from "./young";
import { openToGuests } from "./live-guests";
import { RelayError, cleanSdp, relayClient, relayConfigured, type RelayClient } from "./rooms-relay-server";
import { failRecorderNoShow, keepElectionLive, recordingPlan, startRoomRecording, stopRoomRecording, type RecordingDeps } from "./live-recording-server";
import { hasConsented } from "./live-recording";
import { countPlay, songIdOk } from "./sounds-server";
import { edgeCount, edgeState, liveConfigFor, liveRoomsOn, readEdgeState, tellLiveRoom } from "./live-rooms-edge";
import type { LiveHand } from "./live-rooms";
import { CHALLENGE_POSTER, POSTER_FOLDER, canPullVideo, canVideo, type HostLive, type PosterSource } from "./rooms-live";
import { closeLive, enforceVideoBudget, hostLive, markVideoOff, markVideoOn, noteListenerSample, stopVideo, videoBudgetLeft } from "./rooms-live-server";
import { r2PublicUrl } from "./r2";
import { liveSettingsWithPass, staffListenerCap } from "./staff-pass";
import { hasStaffPass, roomOnPass } from "./staff-pass-server";
import { modsMaxOn, settingsOnElection } from "./election-coverage";
import { isElectionHost, isElectionLive } from "./election-coverage-server";
import { cleanViewSize, simulcastFor } from "./picture-size";
import { chooseSharp, keepPicture, noteCamSize, pictureFor, setLiveSaver, setSharpSeat, viewCap } from "./picture-size-server";
import { liveEntrance } from "./fans-server";
import { holdsLiveTicket, markLiveEnded } from "./live-door-server";
import { flushJoins, handleOf, noteJoin, oncePerPerson, postRoomEvent } from "./room-events-server";
import { beatWatchMs, keepAtEnd, keepWatchTime, maybeCheckLive } from "./challenge-server";
import { keepLive } from "./valentine-server";
import type { LiveRecordChoice } from "./live-tickets";
import { dropBattleDocs, finishBattle } from "./live-wars-server";
import { dropGameDocs } from "./live-games-server";
import { countInLive, dropPopularity, hostBeatScore } from "./live-popularity-server";
import type { LiveFormat } from "./live-wars";
import { applyScore, cleanRundown } from "./studio-score";
import { cleanLatency, cleanMixPatch, latencyChanged, mixOf, type MixState } from "./studio-mix";
import { crewMemberOf } from "./studio-crew-door-server";
import { endFeeds } from "./studio-feeds-server";
import { endScreenLinks } from "./screen-link-server";
import { INPUTS_MAX, INPUT_KINDS, cleanDevice, cleanWant, inputSeat, isInputKind, lostAfter, sendsItself, type CallerWant, type RoomCaller } from "./studio-crew";
import { safeWant } from "./studio-safety";
import { tookPart } from "./election-badge-server";
import { airMoved, countAir } from "./studio-standby-server";
import type { StandbyInfo } from "./studio-standby";
import { dropHidden, ownsHidden, safetyOf, safetyOn } from "./studio-safety-server";
import { countVisitPlace } from "./visit-places-server";
import type { VisitPlace } from "./visit-places";
import { STUDIO_CLOSED, STUDIO_FOLDER, STUDIO_MAX, applyStudioPatch, cleanComment, isStudioLayout, cleanLine, clipKindOf, ownStudioFile, queueWith, studioAllowed, studioOf, type StudioState, sayLine, subsFor, subsQuiet } from "./studio";

// Audio rooms (lib/rooms.ts). The server opens, joins, keeps and closes them and decides who is on stage; in a phone-to-phone room the
// phones connect through communityRooms/{id}/links, and in a relay room through Cloudflare, with every step passing through relayStep
// below. Only active members of the community come in; moderators and up host.

// ── Settings (Admin → Limits → Audio rooms): serverConfig/rooms, server-only, through a 30-second cache like the plan limits ──
const TTL_MS = 30_000;
let settingsCache: { at: number; data: RoomSettings } | null = null;
export async function getRoomSettings(db: Firestore, now = Date.now()): Promise<RoomSettings> {
  if (settingsCache && now - settingsCache.at < TTL_MS) return settingsCache.data;
  const data = roomSettings(cleanRoomOverrides((await db.doc("serverConfig/rooms").get()).data()?.overrides));
  settingsCache = { at: now, data };
  return data;
}
export async function saveRoomSettings(db: Firestore, input: unknown, adminUid: string, now = new Date()): Promise<RoomSettings> {
  const overrides = cleanRoomOverrides(input);
  await db.doc("serverConfig/rooms").set({ overrides, updatedAt: now.toISOString(), updatedBy: adminUid });
  settingsCache = { at: now.getTime(), data: roomSettings(overrides) };
  // Rooms on the live-rooms worker hold slow mode at the edge: they get the new settings now.
  if (liveRoomsOn()) {
    const live = await db.collection("communityRooms").where("status", "==", "live").where("edge", "==", true).limit(100).get().catch(() => null);
    await Promise.all((live?.docs ?? []).map((d) => tellLiveRoom(d.id, { op: "config", config: liveConfigFor(d.id, String(d.get("hostUid")), settingsCache!.data, stageModeOf(d.data() as RoomDoc)) })));
  }
  return settingsCache.data;
}
export const resetRoomSettingsCache = () => { settingsCache = null; };
// What a room opened now holds, for the help, the public pages and the Start a room form.
export async function liveRoomFigures(db: Firestore): Promise<RoomFigures> {
  return roomFigures(await getRoomSettings(db).catch(() => roomSettings()), relayConfigured(), liveRoomsOn());
}

// The relay's last trouble, for /status (lib/status.ts): serverConfig/roomsRelay, server-only. Never holds the token.
async function noteRelay(db: Firestore, why: string | null, now = new Date()) {
  await db.doc("serverConfig/roomsRelay").set(why ? { ok: false, why, at: now.toISOString() } : { ok: true, at: now.toISOString() }, { merge: true }).catch(() => {});
}
export type RoomDeps = { relay: () => RelayClient; recording?: RecordingDeps };
export const defaultDeps: RoomDeps = { relay: () => relayClient() };

// The staff test pass (lib/staff-pass.ts): a room opened under it has no video-minutes budget while the pass stays on. Everything else in
// the settings (Live mode's switch, the video quality, the prompts' timings) is unchanged.
// Approved for a sharper picture (lib/picture-size.ts): the approval's own hours count instead of the minutes.
async function liveSettingsFor(db: Firestore, roomId: string, r: Pick<RoomDoc, "staffPass" | "hostUid" | "sharp">, now: Date, s?: RoomSettings): Promise<{ s: RoomSettings; pass: boolean; election: boolean }> {
  const base = s ?? (await getRoomSettings(db));
  const [pass, election] = await Promise.all([roomOnPass(db, r, now), isElectionLive(db, r, roomId, now)]);
  return { s: settingsOnElection(liveSettingsWithPass(base, pass || !!r.sharp), election), pass, election };
}
// The settings one live runs on: Admin's, or the lifted ones while it's on the election list (lib/election-coverage.ts).
export async function roomSettingsFor(db: Firestore, roomId: string, r: Pick<RoomDoc, "hostUid">, now = new Date(), base?: RoomSettings): Promise<RoomSettings> {
  return settingsOnElection(base ?? (await getRoomSettings(db)), await isElectionLive(db, r, roomId, now));
}
// The host's minutes and prompt, marked when the room is on the pass (their screen says so instead of counting down).
async function hostLiveFor(db: Firestore, roomId: string, r: Pick<RoomDoc, "staffPass" | "hostUid" | "sharp">, relay: () => RelayClient, now: Date, s?: RoomSettings): Promise<HostLive> {
  const live = await liveSettingsFor(db, roomId, r, now, s);
  const h = await hostLive(db, roomId, live.s, relay, now);
  return live.election ? { ...h, election: true } : live.pass ? { ...h, staffPass: true } : r.sharp ? { ...h, sharp: true } : h;
}


async function person(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || u.suspended === true) throw new CommunityError(403, "Your account can't join rooms right now.");
  return { name: String(u.displayName ?? "A member"), avatar: String(u.avatar ?? "") };
}
async function roleIn(db: Firestore, cid: string, uid: string) {
  return activeRole(await memberOf(db, cid, uid));
}
// Who may come into a room: a community live, the community's active members; a member's own paid live (lib/live-tickets.ts), the host,
// the moderators the host named and ticket holders (the door: holdsLiveTicket), nobody else.
async function mayEnter(db: Firestore, r: RoomDoc, uid: string): Promise<boolean> {
  // A show's own reporters come in whoever it's for (lib/studio-crew.ts): the host approved each of them.
  if (r.profile) return uid === r.hostUid || !!r.mods?.[uid] || (await mayWatchProfileLive(db, r.profile, uid)) || (!!r.pro && !!(await crewMemberOf(db, r.hostUid, uid)));
  if (r.paid) return uid === r.hostUid || !!r.mods?.[uid] || (await holdsLiveTicket(db, r.paid.eventId, uid));
  return !!r.cid && !!(await roleIn(db, r.cid, uid));
}
export const NOT_IN_TEXT = (r: Pick<RoomDoc, "paid" | "profile">) => (r.profile?.meetingId ? "This meeting room is for people with a seat. Book one on the meeting's page." : r.profile?.audience === "screen" ? "This live is only for a screen at an event." : r.profile
  ? (r.profile.audience === "subscribers" ? `This live is for @${r.profile.hostUsername}'s subscribers.` : `This live is for @${r.profile.hostUsername}'s followers. Follow them to join.`)
  : r.paid ? "This live is for ticket holders. Get a ticket in the lobby." : "Rooms are for the community's members.");
// A free live from a profile (lib/profile-lives-server.ts): everyone signed in, the host's followers, or their subscribers (an active
// subscription, as for replays).
export async function mayWatchProfileLive(db: Firestore, p: NonNullable<RoomDoc["profile"]>, uid: string): Promise<boolean> {
  if (p.meetingId) return (await db.doc(`meetingSeats/${p.meetingId}_${uid}`).get()).data()?.status === "booked";
  if (p.audience === "everyone") return true;
  if (p.audience === "screen") return false; // the team comes in by its own way (mayEnter)
  if (p.audience === "followers") return (await db.doc(`follows/${uid}_${p.hostUsername}`).get()).exists;
  const sub = (await db.doc(`subscriptions/${uid}_${p.hostUsername}`).get()).data();
  return !!sub && (sub.status === "demo" || (!!sub.currentPeriodEnd && Date.parse(sub.currentPeriodEnd) > Date.now()));
}
export { mayEnter as mayEnterRoom };
async function roomOf(db: Firestore, id: unknown) {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That room wasn't found.");
  return { ref, r };
}

// ── Relay rooms: listeners live in people/{uid}, and the room doc carries their count (lib/rooms.ts, "Who is here, at scale") ──
const peopleOf = (ref: FirebaseFirestore.DocumentReference) => ref.collection("people");
async function activeListeners(ref: FirebaseFirestore.DocumentReference, now: Date): Promise<number> {
  return (await peopleOf(ref).where("seen", ">=", new Date(now.getTime() - ROOM_GONE_MS).toISOString()).count().get()).data().count;
}
// A listener here now in a relay room (their people doc, heard from recently; on the live-rooms worker, connected to it: lib/rooms.ts
// listenerPresent).
async function listenerHere(ref: FirebaseFirestore.DocumentReference, r: RoomDoc, uid: string, now: Date): Promise<RoomPersonDoc | null> {
  const p = (await peopleOf(ref).doc(uid).get()).data() as RoomPersonDoc | undefined;
  return p && listenerPresent(p, r, now.getTime()) ? p : null;
}
// Whether someone is in the room: the stage (and everyone phone to phone) in `joined`; relay listeners in people/.
async function isHere(ref: FirebaseFirestore.DocumentReference, r: RoomDoc, uid: string, now: Date): Promise<boolean> {
  return presentIn(r, now.getTime()).includes(uid) || (r.mode === "relay" && !!(await listenerHere(ref, r, uid, now)));
}
// Re-counts the listeners onto the room doc when the last count is older than ROOM_COUNT_EVERY_MS. The first server to see it due claims
// the window in a transaction (countedAt), so a busy room gets one recount per window however many beats arrive. force: count now.
export async function recount(db: Firestore, roomId: string, now = new Date(), force = false): Promise<number | null> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const claimed = await db.runTransaction(async (t) => {
    const r = (await t.get(ref)).data() as RoomDoc | undefined;
    // On the live-rooms worker the count comes from the room's connected sockets (lib/live-rooms-server.ts ingestLive), unless the
    // worker has stopped reporting.
    if (!r || r.status !== "live" || r.mode !== "relay" || (!force && (!countDue(r, now.getTime()) || edgeFresh(r, now.getTime())))) return false;
    t.update(ref, { countedAt: now.toISOString() });
    return true;
  });
  if (!claimed) return null;
  const listening = await activeListeners(ref, now);
  const settings = await getRoomSettings(db);
  const r = (await ref.get()).data() as RoomDoc;
  await ref.update({ listening, chatSlow: chatSlowFor(listening, settings), peak: Math.max(r.peak ?? 1, headcount({ ...r, listening }, now.getTime())) });
  // Live mode: a sample for the host's drop prompt (lib/rooms-live.ts), at most one per count window like the count itself.
  await noteListenerSample(db, roomId, listening, settings, now).catch(() => {});
  return listening;
}

// The live rooms of a community, for its members (the Rooms card on its Home).
export async function liveRooms(db: Firestore, uid: string, cid: string, now = new Date()): Promise<(Pick<RoomDoc, "title" | "hostName" | "hostUid" | "speakers" | "mode"> & { id: string; listening: number; recorded: boolean; faces: { name: string; avatar: string }[] })[]> {
  if (!(await roleIn(db, cid, uid))) return [];
  const snap = await db.collection("communityRooms").where("cid", "==", cid).where("status", "==", "live").limit(10).get();
  const s = await getRoomSettings(db);
  const all = await Promise.all(snap.docs.map(async (d) => { const r = { ...(d.data() as RoomDoc), id: d.id }; return { r, here: hostHere(r, await roomSettingsFor(db, d.id, r, now, s), now.getTime()) }; }));
  return all.filter((x) => x.here).map(({ r }) => ({
    id: r.id, title: r.title, hostName: r.hostName, hostUid: r.hostUid, speakers: r.speakers, mode: r.mode ?? "p2p",
    listening: headcount(r, now.getTime()), recorded: r.recording?.on === true, faces: presentIn(r, now.getTime()).slice(0, 6).map((u) => ({ name: r.joined[u].name, avatar: r.joined[u].avatar })),
  }));
}

// A new room uses the relay when its keys are set and the switch is on (lib/rooms.ts chooseRoomMode). Cloudflare is asked for a session
// first; if it doesn't answer, the room opens phone to phone with a note to the host, and /status shows why.
// record: the host's recording switch (lib/live-recording.ts); the room records only on the relay, with the recorder set up.
// stageMode and mods (lib/rooms.ts "Stage seats"): how people come up, and the moderators for this live (checked like setRoomMods).
export async function startRoom(db: Firestore, uid: string, cid: unknown, title: unknown, now = new Date(), deps: RoomDeps = defaultDeps, poster?: { source?: unknown; url?: unknown }, opts: { record?: unknown; stageMode?: unknown; mods?: unknown } = {}): Promise<{ id: string; mode: RoomMode; note?: string; recording?: boolean }> {
  const c = await readCommunity(db, String(cid ?? "")).catch(() => null);
  if (!c) throw new CommunityError(404, "That community wasn't found.");
  if (!can(await roleIn(db, c.id, uid), "rooms")) throw new CommunityError(403, "Admins and moderators start audio rooms.");
  const t = cleanRoomTitle(title);
  if (t.length < 3) throw new CommunityError(400, "Give the room a name, like Sunday Q&A.");
  // Chosen with the room (optional): checked like a later change (setPoster). A bad one is refused before the room opens.
  const posterUrl = poster?.source ? await posterFor(db, uid, poster.source, poster.url) : "";
  return openRoom(db, uid, { cid: c.id, communityName: c.name }, t, posterUrl, now, deps, opts);
}

// A member's own paid live (lib/live-tickets-server.ts startPaidLive): the same room, hosted by the member with no community. The
// recording follows the host's choice when they scheduled it (off, safety only, or replay); moderators are anyone the host names.
export async function startMemberLive(db: Firestore, uid: string, live: { eventId: string; title: string; poster: string; record: LiveRecordChoice }, now = new Date(), deps: RoomDeps = defaultDeps, opts: { stageMode?: unknown; mods?: unknown } = {}): Promise<{ id: string; mode: RoomMode; note?: string; recording?: boolean }> {
  return openRoom(db, uid, { cid: "", communityName: "", paid: { eventId: live.eventId, record: live.record } }, cleanRoomTitle(live.title), live.poster, now, deps, { ...opts, record: live.record !== "off" });
}

// A free live from the member's own profile (lib/profile-lives-server.ts startProfileLive checks who may start one).
export async function startProfileRoom(db: Firestore, uid: string, live: { title: string; poster: string; profile: NonNullable<RoomDoc["profile"]>; record: boolean; format?: LiveFormat }, now = new Date(), deps: RoomDeps = defaultDeps, opts: { stageMode?: unknown; mods?: unknown } = {}): Promise<{ id: string; mode: RoomMode; note?: string; recording?: boolean }> {
  return openRoom(db, uid, { cid: "", communityName: "", profile: live.profile, ...(live.format ? { format: live.format } : {}) }, cleanRoomTitle(live.title), live.poster, now, deps, { ...opts, record: live.record });
}

async function openRoom(db: Firestore, uid: string, base: Pick<RoomDoc, "cid" | "communityName" | "paid" | "profile" | "format">, t: string, posterUrl: string, now: Date, deps: RoomDeps, opts: { record?: unknown; stageMode?: unknown; mods?: unknown }): Promise<{ id: string; mode: RoomMode; note?: string; recording?: boolean }> {
  // One live room per host: an old one they left open is closed first.
  const mine = await db.collection("communityRooms").where("hostUid", "==", uid).where("status", "==", "live").limit(5).get();
  for (const d of mine.docs) await endRoom(db, d.id, now, deps);
  const me = await person(db, uid);
  const stageMode: StageMode = isStageMode(opts.stageMode) ? opts.stageMode : "approve";
  const mods = await resolveMods(db, base.cid, uid, opts.mods);
  const host = await hostExtras(db, uid);
  const id = `${now.getTime()}_${randomBytes(5).toString("hex")}`;
  const at = now.toISOString();
  const settings = await getRoomSettings(db);
  // A #NotesApp team member on the staff test pass (lib/staff-pass.ts): the room skips the listener cap and the video budget while it's on.
  const staffPass = await hasStaffPass(db, uid, now);
  const election = await isElectionHost(db, uid, now); // on the election list (lib/election-coverage.ts)
  let mode = chooseRoomMode(settings, relayConfigured()), note: string | undefined;
  if (mode === "relay") {
    try { await deps.relay().newSession(); await noteRelay(db, null, now); }
    catch (e) {
      const why = e instanceof RelayError ? e.why : "could not reach Cloudflare";
      console.warn("[rooms] relay unavailable at room start:", why);
      await noteRelay(db, why, now);
      mode = "p2p";
      note = `The relay isn't answering right now, so this room runs phone to phone: up to ${(staffPass ? staffListenerCap("p2p") : listenerCap("p2p", settings)).toLocaleString("en-GB")} listeners.`;
    }
  }
  const sharp = mode === "relay" ? await pictureFor(db, uid, undefined, now) : null; // approved for 720p (lib/picture-size.ts)
  const rec = await recordingPlan(db, uid, opts.record, mode === "relay", staffPass || election);
  if (rec.note) note = note ? `${note} ${rec.note}` : rec.note;
  const r: RoomDoc = {
    ...(rec.state ? { recording: rec.state, consent: { [uid]: at } } : {}),
    cid: base.cid, communityName: base.communityName, ...(base.paid ? { paid: base.paid } : {}), ...(base.profile ? { profile: base.profile } : {}), ...(base.format ? { format: base.format } : {}), title: t, hostUid: uid, hostName: me.name, speakers: [], hands: {}, joined: { [uid]: { ...me, at, seen: at } }, status: "live", mode, createdAt: at, peak: 1,
    stageMode, mods, invites: {}, micMuted: {},
    ...(mode === "relay" ? { published: {}, listening: 0, countedAt: at, chatSlow: 0, handInfo: {}, videoOn: {}, stageVideo: false, ...(liveRoomsOn() ? { edge: true } : {}) } : {}), ...(note ? { note } : {}),
    ...(posterUrl ? { poster: posterUrl } : {}), ...host, ...(staffPass ? { staffPass: true } : {}), ...(sharp ? { sharp } : {}),
  };
  await db.doc(`communityRooms/${id}`).set(r);
  // The live-rooms worker: the room's settings and where to send its chat's record (the room still works through Firestore if this fails).
  if (r.edge) await tellLiveRoom(id, { op: "config", config: { ...liveConfigFor(id, uid, settings, stageMode), mods: modPermsMap(mods) } });
  if (rec.state) await startRoomRecording(db, id, now, deps.recording).catch((e) => console.error("[rooms] recording didn't start", e));
  return { id, mode, ...(note ? { note } : {}), ...(rec.state ? { recording: true } : {}) };
}

// Joining: the listener cap is the room's mode's setting, read now (lib/rooms.ts listenerCap); someone already in (a reload) always gets back in.
// The staff test pass (lib/staff-pass.ts): a team member on it, or anyone joining a room opened under it, meets only the hard ceiling.
export async function joinRoom(db: Firestore, uid: string, id: unknown, now = new Date(), place?: VisitPlace | null): Promise<{ ok: true; mode: RoomMode; cap: number; awayMs?: number }> {
  const { ref, r } = await roomOf(db, id);
  if (!(await mayEnter(db, r, uid))) throw new CommunityError(403, NOT_IN_TEXT(r));
  // Removed from this live by the host or a moderator (banFromLive, or on the live-rooms worker): kept out until it ends.
  if (uid !== r.hostUid && (await readEdgeState(db, ref.id)).banned?.[uid]) throw new CommunityError(403, "You've been removed from this room.");
  const me = await person(db, uid);
  const settings = await roomSettingsFor(db, ref.id, r, now);
  const passCap = (await roomOnPass(db, r, now)) || (await hasStaffPass(db, uid, now));
  const capFor = (m: RoomMode) => (passCap ? staffListenerCap(m) : listenerCap(m, settings));
  // The host stepped away too long ago (lib/rooms.ts hostHere): the live ends now, for whoever arrives first.
  if (r.status === "live" && !hostHere(r, settings, now.getTime()) && awaySince(r, now.getTime())) { await endRoom(db, ref.id, now); throw new CommunityError(410, "The room has ended."); }
  // The host coming back: how long they were away (their welcome-back sheet), and away is cleared.
  const since = uid === r.hostUid ? awaySince(r, now.getTime()) : undefined;
  const back = since ? { awayMs: Math.max(0, now.getTime() - Date.parse(since)) } : {};
  if (r.mode === "relay") {
    // On the relay a listener's presence is their own people doc, so joining never writes the room doc (except to refresh the count).
    if (r.status !== "live" || !hostHere(r, settings, now.getTime())) throw new CommunityError(410, "The room has ended.");
    const cap = capFor("relay");
    const at = now.toISOString();
    if (r.joined[uid]) { await ref.update({ [`joined.${uid}.seen`]: at, ...(uid === r.hostUid ? { away: FieldValue.delete() } : {}) }); return { ok: true, mode: "relay", cap, ...back }; } // the stage, reloading (or the host back)
    const pref = peopleOf(ref).doc(uid);
    const before = (await pref.get()).data() as RoomPersonDoc | undefined;
    // The cap counts the people docs now (a count costs one read per thousand). Two joining in the same instant may both get the last
    // seat: a room can go one or two over its cap, never more.
    // On the live-rooms worker its count of connected listeners is the count (listeners there don't heartbeat, so people/ holds only
    // those who joined in the last minute, still connecting: whichever is higher).
    const edgeN = r.edge ? edgeCount(await readEdgeState(db, ref.id), now.getTime()) : null;
    if (!listenerPresent(before, r, now.getTime()) && Math.max(await activeListeners(ref, now), edgeN ?? 0) >= cap) throw new CommunityError(409, roomFullText(cap));
    const arriving = !listenerPresent(before, r, now.getTime());
    await pref.set({ ...me, at: before?.at ?? at, seen: at, ...(before?.chatAt ? { chatAt: before.chatAt } : {}), ...(before?.edgeIn ? { edgeIn: true } : {}), ...(before?.watchMs ? { watchMs: before.watchMs } : {}) } satisfies RoomPersonDoc);
    await recount(db, ref.id, now).catch(() => null);
    if (arriving) await announceEntrance(db, ref, r.hostUid, uid, "in", now);
    if (arriving && uid !== r.hostUid) await noteJoin(db, ref.id, uid, now).catch(() => {}); // "@ada joined" in the chat
    if (arriving && uid !== r.hostUid) await countVisitPlace(db, place ?? null, { ownerUid: r.hostUid, group: "watch" }, now); // where viewers are
    return { ok: true, mode: "relay", cap };
  }
  const res = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc;
    if (cur.status !== "live" || !hostHere(cur, settings, now.getTime())) throw new CommunityError(410, "The room has ended.");
    const mode: RoomMode = "p2p";
    const cap = capFor(mode);
    if (!cur.joined[uid] && roomIsFull(cur, cap, now.getTime())) throw new CommunityError(409, roomFullText(cap));
    const at = now.toISOString();
    t.update(ref, { [`joined.${uid}`]: { ...me, at, seen: at }, peak: Math.max(cur.peak ?? 1, presentIn(cur, now.getTime()).length + 1), ...(uid === cur.hostUid ? { away: FieldValue.delete() } : {}) });
    return { ok: true as const, mode, cap, arriving: !cur.joined[uid] };
  });
  if (res.arriving) await announceEntrance(db, ref, r.hostUid, uid, "in", now);
  if (res.arriving && uid !== r.hostUid) await noteJoin(db, ref.id, uid, now).catch(() => {});
  if (res.arriving && uid !== r.hostUid) await countVisitPlace(db, place ?? null, { ownerUid: r.hostUid, group: "watch" }, now);
  return { ok: true, mode: res.mode, cap: res.cap, ...back };
}

// A top-three fan of the host arriving or leaving (lib/fans.ts live entrances): the room doc's `entrance` field, which everyone in the room
// already reads, plays the vehicle and the banner on every screen. Only the latest is kept. Never blocks joining or leaving.
async function announceEntrance(db: Firestore, ref: FirebaseFirestore.DocumentReference, hostUid: string, uid: string, way: "in" | "out", now: Date) {
  const e = await liveEntrance(db, hostUid, uid, way, now).catch(() => null);
  if (e) await ref.update({ entrance: e }).catch(() => {});
}

export async function beatRoom(db: Firestore, uid: string, id: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ live: boolean; host?: HostLive; hands?: Record<string, LiveHand> }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") return { live: false };
  const pref = peopleOf(ref).doc(uid);
  const listener = r.mode === "relay" && !r.joined?.[uid] ? ((await pref.get()).data() as RoomPersonDoc | undefined) : undefined;
  if (!r.joined?.[uid] && !listener) return { live: false };
  // The host gone quiet for a minute (their app closed) and not stepped away, or away longer than the setting (lib/rooms.ts hostHere): the room ends.
  if (uid !== r.hostUid && !hostHere(r, await roomSettingsFor(db, ref.id, r, now), now.getTime())) { await endRoom(db, ref.id, now); return { live: false }; }
  // The host's app closed without Leave: marked as stepped away from their last heartbeat, so viewers see "stepped away · back soon".
  if (uid !== r.hostUid && !r.away) { const since = awaySince(r, now.getTime()); if (since) await ref.update({ away: since }).catch(() => {}); }
  // A relay listener beats into their own people doc; the stage (and everyone phone to phone) into the room doc. On the live-rooms
  // worker a connected listener's presence is the worker's (edgeIn): no write at all (their app doesn't beat while connected anyway).
  // The host and the live's moderators also get the raised hands the worker reported (requests for a seat: lib/rooms.ts "Stage seats").
  const modHands = async (): Promise<{ hands?: Record<string, LiveHand> }> => {
    if (r.mode !== "relay" || !r.edge || !isRoomMod(r, uid)) return {};
    const hands = (await readEdgeState(db, ref.id)).hands;
    return hands && Object.keys(hands).length ? { hands } : {};
  };
  if (listener && listenerPresent({ ...listener, seen: "" }, r, now.getTime())) return { live: true, ...(await modHands()) };
  if (listener) { const ms = beatWatchMs(listener.seen, now); await pref.update({ seen: now.toISOString(), ...(ms ? { watchMs: FieldValue.increment(ms) } : {}) }); } // watchMs: the challenge's watch time
  else await ref.update({ [`joined.${uid}.seen`]: now.toISOString(), ...(uid === r.hostUid && r.away ? { away: FieldValue.delete() } : {}) });
  if (r.mode === "relay" && countDue(r, now.getTime())) await recount(db, ref.id, now).catch(() => null);
  if (uid === r.hostUid) await flushJoins(db, ref.id, now).catch(() => {}); // joins grouped during a rush (lib/room-events-server.ts)
  // The recorder given two minutes to send its first picture or sound; if it hasn't, the host is told now (lib/live-recording-server.ts).
  if (uid === r.hostUid && r.recording?.on && r.recording.status === "starting") await failRecorderNoShow(db, ref.id, r.recording.rid, now, deps.recording).catch((e) => console.error("[rooms] recorder check", e));
  if (uid === r.hostUid) await hostBeatScore(db, ref.id, r, now).catch((e) => console.error("[rooms] popularity", e)); // the live's points (lib/live-popularity.ts)
  // A live on the election list keeps being recorded, and going out, for as long as it runs (lib/live-recording-server.ts).
  if (r.recording && (uid === r.hostUid || isRoomMod(r, uid))) await keepElectionLive(db, ref.id, r, deps.recording, now).catch((e) => console.error("[rooms] election recording", e));
  // A sharper picture's approval may have started, ended or run out (lib/picture-size-server.ts).
  if (r.mode === "relay" && (uid === r.hostUid || r.videoOn?.[uid])) await keepPicture(db, ref.id, r, now).catch((e) => console.error("[rooms] picture size", e));
  // Live mode: the host's beat brings their minutes and prompts (and enforces the budget); a speaker sending video enforces it too.
  // Listeners' beats never touch it, so a big room costs nothing more.
  // On the live-rooms worker the host also gets the raised hands it reported (so they still show if the host's socket is down).
  if (r.mode === "relay" && uid === r.hostUid) {
    await maybeCheckLive(db, ref.id, r, now).catch((e) => console.error("[rooms] challenge count", e)); // #1MillionNairaNotesAppChallenge
    const hands = r.edge ? (await readEdgeState(db, ref.id)).hands : undefined;
    return { live: true, host: await hostLiveFor(db, ref.id, r, deps.relay, now), ...(hands && Object.keys(hands).length ? { hands } : {}) };
  }
  if (r.mode === "relay" && r.videoOn?.[uid]) await enforceVideoBudget(db, ref.id, (await liveSettingsFor(db, ref.id, r, now)).s, deps.relay, now).catch(() => null);
  return { live: true, ...(await modHands()) };
}

// Leaving: off the stage and out. The host leaving steps away (owner, 25 Dec 2026): the live keeps going with their picture and their mic
// off, and they come back with joinRoom; with the hostAwayOn switch off (Admin → Limits), or end: true, it ends the room as before.
export async function leaveRoom(db: Firestore, uid: string, id: unknown, now = new Date(), deps: RoomDeps = defaultDeps, opts: { end?: boolean } = {}): Promise<{ ended: boolean; away?: boolean; awayMinutes?: number }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") return { ended: true };
  if (uid === r.hostUid) {
    const s = await roomSettingsFor(db, ref.id, r, now);
    if (opts.end === true || !s.hostAwayOn) { await endRoom(db, ref.id, now, deps); return { ended: true }; }
    return { ...(await stepAway(db, ref, r, now, deps)), awayMinutes: s.hostAwayMinutes };
  }
  const onStage = !!r.joined?.[uid] || !!r.hands?.[uid];
  if (r.line) await ref.collection("line").doc(uid).delete().catch(() => {}); // out of the waiting line too (lib/studio-crew.ts)
  if (r.mode !== "relay" || onStage) {
    await ref.update({ ...(r.callers?.[uid] ? { [`callers.${uid}`]: FieldValue.delete() } : {}), [`joined.${uid}`]: FieldValue.delete(), [`hands.${uid}`]: FieldValue.delete(), speakers: FieldValue.arrayRemove(uid), ...(r.mode === "relay" ? { [`published.${uid}`]: FieldValue.delete(), [`handInfo.${uid}`]: FieldValue.delete() } : {}), ...clearStageMarks(r, uid) });
  } else if (r.invites?.[uid]) {
    await ref.update(clearStageMarks(r, uid));
  }
  if (r.mode === "relay") {
    await stopPush(db, ref.id, uid, deps).catch(() => {});
    await stopVideo(db, ref.id, uid, deps.relay, now).catch(() => {});
    await ref.collection("relay").doc(uid).delete().catch(() => {});
    // A challenge live: the time they watched is kept (lib/challenge-server.ts), since their people doc goes.
    if (r.challenge === true || r.valentine) await keepWatchTime(db, ref.id, uid, Number(((await peopleOf(ref).doc(uid).get()).data() as RoomPersonDoc | undefined)?.watchMs) || 0).catch(() => {});
    await peopleOf(ref).doc(uid).delete().catch(() => {});
    await recount(db, ref.id, now).catch(() => null);
  }
  if (r.callers?.[uid]?.standby) await countAir(db, ref.id, now).catch(() => {});
  await announceEntrance(db, ref, r.hostUid, uid, "out", now);
  return { ended: false };
}

// ── The stage (lib/rooms.ts "Stage seats"): requests, open seats, invitations, moderators, and turning a speaker's microphone off ──
const SOLO_TEXT = "The host is keeping the stage to themselves right now.";
// Off the stage or out of the room: their invitation and their microphone mark go too.
const clearStageMarks = (r: Pick<RoomDoc, "invites" | "micMuted">, uid: string): Record<string, unknown> => ({
  ...(r.invites?.[uid] ? { [`invites.${uid}`]: FieldValue.delete() } : {}), ...(r.micMuted?.[uid] ? { [`micMuted.${uid}`]: FieldValue.delete() } : {}),
});
// Permissions (lib/rooms.ts MOD_PERMS): the host holds all; a moderator named for this live holds the ones the host ticked. Refused with
// a plain message otherwise, and never against the host or a moderator who holds as much (mayActOn).
const NO_PERM: Record<ModPerm, string> = {
  approve: "Only the host or a moderator allowed to approve requests can do that.", invite: "Only the host or a moderator allowed to invite people can do that.",
  down: "Only the host or a moderator allowed to bring speakers down can do that.", mic: "Only the host or a moderator allowed to turn microphones off can do that.",
  camera: "Only the host or a moderator allowed to turn cameras off can do that.", chatRemove: "Only the host or a moderator can remove messages.",
  chatMute: "Only the host or a moderator can mute people in the chat.", ban: "Only the host or a moderator allowed to remove people can do that.",
  mode: "Only the host changes the stage mode.", slow: "Only the host sets slow mode.", pin: "Only the host or a moderator allowed to pin can do that.",
  poster: "Only the host chooses the poster.", video: "Only the host decides who can use video.", consent: "Only the host or a moderator allowed to manage the recording prompts can do that.",
  studio: "Only the host or an editor runs the studio.", onair: "Only the host or a moderator allowed to put comments on air can do that.",
  end: "Only the host or an admin can end the room.",
};
function need(r: RoomDoc, uid: string, perm: ModPerm, extra: readonly ModPerm[] = []) {
  if (!roomCan(r, uid, perm) && !extra.includes(perm)) throw new CommunityError(403, NO_PERM[perm]);
}
function onlyOver(r: RoomDoc, uid: string, target: string, extra: readonly ModPerm[] = []) {
  if (target === r.hostUid) throw new CommunityError(403, "Nobody can do that to the host.");
  if (!mayActOn(r, uid, target, [...new Set([...permsOf(r, uid), ...extra])])) throw new CommunityError(403, "They're a moderator with as much say as you: only the host can do that.");
}
// Every moderator action goes in the room's log (communityRooms/{id}/modLog, server-only; the host reads it with "modlog"). The host's
// own actions aren't logged. Never blocks the action.
async function logMod(db: Firestore, roomId: string, r: RoomDoc, uid: string, action: string, target?: string, communityMod = false): Promise<void> {
  if (uid === r.hostUid || (!isRoomMod(r, uid) && !communityMod)) return;
  const byName = r.mods?.[uid]?.name ?? r.joined?.[uid]?.name ?? String((await db.doc(`users/${uid}`).get()).data()?.displayName ?? "A moderator");
  const targetName = target ? r.joined?.[target]?.name ?? r.mods?.[target]?.name ?? r.handInfo?.[target]?.name ?? r.invites?.[target]?.name ?? "" : "";
  const e: ModLogEntry = { by: uid, byName, action, ...(target ? { target, ...(targetName ? { targetName } : {}) } : {}), at: new Date().toISOString() };
  await db.collection(`communityRooms/${roomId}/modLog`).add(e).catch(() => {});
}
export async function roomModLog(db: Firestore, uid: string, id: unknown): Promise<{ log: ModLogEntry[] }> {
  const { ref, r } = await roomOf(db, id);
  if (uid !== r.hostUid) throw new CommunityError(403, "Only the host reads the moderators' log.");
  const snap = await ref.collection("modLog").orderBy("at", "desc").limit(100).get();
  return { log: snap.docs.map((d) => d.data() as ModLogEntry) };
}
// A community moderator (not named for this live) keeps the chat powers they had (COMMUNITY_MOD_PERMS).
async function communityModPerms(db: Firestore, r: RoomDoc, uid: string): Promise<readonly ModPerm[]> {
  // A member's own live (a paid live): the community's moderators get nothing; only the moderators the host names (owner, 5 Nov 2026).
  if (isMemberLive(r)) return [];
  return !isRoomMod(r, uid) && uid !== r.hostUid && can(await roleIn(db, r.cid, uid), "remove_post") ? COMMUNITY_MOD_PERMS : [];
}

// Bans keep people off the stage: removed from this room (on the live-rooms worker: edge/state banned), or no longer an active member of
// the community (banned or removed there since they came in).
async function stageBarred(db: Firestore, r: RoomDoc, roomId: string, uid: string): Promise<string> {
  if (!(await mayEnter(db, r, uid))) return r.profile ? "They can't watch this live (it's for followers or subscribers)." : r.paid ? "They don't hold a ticket to this live." : "They're no longer a member of this community.";
  if ((await readEdgeState(db, roomId)).banned?.[uid]) return "They've been removed from this room.";
  // A live people without an account can watch never puts a teen on stage (docs/GUEST_LIVES.md).
  if (uid !== r.hostUid && openToGuests(r, await getRoomSettings(db)) && (await isTeen(db, uid))) return "They're in teen mode, and people without an account can watch this live, so they can't come on stage.";
  return "";
}
const isTeen = async (db: Firestore, uid: string) => (await db.doc(`users/${uid}`).get()).data()?.teen === true;
// A request for a seat waiting: the room doc's hands (phone to phone, the Firestore path) or the hands the worker reported.
async function hasRequest(db: Firestore, r: RoomDoc, roomId: string, uid: string): Promise<boolean> {
  return !!r.hands?.[uid] || (!!r.edge && !!(await readEdgeState(db, roomId)).hands?.[uid]);
}

// A listener asks for a seat (the raised hand and the + in Approve mode are the same request); never in Solo mode.
export async function raiseHand(db: Firestore, uid: string, id: unknown, up: unknown, now = new Date()): Promise<void> {
  const { ref, r } = await roomOf(db, id);
  const raising = up !== false;
  if (raising && r.status === "live" && !requestsOpen(r)) throw new CommunityError(409, SOLO_TEXT);
  const at = now.toISOString();
  const barred = async () => { if (raising) { const why = await stageBarred(db, r, ref.id, uid); if (why) throw new CommunityError(403, why.replace("They've", "You've").replace("They're", "You're")); } };
  if (r.mode === "relay") {
    // A relay listener isn't in `joined`, so the hand carries their name and picture for the host.
    const p = r.status === "live" ? await listenerHere(ref, r, uid, now) : null;
    if (!p) throw new CommunityError(409, "Join the room first.");
    await barred();
    await ref.update(!raising ? { [`hands.${uid}`]: FieldValue.delete(), [`handInfo.${uid}`]: FieldValue.delete() } : { [`hands.${uid}`]: at, [`handInfo.${uid}`]: { name: p.name, avatar: p.avatar } });
    // On the live-rooms worker the host and moderators see hands over the socket: it hears of this one too.
    if (r.edge) await tellLiveRoom(ref.id, { op: "hand", uid, up: raising, ...(raising ? { name: p.name, avatar: p.avatar, at } : {}) });
    return;
  }
  if (r.status !== "live" || !r.joined?.[uid]) throw new CommunityError(409, "Join the room first.");
  await barred();
  await ref.update({ [`hands.${uid}`]: raising ? at : FieldValue.delete() });
}

type StageMove = { speakers: string[]; invited?: true; requested?: true };
// Onto the stage or off it, in one transaction: the seat count, presence, the relay's listener doc and the room doc move together.
// why: "approve" (a request, by the host or a moderator), "seat" (an open seat, by the listener: Open mode only), "invite" (an accepted
// invitation), "down" (off the stage).
// "line": a producer brings someone up from the waiting line (caller: how they come in).
async function moveStage(db: Firestore, ref: FirebaseFirestore.DocumentReference, target: string, why: "approve" | "seat" | "invite" | "down" | "cam" | "line", now: Date, deps: RoomDeps, caller?: RoomCaller): Promise<StageMove> {
  const pref = peopleOf(ref).doc(target || "x");
  const on = why !== "down";
  const x = await db.runTransaction(async (t) => {
    const r = (await t.get(ref)).data() as RoomDoc;
    const relay = r.mode === "relay";
    const listener = relay ? ((await t.get(pref)).data() as RoomPersonDoc | undefined) : undefined;
    if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
    if (target === r.hostUid) throw new CommunityError(400, "The host is always on stage.");
    if (why === "seat" && stageModeOf(r) !== "open") throw new CommunityError(409, stageModeOf(r) === "solo" ? SOLO_TEXT : "Ask for a seat: the host lets people up now.");
    if (why === "invite" && !inviteFor(r, target, now.getTime())) throw new CommunityError(409, "That invitation has lapsed. Ask for a seat instead.");
    let speakers = r.speakers.filter((u) => u !== target);
    const at = now.toISOString();
    const moves: Record<string, unknown> = {};
    if (on) {
      if (r.speakers.includes(target)) return { speakers: r.speakers, relay, edge: false, error: "", same: true };
      const here = presentIn(r, now.getTime()).includes(target) || (relay && listenerPresent(listener, r, now.getTime()));
      if (!here) {
        if (relay) t.update(ref, { [`hands.${target}`]: FieldValue.delete(), [`handInfo.${target}`]: FieldValue.delete(), ...clearStageMarks(r, target) }); // a stale hand goes
        return { error: why === "seat" || why === "invite" ? "Join the room first." : "They've left the room.", speakers: r.speakers, relay, edge: false, same: false };
      }
      if (speakers.length >= seatsMax(r)) throw new CommunityError(409, why === "seat" || why === "invite" ? "Every seat on stage is taken. Ask for a seat, and the host can make room." : `Up to ${seatsMax(r)} people can ${r.pro ? "have a camera seat" : "speak at a time"} besides the host. Move someone back to ${r.pro ? "watching" : "listening"} first.`);
      speakers = [...speakers, target];
      // Relay: up from the listeners onto the stage (the room doc), out of people/.
      if (relay && !r.joined[target] && listener) { moves[`joined.${target}`] = { name: listener.name, avatar: listener.avatar, at: listener.at, seen: at }; t.delete(pref); }
      if (caller) moves[`callers.${target}`] = caller;
    } else if (r.inputs?.[target]) {
      // An input feed is a device, not a person: off the stage it's gone.
      moves[`joined.${target}`] = FieldValue.delete(); moves[`inputs.${target}`] = FieldValue.delete(); moves[`camLabels.${target}`] = FieldValue.delete();
    } else if (relay && r.joined[target]) {
      // Relay: back to the listeners: off the room doc, into people/.
      const j = r.joined[target];
      moves[`joined.${target}`] = FieldValue.delete();
      t.set(pref, { name: j.name, avatar: j.avatar, at: j.at, seen: at, ...(r.edge ? { edgeIn: true } : {}) } satisfies RoomPersonDoc);
    }
    // Media Studio Pro: off the stage is off air too.
    if (!on && r.program?.includes(target)) moves.program = r.program.filter((u) => u !== target);
    if (!on && r.cams?.[target]) moves[`cams.${target}`] = FieldValue.delete();
    if (!on && r.callers?.[target]) { moves[`callers.${target}`] = FieldValue.delete(); moves[`camLabels.${target}`] = FieldValue.delete(); }
    // Off the stage on the relay: they stop being pulled at once, and their microphone is cut at Cloudflare (below).
    t.update(ref, { speakers, [`hands.${target}`]: FieldValue.delete(), ...(relay ? { [`handInfo.${target}`]: FieldValue.delete() } : {}), ...moves, ...clearStageMarks(r, target), ...(!on && relay ? { [`published.${target}`]: FieldValue.delete() } : {}) });
    return { speakers, relay, error: "", edge: !!r.edge, same: false, invited: !!r.invites?.[target], standby: !!r.callers?.[target]?.standby };
  });
  if (x.error) throw new CommunityError(409, x.error);
  if (x.same) return { speakers: x.speakers };
  if (!on && x.relay) { await stopPush(db, ref.id, target, deps).catch(() => {}); await stopVideo(db, ref.id, target, deps.relay, now).catch(() => {}); }
  if (!on && x.standby) await countAir(db, ref.id, now).catch(() => {});
  // The live-rooms worker learns the stage from us, never from a browser.
  if (x.edge) {
    await tellLiveRoom(ref.id, { op: "role", uid: target, role: on ? "speaker" : "listener" });
    if ("invited" in x && x.invited) await tellLiveRoom(ref.id, { op: "invite", uid: target, on: false });
    await edgeState(db, ref.id).set({ hands: { [target]: FieldValue.delete() } }, { merge: true }).catch(() => {});
  }
  return { speakers: x.speakers };
}

// The host or a moderator brings someone up, or sends a speaker back to listening; a speaker can step down themselves. Bringing up
// someone who asked (a raised hand) puts them on stage; anyone else is invited, and comes up only when they accept (inviteToStage).
export async function setSpeaker(db: Firestore, uid: string, id: unknown, who: unknown, on: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (on === false) {
    if (target === uid) return moveStage(db, ref, target, "down", now, deps);
    if (!runsStage(r, uid)) throw new CommunityError(403, "Only the host or a moderator chooses who speaks.");
    if (target === r.hostUid) throw new CommunityError(400, "The host is always on stage.");
    // Bringing down: the "down" permission; or, in a recorded room, a speaker who hasn't agreed to the recording (the "consent" one).
    const unconsented = !!r.recording?.on && r.speakers.includes(target) && !r.consent?.[target];
    if (!roomCan(r, uid, "down") && !(unconsented && roomCan(r, uid, "consent"))) need(r, uid, "down");
    onlyOver(r, uid, target);
    const out = await moveStage(db, ref, target, "down", now, deps);
    await logMod(db, ref.id, r, uid, "bring down", target);
    return out;
  }
  if (!runsStage(r, uid)) throw new CommunityError(403, "Only the host or a moderator chooses who speaks.");
  if (target === r.hostUid) throw new CommunityError(400, "The host is always on stage.");
  if (r.speakers.includes(target)) return { speakers: r.speakers };
  if (!(await hasRequest(db, r, ref.id, target))) return inviteToStage(db, uid, ref.id, target, now);
  need(r, uid, "approve");
  const why = await stageBarred(db, r, ref.id, target);
  if (why) throw new CommunityError(403, why);
  const out = await moveStage(db, ref, target, "approve", now, deps);
  await logMod(db, ref.id, r, uid, "approve request", target);
  return out;
}

// Declining a request: the host or a moderator lowers someone's hand (the listener can lower their own through raiseHand).
export async function declineRequest(db: Firestore, uid: string, id: unknown, who: unknown): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  need(r, uid, "approve");
  if (!target || target.includes(".") || target.includes("/")) throw new CommunityError(400, "Choose someone.");
  await logMod(db, ref.id, r, uid, "decline request", target);
  await ref.update({ [`hands.${target}`]: FieldValue.delete(), ...(r.mode === "relay" ? { [`handInfo.${target}`]: FieldValue.delete() } : {}) });
  if (r.edge) {
    await tellLiveRoom(ref.id, { op: "hand", uid: target, up: false });
    await edgeState(db, ref.id).set({ hands: { [target]: FieldValue.delete() } }, { merge: true }).catch(() => {});
  }
  return { ok: true };
}

// A listener taps + on an empty seat: in Open mode they're on stage at once (a member in teen mode asks instead); in Approve mode it's
// a request; in Solo mode there is no +.
export async function takeSeat(db: Firestore, uid: string, id: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  const mode = stageModeOf(r);
  if (mode === "solo") throw new CommunityError(409, SOLO_TEXT);
  if (roomRole(r, uid) !== "listener") return { speakers: r.speakers };
  const why = await stageBarred(db, r, ref.id, uid);
  if (why) throw new CommunityError(403, why.replace("They've", "You've").replace("They're", "You're"));
  if (mode === "approve" || (await isTeen(db, uid))) { await raiseHand(db, uid, ref.id, true, now); return { speakers: r.speakers, requested: true }; }
  return moveStage(db, ref, uid, "seat", now, deps);
}

// The host or a moderator invites someone in the room up; the invitation waits ROOM_INVITE_MS for their answer. Teen mode (lib/young.ts
// mayReach): a member in teen mode is invited only by someone they follow; otherwise they can still ask for a seat themselves.
export async function inviteToStage(db: Firestore, uid: string, id: unknown, who: unknown, now = new Date()): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "invite");
  if (!target || target === uid || target === r.hostUid || target.includes(".") || target.includes("/")) throw new CommunityError(400, "Choose someone listening.");
  if (r.speakers.includes(target)) return { speakers: r.speakers };
  const person = presentIn(r, now.getTime()).includes(target) ? r.joined[target] : r.mode === "relay" ? await listenerHere(ref, r, target, now) : null;
  if (!person) throw new CommunityError(409, "They've left the room.");
  const barred = await stageBarred(db, r, ref.id, target);
  if (barred) throw new CommunityError(403, barred);
  const [them, me] = await Promise.all([db.doc(`users/${target}`).get(), db.doc(`users/${uid}`).get()]);
  const myUsername = String(me.data()?.username ?? "");
  const follows = myUsername ? (await db.doc(`follows/${target}_${myUsername}`).get()).exists : false;
  if (!mayReach({ target: them.data() as Record<string, unknown> | undefined, self: false, targetFollowsThem: follows })) {
    throw new CommunityError(403, "They're in teen mode and don't follow you, so they can't be invited by you. They can ask for a seat themselves.");
  }
  const byName = r.joined[uid]?.name ?? String(me.data()?.displayName ?? "A moderator");
  const invite: RoomInvite = { at: now.toISOString(), by: uid, byName, name: person.name, avatar: person.avatar };
  await ref.update({ [`invites.${target}`]: invite });
  if (r.edge) await tellLiveRoom(ref.id, { op: "invite", uid: target, on: true, by: byName });
  await logMod(db, ref.id, { ...r, invites: { ...r.invites, [target]: invite } }, uid, "invite on stage", target);
  return { speakers: r.speakers, invited: true };
}

// Media Studio Pro, phone cameras by QR. The producer shows a code (a new one ends the old one); a signed-in phone that opens the live
// with it takes a camera-only seat backstage, whatever the stage mode, while a seat is free. Bans and teen rules still apply.
export async function camCode(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ code: string }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "studio");
  if (!r.pro) throw new CommunityError(409, "Phone cameras are part of Media Studio Pro. Go live with Media Studio Pro to use them.");
  const code = randomBytes(9).toString("base64url");
  await ref.update({ camCode: { code, at: now.toISOString(), by: uid } });
  await logMod(db, ref.id, r, uid, "show a phone camera code");
  return { code };
}
export async function camJoin(db: Firestore, uid: string, id: unknown, code: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (!camCodeOk(r, code, now.getTime())) throw new CommunityError(403, "That camera code has run out. Ask the producer to show a new QR code.");
  if (uid === r.hostUid) throw new CommunityError(400, "You're the host: your own camera is already on stage.");
  if (r.speakers.includes(uid)) { if (!r.cams?.[uid]) await ref.update({ [`cams.${uid}`]: now.toISOString() }); return { speakers: r.speakers }; }
  const why = await stageBarred(db, r, ref.id, uid);
  if (why) throw new CommunityError(403, why.replace("They've", "You've").replace("They're", "You're"));
  const out = await moveStage(db, ref, uid, "cam", now, deps);
  // A device tagged ahead of the show (lib/studio-crew.ts CrewMember.device) arrives with its name on, for the team.
  const label = tagOf(await crewMemberOf(db, r.hostUid, uid).catch(() => null));
  await ref.update({ [`cams.${uid}`]: now.toISOString(), ...(label ? { [`camLabels.${uid}`]: { label, at: now.toISOString(), by: r.hostUid } } : {}) });
  return out;
}

// ── Callers and input feeds (lib/studio-crew.ts; the line itself is lib/studio-crew-server.ts) ──
const tagOf = (m: { device?: string; place?: string } | null | undefined) => [m?.device, m?.place].filter(Boolean).join(" · ").slice(0, 40);

// From the waiting line to backstage. The caller agreed by joining the line (or by answering a call-up), so there's no second question;
// room bans and the teen rules still apply, and a seat must be free. by: the producer, or the caller themselves answering a call-up.
export async function bringFromLine(db: Firestore, by: string, id: unknown, target: string, e: { want: CallerWant; place: string; device?: string; called: boolean; badge?: boolean; standby?: StandbyInfo; centre?: CentreMark }, now = new Date(), deps: RoomDeps = defaultDeps): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (!(by === target && e.called)) need(r, by, "approve");
  const why = await stageBarred(db, r, ref.id, target);
  if (why) throw new CommunityError(403, by === target ? why.replace("They've", "You've").replace("They're", "You're") : why);
  const out = await moveStage(db, ref, target, "line", now, deps, { want: e.want, place: e.place, at: now.toISOString(), ...(e.badge ? { badge: true } : {}), ...(e.standby ? { standby: e.standby } : {}), ...(e.centre ? { centre: e.centre } : {}) });
  const label = tagOf(e);
  if (label) await ref.update({ [`camLabels.${target}`]: { label, at: now.toISOString(), by } });
  if (by !== target) await logMod(db, ref.id, r, by, "bring up from the line", target);
  return out;
}
// Someone said their camera isn't safe: it comes down here too, not only on their phone.
export const cameraDown = (db: Firestore, id: string, seat: string, now = new Date(), deps: RoomDeps = defaultDeps) => stopVideo(db, id, seat, deps.relay, now).catch(() => {});
// A caller with a seat adds or drops sound or video; their phone does the rest.
export async function setCallerWant(db: Firestore, uid: string, id: unknown, want: unknown): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  if (!r.callers?.[uid]) throw new CommunityError(409, "You're not on the show.");
  const s = safetyOn(r) ? await safetyOf(db, ref.id, uid) : undefined, w = cleanWant(want);
  const centre = r.callers[uid].centre;
  if (centre && centreWant(centre, w) !== w) throw new CommunityError(403, "Someone with you agreed to their voice only, so the camera stays off.");
  if (safeWant(w, s) !== w) throw new CommunityError(403, "You said that isn't safe where you are. Change your answer first.");
  await ref.update({ [`callers.${uid}.want`]: w });
  return { ok: true };
}

// An extra seat for a device of the person's own. Producers add one from their studio; any other device needs the live's QR code (camCode).
export async function addInput(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date()): Promise<{ seat: string; label: string }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (!r.pro || r.mode !== "relay") throw new CommunityError(409, "Extra feeds are part of a Media Studio Pro live on our relay.");
  if (!isInputKind(b.kind)) throw new CommunityError(400, "Choose what to add.");
  const producer = producesShow(r, uid);
  if (!producer && sendsItself(b.kind)) throw new CommunityError(403, "Only the host and producers can add this.");
  if (!producer && !camCodeOk(r, b.code, now.getTime())) throw new CommunityError(403, "That code has run out. Ask the producer to show a new QR code.");
  if (!producer) { const why = await stageBarred(db, r, ref.id, uid); if (why) throw new CommunityError(403, why.replace("They've", "You've").replace("They're", "You're")); }
  const kind = b.kind, label = cleanDevice(b.label) || INPUT_KINDS.find((k) => k.id === kind)!.name;
  const seat = inputSeat(uid, randomBytes(3).toString("hex")), at = now.toISOString();
  await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc;
    if (cur.status !== "live") throw new CommunityError(410, "The room has ended.");
    // Feeds whose device closed without leaving give their seats back first.
    const lost = Object.keys(cur.inputs ?? {}).filter((s) => now.getTime() - Date.parse(cur.joined[s]?.seen ?? cur.inputs![s].at) > lostAfter(cur.inputs![s].kind));
    const speakers = cur.speakers.filter((u) => !lost.includes(u));
    if (Object.entries(cur.inputs ?? {}).filter(([k, f]) => f.kind !== "hidden" && !lost.includes(k)).length >= INPUTS_MAX) throw new CommunityError(409, `Up to ${INPUTS_MAX} extra feeds in one live. Remove one first.`);
    if (speakers.length >= seatsMax(cur)) throw new CommunityError(409, "Every seat backstage is taken. Remove someone first.");
    const drop = Object.fromEntries(lost.flatMap((s) => ["inputs", "joined", "camLabels", "published", "videoOn"].map((f) => [`${f}.${s}`, FieldValue.delete()])));
    t.update(ref, {
      ...drop, speakers: [...speakers, seat], ...(lost.length && cur.program ? { program: cur.program.filter((u) => !lost.includes(u)) } : {}),
      [`joined.${seat}`]: { name: label, avatar: "", at, seen: at }, [`inputs.${seat}`]: { owner: uid, kind, label, at },
      [`camLabels.${seat}`]: { label, at, by: uid }, ...(cur.recording?.on ? { [`consent.${seat}`]: at } : {}),
    });
  });
  await logMod(db, ref.id, r, uid, "add a feed", undefined);
  return { seat, label };
}
// The seat a step is for: the person's own, or an input feed they own.
export async function seatFor(db: Firestore, uid: string, id: unknown, seat: unknown): Promise<string> {
  if (seat === undefined || seat === null || seat === "") return uid;
  const { r } = await roomOf(db, id);
  const s = String(seat), f = r.inputs?.[s];
  if (f?.kind === "hidden" ? !(await ownsHidden(db, String(id), s, uid)) : f?.owner !== uid) throw new CommunityError(409, "That feed has been removed.");
  return s;
}
export async function removeInput(db: Firestore, uid: string, id: unknown, seat: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  const s = String(seat ?? "");
  if (!r.inputs?.[s]) return { ok: true };
  const hidden = r.inputs[s].kind === "hidden";
  if (hidden ? !(await ownsHidden(db, ref.id, s, uid)) : r.inputs[s].owner !== uid) need(r, uid, "down");
  if (r.status === "live") await moveStage(db, ref, s, "down", now, deps);
  if (hidden) await dropHidden(db, ref.id, s);
  return { ok: true };
}

// The invited person answers: yes puts them on stage (if a seat is free and the invitation hasn't lapsed), no lets it go.
export async function answerInvite(db: Firestore, uid: string, id: unknown, yes: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<StageMove> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (yes !== true) {
    if (r.invites?.[uid]) await ref.update({ [`invites.${uid}`]: FieldValue.delete() });
    if (r.edge) await tellLiveRoom(ref.id, { op: "invite", uid, on: false });
    return { speakers: r.speakers };
  }
  if (!inviteFor(r, uid, now.getTime())) throw new CommunityError(409, "That invitation has lapsed. Ask for a seat instead.");
  const why = await stageBarred(db, r, ref.id, uid);
  if (why) throw new CommunityError(403, why.replace("They've", "You've").replace("They're", "You're"));
  return moveStage(db, ref, uid, "invite", now, deps);
}

// The host or a moderator turns a speaker's microphone off (or back on). Enforced by the server: on the relay their microphone is cut
// at Cloudflare and unmarked, so nobody pulls it, and canPush refuses it until they're turned back on; phone to phone, the room doc
// tells every phone (theirs can't unmute, and the host's mix and the other speakers' phones leave their sound out).
export async function muteSpeaker(db: Firestore, uid: string, id: unknown, who: unknown, on: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ muted: boolean }> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (target === r.hostUid) throw new CommunityError(403, "Nobody can turn the host's microphone off.");
  need(r, uid, "mic");
  onlyOver(r, uid, target);
  const muted = on !== false;
  if (muted && !r.speakers.includes(target)) throw new CommunityError(409, "They're not on stage.");
  if (muted === isMicMuted(r, target)) return { muted };
  await ref.update(muted ? { [`micMuted.${target}`]: now.toISOString(), ...(r.mode === "relay" ? { [`published.${target}`]: FieldValue.delete() } : {}) } : { [`micMuted.${target}`]: FieldValue.delete() });
  if (muted && r.mode === "relay") await stopPush(db, ref.id, target, deps).catch(() => {});
  if (r.edge) await tellLiveRoom(ref.id, { op: "mic", uid: target, on: muted });
  await logMod(db, ref.id, r, uid, muted ? "microphone off" : "microphone on", target);
  return { muted };
}

// Only the host changes the stage mode. Solo takes every waiting request down (invitations already sent stay).
export async function setStageMode(db: Firestore, uid: string, id: unknown, mode: unknown): Promise<{ stageMode: StageMode }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "mode");
  if (!isStageMode(mode)) throw new CommunityError(400, "Choose Solo, Approve or Open.");
  await logMod(db, ref.id, r, uid, `stage mode: ${mode}`);
  await ref.update({ stageMode: mode, ...(mode === "solo" ? { hands: {}, ...(r.mode === "relay" ? { handInfo: {} } : {}) } : {}) });
  if (r.edge) {
    await tellLiveRoom(ref.id, { op: "stagemode", mode });
    if (mode === "solo") await edgeState(db, ref.id).update({ hands: {} }).catch(() => {});
  }
  return { stageMode: mode };
}

// The moderators for this live: uids or @usernames, each an active member of the community (the host isn't one: they run the room).
async function resolveMods(db: Firestore, cid: string, hostUid: string, input: unknown, liveId?: string): Promise<Record<string, RoomModInfo>> {
  // Each entry: a uid or @username (the Basic permissions), or { who, perms } with the permissions the host ticked.
  const entries = (Array.isArray(input) ? input : []).map((v) => (v && typeof v === "object" ? { raw: String((v as { who?: unknown }).who ?? "").trim(), perms: cleanPerms((v as { perms?: unknown }).perms) } : { raw: String(v ?? "").trim(), perms: cleanPerms(undefined) })).filter((e) => e.raw);
  const list = [...new Map(entries.map((e) => [e.raw, e])).values()];
  const most = list.length > ROOM_MODS_MAX ? modsMaxOn(liveId ? await isElectionLive(db, { hostUid }, liveId) : await isElectionHost(db, hostUid)) : ROOM_MODS_MAX;
  if (list.length > most) throw new CommunityError(400, `Up to ${most} moderators for a live.`);
  const out: Record<string, RoomModInfo> = {};
  // A member's own live (no community): anyone on #NotesApp the host names, by uid or @username, whose account is in good standing.
  if (!cid) {
    for (const { raw, perms } of list) {
      const handle = raw.replace(/^@/, "").toLowerCase();
      let u: { id: string; data: FirebaseFirestore.DocumentData } | null = null;
      if (!raw.startsWith("@") && /^[A-Za-z0-9_-]{1,128}$/.test(raw)) { const d = await db.doc(`users/${raw}`).get(); if (d.exists) u = { id: d.id, data: d.data()! }; }
      if (!u && /^[a-z0-9_.]{1,40}$/.test(handle)) {
        const snap = await db.collection("users").where("username", "==", handle).limit(1).get();
        if (!snap.empty) u = { id: snap.docs[0].id, data: snap.docs[0].data() };
      }
      if (!u || u.data.suspended === true) throw new CommunityError(400, `${raw.startsWith("@") ? raw : `@${handle}`} wasn't found.`);
      if (u.id === hostUid) continue;
      out[u.id] = { name: String(u.data.displayName || u.data.username || "A member"), avatar: String(u.data.avatar ?? ""), perms };
    }
    return out;
  }
  for (const { raw, perms } of list) {
    const handle = raw.replace(/^@/, "").toLowerCase();
    let m: Member | null = raw.startsWith("@") || !/^[A-Za-z0-9_-]{1,128}$/.test(raw) ? null : await memberOf(db, cid, raw);
    if (!m && /^[a-z0-9_.]{1,40}$/.test(handle)) {
      const snap = await db.collection("communityMembers").where("cid", "==", cid).where("username", "==", handle).limit(1).get();
      m = snap.empty ? null : (snap.docs[0].data() as Member);
    }
    if (!m || !activeRole(m)) throw new CommunityError(400, `${raw.startsWith("@") ? raw : `@${handle}`} isn't a member of this community.`);
    if (m.uid === hostUid) continue;
    out[m.uid] = { name: String(m.displayName || m.username || "A member"), avatar: String(m.avatar ?? ""), perms };
  }
  return out;
}
export async function setRoomMods(db: Firestore, uid: string, id: unknown, mods: unknown): Promise<{ mods: Record<string, RoomModInfo> }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (uid !== r.hostUid) throw new CommunityError(403, "Only the host chooses the moderators.");
  const next = await resolveMods(db, r.cid, r.hostUid, mods, ref.id);
  await ref.update({ mods: next });
  if (r.edge) await tellLiveRoom(ref.id, { op: "mods", mods: modPermsMap(next) });
  return { mods: next };
}
export const modPermsMap = (mods: Record<string, RoomModInfo> | undefined): Record<string, ModPerm[]> =>
  Object.fromEntries(Object.entries(mods ?? {}).map(([u, m]) => [u, cleanPerms(m.perms)]));

// A moderator with the "camera" permission (or the host) turns a speaker's camera off; the speaker can turn it on again if allowed.
export async function cameraOff(db: Firestore, uid: string, id: unknown, who: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "camera");
  onlyOver(r, uid, target);
  if (r.videoOn?.[target]) await stopVideo(db, ref.id, target, deps.relay, now);
  await logMod(db, ref.id, r, uid, "camera off", target);
  return { ok: true };
}

// Removing someone from this live (the "ban" permission; the community's own moderators keep it): off the stage and out of the room,
// kept out until the live ends (edge/state banned, which joinRoom, the stage and the live-rooms worker all check).
export async function banFromLive(db: Firestore, uid: string, id: unknown, who: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (!target || target.includes(".") || target.includes("/")) throw new CommunityError(400, "Choose someone.");
  const extra = await communityModPerms(db, r, uid);
  need(r, uid, "ban", extra);
  onlyOver(r, uid, target, extra);
  await edgeState(db, ref.id).set({ banned: { [target]: now.toISOString() } }, { merge: true });
  if (r.edge) await tellLiveRoom(ref.id, { op: "ban", uid: target });
  await leaveRoom(db, target, ref.id, now, deps);
  await logMod(db, ref.id, r, uid, "remove from the live", target, extra.length > 0);
  return { ok: true };
}

// The pinned message or announcement at the top of the chat ("pin"); empty text takes it down.
export async function pinMessage(db: Firestore, uid: string, id: unknown, text: unknown, now = new Date()): Promise<{ pinned: RoomPin | null }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "pin");
  const t = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, ROOM_CHAT_MAX);
  const byName = uid === r.hostUid ? r.hostName : r.mods?.[uid]?.name ?? "A moderator";
  const pinned: RoomPin | null = t ? { text: t, by: uid, byName, at: now.toISOString() } : null;
  await ref.update({ pinned });
  await logMod(db, ref.id, r, uid, t ? "pin a message" : "unpin");
  return { pinned };
}

// A reminder to a speaker who hasn't agreed to the recording yet ("consent"): their prompt comes back to the front of their screen.
export async function askConsent(db: Firestore, uid: string, id: unknown, who: unknown, now = new Date()): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  const target = String(who ?? "");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "consent");
  if (!r.recording?.on) throw new CommunityError(409, "This live isn't recorded.");
  if (!r.speakers.includes(target) || r.consent?.[target]) throw new CommunityError(409, "They're not waiting to agree.");
  await ref.update({ [`consentAsk.${target}`]: now.toISOString() });
  await logMod(db, ref.id, r, uid, "recording reminder", target);
  return { ok: true };
}

// The Start a room form: the community's moderators and admins (and owner) to pick from, for someone who may host.
export async function roomStaff(db: Firestore, uid: string, cid: string): Promise<{ uid: string; username: string; name: string; avatar: string; role: string }[]> {
  if (!cid || !can(await roleIn(db, cid, uid), "rooms")) return [];
  const snap = await db.collection("communityMembers").where("cid", "==", cid).where("status", "==", "active").where("role", "in", ["owner", "admin", "moderator"]).limit(50).get();
  return snap.docs.map((d) => d.data() as { uid: string; username?: string; displayName?: string; avatar?: string; role: string }).filter((m) => m.uid !== uid)
    .map((m) => ({ uid: m.uid, username: String(m.username ?? ""), name: String(m.displayName || m.username || "A member"), avatar: String(m.avatar ?? ""), role: m.role }));
}

// Relay rooms: who is listening, a page at a time (the screen shows the count; "People here" opens this). For anyone in the room.
export async function roomPeople(db: Firestore, uid: string, id: unknown, after: unknown, now = new Date()): Promise<{ people: { uid: string; name: string; avatar: string; hand: boolean }[]; next: string | null }> {
  const { ref, r } = await roomOf(db, id);
  if (r.mode !== "relay") throw new CommunityError(409, "This room runs phone to phone.");
  if (r.status !== "live" || !(await isHere(ref, r, uid, now))) throw new CommunityError(409, "Join the room first.");
  let q = peopleOf(ref).orderBy("at").limit(ROOM_PEOPLE_PAGE);
  if (typeof after === "string" && after) q = q.startAfter(after);
  const snap = await q.get();
  const page = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as RoomPersonDoc) }));
  return {
    people: page.filter((p) => listenerPresent(p, r, now.getTime())).map((p) => ({ uid: p.uid, name: p.name, avatar: p.avatar, hand: !!r.hands?.[p.uid] })),
    next: snap.size === ROOM_PEOPLE_PAGE ? page[page.length - 1].at : null,
  };
}

// Relay rooms: the chat goes through the server (firestore.rules refuses a browser's own chat write there), so slow mode holds: above the
// chatSlowAbove setting, each listener waits chatSlowSeconds between messages; the host and speakers never wait.
export async function sendRoomChat(db: Firestore, uid: string, id: unknown, text: unknown, now = new Date(), srcIn?: unknown): Promise<{ ok: true }> {
  const { ref, r } = await roomOf(db, id);
  if (r.mode !== "relay") throw new CommunityError(409, "This room runs phone to phone.");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  const t = String(text ?? "").trim().slice(0, ROOM_CHAT_MAX);
  if (!t) throw new CommunityError(400, "Write something first.");
  const at = now.toISOString();
  const stage = presentIn(r, now.getTime()).includes(uid) && roomRole(r, uid) !== "listener";
  const msg = ref.collection("chat").doc(`${String(now.getTime()).padStart(13, "0")}_${randomBytes(3).toString("hex")}`);
  // On the live-rooms worker (someone whose socket is down): also broadcast to the sockets, which don't read Firestore.
  const edge = (m: RoomChat) => (r.edge ? tellLiveRoom(ref.id, { op: "chat", m: { ...m, id: msg.id } }).then(() => undefined) : Promise.resolve());
  // A teen's lines are marked so people watching without an account never see them (lib/live-guests.ts guestChat).
  const teen = openToGuests(r, await getRoomSettings(db)) && (await isTeen(db, uid));
  // Typed on NotesCube, in a live that goes out there: marked so the Studio chat shows where it came from (lib/live-destinations.ts).
  const src = acceptedSource(srcIn, r.profile);
  const mark = { ...(teen ? { teen: true } : {}), ...(src ? { src } : {}) };
  if (stage) {
    const m: RoomChat = { from: uid, name: r.joined[uid].name, avatar: r.joined[uid].avatar, text: t, at, ...mark };
    await msg.set(m);
    await edge(m);
    await countInLive(db, ref.id, r, uid, "comments", { text: t }, now);
    return { ok: true };
  }
  let sent: RoomChat | null = null;
  const pref = peopleOf(ref).doc(uid);
  await db.runTransaction(async (tx) => {
    const p = (await tx.get(pref)).data() as RoomPersonDoc | undefined;
    if (!isFresh(p, now.getTime())) throw new CommunityError(409, "Join the room first.");
    const wait = chatWait(p!.chatAt, r.chatSlow ?? 0, now.getTime());
    if (wait > 0) throw new CommunityError(429, `Slow mode is on in this big room: you can send again in ${wait} second${wait === 1 ? "" : "s"}.`);
    sent = { from: uid, name: p!.name, avatar: p!.avatar, text: t, at, ...mark };
    tx.set(msg, sent);
    tx.update(pref, { chatAt: at });
  });
  if (sent) await edge(sent);
  if (sent) await countInLive(db, ref.id, r, uid, "comments", { text: t }, now); // popularity (lib/live-popularity.ts)
  return { ok: true };
}

// Taking a chat message down: the host, or a moderator and up of the community.
// A moderator named for the live needs "chatRemove", and can't take down the host's message or one from a moderator with as much say.
export async function removeChat(db: Firestore, uid: string, id: unknown, messageId: unknown): Promise<void> {
  const { ref, r } = await roomOf(db, id);
  const extra = await communityModPerms(db, r, uid);
  need(r, uid, "chatRemove", extra);
  const mref = ref.collection("chat").doc(String(messageId ?? "x").replace(/\//g, "") || "x");
  const from = String((await mref.get()).data()?.from ?? "");
  if (from && from !== uid) onlyOver(r, uid, from, extra);
  await mref.delete();
  await logMod(db, ref.id, r, uid, "remove a chat message", from || undefined, extra.length > 0);
  if (r.edge) await tellLiveRoom(ref.id, { op: "unchat", id: String(messageId ?? "") });
}

// Ending: the host, or an admin of the community. The connection details are cleared.
export async function closeRoom(db: Firestore, uid: string, id: unknown, now = new Date(), deps: Pick<RoomDeps, "recording"> = {}): Promise<void> {
  const { ref, r } = await roomOf(db, id);
  if (uid !== r.hostUid && !roomCan(r, uid, "end") && (isMemberLive(r) || !can(await roleIn(db, r.cid, uid), "settings"))) throw new CommunityError(403, "Only the host or an admin can end the room.");
  await logMod(db, ref.id, r, uid, "end the live");
  await endRoom(db, ref.id, now, deps);
}
async function keepActivity(db: Firestore, id: string, from: string): Promise<void> {
  const snap = await db.collection(`communityRooms/${id}/chat`).select("at", "ev").limit(20_000).get();
  const marks = activityMarks(snap.docs.map((d) => d.data()), from);
  if (marks) await db.doc(`communityRooms/${id}`).update({ highlightMarks: marks });
}
// The host steps away: their heartbeat is marked old so they leave the stage at once (no phone tries to reach theirs), what they were
// sending stops, and `away` holds when. Their place in `joined` stays, so viewers still see their picture and they come back to the stage.
async function stepAway(db: Firestore, ref: FirebaseFirestore.DocumentReference, r: RoomDoc, now: Date, deps: RoomDeps): Promise<{ ended: false; away: true }> {
  const old = new Date(now.getTime() - ROOM_GONE_MS - 1000).toISOString();
  await ref.update({ away: r.away ?? now.toISOString(), ...(r.joined?.[r.hostUid] ? { [`joined.${r.hostUid}.seen`]: old } : {}), ...(r.mode === "relay" ? { [`published.${r.hostUid}`]: FieldValue.delete() } : {}) });
  if (r.mode === "relay") {
    await stopPush(db, ref.id, r.hostUid, deps).catch(() => {});
    await stopVideo(db, ref.id, r.hostUid, deps.relay, now).catch(() => {});
  }
  return { ended: false, away: true };
}

// The bar at the bottom of every page while you've stepped away from your own live (components/lives/AwayLiveBar.tsx): which live, how
// many are watching, how long is left, and where Back goes. A live away longer than the setting is ended here.
export type AwayLive = { id: string; title: string; href: string; watching: number; picture: string; since: string; leftMs: number };
// hosting: they have a live on at all (in it now, or away), so their phone keeps asking until it ends.
export async function myAwayLive(db: Firestore, uid: string, now = new Date()): Promise<{ live: AwayLive | null; hosting: boolean }> {
  const snap = await db.collection("communityRooms").where("hostUid", "==", uid).where("status", "==", "live").limit(5).get();
  const s = await getRoomSettings(db);
  let hosting = false;
  for (const d of snap.docs) {
    const r = d.data() as RoomDoc;
    const since = awaySince(r, now.getTime());
    if (!since) { hosting = true; continue; } // here, in the live
    const leftMs = hostAwayLeft(r, await roomSettingsFor(db, d.id, r, now, s), now.getTime());
    if (!leftMs) { await endRoom(db, d.id, now); continue; }
    return { hosting: true, live: {
      id: d.id, title: r.title, href: r.profile || r.paid ? `/live/${d.id}?back=${d.id}` : `/c/${r.cid}?room=${d.id}`, watching: Math.max(0, headcount(r, now.getTime())),
      picture: r.poster || r.joined?.[r.hostUid]?.avatar || "", since, leftMs,
    } };
  }
  return { live: null, hosting };
}

export async function endRoom(db: Firestore, id: string, now = new Date(), deps: Pick<RoomDeps, "recording"> = {}): Promise<void> {
  const ref = db.doc(`communityRooms/${id}`);
  // A live war or gifting challenge still running is counted first, so its result stays on the room (lib/live-wars-server.ts).
  await finishBattle(db, id, now).catch((e) => console.error("[rooms] battle at end", e));
  await endScreenLinks(db, id).catch((e) => console.error("[rooms] screens at end", e)); // an event's screen, OBS (lib/screen-link-server.ts)
  await endFeeds(db, id, now).catch((e) => console.error("[rooms] app feeds at end", e)); // phones sending by an app don't know the show is over
  const videoUsedMs = await closeLive(db, id, now).catch(() => 0); // Live mode: the video minutes this live used, kept for replays (2c)
  const ended = await db.runTransaction(async (t) => {
    const r = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!r || r.status !== "live") return null;
    t.update(ref, { status: "ended", endedAt: now.toISOString(), joined: {}, hands: {}, speakers: [], invites: {}, micMuted: {}, ...(r.callers ? { callers: {} } : {}), ...(r.inputs ? { inputs: {} } : {}), ...(r.line ? { "line.n": 0 } : {}), ...(r.mode === "relay" ? { published: {}, handInfo: {}, listening: 0, videoOn: {}, videoUsedMs } : {}) });
    return r;
  });
  if (!ended) return;
  await airMoved(db, id, ended, now); // the standby guests' time on air stops here (lib/studio-standby-server.ts)
  // A paid live: the live is over (it can be reopened for a short while) and the ticket money's hold runs from now (lib/live-door-server.ts).
  if (ended.paid) await markLiveEnded(db, ended.paid.eventId, now).catch((e) => console.error("[rooms] paid live end", e));
  // The worker tells everyone, closes the sockets and sends its last batch and the room's peak.
  if (ended.edge) await tellLiveRoom(id, { op: "end" });
  // A recorded room: the recorder stops and sends what's left; the 30-day keep timer starts (lib/live-recording-server.ts).
  if (ended.recording?.on) await stopRoomRecording(db, ended, now, deps.recording).catch((e) => console.error("[rooms] recording didn't stop", e));
  // A live entered in the Valentine challenge: who watched, liked and chatted is kept, before keepAtEnd moves the watch time.
  if (ended.valentine) await keepLive(db, id, now).catch((e) => console.error("[rooms] valentine end", e));
  // A challenge live: watch time and comment counts are kept before people/ and chat/ go; the cron counts it (lib/challenge-server.ts).
  if (ended.challenge) await keepAtEnd(db, id, ended, now).catch((e) => console.error("[rooms] challenge end", e));
  // A recorded profile live on ClockIt-Na: how busy its chat was, kept before the chat goes, to pick its highlight (lib/live-highlights.ts).
  if (ended.recording?.rid && ended.profile && onClockit(ended.profile)) await keepActivity(db, id, ended.createdAt).catch((e) => console.error("[rooms] highlight marks", e));
  for (let more = true; more;) {
    const chat = await db.collection(`communityRooms/${id}/chat`).limit(400).get();
    if (!chat.empty) { const b = db.batch(); chat.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
    more = chat.size === 400;
  }
  // Live wars: each round's counters, fans and counted gifts go (the result stays on the room doc).
  if (ended.battle) await dropBattleDocs(db, id).catch((e) => console.error("[rooms] battle docs", e));
  // Stream a game: the votes go (the last game stays on the room doc, for its highlight's caption).
  if (ended.game) await dropGameDocs(db, id).catch((e) => console.error("[rooms] game docs", e));
  // Its popularity points and counters go.
  if (ended.profile) await dropPopularity(db, id).catch((e) => console.error("[rooms] popularity docs", e));
  // Relay rooms: the Cloudflare session records and the listeners go (the sessions themselves close when the browsers do).
  // The waiting line and the situation updates go with the live.
  for (const sub of ["relay", "people", "live", ...(ended.line ? ["line", "updates", "safety"] : [])]) {
    for (let more = true; more;) {
      const snap = await db.collection(`communityRooms/${id}/${sub}`).limit(400).get();
      if (!snap.empty) { const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
      more = snap.size === 400;
    }
  }
  const links = await db.collection(`communityRooms/${id}/links`).limit(300).get();
  for (const l of links.docs) {
    for (const sub of ["fromCandidates", "toCandidates"]) {
      const snap = await l.ref.collection(sub).limit(400).get();
      if (!snap.empty) { const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
    }
    await l.ref.delete();
  }
}

// ── The relay (rooms with mode "relay"): every step a browser takes with Cloudflare passes through here ──
// One Cloudflare session per person per page load (one RTCPeerConnection): the browser says fresh on its first step, and a new session is
// opened for it. Steps:
//   push  { offer, mid }  → { answer }          host and speakers only: their microphone goes up once; the room's `published` marks it
//   unpush                                      stop sending (stepping down); the server also does this when the host moves them off stage
//   pull  { uids }        → { offer?, renegotiate, tracks: [{ uid, mid }] }   anyone in the room, from stage members who are sending
//   answer { answer }                           the browser's answer to Cloudflare's offer after a pull
//   close { mids }                              stop receiving those tracks (someone left the stage)
// Live mode (lib/rooms-live.ts):
//   video { offer, mid } → { answer, host? }    the host (and speakers when allowed): their camera goes up as a second track on the same
//                                               session; refused when Live mode is off or this live's video minutes are used up
//   unvideo              → { ok, host? }        camera off, back to sound only (no reconnecting); its minutes stop counting
//   pull { uids, video: true, sizes? }          receive cameras instead of microphones (a viewer on Audio only never asks); sizes: { uid: "big" } for 720p
//   size { tracks }                             change which size of a camera arrives (lib/picture-size.ts)
export type RelayStepResult = { answer?: { type: string; sdp: string }; offer?: { type: string; sdp: string } | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind?: "audio" | "video" | "talk"; two?: true }[]; ok?: true; host?: HostLive }; // two: a camera that comes in several sizes

export async function relayStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date(), deps: RoomDeps = defaultDeps): Promise<RelayStepResult> {
  const { ref, r } = await roomOf(db, id);
  if (r.mode !== "relay") throw new CommunityError(409, "This room runs phone to phone.");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  const listener = presentIn(r, now.getTime()).includes(uid) ? null : await listenerHere(ref, r, uid, now);
  if (!presentIn(r, now.getTime()).includes(uid) && !listener) throw new CommunityError(409, "Join the room first.");
  const mineRef = ref.collection("relay").doc(uid);
  const relay = deps.relay();
  const fresh = body.fresh === true;
  const at = now.toISOString();
  const session = async (): Promise<string> => {
    const cur = (await mineRef.get()).data() as RoomRelayRecord | undefined;
    if (cur?.sessionId && !fresh) return cur.sessionId;
    const sessionId = await relay.newSession();
    await mineRef.set({ sessionId, at, push: null } satisfies RoomRelayRecord);
    return sessionId;
  };
  // 720p of a camera is for people who chose it, while nothing holds everyone at 480p (lib/picture-size-server.ts viewCap). Never 1080p here.
  const cap = async (asked: unknown[]) => (asked.some((x) => x === "big" || x === "full") ? viewCap(db, ref.id, r, uid, now) : "small" as const);
  try {
    switch (body.op) {
      case "push": {
        if (isMicMuted(r, uid) && roomRole(r, uid) !== "listener") throw new CommunityError(403, "The host or a moderator has turned your microphone off for now.");
        if (!canPush(r, uid, now.getTime())) throw new CommunityError(403, "Only the host and speakers on stage can turn on a microphone.");
        const offer = cleanSdp(body.offer, "offer");
        const mid = String(body.mid ?? "").slice(0, 32);
        if (!offer || !mid) throw new CommunityError(400, "The microphone's offer is missing.");
        const sessionId = await session();
        const trackName = `${uid.slice(0, 40)}-mic-${now.getTime().toString(36)}`;
        const res = await relay.push(sessionId, offer, [{ mid, trackName }]);
        await mineRef.set({ push: { trackName, mid } }, { merge: true });
        // Marked as sending only if they are still on stage (the host may have moved them meanwhile).
        const stillOn = await db.runTransaction(async (t) => {
          const cur = (await t.get(ref)).data() as RoomDoc;
          if (!canPush(cur, uid, now.getTime())) return false;
          t.update(ref, { [`published.${uid}`]: at });
          return true;
        });
        if (!stillOn) { await stopPush(db, ref.id, uid, deps).catch(() => {}); throw new CommunityError(403, "You're back with the listeners."); }
        await noteRelay(db, null, now);
        return { answer: res.answer };
      }
      case "unpush": {
        await ref.update({ [`published.${uid}`]: FieldValue.delete() });
        await stopPush(db, ref.id, uid, deps);
        return { ok: true };
      }
      // Talkback (lib/talkback.ts): my talkback voice goes up once, as its own track; it carries silence until I press Talk, and only the
      // people I'm talking to may pull it (pull { talk: true }). Never the programme: viewers and the recorder pull microphones only.
      case "talkup": {
        if (!r.pro || !inTeam(r, uid)) throw new CommunityError(403, "Talkback is for the team of a Media Studio Pro live.");
        const offer = cleanSdp(body.offer, "offer");
        const mid = String(body.mid ?? "").slice(0, 32);
        if (!offer || !mid) throw new CommunityError(400, "The talkback offer is missing.");
        const sessionId = await session();
        const trackName = `${uid.slice(0, 40)}-talk-${now.getTime().toString(36)}`;
        const res = await relay.push(sessionId, offer, [{ mid, trackName }]);
        await mineRef.set({ talk: { trackName, mid } }, { merge: true });
        await noteRelay(db, null, now);
        return { answer: res.answer };
      }
      case "pull": {
        if (body.talk === true) {
          const want = (Array.isArray(body.uids) ? body.uids : []).map(String).slice(0, 30);
          const allowed = want.filter((u) => canPullTalk(r, uid, u, now.getTime(), !!listener));
          if (!allowed.length) throw new CommunityError(409, "Nobody is talking to you right now.");
          const records = await db.getAll(...allowed.map((u) => ref.collection("relay").doc(u)));
          const from = records.flatMap((d, i) => {
            const rec = d.data() as RoomRelayRecord | undefined;
            return rec?.sessionId && rec.talk?.trackName ? [{ uid: allowed[i], sessionId: rec.sessionId, trackName: rec.talk.trackName }] : [];
          });
          if (!from.length) throw new CommunityError(409, "Nobody is talking to you right now.");
          const sessionId = await session();
          const res = await relay.pull(sessionId, from.map((f) => ({ sessionId: f.sessionId, trackName: f.trackName })));
          const tracks = res.tracks.flatMap((t) => {
            const f = from.find((x) => x.trackName === t.trackName);
            return f && t.mid && !t.errorCode ? [{ uid: f.uid, mid: t.mid, kind: "talk" as const }] : [];
          });
          return { offer: res.offer, renegotiate: res.renegotiate, tracks };
        }
        const video = body.video === true;
        const want = (Array.isArray(body.uids) ? body.uids : []).map(String).slice(0, PRO_SEATS_MAX + 1);
        const allowed = want.filter((u) => (video ? canPullVideo(r, uid, u, now.getTime(), !!listener) : canPull(r, uid, u, now.getTime(), !!listener)));
        const none = video ? "Nobody on stage has video on right now." : "Nobody on stage is sending sound right now.";
        if (!allowed.length) throw new CommunityError(409, none);
        const records = await db.getAll(...allowed.map((u) => ref.collection("relay").doc(u)));
        const from = records.flatMap((d, i) => {
          const rec = d.data() as RoomRelayRecord | undefined;
          const track = video ? rec?.video?.trackName : rec?.push?.trackName;
          return rec?.sessionId && track ? [{ uid: allowed[i], sessionId: rec.sessionId, trackName: track, two: video && rec.video?.two === true }] : [];
        });
        if (!from.length) throw new CommunityError(409, none);
        const sizes = (body.sizes && typeof body.sizes === "object" ? body.sizes : {}) as Record<string, unknown>, most = await cap(from.filter((f) => f.two).map((f) => sizes[f.uid]));
        const sessionId = await session();
        const res = await relay.pull(sessionId, from.map((f) => ({ sessionId: f.sessionId, trackName: f.trackName, ...(f.two ? { simulcast: simulcastFor(cleanViewSize(sizes[f.uid], most)) } : {}) })));
        const tracks = res.tracks.flatMap((t) => {
          const f = from.find((x) => x.trackName === t.trackName);
          return f && t.mid && !t.errorCode ? [{ uid: f.uid, mid: t.mid, ...(video ? { kind: "video" as const } : {}), ...(f.two ? { two: true as const } : {}) }] : [];
        });
        return { offer: res.offer, renegotiate: res.renegotiate, tracks };
      }
      case "video": {
        const settings = await getRoomSettings(db);
        // A recorded room: a speaker's camera, like their microphone, waits for their agreement (lib/live-recording.ts).
        if (!hasConsented(r, uid)) throw new CommunityError(403, "Agree to speak on the record first.");
        if (!canVideo(r, uid, settings, now.getTime())) throw new CommunityError(403, settings.videoOn > 0 ? "Only the host, and speakers when the host allows it, can turn video on." : "Video is switched off for audio rooms right now.");
        const offer = cleanSdp(body.offer, "offer");
        const mid = String(body.mid ?? "").slice(0, 32);
        if (!offer || !mid) throw new CommunityError(400, "The camera's offer is missing.");
        // The budget is checked before Cloudflare hears of it, and again (atomically) when the camera is marked up below.
        const budget = (await liveSettingsFor(db, ref.id, r, now, settings)).s; // no budget on the staff test pass or the election list
        await videoBudgetLeft(db, ref.id, uid, budget, now);
        const sessionId = await session();
        const trackName = `${uid.slice(0, 40)}-cam-${now.getTime().toString(36)}`;
        const res = await relay.push(sessionId, offer, [{ mid, trackName }]);
        await mineRef.set({ video: { trackName, mid, ...(/^a=simulcast:send /m.test(offer.sdp) ? { two: true } : {}) } }, { merge: true });
        try { await markVideoOn(db, ref.id, uid, budget, now); }
        catch (e) { await stopVideo(db, ref.id, uid, deps.relay, now).catch(() => {}); throw e; }
        await noteRelay(db, null, now);
        return { answer: res.answer, ...(uid === r.hostUid ? { host: await hostLiveFor(db, ref.id, r, deps.relay, now, settings) } : {}) };
      }
      // Which size of the cameras I already receive (lib/picture-size.ts): tracks [{ mid, size }]. Only a camera sent in several sizes changes.
      case "size": {
        const list = (Array.isArray(body.tracks) ? body.tracks : []).slice(0, PRO_SEATS_MAX + 1).map((t) => ({ mid: String((t as { mid?: unknown })?.mid ?? "").slice(0, 32), size: (t as { size?: unknown })?.size })).filter((t) => t.mid);
        const cur = (await mineRef.get()).data() as RoomRelayRecord | undefined;
        if (!cur?.sessionId || !list.length) return { ok: true };
        const most = await cap(list.map((t) => t.size));
        await relay.size?.(cur.sessionId, list.map((t) => ({ mid: t.mid, simulcast: simulcastFor(cleanViewSize(t.size, most)) })));
        return { ok: true };
      }
      case "unvideo": {
        await stopVideo(db, ref.id, uid, deps.relay, now);
        return { ok: true, ...(uid === r.hostUid ? { host: await hostLiveFor(db, ref.id, r, deps.relay, now) } : {}) };
      }
      case "answer": {
        const answer = cleanSdp(body.answer, "answer");
        if (!answer) throw new CommunityError(400, "The answer is missing.");
        const cur = (await mineRef.get()).data() as RoomRelayRecord | undefined;
        if (!cur?.sessionId) throw new CommunityError(409, "Join the room again.");
        await relay.renegotiate(cur.sessionId, answer);
        return { ok: true };
      }
      case "close": {
        const mids = (Array.isArray(body.mids) ? body.mids : []).map((m) => String(m).slice(0, 32)).filter(Boolean).slice(0, 20);
        const cur = (await mineRef.get()).data() as RoomRelayRecord | undefined;
        if (!cur?.sessionId || !mids.length) return { ok: true };
        await relay.close(cur.sessionId, mids);
        if (cur.push && mids.includes(cur.push.mid)) { await mineRef.set({ push: null }, { merge: true }); await ref.update({ [`published.${uid}`]: FieldValue.delete() }); }
        if (cur.video && mids.includes(cur.video.mid)) { await mineRef.set({ video: null }, { merge: true }); await markVideoOff(db, ref.id, [uid], now); }
        if (cur.talk && mids.includes(cur.talk.mid)) await mineRef.set({ talk: null }, { merge: true });
        return { ok: true };
      }
      default: throw new CommunityError(400, "Unknown relay step.");
    }
  } catch (e) {
    if (e instanceof RelayError) {
      console.warn("[rooms] relay step failed:", body.op, e.why);
      await noteRelay(db, e.why, now);
      throw new CommunityError(502, "The relay didn't answer. Leave the room and join again in a moment.");
    }
    throw e;
  }
}

// Stops someone's microphone at Cloudflare (forced: no SDP exchange needed) and forgets it.
async function stopPush(db: Firestore, roomId: string, uid: string, deps: RoomDeps): Promise<void> {
  const ref = db.doc(`communityRooms/${roomId}/relay/${uid}`);
  const cur = (await ref.get()).data() as RoomRelayRecord | undefined;
  if (!cur?.sessionId || !cur.push?.mid) return;
  await ref.set({ push: null }, { merge: true });
  await deps.relay().close(cur.sessionId, [cur.push.mid]);
}

// ── Live mode (lib/rooms-live.ts): the poster, speakers' video, the host's minutes and prompts ──
// The host's extras on the room: their @username and whether they take paid sessions, so "Book a session" stays in view in the room.
async function hostExtras(db: Firestore, uid: string): Promise<{ hostUsername?: string; hostBooks: boolean }> {
  const [u, ps] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`publisherSettings/${uid}`).get()]);
  const username = String(u.data()?.username ?? "");
  return { ...(username ? { hostUsername: username } : {}), hostBooks: !!username && ps.data()?.session?.enabled === true };
}
// The poster's picture: one the host uploaded (only from their own posters folder in our storage, made WebP by the usual upload), their
// profile picture, or the challenge art; "none" takes it away. Anything else is refused.
export async function posterFor(db: Firestore, uid: string, source: unknown, url: unknown): Promise<string> {
  switch (source as PosterSource) {
    case "none": return "";
    case "challenge": return CHALLENGE_POSTER;
    case "profile": {
      const avatar = String((await db.doc(`users/${uid}`).get()).data()?.avatar ?? "");
      if (!avatar) throw new CommunityError(400, "Add a profile picture first, or upload a poster.");
      return avatar;
    }
    case "upload": {
      let mine = "";
      try { mine = r2PublicUrl(`${POSTER_FOLDER}/${uid}/`); } catch { throw new CommunityError(503, "Uploads aren't set up right now."); }
      const u = String(url ?? "");
      if (!u.startsWith(mine) || u.length > 600 || /[\s"'<>]/.test(u)) throw new CommunityError(400, "Upload the poster from the room first.");
      return u;
    }
    default: throw new CommunityError(400, "Choose a poster: upload one, your profile picture, or the challenge art.");
  }
}
// The host changes the poster during the room (one write to the room doc).
export async function setPoster(db: Firestore, uid: string, id: unknown, source: unknown, url: unknown): Promise<{ poster: string }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "poster");
  // A moderator's upload comes from their own posters folder; "My profile picture" is always the host's.
  const poster = await posterFor(db, source === "profile" ? r.hostUid : uid, source, url);
  await ref.update({ poster: poster || FieldValue.delete() });
  await logMod(db, ref.id, r, uid, "change the poster");
  return { poster };
}
// The host plays a NotesApp Sounds song into the live, or stops it (songId ""): the room shows "Now playing" to everyone. Host only.
export async function setRoomSong(db: Firestore, uid: string, id: unknown, songId: unknown, now = new Date()): Promise<{ song: string }> {
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (uid !== r.hostUid) throw new CommunityError(403, "Only the host plays music in a live.");
  if (songId === "" || songId === null || songId === undefined) { if (r.song) await ref.update({ song: FieldValue.delete() }); return { song: "" }; }
  if (typeof songId !== "string" || !(await songIdOk(db, songId))) throw new CommunityError(400, "That song isn't in NotesApp Sounds.");
  await ref.update({ song: { id: songId, at: now.toISOString() } });
  // Everyone listening when the host starts it hears it: one play each (the host isn't counted).
  if (r.song?.id !== songId || Date.parse(r.song.at) < now.getTime() - 60_000) await countPlay(db, songId, "live", Math.max(0, listenerCount(r)), now);
  return { song: songId };
}
// The host lets speakers turn video on, or not; turning it off takes the speakers' cameras down at once.
export async function setStageVideo(db: Firestore, uid: string, id: unknown, on: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<{ stageVideo: boolean }> {
  const { ref, r } = await roomOf(db, id);
  if (r.mode !== "relay") throw new CommunityError(409, "Video needs a room on the relay.");
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  need(r, uid, "video");
  const stageVideo = on === true;
  await logMod(db, ref.id, r, uid, stageVideo ? "speakers' video on" : "back to audio");
  if ((r.stageVideo === true) !== stageVideo) await ref.update({ stageVideo });
  if (!stageVideo) for (const u of r.speakers) if (r.videoOn?.[u]) await stopVideo(db, ref.id, u, deps.relay, now).catch(() => {});
  return { stageVideo };
}
// The host's minutes and prompt on demand (the beat brings them too).
export async function roomLiveStatus(db: Firestore, uid: string, id: unknown, now = new Date(), deps: RoomDeps = defaultDeps): Promise<HostLive> {
  const { ref, r } = await roomOf(db, id);
  if (r.mode !== "relay") throw new CommunityError(409, "Video needs a room on the relay.");
  if (uid !== r.hostUid) throw new CommunityError(403, "Only the host sees the video minutes.");
  return hostLiveFor(db, ref.id, r, deps.relay, now);
}
// The sender's limits for a relay room's cameras (sent on join), from the settings.
// id: a producer's feed also needs to know whether this live is approved for a sharper picture; a person's own page reads that from the room.
export async function liveVideoConfig(db: Firestore, id?: unknown): Promise<{ on: boolean; kbps: number; fps: number; height: number; sharp?: RoomDoc["sharp"] }> {
  const s = await getRoomSettings(db).catch(() => roomSettings());
  const sharp = id ? (await roomOf(db, id)).r.sharp : undefined;
  return { on: s.videoOn > 0, kbps: s.videoKbps, fps: s.videoFps, height: s.videoHeight, ...(sharp ? { sharp } : {}) };
}
// 720p in an approved live: a viewer chooses it or goes back; a producer (or the sender) holds a camera at 480p; a producer puts this live's
// viewers on 480p; a camera says what it is really sending.
export async function sharpStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date()): Promise<{ ok: true } | { on: boolean; saver?: true }> {
  const { ref, r } = await roomOf(db, id);
  if (body.op === "saver") return setLiveSaver(db, uid, ref.id, r, body.on === true, now);
  if (body.op === "sent") return noteCamSize(db, uid, ref.id, r, body.size);
  if (body.op === "seat") return setSharpSeat(db, uid, ref.id, r, body.uid, body.on === true);
  if (!presentIn(r, now.getTime()).includes(uid) && !(await listenerHere(ref, r, uid, now))) throw new CommunityError(409, "Join the room first.");
  return chooseSharp(db, uid, ref.id, r, body.on === true, now);
}

// ❤️ Like, ↗ Share and Follow in a live (owner, 7 Nov 2026): a line in the chat, once per person per live (lib/room-events-server.ts).
// Anyone who may be in the room; a follow only once they really follow the host. Returns whether a line was written.
export async function markRoomEvent(db: Firestore, uid: string, id: unknown, kind: unknown, now = new Date()): Promise<{ ok: true; posted: boolean; likes?: number }> {
  if (kind !== "like" && kind !== "share" && kind !== "follow") throw new CommunityError(400, "Unknown event.");
  const { ref, r } = await roomOf(db, id);
  if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
  if (uid === r.hostUid && kind !== "share") return { ok: true, posted: false };
  if (!(await mayEnter(db, r, uid))) throw new CommunityError(403, NOT_IN_TEXT(r));
  const hostHandle = r.profile?.hostUsername || r.hostUsername;
  if (kind === "follow" && (!hostHandle || !(await db.doc(`follows/${uid}_${hostHandle}`).get()).exists)) return { ok: true, posted: false };
  const first = await oncePerPerson(db, ref.id, kind, uid);
  if (first) {
    const who = await handleOf(db, uid);
    const host = hostHandle ? `@${hostHandle}` : r.hostName;
    const text = kind === "like" ? `${who} liked the live` : kind === "share" ? `${who} shared the live` : `${who} followed ${host}`;
    await postRoomEvent(db, ref.id, kind, text, now, r);
    if (kind !== "follow") await countInLive(db, ref.id, r, uid, kind === "like" ? "reactions" : "shares", {}, now);
  }
  const likes = kind === "like" ? Number(((await ref.get()).data() as RoomDoc | undefined)?.likes ?? 0) : undefined;
  return { ok: true, posted: first, ...(likes !== undefined ? { likes } : {}) };
}

// ── Notes Live Studio (lib/studio.ts) ──
// One step in the studio, checked here and written to the room's `studio` object, which every screen in the room draws from.
//   { op: "on", on }                      the host switches the studio on or off (while the team tests it: only in a live on the staff pass)
//   { op: "set", patch }                  the graphics: layout, theme, focus, logo, lower third, ticker, subtitle line, sponsor spot ("studio")
//   { op: "clip", url, label?, ad? }      play a clip for everyone, or stop it with url "" ("studio")
//   { op: "comment", message | null }     put a viewer's comment on air, or take it off ("onair")
//   { op: "queue", message } · { op: "unqueue", messageId }   the on-air queue ("onair")
//   { op: "screen", on }                  someone on stage says their camera track is now their screen (or no longer is)
// Pictures, videos and sounds must be files this person uploaded from the studio (their own posters/ or studio/ folder in our storage).
export async function studioStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date()): Promise<{ studio: StudioState }> {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const op = String(body.op ?? "");
  let base = "";
  try { base = r2PublicUrl(""); } catch { /* no storage set up: every file is refused below */ }
  const file = (url: unknown) => ownStudioFile(url, base, uid, [POSTER_FOLDER, STUDIO_FOLDER]);
  // A comment is taken from the room's chat when the message is kept there (rooms without the live-rooms worker), so nobody is quoted
  // saying something they didn't; on the worker the chat isn't stored, and the moderator's copy is used (and their name is in the log).
  let sent = op === "comment" || op === "queue" ? cleanComment(body.message, uid) : null;
  if (sent) {
    const kept = (await ref.collection("chat").doc(sent.id).get().catch(() => null))?.data() as RoomChat | undefined;
    if (kept && !kept.ev) sent = cleanComment({ id: sent.id, from: kept.from, name: kept.name, avatar: kept.avatar, text: kept.text, src: kept.src }, uid);
  }
  const everyone = String(body.op ?? "") === "on" && body.on === true ? (await getRoomSettings(db)).studioEveryone === 1 : false;
  let logged = "";
  let seen: RoomDoc | null = null;
  let program: string[] | null = null;
  let labelPatch: Record<string, unknown> | null = null;
  const studio = await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data() as RoomDoc | undefined;
    if (!r) throw new CommunityError(404, "That room wasn't found.");
    if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
    seen = r;
    const cur = studioOf(r);
    let next: StudioState = cur;
    if (op === "on") {
      if (uid !== r.hostUid) throw new CommunityError(403, "Only the host switches the studio on or off.");
      if (body.on === true && !studioAllowed(r, everyone)) throw new CommunityError(403, STUDIO_CLOSED);
      next = { ...cur, on: body.on === true };
    } else {
      // Getting ready (owner, 25 Dec 2026): the graphics can be set while the studio is off. They are kept on the room but nobody else
      // sees them (every screen draws the studio only while it's on), so the host and editors prepare first and go on air with one tap.
      if (!cur.on && !["set", "take", "score", "rundown", "label"].includes(op)) throw new CommunityError(409, "The host hasn't switched the studio on.");
      const stage = [r.hostUid, ...r.speakers];
      switch (op) {
        // Media Studio Pro: Take. The producer's preview becomes the programme: who is on air, in order (the rest wait backstage).
        case "take": {
          need(r, uid, "studio");
          if (!r.pro) throw new CommunityError(409, "Backstage is part of Media Studio Pro. Go live with Media Studio Pro to use it.");
          const out = cleanProgram(r, body.uids);
          if (!out.ok) throw new CommunityError(400, out.error);
          program = out.program;
          const focus = cur.focus && out.program.includes(cur.focus) ? cur.focus : "";
          next = { ...cur, reel: null, focus, layout: body.layout && isStudioLayout(body.layout) ? body.layout : cur.layout }; // quiet hours stop: this is live
          // A saved name that goes with a camera comes off with it (owner, 27 Dec 2026).
          if (cur.strapCam && !out.program.includes(cur.strapCam)) next = { ...next, lower: { ...next.lower, on: false }, strapCam: "" };
          logged = "change who is on air";
          break;
        }
        case "set": {
          need(r, uid, "studio");
          const out = applyStudioPatch(cur, body.patch, { file, stage });
          if (!out.ok) throw new CommunityError(400, out.error);
          next = out.studio; logged = "change the studio's graphics";
          break;
        }
        // Media Studio Pro suites (lib/studio-score.ts): the scoreboard, and the running order (Next puts the segment on the strap).
        case "score": {
          need(r, uid, "studio");
          if (!r.pro) throw new CommunityError(409, "Scoreboards are part of Media Studio Pro. Go live with Media Studio Pro to use them.");
          const out = applyScore(cur.score ?? undefined, body.patch, now);
          if (!out.ok) throw new CommunityError(400, out.error);
          next = { ...cur, score: out.score }; logged = "change the scoreboard";
          break;
        }
        case "rundown": {
          need(r, uid, "studio");
          if (!r.pro) throw new CommunityError(409, "The running order is part of Media Studio Pro. Go live with Media Studio Pro to use it.");
          const out = cleanRundown(cur.rundown, body.patch);
          if (!out.ok) throw new CommunityError(400, out.error);
          const seg = out.rundown.items[out.rundown.at] ?? "";
          const moved = out.rundown.at !== cur.rundown.at || out.rundown.items[out.rundown.at] !== cur.rundown.items[cur.rundown.at];
          next = { ...cur, rundown: out.rundown, lower: moved && seg ? { ...cur.lower, kicker: cleanLine(seg, STUDIO_MAX.kicker) } : cur.lower };
          logged = "change the running order";
          break;
        }
        // Media Studio Pro: a camera's own label ("Camera 2 · Couple"), for the production team only; viewers see just the picture.
        case "label": {
          need(r, uid, "studio");
          if (!r.pro) throw new CommunityError(409, "Camera labels are part of Media Studio Pro.");
          const who = String(body.uid ?? "");
          if (!stage.includes(who)) throw new CommunityError(400, "That camera isn't in the studio.");
          const label = cleanLine(body.label, 40);
          labelPatch = { [`camLabels.${who}`]: label ? { label, at: now.toISOString(), by: uid } : FieldValue.delete() };
          logged = label ? "label a camera" : "clear a camera's label";
          break;
        }
        case "clip": {
          need(r, uid, "studio");
          const url = file(body.url);
          if (url === null) throw new CommunityError(400, "Upload the clip from the studio first.");
          next = { ...cur, reel: url ? null : cur.reel, clip: url ? { url, kind: clipKindOf(url), label: cleanLine(body.label, STUDIO_MAX.label), at: now.toISOString(), ad: body.ad === true, by: uid } : null };
          logged = url ? "play a clip" : "stop the clip";
          break;
        }
        case "comment": {
          need(r, uid, "onair");
          if (body.message && !sent) throw new CommunityError(400, "Choose a comment from the chat.");
          next = { ...cur, comment: sent, queue: sent ? cur.queue.filter((q) => q.id !== sent!.id) : cur.queue };
          logged = sent ? "put a comment on air" : "take the comment off air";
          break;
        }
        case "queue": {
          need(r, uid, "onair");
          if (!sent) throw new CommunityError(400, "Choose a comment from the chat.");
          next = { ...cur, queue: queueWith(cur.queue, sent) };
          break;
        }
        case "unqueue": {
          need(r, uid, "onair");
          next = { ...cur, queue: cur.queue.filter((q) => q.id !== String(body.messageId ?? "")) };
          break;
        }
        case "screen": {
          // Their own camera track carries the screen, so the same rule as a camera: on stage, and the host lets speakers use video.
          if (!stage.includes(uid)) throw new CommunityError(403, "Come on stage to share your screen.");
          if (uid !== r.hostUid && !r.stageVideo && !roomCan(r, uid, "studio")) throw new CommunityError(403, "The host hasn't let speakers use video.");
          if (body.on === true) next = { ...cur, screen: uid };
          else if (cur.screen === uid) next = { ...cur, screen: "" };
          break;
        }
        // Automatic subtitles (docs/STUDIO_SUBTITLES.md). "say": a line this person's own device wrote down from their own
        // microphone; the name is theirs, from the room, never from what was sent. "mysubs": their own subtitles off or on.
        // "subsfor": the editor switches a speaker's off or on. "mymic": they muted or unmuted themselves, so a lone voice
        // goes out without a name.
        case "say": {
          const out = sayLine(cur, { uid, name: r.joined?.[uid]?.name, text: body.text, ms: body.ms }, { stage, hostMuted: r.micMuted, now });
          if (!out.ok) throw new CommunityError(out.status, out.error);
          next = out.studio;
          break;
        }
        case "mysubs": {
          if (!stage.includes(uid)) throw new CommunityError(403, "Only people on stage are subtitled.");
          next = subsFor(cur, uid, body.off === true);
          break;
        }
        case "subsfor": {
          need(r, uid, "studio");
          const who = String(body.uid ?? "");
          if (!stage.includes(who)) throw new CommunityError(400, "That person isn't on stage.");
          next = subsFor(cur, who, body.off === true);
          logged = body.off === true ? "switch a speaker's subtitles off" : "switch a speaker's subtitles on";
          break;
        }
        case "mymic": {
          if (!stage.includes(uid)) throw new CommunityError(403, "Only people on stage have a microphone.");
          next = subsQuiet(cur, uid, body.quiet === true);
          break;
        }
        default: throw new CommunityError(400, "Unknown studio step.");
      }
    }
    next = { ...next, at: now.toISOString() };
    tx.update(ref, { ...(labelPatch ?? {}), ...(program ? { studio: next, program } : { studio: next }) });
    return next;
  });
  if (logged && seen) await logMod(db, ref.id, seen, uid, logged);
  if (program && seen) await airMoved(db, ref.id, seen, now);
  // Callers put on air took part in the show (lib/election-badge.ts).
  if (program && seen) { const r = seen as RoomDoc; await Promise.all((program as string[]).filter((u) => r.callers?.[u]?.badge && !(r.program ?? []).includes(u)).map((u) => tookPart(db, u, now))).catch(() => {}); }
  return { studio };
}

// Media Studio Pro, sound (lib/studio-mix.ts, 1C). { op: "set", patch }: the producer's mixer ("studio"): same-room mode, open
// microphones, volumes, automatic sync and the sync slider. { op: "lat", ms }: a camera's own device says how late it is; written only
// when it changes by more than MIX.latStep, so a room with 21 cameras is still written a few times a minute.
export async function mixStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>): Promise<{ mix: MixState; wrote: boolean }> {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const op = String(body.op ?? "");
  let logged = "";
  let seen: RoomDoc | null = null;
  const out = await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data() as RoomDoc | undefined;
    if (!r) throw new CommunityError(404, "That room wasn't found.");
    if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
    if (!r.pro) throw new CommunityError(409, "The sound desk is part of Media Studio Pro. Go live with Media Studio Pro to use it.");
    seen = r;
    const cur = mixOf(r);
    const seats = [r.hostUid, ...r.speakers];
    if (op === "set") {
      need(r, uid, "studio");
      const res = cleanMixPatch(cur, body.patch, seats);
      if (!res.ok) throw new CommunityError(400, res.error);
      tx.update(ref, { mix: res.mix });
      logged = "change the sound";
      return { mix: res.mix, wrote: true };
    }
    if (op === "lat") {
      if (!seats.includes(uid)) throw new CommunityError(403, "Only cameras on stage or backstage report their delay.");
      const ms = cleanLatency(body.ms);
      if (ms === null) throw new CommunityError(400, "That delay wasn't understood.");
      if (!latencyChanged(cur.lat[uid], ms)) return { mix: cur, wrote: false };
      const mix = { ...cur, lat: { ...cur.lat, [uid]: ms } };
      tx.update(ref, { [`mix.lat.${uid}`]: ms, ...(r.mix ? {} : { mix }) });
      return { mix, wrote: true };
    }
    throw new CommunityError(400, "Unknown sound step.");
  });
  if (logged && seen) await logMod(db, ref.id, seen, uid, logged);
  return out;
}

// ── Talkback (lib/talkback.ts) ──
//   on { to }       I'm talking now: a producer to "all" or the people chosen; anyone else in the team to the producers
//   off             I let go
//   cue { to, text } a producer puts big text on cameras' screens ("Go wider"); to is a uid, a list, or "all"
//   ack             the camera taps Got it
export async function talkStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date()): Promise<{ ok: true; to?: string[] }> {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const at = now.toISOString();
  return db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data() as RoomDoc | undefined;
    if (!r) throw new CommunityError(404, "That room wasn't found.");
    if (r.status !== "live") throw new CommunityError(410, "The room has ended.");
    if (!r.pro) throw new CommunityError(409, "Talkback is part of Media Studio Pro. Go live with Media Studio Pro to use it.");
    if (!inTeam(r, uid)) throw new CommunityError(403, "Only the team can use talkback.");
    switch (body.op) {
      case "on": {
        const t = talkTargets(r, uid, body.to);
        if (!t.ok) throw new CommunityError(400, t.error);
        tx.update(ref, { [`talk.${uid}`]: { to: t.to, at } });
        return { ok: true, to: t.to };
      }
      case "off":
        tx.update(ref, { [`talk.${uid}`]: FieldValue.delete() });
        return { ok: true };
      case "cue": {
        if (!producesShow(r, uid)) throw new CommunityError(403, "Only the producers send cues.");
        const text = cleanCue(body.text);
        if (!text) throw new CommunityError(400, "Choose a cue.");
        const t = talkTargets(r, uid, body.to);
        if (!t.ok) throw new CommunityError(400, t.error);
        tx.update(ref, Object.fromEntries(t.to.map((u) => [`cues.${u}`, { text, by: uid, at }])));
        return { ok: true, to: t.to };
      }
      case "ack": {
        if (!r.cues?.[uid]) return { ok: true };
        tx.update(ref, { [`cues.${uid}.ack`]: at });
        return { ok: true };
      }
      default: throw new CommunityError(400, "Unknown talkback step.");
    }
  });
}
