import type { Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { cleanRoomTitle, isProfileLiveAudience, isStageMode, type ProfileLiveAudience, type RoomDoc, type RoomMode } from "./rooms";
import { getRoomSettings, mayWatchProfileLive, posterFor, startProfileRoom, type RoomDeps } from "./rooms-server";
import { hasStaffPass } from "./staff-pass-server";
import { keptOffLists } from "./young";
import { notifyBell } from "./email";
import { sendPushToMany } from "./push-server";
import { cleanDestinations, linkedinPostUrn, onClockit } from "./live-destinations";
import { cleanChosenStreams, streamsText } from "./stream-destinations";
import { savedStreams, streamsReady } from "./stream-destinations-server";
import { linkedinLiveStatus } from "./linkedin-live-server";
import { linkScheduledLive, scheduledLiveFor } from "./cube/upcoming-server";
import { isLiveFormat } from "./live-wars";
import { cleanGameSetup, type GameSetupIn } from "./live-games";
import { rankedLives, resetRankedLives, type RankedLive } from "./live-popularity-server";
import { cleanCategory, cleanState } from "./live-popularity";
import { pictureFor } from "./picture-size-server";
import { SCREEN_NEEDS } from "./screen-link";
import { crewMemberOf } from "./studio-crew-door-server";

// 🔴 Go live from your profile (docs/GO_LIVE.md, mockups in docs/mockups/go-live): a free live with no ticket and no community, on the
// same rooms as community and paid lives (lib/rooms-server.ts). Starting one was for #NotesApp team accounts on the staff test pass
// (owner, 7 Nov 2026); since v0.255.0 it is open to every member (owner, 18 Dec 2026: "we need to enable going live for everyone"), from
// their profile, ClockIt-Na and NotesCube, while Admin → Limits → Audio rooms → "Go live" is on (goLiveCheck). Joining is for whoever the
// host lets watch: everyone signed in, their followers, or their subscribers (rooms-server mayEnter).

export const PROFILE_LIVE_GATE_TEXT = "Going live is closed for now. You can still schedule a paid live, or start a room in a community you run.";
export const LIVE_TEEN_TEXT = "Going live is for members 18 and over. Teen-mode and child accounts can still watch lives.";
export const LIVE_SUSPENDED_TEXT = "Your account can't go live right now.";
export const LIVE_BLOCKED_TEXT = "Your account can't go live right now. If you think that's a mistake, write to #NotesApp support.";
// Followers told when a live starts, at most this many (the most recent follows first); the rest find it on the profile and Live now.
export const PROFILE_LIVE_NOTIFY_MAX = 2_000;

// Who may start a live now, and why not. The order: a team account on the staff test pass always may (and skips the live limits, as
// before); a suspended account, a child or teen-mode account, or a member Trust & safety stopped from going live (liveBlocks/{uid},
// lib/live-safety-server.ts) may not; everyone else may while the "Go live" switch is on (lib/rooms.ts goLiveEveryone, on by default).
// Any trouble reading the settings counts as on, so a slow settings read never shuts everyone out; the other checks still run.
export type GoLiveCheck = { ok: true } | { ok: false; why: string };
export async function goLiveCheck(db: Firestore, uid: string, now = new Date()): Promise<GoLiveCheck> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  if (u.suspended === true) return { ok: false, why: LIVE_SUSPENDED_TEXT };
  if (u.kid === true || u.teen === true || uid.startsWith("kid_")) return { ok: false, why: LIVE_TEEN_TEXT };
  if ((await db.doc(`liveBlocks/${uid}`).get()).exists) return { ok: false, why: LIVE_BLOCKED_TEXT };
  if (await hasStaffPass(db, uid, now, u)) return { ok: true };
  const settings = await getRoomSettings(db).catch(() => null);
  if (settings && settings.goLiveEveryone === 0) return { ok: false, why: PROFILE_LIVE_GATE_TEXT };
  return { ok: true };
}
export async function mayStartProfileLive(db: Firestore, uid: string, now = new Date()): Promise<boolean> {
  return (await goLiveCheck(db, uid, now)).ok;
}

