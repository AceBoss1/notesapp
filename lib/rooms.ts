// Audio rooms in a community (owner, 22 Oct 2026: "Clubhouse style … host appoints a few who can turn on mic, 4 max at any time, others just
// listen"). Admins and moderators host; the host brings up to ROOM_SPEAKERS_MAX members on stage; everyone else listens and can raise a hand.
// Recording only when the host switches it on before going live (lib/live-recording.ts, v0.128.0); everyone is told.
//
// How the sound travels. Each room keeps the `mode` it opened with, so switching the relay on or off never changes a room already open.
// - "p2p" (phone to phone): everyone on stage (the host and the speakers) connects straight to everyone else on stage, like a group call.
//   Each listener connects only to the host, whose phone mixes the stage into one stream and sends it on. That keeps listeners' data low but
//   puts the host's phone in the middle, so a room holds the p2pListeners setting (ROOM_LISTENERS_MAX_P2P by default).
// - "relay" (v0.124.0): the Cloudflare Realtime relay (an SFU). The host and each speaker send their microphone once to Cloudflare; everyone
//   in the room (the stage too) receives the other stage microphones from there, so a room holds the relayListeners setting (500 by
//   default). New rooms use it when CLOUDFLARE_REALTIME_APP_ID and CLOUDFLARE_REALTIME_APP_TOKEN are set and the relayOn switch (Admin →
//   Limits → Audio rooms) is on. The browser never sees the token: it sends its offers and answers to /api/community/rooms, which checks
//   who may send (host and speakers) and who may receive (anyone in the room) and talks to Cloudflare (lib/rooms-relay-server.ts).
//
// communityRooms/{id}: the room (written only by the server). communityRooms/{id}/links/{auto}: one phone-to-phone connection between two
// people in it, with the offer, the answer and their connection candidates, readable and writable only by those two (firestore.rules).
// communityRooms/{id}/relay/{uid}: each person's Cloudflare session id and microphone track (relay rooms), server-only.
//
// Who is here, at scale (relay rooms): a Firestore document takes about one write a second, so hundreds of listeners can't all beat into
// the room doc. In a relay room the room doc holds only the stage (`joined` = the host and speakers, with their heartbeats), the raised
// hands, and a listener count; each listener has communityRooms/{id}/people/{uid} (server-written, readable only by that person), which
// their heartbeat updates. The count is re-counted from people at most every ROOM_COUNT_EVERY_MS by whichever server handles a join, beat
// or leave first (claimed in a transaction, so one recount per window), which keeps the room doc to a handful of writes a minute. Listeners'
// screens read the stage and the count, and open a paged "People here" list. The room chat goes through the server in relay rooms, with
// slow mode once the room passes the chatSlowAbove setting. Phone-to-phone rooms work as before (everyone in `joined`).

import { hasConsented, type RoomRecordingState } from "./live-recording";
import type { RoomFacebook, RoomLinkedIn, RoomYouTube } from "./live-destinations";
import type { StreamKind } from "./stream-destinations";

import { micLive } from "./studio-mix";
export const ROOM_SPEAKERS_MAX = 4; // on stage besides the host
export const ROOM_LISTENERS_MAX_P2P = 20;
export const ROOM_BEAT_MS = 20_000;
export const ROOM_COUNT_EVERY_MS = 15_000; // relay rooms: the listener count on the room doc is refreshed at most this often
export const ROOM_PEOPLE_PAGE = 50;
export const ROOM_GONE_MS = 60_000;
export const ROOM_TITLE_MAX = 80;
// The room's chat (owner, 22 Oct 2026): everyone in the room can type while it's on: questions, amens, links. It lives in
// communityRooms/{id}/chat, written by the people in the room (firestore.rules checks it's them, with their own name and picture), and
// goes when the room ends. The host (or a moderator of the community) can take a message down.
export const ROOM_CHAT_MAX = 500;
// ev: a line about what happened in the live (lib/room-events-server.ts), written by our server with no sender: shown in the chat as a
// divider, like the day lines in Messages (owner, 7 Nov 2026).
// teen: sent by a member in teen mode in a live people without an account can watch; never shown to them (lib/live-guests.ts).
// src: where it was typed, in a live that goes out to more than #NotesApp (lib/live-destinations.ts): "cube" on NotesCube, "clockit" in a
// live opened from ClockIt-Na, "linkedin" a
// LinkedIn comment brought in by our server; none is #NotesApp.
export type RoomChat = { from: string; name: string; avatar: string; text: string; at: string; ev?: RoomEventKind; teen?: boolean; src?: "cube" | "clockit" | "linkedin" | "youtube" | "facebook" };
// battle: a live war or gifting challenge started, reached its goal or ended (lib/live-wars-server.ts). game: a streamed game started or
// ended (lib/live-games-server.ts).
export const ROOM_EVENT_KINDS = ["join", "share", "like", "gift", "follow", "burst", "slow", "battle", "game"] as const;
export type RoomEventKind = (typeof ROOM_EVENT_KINDS)[number];

