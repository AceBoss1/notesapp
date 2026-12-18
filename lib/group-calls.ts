import type { CallKind } from "./calls";
import type { IceRestartAnswer, IceRestartOffer } from "./ice-recovery";

// Free group calls in a group chat. A small call runs phone to phone (a "mesh", mode "direct"): every person in the call connects straight
// to every other person, so the call stays end-to-end encrypted between devices and nothing passes through us. Each phone sends its picture
// to everyone else, which is why the mesh stays small.
//
// Owner, 17 Dec 2026: "keep cap at 3 group calls for video and 5 for audio... above that goes to relay". So a call is phone to phone while
// it has up to GROUP_DIRECT_MAX people (3 on video, 5 talking). The person who would make it one more moves the whole call onto the
// Cloudflare Realtime relay that audio rooms use (lib/rooms-relay-server.ts, mode "relay"): everyone sends their microphone (and camera)
// up once and receives the others from the relay, so the call can grow to GROUP_RELAY_MAX. A call on the relay stays on it until it ends.
// On the relay the call is still end-to-end encrypted (owner, 18 Dec 2026): every frame is encrypted on the phone with a media key the
// people in the call agree on without the server (lib/e2ee-frame.ts, lib/e2ee-keys.ts), so only browsers that can do that are on it.
// When the relay isn't set up, or Cloudflare doesn't answer when the switch is needed, the call stays phone to phone with the old limits
// (GROUP_CALL_MAX: 6 talking, 4 on video), so nothing is worse than before.
//
// groupCalls/{id}: who may join (the group's members when it started), who is in it now (`joined`, with a heartbeat), its status and mode.
// On the relay, `relayed` marks who is sending (uid → when their tracks went up), so the others know whom to receive.
// groupCalls/{id}/links/{auto}: one connection between two people (direct only). Whoever joins later offers ({ from: newcomer, to: someone
// already in }), the other answers; their connection candidates go in fromCandidates / toCandidates.
// groupCalls/{id}/relay/{uid}: each person's Cloudflare session and track names (GroupRelayRecord). Server-only.

// Phone to phone without the relay (when it isn't set up or doesn't answer): the most a mesh call holds.
export const GROUP_CALL_MAX: Record<CallKind, number> = { audio: 6, video: 4 };
// Phone to phone while the call has up to this many people; one more moves it onto the relay.
export const GROUP_DIRECT_MAX: Record<CallKind, number> = { audio: 5, video: 3 };
// The most a call on the relay holds (every phone receives everyone else's video on a video call, so video stays smaller).
export const GROUP_RELAY_MAX: Record<CallKind, number> = { audio: 30, video: 12 };
export const GROUP_BEAT_MS = 20_000; // each person in the call checks in this often
export const GROUP_GONE_MS = 60_000; // someone not heard from for this long has left (their app closed or lost the network)
export const GROUP_RING_MS = 45_000; // members are rung for this long after the call starts

export type GroupCallPerson = { name: string; avatar: string; at: string; seen: string };
export type GroupCallDoc = {
  cid: string; kind: CallKind; title: string; startedBy: string; startedByName: string;
  memberUids: string[]; joined: Record<string, GroupCallPerson>; status: "live" | "ended";
  createdAt: string; endedAt?: string; seconds?: number; peak?: number;
  mode?: GroupCallMode; relayAt?: string; relayed?: Record<string, string>;
  // End-to-end encryption on the relay (lib/e2ee-keys.ts): each person's public key for this call (sent when they join, from a browser
  // that can encrypt frames), and the media key now in use (its id, who made it, and for whom). Written by the server only.
  e2ee?: Record<string, E2eePerson>; e2eeKey?: GroupKeyInfo;
  // Who was dropped for not checking in (uid → when): joinGroupCall's `gone`, people whose network may come back. Their phone, still on the
  // call screen, puts them back in (stayState). Cleared when they join again or leave; someone who left themselves never gets one.
  dropped?: Record<string, string>;
};
export type E2eePerson = { pub: string; at: string };
// members: whom it was made for, as "uid@when their public key was sent" (someone who rejoins with a new key gets a new media key too).
export type GroupKeyInfo = { epoch: number; by: string; members: string[]; at: string };
// groupCalls/{id}/keys/{uid}: the media key wrapped for that person by the key leader (only they can read it, and only they can unwrap it).
export type GroupKeyShare = { epoch: number; by: string; wrapped: string; iv: string; at: string };
// "direct": phone to phone (a missing mode is direct, as for every call before the relay). "relay": through Cloudflare, for good.
export type GroupCallMode = "direct" | "relay";
// groupCalls/{id}/relay/{uid}: one person's Cloudflare session (one RTCPeerConnection in their browser) and the tracks they send.
export type GroupRelayRecord = { sessionId: string; at: string; audio?: { trackName: string; mid: string } | null; video?: { trackName: string; mid: string } | null };
// restart / restartAnswer: a mid-call ICE restart of this connection (lib/ice-recovery.ts); of the pair, the smaller uid restarts.
export type GroupLink = { from: string; to: string; at: string; offer?: { type: string; sdp: string }; answer?: { type: string; sdp: string }; restart?: IceRestartOffer; restartAnswer?: IceRestartAnswer };