// guests: whether people without an account can watch an Everyone live (docs/GUEST_LIVES.md; on unless the host says no).
// destinations: { cube?, clockit?, linkedin? } (lib/live-destinations.ts): where else it goes out (ClockIt-Na unless clockit is false); linkedinPost: the LinkedIn live's post link, for its
// comments. LinkedIn is honoured only when it's connected (lib/linkedin-live-server.ts), and a LinkedIn live is always recorded (the recorder
// is what sends it to LinkedIn). NotesCube needs an Everyone live (NotesCube is public).
// format: the kind of live chosen on ClockIt-Na (lib/live-wars.ts: solo, fans, taps, goal, game); Fan wars and a Gifting challenge need gifts on.
// game: with format "game", the game the host streams (lib/live-games.ts: { id, mode, pip, variant }), started as the live opens.
// category, state: where it stands on the popularity board (lib/live-popularity.ts): the state only when the host asked to be ranked there.
// scheduled: a NotesCube scheduled live this live is (lib/cube/upcoming-server.ts): it goes out to NotesCube for Everyone, its cover is the
// poster unless the host picked another, its title is the default, and its page sends people into the live.
export type ProfileLiveInput = { title?: unknown; audience?: unknown; stageMode?: unknown; mods?: unknown; gifts?: unknown; record?: unknown; notify?: unknown; guests?: unknown; poster?: { source?: unknown; url?: unknown }; destinations?: unknown; streams?: unknown; linkedinPost?: unknown; scheduled?: unknown; format?: unknown; game?: unknown; category?: unknown; state?: unknown };

export async function startProfileLive(db: Firestore, uid: string, input: ProfileLiveInput, now = new Date(), deps?: RoomDeps, tell = tellFollowers): Promise<{ id: string; mode: RoomMode; note?: string; recording?: boolean; told?: number }> {
  const gate = await goLiveCheck(db, uid, now);
  if (!gate.ok) throw new CommunityError(403, gate.why);
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const hostUsername = String(u.username ?? "");
  if (!hostUsername) throw new CommunityError(400, "Choose a username first (Edit profile).");
  const scheduled = input.scheduled ? await scheduledLiveFor(db, uid, input.scheduled, now).catch((e: Error & { status?: number }) => { throw new CommunityError(e.status ?? 400, e.message); }) : null;
  const title = cleanRoomTitle(scheduled && !String(input.title ?? "").trim() ? scheduled.title : input.title);
  if (title.length < 3) throw new CommunityError(400, "Give your live a title, like Sunday chat.");
  const audience: ProfileLiveAudience = scheduled ? "everyone" : isProfileLiveAudience(input.audience) ? input.audience : "everyone";
  // Only for a screen at an event: nothing about it goes anywhere else, whatever else was chosen.
  if (audience === "screen") {
    if (!(await pictureFor(db, uid, undefined, now, "screen"))) throw new CommunityError(403, SCREEN_NEEDS);
    input = { ...input, notify: false, gifts: false, record: false, destinations: { clockit: false }, streams: [], format: undefined, game: undefined, category: undefined };
  }
  const notify = input.notify !== false;
  // The poster: the profile picture unless they chose another (and none, rather than an error, when they have no picture yet). A scheduled
  // live's cover unless they chose another.
  const src = input.poster?.source;
  const poster = scheduled && (!src || src === "profile") ? String(scheduled.thumbnail ?? "") : !src || src === "profile" ? String(u.avatar ?? "") : await posterFor(db, uid, src, input.poster?.url);
  const dest = { ...cleanDestinations(input.destinations, linkedinLiveStatus().stream), ...(scheduled ? { cube: true } : {}) };
  if (dest.cube && audience !== "everyone") throw new CommunityError(400, "A live on NotesCube is for everyone: choose Everyone, or leave NotesCube off.");
  const postUrn = dest.linkedin ? linkedinPostUrn(input.linkedinPost) : null;
  // Facebook, YouTube or another stream address (lib/stream-destinations.ts): only channels the host saved a key for, and only once our
  // recorder is running. The recorder is what sends them, so the live is recorded.
  const streams = Array.isArray(input.streams) && input.streams.length ? cleanChosenStreams(input.streams, await savedStreams(db, uid), streamsReady().ready) : [];
  const format = isLiveFormat(input.format) ? input.format : undefined;
  if ((format === "fans" || format === "goal") && input.gifts === false) throw new CommunityError(400, "Fan wars and a Gifting challenge need gifts on.");
  const category = cleanCategory(input.category), state = audience === "everyone" ? cleanState(input.state) : undefined;
  const game = format === "game" ? cleanGameSetup(input.game && typeof input.game === "object" ? input.game as GameSetupIn : null) : null;
  if (game && !game.ok) throw new CommunityError(400, game.error);
  const r = await startProfileRoom(db, uid, {
    title, poster, record: input.record === true || dest.linkedin || streams.length > 0, ...(format ? { format } : {}),
    profile: {
      audience, hostUsername, gifts: input.gifts !== false, notified: notify, ...(audience === "everyone" ? { guests: input.guests !== false } : {}),
      ...(dest.cube ? { cube: true } : {}), clockit: dest.clockit, ...(category ? { category } : {}), ...(state ? { state } : {}), ...(dest.linkedin ? { linkedin: postUrn ? { postUrn, since: now.getTime() - 5 * 60_000 } : {} } : {}), ...(streams.length ? { streams } : {}),
    },
  }, now, deps, { stageMode: isStageMode(input.stageMode) ? input.stageMode : "approve", mods: input.mods });
  // Stream a game: the game goes on the room as it opens (a vs game waits for the host to invite someone on stage).
  if (game?.ok) {
    const { startGame } = await import("./live-games-server");
    await startGame(db, uid, r.id, game.setup, now);
  }
  let told = 0;
  if (notify) told = await tell(db, { roomId: r.id, hostUid: uid, hostUsername, hostName: String(u.displayName || hostUsername), title, audience }).catch((e) => { console.error("[profile-live] telling followers", e); return 0; });
  // Its NotesCube page now sends people into the live, and people who asked for a reminder (and don't follow the host) hear it's on.
  if (scheduled) told += await linkScheduledLive(db, scheduled, r.id, hostUsername, now).catch((e) => { console.error("[profile-live] scheduled live", e); return 0; });
  // The recorder is what sends a live to Facebook, YouTube or another address: if this live isn't recorded (the plan, or the recorder
  // couldn't be asked), say so rather than let the host think it went out.
  if (streams.length && !r.recording) return { ...r, told, note: `${r.note ? `${r.note} ` : ""}So it isn't going out to ${streamsText(streams)}.`.trim() };
  return { ...r, told };
}