export type RoomMode = "p2p" | "relay";
export type RoomPerson = { name: string; avatar: string; at: string; seen: string };
export type RoomDoc = {
  cid: string; communityName: string; title: string; hostUid: string; hostName: string;
  speakers: string[]; hands: Record<string, string>; joined: Record<string, RoomPerson>;
  status: "live" | "ended"; mode: RoomMode; createdAt: string; endedAt?: string; peak?: number;
  // The host stepped away (hostHere): when they left. Cleared when they come back; the live ends after hostAwayMinutes.
  away?: string;
  // Relay rooms: who is sending their microphone to the relay now (uid → when it went up; a new time means "pull it again"). Written by the
  // server only after it has checked they are on stage.
  published?: Record<string, string>;
  // Why a room the host wanted on the relay runs phone to phone instead (shown to the host).
  note?: string;
  // Relay rooms: the listeners here (counted from people/, at most every ROOM_COUNT_EVERY_MS), when, and the chat's slow mode in seconds
  // (0 = off). handInfo: the name and picture of each raised hand, since listeners aren't in `joined`.
  listening?: number; countedAt?: string; chatSlow?: number;
  handInfo?: Record<string, { name: string; avatar: string }>;
  // Recording (lib/live-recording.ts): set when the room starts recorded; consent: who agreed to speak on the record (uid → when).
  recording?: RoomRecordingState; consent?: Record<string, string>;
  // A recorded profile live on ClockIt-Na: how busy its chat was, per `step` seconds from `from`, kept when it ends (the chat itself is
  // deleted then) to pick its highlight (lib/live-highlights.ts activityMarks).
  highlightMarks?: { from: string; step: number; w: number[] };
  // Relay rooms opened while the live-rooms worker is on (v0.127.0, lib/live-rooms.ts): the chat, the live count, raised hands and stage
  // signals go over a WebSocket to the room's Durable Object; edgeAt is when the worker last reported the count (it then sets listening).
  edge?: boolean; edgeAt?: string;
  // A top-three fan of the host arriving or leaving (lib/fans-server.ts liveEntrance): the latest one, played on every screen.
  entrance?: import("./fans").Entrance;
  // Live mode (lib/rooms-live.ts), relay rooms: whose camera is up now (uid → when it went up; a new time means "pull it again"),
  // whether the host lets speakers turn video on, and the poster everyone sees while video is off (a picture URL, never video).
  // Server-written, like the rest of the room. videoUsedMs: the video minutes this live used, written when it ends (for replays, 2c).
  videoOn?: Record<string, string>; stageVideo?: boolean; poster?: string; videoUsedMs?: number;
  // The NotesApp Sounds song the host is playing into the live now (lib/songs.ts), for the "Now playing" line. The sound itself is in
  // the host's microphone mix, so it reaches listeners (and the recording) like their voice does.
  song?: { id: string; at: string };
  // The host's @username and whether they take paid sessions (publisherSettings session.enabled), so "Book a session" stays in view.
  hostUsername?: string; hostBooks?: boolean;
  // Opened by a #NotesApp team member while the staff test pass was on (lib/staff-pass.ts): no listener cap below the hard ceiling and no
  // video-minutes budget, for as long as the pass stays on.
  staffPass?: boolean;
  // The stage (v0.139.0, lib/rooms.ts "Stage seats"): how people come up (stageModeOf: rooms from before have none and work as Approve),
  // the moderators the host named for this live, invitations waiting for an answer, and speakers whose microphone a host or moderator
  // turned off (they can't turn it back on; on the relay their sound isn't forwarded at all). All server-written.
  stageMode?: StageMode; mods?: Record<string, RoomModInfo>; invites?: Record<string, RoomInvite>; micMuted?: Record<string, string>;
  // Media Studio Pro (v0.331.0, docs/MEDIA_STUDIO_PRO.md 1B): a live that went on air from a show. pro: up to PRO_SEATS_MAX camera seats
  // besides the host. program: who is in the picture now (at most PRO_ON_AIR_MAX); everyone else with a seat waits backstage, seen and
  // heard only by the host and the editors. Server-written by studioStep "take".
  pro?: boolean; program?: string[];
  // camCode: the QR code a producer shows for phone cameras (PRO_CAM_CODE_MS). cams: camera-only seats (uid → when): the phone sends
  // picture and sound and shows nothing of the controls.
  camCode?: { code: string; at: string; by: string }; cams?: Record<string, string>;
  // Callers (lib/studio-crew.ts). line: who may join the waiting line, and how many wait (the people themselves are in line/{uid}, server
  // only). callers: people brought up from the line, and how they came in (sound, video or both). inputs: extra seats for a producer's own
  // devices (a WhatsApp tab, a drone's screen, a phone line): the seat's id is not a member's uid, and owner is the member it belongs to.
  line?: { open: import("./studio-crew").LineOpen; n: number; at?: string; safety?: boolean }; // safety: callers are asked how it is where they are
  callers?: Record<string, import("./studio-crew").RoomCaller>;
  inputs?: Record<string, import("./studio-crew").RoomInput>;
  // The producer's sound (lib/studio-mix.ts, 1C): same-room mode, volumes, sync. Server-written by studioStep "mix" and "lat".
  mix?: import("./studio-mix").MixState;
  // Camera labels for the production team (studioStep "label"): viewers see only the picture.
  camLabels?: Record<string, { label: string; at: string; by: string }>;
  // Talkback (lib/talkback.ts): who is talking to whom right now, and each camera's latest cue. The team only; viewers never get either.
  talk?: import("./talkback").TalkState;
  cues?: import("./talkback").CueState;
  // Sharper picture (lib/picture-size.ts): sharp: set while this live's account is approved; sharpSeats[uid] false: that camera is held to
  // 480p; camSize: what each camera is really sending; saver: every viewer is on 480p for now; wideAt: an approved 1080p screen is watching.
  sharp?: import("./picture-size").Approved; sharpSeats?: Record<string, boolean>; camSize?: Record<string, number>;
  saver?: import("./picture-size").Saver; wideAt?: string;
  // Every camera's own recording (lib/camera-recordings.ts): switched on by a producer, kept on our server or on each phone.
  camRec?: import("./camera-recordings").CamRecSetting;
  // pinned: the message or announcement at the top of the chat. consentAsk: a moderator reminded a speaker to agree to the recording.
  pinned?: RoomPin | null; consentAsk?: Record<string, string>;
  // A member's own paid live (v0.141.0, lib/live-tickets.ts): hosted by the member, not a community (cid and communityName are ""). Only
  // ticket holders, the host and the moderators the host named come in; the community's moderators have no powers here (isMemberLive).
  // record: the host's recording choice (a "safety" recording is never offered as a replay).
  paid?: { eventId: string; record: "off" | "safety" | "replay" }; // record: lib/live-tickets.ts LiveRecordChoice
  // A free live from the member's own profile (v0.152.0, docs/GO_LIVE.md, lib/profile-lives-server.ts): no ticket and no community. Who can
  // come in: everyone signed in, the host's followers, or their subscribers. gifts: whether gifts can be sent in it. notified: followers
  // were sent a bell. Like a paid live, only the moderators the host names moderate.
  // guests: whether people without an account can watch (docs/GUEST_LIVES.md; only for an Everyone live; absent means yes).
  // meetingId: a meeting's room (lib/meetings-server.ts startMeetingRoom): only the host and people with a seat get in.
  // cube / clockit / linkedin: where else the live goes out (lib/live-destinations.ts, docs/CUBE_LIVE.md). clockit false: the host unticked
  // ClockIt-Na (missing counts as on). streams: Facebook, YouTube or another stream address the host chose (lib/stream-destinations.ts,
  // docs/MEDIA_STUDIO_PRO.md): only the kinds, never the keys.
  // category, state: chosen by the host as they go live, for the popularity board (lib/live-popularity.ts); state only when they ask for it.
  valentine?: boolean; // entered in the Valentine creator challenge (lib/valentine-server.ts): who watched, liked and chatted is kept when it ends
  // #1MillionNairaNotesAppChallenge (lib/challenge-server.ts): whether this is a challenge live (decided on the host's first beat),
  // when it was last counted, the viewers counted so far (and the raw number watching long enough), and the count after it ends.
  challenge?: boolean; challengeAt?: string; challengeCount?: number; challengeRaw?: number; challengeBar?: number; challengeByGift?: number; challengeFinal?: "due" | "done";
  profile?: { audience: ProfileLiveAudience; hostUsername: string; gifts: boolean; notified: boolean; guests?: boolean; meetingId?: string; cube?: boolean; clockit?: boolean; linkedin?: RoomLinkedIn; youtube?: RoomYouTube; facebook?: RoomFacebook; streams?: StreamKind[]; category?: string; state?: string };
  // Guests watching now (counted from guests/, like listening) and when; guestJoins: guests who joined #NotesApp from this live, and
  // guestSignIns: guests who signed in to an account they already had.
  guests?: number; guestsCountedAt?: string; guestJoins?: number; guestSignIns?: number;
  // ❤️ likes in this live, one per person (lib/room-events-server.ts).
  likes?: number;
  // Notes Live Studio (v0.177.0, lib/studio.ts): the broadcast graphics every screen draws over the live. Server-written.
  studio?: import("./studio").StudioState;
  // ClockIt-Na live wars (v0.286.0, lib/live-wars.ts): the kind of live chosen when going live from ClockIt-Na (Just me, Fan wars, Tap
  // wars, Gifting challenge), and the round now running or last finished (scores, top fans, timer, result). Server-written.
  format?: import("./live-wars").LiveFormat;
  battle?: import("./live-wars").LiveBattle | null;
  // Stream a game (v0.289.0, lib/live-games.ts): the game the host is streaming (format "game"): which, the mode, the players, the moves
  // so far, the vote on the host's move and the result. Server-written.
  game?: import("./live-games").RoomGame | null;
};
// screen: nobody online, only the event's own screen (lib/screen-link.ts) and the team. For accounts approved for 1080p screens.
export const PROFILE_LIVE_AUDIENCES = ["everyone", "followers", "subscribers", "screen"] as const;
export type ProfileLiveAudience = (typeof PROFILE_LIVE_AUDIENCES)[number];
export const isProfileLiveAudience = (v: unknown): v is ProfileLiveAudience => (PROFILE_LIVE_AUDIENCES as readonly unknown[]).includes(v);
export const PROFILE_AUDIENCE_LABEL: Record<ProfileLiveAudience, string> = { everyone: "Everyone", followers: "Followers", subscribers: "Subscribers", screen: "Only a screen at an event" };
// A member's own live (today: a paid live) rather than a community live. In it only the moderators the host names moderate (owner,
// 5 Nov 2026); the community's own moderators get nothing.
export const isMemberLive = (r: Pick<RoomDoc, "paid" | "cid" | "profile">) => !!r.paid || !!r.profile || !r.cid;
// ── Stage seats (owner, 4 Nov 2026) ──
// The host picks a stage mode and can change it during the live (only the host does):
// - "solo": nobody asks to come up: no raised hands, no + on the empty seats (the host and moderators can still invite someone).
// - "approve": a listener asks for a seat (the + on an empty seat, or the raised hand: the same request); the host or a moderator says yes.
// - "open": a listener taps + on an empty seat and is on stage at once, while there is a seat. Recording consent still comes first in a
//   recorded room (canPush), a room ban or a community ban keeps them off, and a member in teen mode asks instead (the host or a
//   moderator lets them up), so a teen is never pulled in front of a crowd by one tap.
// Moderators for the live: chosen by the host when the room starts or during it (the community's moderators and admins, and anyone in
// the community they name), each with the permissions the host ticks (MOD_PERMS; the presets Basic and Full). The host holds every
// permission. A moderator never acts against the host, nor against another moderator whose permissions aren't a strict part of their own
// (mayActOn), and only the host names moderators or changes their permissions. Every moderator action is logged on the room (modLog).
// The stage powers: approve requests, invite anyone in the room (who accepts or declines), bring a speaker down, and turn a speaker's
// microphone off (micMuted).
export type StageMode = "solo" | "approve" | "open";
export const STAGE_MODES: { id: StageMode; label: string; hint: string }[] = [
  { id: "solo", label: "Solo", hint: "Only you on stage. Nobody can ask to come up; you and your moderators can still invite someone." },
  { id: "approve", label: "Approve", hint: "People ask for a seat; you or a moderator lets them up." },
  { id: "open", label: "Open", hint: "Anyone tapping + on an empty seat comes straight up, while there is a seat (members in teen mode ask instead)." },
];
export const isStageMode = (v: unknown): v is StageMode => v === "solo" || v === "approve" || v === "open";
export const stageModeOf = (r: Pick<RoomDoc, "stageMode">): StageMode => (isStageMode(r.stageMode) ? r.stageMode : "approve");
export const ROOM_MODS_MAX = 10;
export type ModPerm = "approve" | "invite" | "down" | "mic" | "camera" | "chatRemove" | "chatMute" | "ban" | "mode" | "slow" | "pin" | "poster" | "video" | "consent" | "studio" | "onair" | "end";
export const MOD_PERMS: { id: ModPerm; label: string }[] = [
  { id: "approve", label: "Approve stage requests" },
  { id: "invite", label: "Invite people on stage" },
  { id: "down", label: "Bring speakers down" },
  { id: "mic", label: "Turn speakers' microphones off and on" },
  { id: "camera", label: "Turn a speaker's camera off" },
  { id: "chatRemove", label: "Remove chat messages" },
  { id: "chatMute", label: "Mute someone in the chat" },
  { id: "ban", label: "Remove someone from this live" },
  { id: "mode", label: "Change the stage mode (Solo, Approve, Open)" },
  { id: "slow", label: "Set the chat's slow mode" },
  { id: "pin", label: "Pin a message or announcement" },
  { id: "poster", label: "Change the poster" },
  { id: "video", label: "Let speakers use video, or take the room back to audio" },
  { id: "consent", label: "Remind speakers to agree to the recording" },
  // Notes Live Studio (lib/studio.ts): an editor runs the graphics; a moderator puts viewers' comments on air.
  { id: "studio", label: "Run the studio: layout, logo, lower third, ticker, subtitles, clips" },
  { id: "onair", label: "Put viewers' comments on air" },
  { id: "end", label: "End the live" },
];
export const ALL_MOD_PERMS: ModPerm[] = MOD_PERMS.map((p) => p.id);
export const MOD_PRESETS: { id: "basic" | "full" | "editor"; label: string; perms: ModPerm[] }[] = [
  { id: "basic", label: "Basic", perms: ["approve", "invite", "down", "mic", "chatRemove"] },
  { id: "full", label: "Full", perms: ALL_MOD_PERMS.filter((p) => p !== "end") }, // ending the live stays with the host unless ticked
  // The studio's editor (lib/studio.ts): the graphics and the comments on air, with no say over people.
  { id: "editor", label: "Editor", perms: ["pin", "poster", "studio", "onair"] },
];
export const BASIC_PERMS = MOD_PRESETS[0].perms;
// The community's own moderators (not named for this live) keep the chat powers they had: remove, mute in the chat, remove from the live.
// Owner, 5 Nov 2026: only in a live hosted as a community live. In a member's own live (a paid live, v0.141.0: isMemberLive), the
// community's moderators get nothing unless the host names them.
export const COMMUNITY_MOD_PERMS: ModPerm[] = ["chatRemove", "chatMute", "ban"];
export const isModPerm = (v: unknown): v is ModPerm => typeof v === "string" && (ALL_MOD_PERMS as string[]).includes(v);
// What the host sent for one moderator: known permissions, in the list's order; not a list at all: the Basic preset.
export const cleanPerms = (v: unknown): ModPerm[] => (Array.isArray(v) ? ALL_MOD_PERMS.filter((p) => v.includes(p)) : [...BASIC_PERMS]);
// Someone's permissions in this room: the host every one; a named moderator theirs; anyone else none.
export const permsOf = (r: Pick<RoomDoc, "hostUid" | "mods">, uid: string): ModPerm[] =>
  uid === r.hostUid ? ALL_MOD_PERMS : r.mods?.[uid] ? cleanPerms(r.mods[uid].perms) : [];