// What the server tells a phone that can't go on (lib/group-calls-server.ts); a phone trying to get back in tells them apart (rejoinFailure).
export const GROUP_ENDED = "The call has ended.";
export const GROUP_NOT_FOUND = "That call wasn't found.";
const GROUP_FULL = "The call is full";
export const groupFullText = (kind: CallKind, cap: number) => `${GROUP_FULL}: ${cap} people can be on a group ${kind === "video" ? "video" : "voice"} call.`;
// Someone whose browser can't encrypt frames (lib/e2ee-frame.ts) can't be on the relay: they are told plainly, never sent unencrypted.
export const E2EE_NEEDED = "This call runs end-to-end encrypted through our relay, which needs a newer browser. Update your browser (or the #NotesApp app) to join.";

// Who is really still in the call (heard from recently).
export function present(c: Pick<GroupCallDoc, "joined">, now = Date.now()): string[] {
  return Object.entries(c.joined ?? {}).filter(([, p]) => now - Date.parse(p.seen) < GROUP_GONE_MS).map(([uid]) => uid);
}
export const modeOf = (c: Pick<GroupCallDoc, "mode">): GroupCallMode => (c.mode === "relay" ? "relay" : "direct");
// The most this call can hold: on the relay (or able to move onto it) the relay's limit; phone to phone without the relay, the old limit.
export const capOf = (c: Pick<GroupCallDoc, "kind" | "mode">, relayOk = false): number =>
  modeOf(c) === "relay" || relayOk ? GROUP_RELAY_MAX[c.kind] : GROUP_CALL_MAX[c.kind];
// A call is full when nobody else fits; relayOk: the relay is set up and answering, so a direct call can still move onto it.
export const isFull = (c: Pick<GroupCallDoc, "joined" | "kind" | "mode">, now = Date.now(), relayOk = false) => present(c, now).length >= capOf(c, relayOk);
// Whether a call with this many people in it (the newcomer counted) has to run on the relay.
export const needsRelay = (kind: CallKind, count: number) => count > GROUP_DIRECT_MAX[kind];
// What happens when someone joins: `others` are the people still in it besides them. full: no room. relay: the call is (or now goes) on
// the relay; switch: this join moves it there. relayOk as for isFull.
export function joinPlan(c: Pick<GroupCallDoc, "kind" | "mode">, others: number, relayOk: boolean): { full: boolean; cap: number; relay: boolean; switch: boolean } {
  const count = others + 1, cap = capOf(c, relayOk);
  if (count > cap) return { full: true, cap, relay: modeOf(c) === "relay", switch: false };
  if (modeOf(c) === "relay") return { full: false, cap, relay: true, switch: false };
  const sw = relayOk && needsRelay(c.kind, count);
  return { full: false, cap, relay: sw, switch: sw };
}
// On the relay: the people whose tracks I should be receiving (in the call, sending, not me), keyed by when they went up, so a person who
// reconnects (new tracks) is received again.
export function relayPullsFor(c: Pick<GroupCallDoc, "joined" | "relayed">, me: string, now = Date.now()): { uid: string; key: string }[] {
  return present(c, now).filter((u) => u !== me && c.relayed?.[u]).map((u) => ({ uid: u, key: `${u}@${c.relayed![u]}` }));
}
// ── End-to-end encryption on the relay (lib/e2ee-keys.ts) ──
// The people the media key is for: everyone in the call whose browser sent a public key, in uid order.
export const keyMembers = (c: Pick<GroupCallDoc, "joined" | "e2ee">, now = Date.now()): string[] =>
  present(c, now).filter((u) => !!c.e2ee?.[u]?.pub).sort();