// The bell (and a push, where they turned it on) to the host's followers: the most recent PROFILE_LIVE_NOTIFY_MAX. A subscribers-only live
// tells only followers who subscribe. Never blocks the live.
export async function tellFollowers(db: Firestore, l: { roomId: string; hostUid: string; hostUsername: string; hostName: string; title: string; audience: ProfileLiveAudience }): Promise<number> {
  const snap = await db.collection("follows").where("username", "==", l.hostUsername).limit(PROFILE_LIVE_NOTIFY_MAX).get();
  const uids = snap.docs.map((d) => String(d.data().followerUid ?? "")).filter((x) => x && x !== l.hostUid);
  const href = `/live/${l.roomId}`;
  const message = `${l.hostName} (@${l.hostUsername}) is live: ${l.title}`;
  const told: string[] = [];
  for (let i = 0; i < uids.length; i += 50) {
    await Promise.all(uids.slice(i, i + 50).map(async (uid) => {
      if (l.audience === "subscribers" && !(await mayWatchProfileLive(db, { audience: "subscribers", hostUsername: l.hostUsername, gifts: true, notified: true }, uid))) return;
      await notifyBell({ uid, type: "event", linkHref: href, message }).catch(() => {});
      told.push(uid);
    }));
  }
  // The phones in one go: Firebase Cloud Messaging sends to up to 500 devices a request (lib/push-server.ts sendPushToMany).
  await sendPushToMany(db, told, { title: `🔴 ${l.hostName} is live`, body: l.title, url: href }).catch(() => 0);
  return told.length;
}

// ── Finding lives ──
export type LiveCard = { id: string; title: string; hostUid: string; hostName: string; hostUsername: string; hostAvatar: string; poster: string; watching: number; startedAt: string; audience: ProfileLiveAudience;
  // Voice only right now: no camera is up on the stage (videoOn is empty), so it shows its poster (cover) with an "Audio" badge (owner,
  // 3 Dec 2026: "the NotesCube content and LIVE can also be audio with cover image").
  audio: boolean;
  // Goes out to ClockIt-Na (lib/live-destinations.ts onClockit): ClockIt-Na lists only these.
  clockit: boolean;
  // Popularity (lib/live-popularity.ts), in the lists of lives on now: its points, its place among them, and whether it's shown as Rising.
  points?: number; place?: number; rising?: boolean; category?: string; state?: string;
  // Near you (lib/member-place.ts): the country and state the host shows on their profile, never the city, never a teen's.
  hostPlace?: { country: string; state?: string } };