export const roomCan = (r: Pick<RoomDoc, "hostUid" | "mods">, uid: string, perm: ModPerm) => permsOf(r, uid).includes(perm);
// Whether a set of permissions is a strict part of another (every one of `a` is in `b`, and `b` has more).
export const strictlyWithin = (a: readonly string[], b: readonly string[]) => a.every((p) => b.includes(p)) && b.length > new Set(a).size;
// May `actor` act on `target` (move, mute, remove, take a message down)? Never on the host; the host on anyone; a moderator on anyone
// who isn't a moderator, and on a moderator only when that one's permissions are a strict part of theirs. actorPerms: when the actor's
// permissions come from somewhere else too (the community's moderators' chat powers).
export function mayActOn(r: Pick<RoomDoc, "hostUid" | "mods">, actor: string, target: string, actorPerms: readonly string[] = permsOf(r, actor)): boolean {
  if (!target || target === r.hostUid) return false;
  if (actor === r.hostUid) return true;
  if (actor === target) return false;
  return !isRoomMod(r, target) || strictlyWithin(permsOf(r, target), actorPerms);
}
// A moderator action, kept on the room (communityRooms/{id}/modLog, server-written, read by the host).
export type ModLogEntry = { by: string; byName: string; action: string; target?: string; targetName?: string; at: string };
// The pinned message or announcement at the top of the chat (server-written).
export type RoomPin = { text: string; by: string; byName: string; at: string };
export const ROOM_INVITE_MS = 120_000; // an invitation to the stage is answered within this, or it lapses
export type RoomModInfo = { name: string; avatar: string; perms: ModPerm[] };
export type RoomInvite = { at: string; by: string; byName: string; name: string; avatar: string };
export const isRoomMod = (r: Pick<RoomDoc, "hostUid" | "mods">, uid: string) => !!uid && uid !== r.hostUid && !!r.mods?.[uid];
// Who runs the stage: the host and the moderators they named (each action also needs its permission: roomCan).
export const runsStage = (r: Pick<RoomDoc, "hostUid" | "mods">, uid: string) => uid === r.hostUid || isRoomMod(r, uid);
export const emptySeats = (r: Pick<RoomDoc, "speakers" | "pro">) => Math.max(0, seatsMax(r) - r.speakers.length);