// Who makes the media key: the first of them, straight away (everyone works it out the same way, without talking). If no new key has come
// after a few seconds (the leader's app may have closed without leaving), the next one makes it, and so on: keyTurnMs.
export const REKEY_TURN_MS = 4_000;
export const keyTurnMs = (c: Pick<GroupCallDoc, "joined" | "e2ee">, me: string, now = Date.now()): number | null => {
  const i = keyMembers(c, now).indexOf(me);
  return i < 0 ? null : i * REKEY_TURN_MS;
};
export const keyLeader = (c: Pick<GroupCallDoc, "joined" | "e2ee">, now = Date.now()): string | null => keyMembers(c, now)[0] ?? null;
// The same people as GroupKeyInfo.members records them.
export const keyTags = (c: Pick<GroupCallDoc, "joined" | "e2ee">, now = Date.now()): string[] => keyMembers(c, now).map((u) => `${u}@${c.e2ee![u].at}`);
// A new key is due when the people in the call changed since the last one (someone joined, left or rejoined), once there are two of them.
export function needsRekey(c: Pick<GroupCallDoc, "joined" | "e2ee" | "e2eeKey">, now = Date.now()): boolean {
  const m = keyTags(c, now);
  return m.length >= 2 && (!c.e2eeKey || [...c.e2eeKey.members].sort().join("|") !== m.join("|"));
}
// Key ids are one byte (lib/e2ee-frame.ts): 0, 1, … 255, 0, …
export const nextEpoch = (c: Pick<GroupCallDoc, "e2eeKey">) => ((c.e2eeKey?.epoch ?? -1) + 1) & 0xff;
// Whether these people can all be on the relay: each one's browser sent a public key (it can encrypt frames).
export const allEncrypt = (c: Pick<GroupCallDoc, "e2ee">, uids: string[]) => uids.every((u) => !!c.e2ee?.[u]?.pub);

// ── Dropping out and getting back in ──
// Someone whose check-ins didn't reach the server for a minute (a bad network) is dropped from `joined` when the next person joins. Their
// phone is still on the call screen, so when its network comes back it is put back into the call (it joins again, through every check a
// join has: room, and the relay's encryption) rather than told the call ended. Only someone who left themselves stays out.
//   in: still in the call · rejoin: dropped, and the call goes on: join again · out: not in it otherwise (they left, perhaps on another
//   device, or never joined) · ended: the call is over (or everyone else is gone too, so there's nothing to go back to)
export type StayState = "in" | "rejoin" | "out" | "ended";
export function stayState(c: Pick<GroupCallDoc, "status" | "memberUids" | "joined" | "dropped"> | undefined, uid: string, now = Date.now()): StayState {
  if (!c || c.status !== "live" || !c.memberUids.includes(uid)) return "ended";
  if (c.joined?.[uid]) return "in";
  if (!c.dropped?.[uid]) return "out";
  return present(c, now).length ? "rejoin" : "ended";
}
// Why joining again failed: ended or full (told so), blocked (this browser can't encrypt and the call is now on the relay: the server's own
// words), or retry (the network, or something passing: tried again, a few times).
export type RejoinFailure = "ended" | "full" | "blocked" | "retry";
export function rejoinFailure(message: string): RejoinFailure {
  if (message === GROUP_ENDED || message === GROUP_NOT_FOUND) return "ended";
  if (message.startsWith(`${GROUP_FULL}:`)) return "full";
  if (message === E2EE_NEEDED) return "blocked";
  return "retry";
}
export const GROUP_REJOIN_TRIES = 3; // tries the server turned down for another reason (not counting a network that is still down)
export const GROUP_FULL_NOW = "The call is full now.";
export const GROUP_REJOIN_FAILED = "You dropped out of the call and couldn't get back in. Join it again from the chat.";

// A call is ringing for a member who isn't in it, for the first 45 seconds, while someone is still in it.
export const ringsFor = (c: GroupCallDoc, uid: string, now = Date.now()) =>
  c.status === "live" && c.memberUids.includes(uid) && !present(c, now).includes(uid) && present(c, now).length > 0 && now - Date.parse(c.createdAt) < GROUP_RING_MS;
// "Group voice call · 12:03 · 4 people"
export function groupCallText(kind: CallKind, seconds: number, peak: number): string {
  const d = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  return `Group ${kind === "video" ? "video" : "voice"} call · ${d}${peak > 1 ? ` · ${peak} people` : ""}`;
}