export const cardOf = (id: string, r: RoomDoc, avatar: string): LiveCard => ({
  id, title: r.title, hostUid: r.hostUid, hostName: r.hostName, hostUsername: r.profile!.hostUsername, hostAvatar: avatar, poster: r.poster ?? "",
  watching: Math.max(r.listening ?? 0, Object.keys(r.joined ?? {}).length), startedAt: r.createdAt, audience: r.profile!.audience,
  audio: Object.keys(r.videoOn ?? {}).length === 0, clockit: onClockit(r.profile),
  ...(r.profile!.category ? { category: r.profile!.category } : {}), ...(r.profile!.state ? { state: r.profile!.state } : {}),
});
export const rankedCard = (l: RankedLive): LiveCard => ({ ...cardOf(l.id, l.r, l.avatar), ...(l.points > 0 ? { points: l.points, place: l.place } : {}), ...(l.rising ? { rising: true } : {}) });
export async function avatars(db: Firestore, uids: string[]): Promise<Record<string, { avatar: string; hidden: boolean }>> {
  if (!uids.length) return {};
  const docs = await db.getAll(...uids.map((u) => db.doc(`users/${u}`)));
  return Object.fromEntries(docs.map((d) => [d.id, { avatar: String(d.data()?.avatar ?? ""), hidden: keptOffLists((d.data() ?? {}) as Record<string, unknown>) || d.data()?.suspended === true }]));
}

// Live now (the feed, Explore, ClockIt-Na and Notes Live): public profile lives on right now, the most popular first (lib/live-popularity.ts;
// by how many are watching when the points are off or nobody has any). Members kept off lists (teen mode) are left out.
// Read at most every 15 seconds on each server (lib/live-popularity-server.ts rankedLives).
export async function liveNow(db: Firestore, limit = 20, now = Date.now()): Promise<LiveCard[]> {
  return (await rankedLives(db, now)).slice(0, limit).map(rankedCard);
}
export const resetLiveNowCache = resetRankedLives;
// The host's place for Near you, added to each live on now: country and state only.
export async function withHostPlaces(db: Firestore, lives: LiveCard[]): Promise<LiveCard[]> {
  const uids = Array.from(new Set(lives.map((l) => l.hostUid))).filter(Boolean);
  if (!uids.length) return lives;
  const docs = await db.getAll(...uids.map((u) => db.doc(`users/${u}`)));
  const by = new Map(docs.map((d) => {
    const u = d.data() ?? {}, p = u.place as { country?: string; state?: string } | undefined;
    return [d.id, u.teen === true || u.kid === true || !p?.country ? undefined : { country: p.country, ...(p.state ? { state: p.state } : {}) }];
  }));
  return lives.map((l) => (by.get(l.hostUid) ? { ...l, hostPlace: by.get(l.hostUid) } : l));
}

// The live a member is in right now from their profile, if this viewer may watch it (the LIVE ring and Join the live on the profile).
export async function profileLiveOf(db: Firestore, hostUsername: string, viewerUid: string | null): Promise<(LiveCard & { canJoin: boolean }) | null> {
  const u = await db.collection("usernames").doc(hostUsername.toLowerCase()).get();
  const hostUid = String(u.data()?.uid ?? "");
  if (!hostUid) return null;
  const snap = await db.collection("communityRooms").where("hostUid", "==", hostUid).where("status", "==", "live").limit(5).get();
  const d = snap.docs.find((x) => { const p = (x.data() as RoomDoc).profile; return !!p && (p.audience !== "screen" || viewerUid === hostUid); }); // one for an event's screen shows nobody a LIVE ring
  if (!d) return null;
  const r = d.data() as RoomDoc;
  const canJoin = !!viewerUid && (viewerUid === hostUid || (await mayWatchProfileLive(db, r.profile!, viewerUid)));
  // Followers- or subscribers-only lives still show as live to others (canJoin false), so they can follow or subscribe.
  const av = await avatars(db, [hostUid]);
  return { ...cardOf(d.id, r, av[hostUid]?.avatar ?? ""), canJoin };
}