// ── Media Studio Pro: on air and backstage (owner, 27 Dec 2026: "Up to 9 cameras on stage and 12 waiting backstage") ──
// In a Pro live every camera seat is open to the producer, but viewers (and the recording) receive only the people in the programme, so
// backstage is neither seen nor heard until the producer takes someone on air, and 21 cameras cost viewers no more than 9.
export const PRO_ON_AIR_MAX = 9;
export const PRO_BACKSTAGE_MAX = 12;
export const PRO_SEATS_MAX = PRO_ON_AIR_MAX + PRO_BACKSTAGE_MAX - 1; // besides the host
export const seatsMax = (r: Pick<RoomDoc, "pro">) => (r.pro ? PRO_SEATS_MAX : ROOM_SPEAKERS_MAX);
// Who produces: the host, and editors (moderators holding "studio"). They see and hear backstage.
export const producesShow = (r: Pick<RoomDoc, "hostUid" | "mods">, uid: string) => uid === r.hostUid || !!r.mods?.[uid]?.perms?.includes("studio");
// Who is on air now: in a Pro live the programme (in its order) among those here with a seat; otherwise the whole stage, as always.
export function onAirOf(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "pro" | "program">, now = Date.now()): string[] {
  const stage = stageOf(r, now);
  if (!r.pro || !Array.isArray(r.program)) return stage;
  const here = new Set(stage);
  return r.program.filter((u) => here.has(u));
}
export const backstageOf = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "pro" | "program">, now = Date.now()) => {
  const on = new Set(onAirOf(r, now));
  return r.pro ? stageOf(r, now).filter((u) => !on.has(u)) : [];
};
// Whose sound and picture this person receives: producers get every seat; everyone else the programme.
export const hearsFrom = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "pro" | "program" | "mods">, uid: string, now = Date.now()) =>
  (r.pro && producesShow(r, uid) ? stageOf(r, now) : onAirOf(r, now));
// Phone cameras by QR (owner: "Any phone is a camera. Scan a QR code"): a code lasts 2 hours; showing a new one ends the old one.
export const PRO_CAM_CODE_MS = 2 * 3600_000;
export const camCodeOk = (r: Pick<RoomDoc, "camCode" | "pro">, code: unknown, now = Date.now()) =>
  !!r.pro && !!r.camCode && typeof code === "string" && code.length >= 8 && code === r.camCode.code && now - Date.parse(r.camCode.at) < PRO_CAM_CODE_MS;
export const isCameraSeat = (r: Pick<RoomDoc, "cams" | "speakers">, uid: string) => !!r.cams?.[uid] && r.speakers.includes(uid);
// Whose microphone this person receives: whose sound they hear (hearsFrom), less, in same-room (hall) mode, the microphones the producer
// hasn't opened. Producers still hear everyone, on headphones.
export const hearsMicFrom = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "pro" | "program" | "mods" | "mix">, uid: string, now = Date.now()) => {
  const all = hearsFrom(r, uid, now);
  if (!r.pro || !r.mix?.hall || producesShow(r, uid)) return all;
  return all.filter((u) => micLive(r.mix!, u));
};
// A new programme from the producer: people with a seat (or the host), each once, at most PRO_ON_AIR_MAX, in the order given.
export function cleanProgram(r: Pick<RoomDoc, "hostUid" | "speakers">, input: unknown): { ok: true; program: string[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Choose who goes on air." };
  const seats = new Set([r.hostUid, ...r.speakers]);
  const out: string[] = [];
  for (const v of input) {
    const u = String(v ?? "");
    if (!seats.has(u)) return { ok: false, error: "Someone you chose isn't on stage or backstage any more." };
    if (!out.includes(u)) out.push(u);
  }
  if (out.length > PRO_ON_AIR_MAX) return { ok: false, error: `Up to ${PRO_ON_AIR_MAX} cameras can be on air at once. Take someone off first.` };
  return { ok: true, program: out };
}
// What + on an empty seat does for this person: nothing (Solo, or no seat left in Open), send a request, or take the seat now.
export type SeatAction = "none" | "request" | "take";
export function seatAction(r: Pick<RoomDoc, "hostUid" | "speakers" | "stageMode">, uid: string, teen = false): SeatAction {
  if (roomRole(r, uid) !== "listener") return "none";
  const mode = stageModeOf(r);
  if (mode === "solo") return "none";
  if (mode === "open" && !teen) return emptySeats(r) > 0 ? "take" : "none";
  return "request";
}
// Whether people may ask for a seat (raise a hand) in this mode.
export const requestsOpen = (r: Pick<RoomDoc, "stageMode">) => stageModeOf(r) !== "solo";
export const inviteFor = (r: Pick<RoomDoc, "invites">, uid: string, now = Date.now()): RoomInvite | null => {
  const i = r.invites?.[uid];
  return i && now - Date.parse(i.at) < ROOM_INVITE_MS ? i : null;
};
export const isMicMuted = (r: Pick<RoomDoc, "micMuted">, uid: string) => !!r.micMuted?.[uid];

// Relay rooms: one listener (communityRooms/{id}/people/{uid}, server-written). chatAt: their last chat message (for slow mode).
// edgeIn (v0.127.0): in a room on the live-rooms worker, the worker last reported this listener connected (they don't heartbeat there).
export type RoomPersonDoc = RoomPerson & { chatAt?: string; edgeIn?: boolean; watchMs?: number }; // watchMs: time watched, from beats (the challenge)
// Server-only (communityRooms/{id}/relay/{uid}): the person's Cloudflare session and the microphone track they send, if any.
// video: the camera track they send (Live mode), if any.
// video.two: it comes in several sizes (lib/picture-size.ts).
// talk: the talkback voice (lib/talkback.ts), a second microphone track only the people talked to may pull.
export type RoomRelayRecord = { sessionId: string; at: string; push?: { trackName: string; mid: string } | null; video?: { trackName: string; mid: string; two?: boolean } | null; talk?: { trackName: string; mid: string } | null };
// "stage": two people on stage, both ways. "listen": the host sending the stage's sound to one listener.
export type RoomLinkKind = "stage" | "listen";
export type RoomLink = { from: string; to: string; at: string; kind: RoomLinkKind; offer?: { type: string; sdp: string }; answer?: { type: string; sdp: string } };
export type RoomRole = "host" | "speaker" | "listener";

export const cleanRoomTitle = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, ROOM_TITLE_MAX);
// Who is really still in the room (heard from recently).
export function presentIn(r: Pick<RoomDoc, "joined">, now = Date.now()): string[] {
  return Object.entries(r.joined ?? {}).filter(([, p]) => now - Date.parse(p.seen) < ROOM_GONE_MS).map(([uid]) => uid);
}

// Whether the host is still in their live: here now, or stepped away (RoomDoc.away) less than hostAwayMinutes ago with the switch on.
export type AwaySettings = Pick<RoomSettings, "hostAwayOn" | "hostAwayMinutes">;
export const hostAwayMs = (s: AwaySettings) => (s.hostAwayOn ? Math.max(1, s.hostAwayMinutes) * 60_000 : 0);
// Since when the host has been away: when they stepped away (Leave), or their last heartbeat when their app closed or lost its
// connection (they count as stepped away too). None while they're here.
export function awaySince(r: Pick<RoomDoc, "joined" | "hostUid" | "away">, now = Date.now()): string | undefined {
  if (presentIn(r, now).includes(r.hostUid)) return undefined;
  return r.away ?? r.joined?.[r.hostUid]?.seen;
}
export function hostAwayLeft(r: Pick<RoomDoc, "joined" | "hostUid" | "away">, s: AwaySettings, now = Date.now()): number {
  const since = awaySince(r, now);
  return since ? Math.max(0, Date.parse(since) + hostAwayMs(s) - now) : 0;
}
export function hostHere(r: Pick<RoomDoc, "joined" | "hostUid" | "away">, s: AwaySettings, now = Date.now()): boolean {
  return presentIn(r, now).includes(r.hostUid) || hostAwayLeft(r, s, now) > 0;
}
export const roomRole = (r: Pick<RoomDoc, "hostUid" | "speakers">, uid: string): RoomRole => (uid === r.hostUid ? "host" : r.speakers.includes(uid) ? "speaker" : "listener");
// Everyone on stage who is here: the host first, then the speakers in the order they came up.
export function stageOf(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined">, now = Date.now()): string[] {
  const here = new Set(presentIn(r, now));
  return [r.hostUid, ...r.speakers].filter((u) => here.has(u));
}
export function listenersOf(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined">, now = Date.now()): string[] {
  const stage = new Set([r.hostUid, ...r.speakers]);
  return presentIn(r, now).filter((u) => !stage.has(u));
}
// Which connections I should have in the room as it is now, and which of them I start (offer): on stage, one with everyone else on stage
// (of each pair, the one with the larger uid offers, so both sides agree without talking); the host, one with every listener (the host
// offers); a listener, one with the host (answered, never offered).
export function linksFor(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined">, me: string, now = Date.now()): { peer: string; kind: RoomLinkKind; offer: boolean }[] {
  const role = roomRole(r, me);
  const stage = stageOf(r, now);
  if (role === "listener") return stage.includes(r.hostUid) ? [{ peer: r.hostUid, kind: "listen", offer: false }] : [];
  const out: { peer: string; kind: RoomLinkKind; offer: boolean }[] = stage.filter((u) => u !== me).map((u) => ({ peer: u, kind: "stage", offer: me > u }));
  if (role === "host") out.push(...listenersOf(r, now).map((u) => ({ peer: u, kind: "listen" as const, offer: true })));
  return out;
}
// Full when the listeners (not the stage) reach the room's cap (listenerCap below).
export const roomIsFull = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined">, cap: number = ROOM_LISTENERS_MAX_P2P, now = Date.now()) => listenersOf(r, now).length >= cap;