// The lobby of one live (/live/[id]): what anyone may know before joining.
export async function profileLiveLobby(db: Firestore, id: string, viewerUid: string | null): Promise<{ live: LiveCard; status: "live" | "ended"; canJoin: boolean; host: boolean } | null> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
  const doc = await db.doc(`communityRooms/${id}`).get();
  const r = doc.data() as RoomDoc | undefined;
  if (!r?.profile) return null;
  const host = viewerUid === r.hostUid;
  const team = r.profile.audience === "screen" && !host && !!viewerUid && (!!r.mods?.[viewerUid] || !!(await crewMemberOf(db, r.hostUid, viewerUid)));
  if (r.profile.audience === "screen" && !host && !team) return null; // not there, to anyone outside the team
  const canJoin = r.status === "live" && !!viewerUid && (host || team || !!r.mods?.[viewerUid] || (await mayWatchProfileLive(db, r.profile, viewerUid)));
  const av = await avatars(db, [r.hostUid]);
  return { live: cardOf(id, r, av[r.hostUid]?.avatar ?? ""), status: r.status, canJoin, host };
}

// ── When it ends: the host's summary (screen 6) ──
// guests: the most guests at once is not kept, so this is the guests watching when the summary is read; guestJoins and guestSignIns: guests
// who joined #NotesApp, or signed in, from this live (docs/GUEST_LIVES.md).
export type LiveSummary = { guests: number; guestJoins: number; guestSignIns: number; id: string; title: string; hostUsername: string; status: "live" | "ended"; minutes: number; joined: number; peak: number; giftKobo: number; gifts: number; topGifters: { name: string; kobo: number }[]; newFollowers: number | null; recorded: boolean; cubeVideoId?: string };
export async function profileLiveSummary(db: Firestore, uid: string, id: string): Promise<LiveSummary> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new CommunityError(404, "That live wasn't found.");
  const ref = db.doc(`communityRooms/${id}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r?.profile) throw new CommunityError(404, "That live wasn't found.");
  if (r.hostUid !== uid) throw new CommunityError(403, "Only the host sees the summary.");
  const end = r.endedAt ?? new Date().toISOString();
  const [people, gifts] = await Promise.all([
    ref.collection("people").count().get().then((c) => c.data().count).catch(() => 0),
    db.collection("gifts").where("liveId", "==", id).limit(2_000).get(),
  ]);
  const by = new Map<string, number>();
  let giftKobo = 0;
  for (const g of gifts.docs) {
    const x = g.data();
    giftKobo += Number(x.amountKobo ?? 0);
    const who = x.anonymous ? "Someone" : String(x.senderName || "Someone");
    by.set(who, (by.get(who) ?? 0) + Number(x.amountKobo ?? 0));
  }
  // New followers while it was on (follows: username + followedAt; needs the index in firestore.indexes.json, so null until it's deployed).
  const newFollowers = await db.collection("follows").where("username", "==", r.profile.hostUsername).where("followedAt", ">=", r.createdAt).where("followedAt", "<=", end).count().get()
    .then((c) => c.data().count).catch(() => null);
  // A live sent to NotesCube: the private NotesCube video its replay was saved as, once it is (lib/live-recording-server.ts replayToCube).
  const cubeVideoId = r.profile.cube && r.recording?.rid ? String((await db.doc(`roomRecordings/${r.recording.rid}`).get()).data()?.cubeVideoId ?? "") : "";
  return {
    id, title: r.title, hostUsername: r.profile.hostUsername, status: r.status, minutes: Math.max(1, Math.round((Date.parse(end) - Date.parse(r.createdAt)) / 60_000)),
    joined: Math.max(people + 1, r.peak ?? 1), peak: r.peak ?? 1, giftKobo, gifts: gifts.size,
    topGifters: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, kobo]) => ({ name, kobo })),
    newFollowers, recorded: !!r.recording, ...(cubeVideoId ? { cubeVideoId } : {}),
    guests: r.status === "live" ? r.guests ?? 0 : 0, guestJoins: r.guestJoins ?? 0, guestSignIns: r.guestSignIns ?? 0,
  };
}