// ── Settings (Admin → Limits → Audio rooms; saved in serverConfig/rooms, read through lib/rooms-server.ts) ──
export type RoomSettingKey = "relayOn" | "relayListeners" | "p2pListeners" | "chatSlowAbove" | "chatSlowSeconds"
  | "videoOn" | "videoBudgetMinutes" | "videoGraceSeconds" | "videoNearlyLeftMinutes" | "videoBurstMinutes" | "videoTryMinutes"
  | "dropPercent" | "dropWindowMinutes" | "videoKbps" | "videoFps" | "videoHeight"
  | "lateWindowMin" | "liveDiscountMaxPct" | "paidNoShowMin"
  | "ppmMinMinutes" | "ppmMaxMinutes" | "ppmGraceSec" | "ppmTopUpWaitSec" | "ppmNoShowMin"
  | "guestsOn" | "guestsPerLive" | "goLiveEveryone" | "studioEveryone" | "hostAwayOn" | "hostAwayMinutes"
  | "popOn" | "popGiftPct" | "popSmallMax" | "popTopOn" | "popTopPoints" | "popTopPeople" | "popTopMinutes" | "popTopPerDay";
// group "live": Live mode (lib/rooms-live.ts), shown under its own heading in Admin → Limits → Audio rooms. group "paid": paid lives
// (lib/live-tickets.ts), under theirs. group "ppm": pay-per-minute sessions (lib/ppm.ts), under their own heading in Admin → Limits (they
// are one-to-one calls, not rooms, but share this saved config so the help and the forms read them the same way).
export type RoomSettingDef = { key: RoomSettingKey; label: string; unit: string; min: number; max: number; def: number; kind?: "switch"; group?: "live" | "paid" | "ppm" | "guests" | "pop" };
export const ROOM_LISTENERS_MAX_RELAY = 500;
// What the listener setting may be raised to. Rooms are planned for 10,000 listeners (owner, 2 Nov 2026): nothing writes once per
// listener or sends everyone the full list (people/ and the count, above); the default stays at 500 until the owner raises it.
export const ROOM_LISTENERS_CEILING = 10_000;
export const ROOM_SETTINGS: RoomSettingDef[] = [
  { key: "relayOn", label: "Use the Cloudflare relay for audio rooms (only once CLOUDFLARE_REALTIME_APP_ID and _TOKEN are set; rooms already open keep theirs)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch" },
  { key: "relayListeners", label: "Listeners per room with the relay", unit: "listeners", min: 1, max: ROOM_LISTENERS_CEILING, def: ROOM_LISTENERS_MAX_RELAY },
  { key: "p2pListeners", label: "Listeners per room phone to phone (the host's phone sends to each one)", unit: "listeners", min: 1, max: 30, def: ROOM_LISTENERS_MAX_P2P },
  // Each message is read by everyone in the room, so a big room's chat costs reads fast: slow mode spaces out each listener's messages.
  { key: "chatSlowAbove", label: "Relay rooms: room chat goes into slow mode above this many listeners", unit: "listeners", min: 10, max: ROOM_LISTENERS_CEILING, def: 200 },
  { key: "chatSlowSeconds", label: "Relay rooms: slow mode, seconds between one listener's messages (host and speakers are never slowed)", unit: "seconds", min: 2, max: 300, def: 10 },
  // 🔴 Go live (owner, 18 Dec 2026: "we need to enable going live for everyone"; lib/profile-lives-server.ts goLiveCheck): every member can
  // go live from their profile, ClockIt-Na and NotesCube. Off puts it back to #NotesApp team accounts on the staff test pass only.
  { key: "goLiveEveryone", label: "Go live: every member can go live from their profile, ClockIt-Na and NotesCube (off: only the #NotesApp team, while the staff test pass is on). Teen-mode and child accounts never can.", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch" },
  // Media Live Studio PRO (owner, 25 Dec 2026: "anything I bring out that needs settings do not work"): the studio was still kept to lives on
  // the staff test pass after Go live opened to everyone, so Go live with studio was refused. On: every host can use it. Off: the team only.
  { key: "studioEveryone", label: "Media Live Studio PRO: every host can switch the studio on in their live and upload its clips (off: only lives on the #NotesApp staff test pass)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch" },
  // The host stepping away (owner, 25 Dec 2026: "make it an admin dashboard function with on and off toggle, when on then time can be
  // entered with 30-minute as default... but I want it on for a start"): leaving your own live no longer ends it. It keeps going with your
  // picture and your mic off until you come back, press End live, or have been away this long (hostHere below). Off: leaving ends it, as before.
  { key: "hostAwayOn", label: "Lives: the host can step away and come back (leaving their own live keeps it going with their picture and mic off; off: leaving ends it)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch" },
  { key: "hostAwayMinutes", label: "Lives: a live ends when its host has been away this long", unit: "minutes", min: 1, max: 240, def: 30 },
  // Live mode (owner, 2 Nov 2026; lib/rooms-live.ts): video through the relay, a poster when it's off, a video-minutes budget per live,
  // and prompts to the host. A poster is only a picture: it never counts as video.
  { key: "videoOn", label: "Live mode: the host (and speakers, if the host allows) can turn video on in relay rooms", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch", group: "live" },
  { key: "videoBudgetMinutes", label: "Video minutes per live (each camera on counts; counted by the server)", unit: "minutes", min: 1, max: 600, def: 15, group: "live" },
  { key: "videoGraceSeconds", label: "When the video minutes run out: the host is told, and video turns off after", unit: "seconds", min: 5, max: 300, def: 30, group: "live" },
  { key: "videoNearlyLeftMinutes", label: "\"Back to audio\" prompt when this many video minutes or fewer are left", unit: "minutes", min: 0, max: 60, def: 2, group: "live" },
  { key: "videoBurstMinutes", label: "\"Back to audio\" prompt once video has been on this long without a break", unit: "minutes", min: 1, max: 120, def: 3, group: "live" },
  { key: "videoTryMinutes", label: "How many minutes of video the drop prompt suggests (\"Try N minutes of video?\")", unit: "minutes", min: 1, max: 30, def: 2, group: "live" },
  { key: "dropPercent", label: "Drop prompt: listeners fell by at least this share", unit: "%", min: 1, max: 90, def: 10, group: "live" },
  { key: "dropWindowMinutes", label: "Drop prompt: within this many minutes", unit: "minutes", min: 1, max: 30, def: 2, group: "live" },
  { key: "videoKbps", label: "Video quality cap per camera", unit: "kbps", min: 150, max: 2_500, def: 600, group: "live" },
  { key: "videoFps", label: "Video frame rate", unit: "frames a second", min: 10, max: 30, def: 24, group: "live" },
  { key: "videoHeight", label: "Video height", unit: "pixels (480 = 480p)", min: 240, max: 720, def: 480, group: "live" },
  // Paid lives (docs/LIVE_ECONOMY.md 1a, lib/live-tickets.ts). The late window is fixed on each live when it's scheduled; the discount cap
  // applies at once (a host's tier discount above it is cut to it at checkout).
  { key: "lateWindowMin", label: "Paid lives: late tickets are sold until the live has run this long (then no more tickets)", unit: "minutes", min: 0, max: 180, def: 20, group: "paid" },
  { key: "liveDiscountMaxPct", label: "Paid lives: the largest discount a host can give each subscription tier on tickets", unit: "%", min: 0, max: 100, def: 50, group: "paid" },
  { key: "paidNoShowMin", label: "Paid lives: a live the host hasn't opened this long after its start time is cancelled and everyone refunded to NotesApp Credit", unit: "minutes", min: 10, max: 720, def: 60, group: "paid" },
  // Pay-per-minute sessions (docs/LIVE_ECONOMY.md 1b, lib/ppm.ts). The grace and the wait are fixed on a session when it's booked; the others apply at once.
  { key: "ppmMinMinutes", label: "Pay-per-minute: the fewest minutes a viewer holds when booking", unit: "minutes", min: 1, max: 120, def: 10, group: "ppm" },
  { key: "ppmMaxMinutes", label: "Pay-per-minute: the most minutes held at booking (more can be added during the call)", unit: "minutes", min: 10, max: 600, def: 240, group: "ppm" },
  { key: "ppmGraceSec", label: "Pay-per-minute: a call that ends within this grace costs nothing; after it, every started minute is charged", unit: "seconds", min: 0, max: 300, def: 60, group: "ppm" },
  { key: "ppmTopUpWaitSec", label: "Pay-per-minute: when the held minutes run out, the call ends this long later unless the viewer adds minutes", unit: "seconds", min: 15, max: 600, def: 60, group: "ppm" },
  // Guests (docs/GUEST_LIVES.md, owner 19 Nov 2026: "hope admin can set guest number limits"): people without an account watching public
  // profile lives through the relay. They count toward a live's listener limit but stop at their own, so members always have room.
  { key: "guestsOn", label: "Guests: people without an account can watch public lives (the host can still keep a live to members)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch", group: "guests" },
  { key: "guestsPerLive", label: "Guests: the most guests in one live (0 lets none in)", unit: "guests", min: 0, max: ROOM_LISTENERS_CEILING, def: 300, group: "guests" },
  { key: "ppmNoShowMin", label: "Pay-per-minute: a session whose call hasn't started this long after its time ends, and the hold goes back", unit: "minutes", min: 10, max: 720, def: 60, group: "ppm" },
  // Live popularity (lib/live-popularity.ts, docs/LIVE_POPULARITY.md): the points that order lives, and the top live shown to members online.
  { key: "popOn", label: "Order lives by popularity points (off: by how many are watching, as before)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch", group: "pop" },
  { key: "popGiftPct", label: "Gifts: the most of a live's points that can come from gifts (0: gifts don't count)", unit: "%", min: 0, max: 90, def: 20, group: "pop" },
  { key: "popSmallMax", label: "Rising: a live counts as small up to this many watching (every fourth place goes to a small, very active live)", unit: "watching", min: 0, max: 500, def: 30, group: "pop" },
  { key: "popTopOn", label: "Show the top live to members online (a bar on the page, never a notification)", unit: "on/off", min: 0, max: 1, def: 1, kind: "switch", group: "pop" },
  { key: "popTopPoints", label: "Top live: the fewest points to be shown", unit: "points", min: 1, max: 1_000_000, def: 1_000, group: "pop" },
  { key: "popTopPeople", label: "Top live: the fewest different people active in the last 10 minutes", unit: "people", min: 1, max: 10_000, def: 50, group: "pop" },
  { key: "popTopMinutes", label: "Top live: how long one live is shown before the next one's turn", unit: "minutes", min: 1, max: 240, def: 15, group: "pop" },
  { key: "popTopPerDay", label: "Top live: the most times a member sees the bar in a day", unit: "times", min: 0, max: 20, def: 2, group: "pop" },
];
export type RoomSettings = Record<RoomSettingKey, number>;
export type RoomOverrides = Partial<RoomSettings>;
export const ROOM_DEFAULTS = Object.fromEntries(ROOM_SETTINGS.map((s) => [s.key, s.def])) as RoomSettings;
export function roomSettings(overrides: RoomOverrides = {}): RoomSettings {
  const out = { ...ROOM_DEFAULTS };
  for (const s of ROOM_SETTINGS) {
    const v = overrides[s.key];
    if (typeof v === "number" && Number.isInteger(v) && v >= s.min && v <= s.max) out[s.key] = v;
  }
  return out;
}
// What an admin sent: whole numbers within each range that differ from the default; anything else is dropped. A switch also takes true/false.
export function cleanRoomOverrides(input: unknown): RoomOverrides {
  const out: RoomOverrides = {};
  if (!input || typeof input !== "object") return out;
  for (const s of ROOM_SETTINGS) {
    const raw = (input as Record<string, unknown>)[s.key];
    const v = typeof raw === "boolean" && s.kind === "switch" ? (raw ? 1 : 0) : Number(raw);
    if (raw !== undefined && raw !== null && raw !== "" && Number.isInteger(v) && v >= s.min && v <= s.max && v !== s.def) out[s.key] = v;
  }
  return out;
}

// Which way a new room's sound travels: the relay only when both keys are set and the switch is on.
export const chooseRoomMode = (s: RoomSettings, keysSet: boolean): RoomMode => (keysSet && s.relayOn > 0 ? "relay" : "p2p");
// How many may listen in a room of this mode (read live, so a changed setting applies to the next person who joins).
export const listenerCap = (mode: RoomMode | undefined, s: RoomSettings): number => (mode === "relay" ? s.relayListeners : s.p2pListeners);
export const roomFullText = (cap: number) => `The room is full: ${cap.toLocaleString("en-GB")} people can listen at a time.`;

// What the help, the public pages and the "Start a room" form say about room size, from the settings: what a room opened now holds.
// live: Live mode's figures (lib/rooms-live.ts), for the help and the Audio rooms page. liveChat (v0.127.0): relay rooms carry their chat,
// count and hands on the live-rooms worker (lib/live-rooms.ts); present only when true.
export type RoomLiveFigures = { video: boolean; budgetMinutes: number; graceSeconds: number; nearlyLeftMinutes: number; burstMinutes: number; tryMinutes: number; dropPercent: number; dropWindowMinutes: number; height: number; fps: number; kbps: number };
export type RoomFigures = { relay: boolean; listeners: number; p2pListeners: number; relayListeners: number; speakers: number; chatSlowAbove: number; chatSlowSeconds: number; live: RoomLiveFigures; liveChat?: true };
export const roomLiveFigures = (s: RoomSettings = ROOM_DEFAULTS): RoomLiveFigures => ({
  video: s.videoOn > 0, budgetMinutes: s.videoBudgetMinutes, graceSeconds: s.videoGraceSeconds, nearlyLeftMinutes: s.videoNearlyLeftMinutes, burstMinutes: s.videoBurstMinutes,
  tryMinutes: s.videoTryMinutes, dropPercent: s.dropPercent, dropWindowMinutes: s.dropWindowMinutes, height: s.videoHeight, fps: s.videoFps, kbps: s.videoKbps,
});
export const roomFigures = (s: RoomSettings = ROOM_DEFAULTS, keysSet = false, liveChat = false): RoomFigures => {
  const mode = chooseRoomMode(s, keysSet);
  return { relay: mode === "relay", listeners: listenerCap(mode, s), p2pListeners: s.p2pListeners, relayListeners: s.relayListeners, speakers: ROOM_SPEAKERS_MAX, chatSlowAbove: s.chatSlowAbove, chatSlowSeconds: s.chatSlowSeconds, live: roomLiveFigures(s), ...(liveChat && mode === "relay" ? { liveChat: true as const } : {}) };
};
export const DEFAULT_ROOM_FIGURES = roomFigures();
// Paid lives' figures (lib/live-tickets.ts), for the help, the public pages and the forms.
export type PaidLiveFigures = { lateWindowMin: number; discountMaxPct: number; noShowMin: number };
export const paidLiveFigures = (s: RoomSettings = ROOM_DEFAULTS): PaidLiveFigures => ({ lateWindowMin: s.lateWindowMin, discountMaxPct: s.liveDiscountMaxPct, noShowMin: s.paidNoShowMin });
export const DEFAULT_PAID_FIGURES = paidLiveFigures();
// Pay-per-minute sessions' figures (lib/ppm.ts), for the help, the public pages and the forms.
export type PpmFigures = { minMinutes: number; maxMinutes: number; graceSec: number; topUpWaitSec: number; noShowMin: number };
export const ppmFigures = (s: RoomSettings = ROOM_DEFAULTS): PpmFigures => ({ minMinutes: s.ppmMinMinutes, maxMinutes: s.ppmMaxMinutes, graceSec: s.ppmGraceSec, topUpWaitSec: s.ppmTopUpWaitSec, noShowMin: s.ppmNoShowMin });
export const DEFAULT_PPM_FIGURES = ppmFigures();

// ── Presence and the count in relay rooms ──
export const isFresh = (p: Pick<RoomPerson, "seen"> | undefined, now = Date.now()) => !!p && now - Date.parse(p.seen) < ROOM_GONE_MS;
// Rooms on the live-rooms worker (v0.127.0, lib/live-rooms.ts): the worker reports the count to the room doc at most every
// EDGE_DOC_COUNT_MS (edgeAt); after EDGE_STALE_MS without a report our server counts people/ again and listeners heartbeat again.
export const EDGE_DOC_COUNT_MS = 60_000;
export const EDGE_STALE_MS = 150_000;
export const edgeFresh = (r: Pick<RoomDoc, "edge" | "edgeAt">, now = Date.now()) => !!r.edge && !!r.edgeAt && now - Date.parse(r.edgeAt) < EDGE_STALE_MS;
// A relay listener here now: heard from recently (their heartbeat or their join), or, on the live-rooms worker while it reports,
// connected to it (edgeIn), since listeners there don't heartbeat.
export const listenerPresent = (p: RoomPersonDoc | undefined, r: Pick<RoomDoc, "edge" | "edgeAt">, now = Date.now()) => !!p && (isFresh(p, now) || (!!p.edgeIn && edgeFresh(r, now)));
// Whether the count on the room doc is due to be refreshed.
export const countDue = (r: Pick<RoomDoc, "countedAt">, now = Date.now()) => !r.countedAt || now - Date.parse(r.countedAt) >= ROOM_COUNT_EVERY_MS;
// Everyone in a room: phone to phone, everyone in `joined`; on the relay, the stage here plus the counted listeners.
export const headcount = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "mode" | "listening">, now = Date.now()) =>
  r.mode === "relay" ? stageOf(r, now).length + (r.listening ?? 0) : presentIn(r, now).length;
// Listeners in a room, for the screen and the cap: the counted number on the relay, the list phone to phone.
export const listenerCount = (r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "mode" | "listening">, now = Date.now()) =>
  r.mode === "relay" ? r.listening ?? 0 : listenersOf(r, now).length;
// Slow mode for the chat (seconds between one listener's messages), from the count and the settings.
export const chatSlowFor = (listening: number, s: RoomSettings) => (listening > s.chatSlowAbove ? s.chatSlowSeconds : 0);
// Seconds a listener still has to wait before their next message (0 = they can send).
export const chatWait = (lastAt: string | undefined, slow: number, now = Date.now()) =>
  !slow || !lastAt ? 0 : Math.max(0, Math.ceil((Date.parse(lastAt) + slow * 1000 - now) / 1000));

// ── Who may do what on the relay (checked by the server before it talks to Cloudflare) ──
// here: whether the caller is in the room. The stage is in `joined`; a relay listener is in people/ (the server passes what it read).
// Send (push) a microphone: the host or a speaker, here now, in a relay room that is live.
// In a recorded room a speaker must have agreed to speak on the record first (lib/live-recording.ts hasConsented). A speaker whose
// microphone the host or a moderator turned off can't send it until they turn it back on (isMicMuted).
export function canPush(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "status" | "mode" | "recording" | "consent" | "micMuted">, uid: string, now = Date.now()): boolean {
  return r.status === "live" && r.mode === "relay" && presentIn(r, now).includes(uid) && roomRole(r, uid) !== "listener" && hasConsented(r, uid) && !isMicMuted(r, uid);
}
// Receive (pull) someone's microphone: anyone here now in a live relay room, from someone else who is on stage and sending.
export function canPull(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "status" | "mode" | "published" | "micMuted" | "pro" | "program" | "mods" | "mix">, uid: string, from: string, now = Date.now(), listenerHere = false): boolean {
  return r.status === "live" && r.mode === "relay" && uid !== from && (presentIn(r, now).includes(uid) || listenerHere) && hearsMicFrom(r, uid, now).includes(from) && !!r.published?.[from] && !isMicMuted(r, from);
}
// What I should be receiving in a relay room now: each other stage member who is sending, keyed by when they went up (so a new
// microphone is pulled again). Everyone pulls the stage; the stage is at most 1 + ROOM_SPEAKERS_MAX people.
export function pullsFor(r: Pick<RoomDoc, "hostUid" | "speakers" | "joined" | "published" | "micMuted" | "pro" | "program" | "mods" | "mix">, me: string, now = Date.now()): { uid: string; key: string }[] {
  return hearsMicFrom(r, me, now).filter((u) => u !== me && r.published?.[u] && !isMicMuted(r, u)).map((u) => ({ uid: u, key: `${u}@${r.published![u]}` }));
}
