// Gifts and fans on NotesCube, the pure part (owner, 2 Dec 2026: "profile should have gift and notesapp profile, lastly viewers should be
// able to gift videos or commenters, borrow fan and fan leaderboard from notes live"). Client-safe: no Firestore. The server side is
// lib/cube/gifts-server.ts; the money is the site's gifts (lib/payments.ts), the points are the site's fan levels (lib/fans-server.ts).
import type { FanAction } from "../fans";
import type { CubeComment, CubeVideoDoc } from "./types";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

// What a gift's checkout says it was for: a video (cubeVideoId), or a comment under one (cubeVideoId + cubeCommentId). Anything else
// (a bad id, a comment with no video) is dropped: the gift is then the channel's (context "cube", no ids).
export type CubeGiftTarget = { cubeVideoId?: string; cubeCommentId?: string };
export function cubeGiftTarget(body: { cubeVideoId?: unknown; cubeCommentId?: unknown } | null | undefined): CubeGiftTarget {
  const v = typeof body?.cubeVideoId === "string" && ID.test(body.cubeVideoId) ? body.cubeVideoId : "";
  if (!v) return {};
  const c = typeof body?.cubeCommentId === "string" && ID.test(body.cubeCommentId) ? body.cubeCommentId : "";
  return c ? { cubeVideoId: v, cubeCommentId: c } : { cubeVideoId: v };
}

// Why this gift can't be sent on this video or comment, or null. The video must be one the sender can see (the caller has checked) and
// published; never on a video made for kids (no gifts, like no comments, on kids' videos); a video gift goes to the video's creator, a
// comment gift to the comment's author, and only while the comment is there and comments are on. Who may gift whom at all (yourself,
// gifts off, payouts, blocks, teens) is giftGate's, as everywhere on #NotesApp.
export function cubeGiftRefusal(o: {
  video: Pick<CubeVideoDoc, "channelUid" | "status" | "madeForKids" | "commentsOff" | "publishedAt"> | null;
  comment?: Pick<CubeComment, "uid" | "removed"> | null;
  wantComment: boolean;
  receiverUid: string;
}): { status: number; error: string } | null {
  const v = o.video;
  if (!v || v.status !== "ready" || !v.publishedAt) return { status: 404, error: "That video isn't available." };
  if (v.madeForKids) return { status: 409, error: "Gifts are off on videos made for kids." };
  if (!o.wantComment) return v.channelUid === o.receiverUid ? null : { status: 404, error: "That video isn't available." };
  if (v.commentsOff) return { status: 409, error: "Comments are off on this video." };
  const c = o.comment;
  if (!c || c.removed || c.uid !== o.receiverUid) return { status: 404, error: "That comment isn't there any more." };
  return null;
}

// The gift action on a comment: signed in, not your own, and not a removed comment.
export const mayGiftComment = (c: Pick<CubeComment, "uid" | "removed">, viewerUid: string | null | undefined) => !!viewerUid && viewerUid !== c.uid && !c.removed;

// What NotesCube does that earns fan points for the video's creator (lib/fans.ts FAN_ACTIONS, with its daily caps). A like is a
// reaction; gifts earn points through the payment (1 per ₦100), not here.
export type CubeFanEvent = "comment" | "like" | "share";
export const cubeFanAction = (e: CubeFanEvent): FanAction => (e === "like" ? "reaction" : e);
// A like earns once when it becomes a like (from nothing or a dislike), never when it's taken back or turned into a dislike.
export const likeEarns = (before: number, after: number) => after === 1 && before !== 1;

// "1 gift", "12 gifts", "1.2K gifts" (compact counts from lib/cube/format.ts compactCount).
export function giftsLabel(n: number | undefined, compact: (n: number) => string): string {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  return `${k === 1 ? "1" : compact(k)} ${k === 1 ? "gift" : "gifts"}`;
}

// The channel's tabs, in order. "fans": the creator's Top fans and weekly Top gifters.
export const CUBE_CHANNEL_TABS = ["videos", "fans", "about"] as const;
export type CubeChannelTab = (typeof CUBE_CHANNEL_TABS)[number];
export const channelTab = (v: unknown): CubeChannelTab => (CUBE_CHANNEL_TABS as readonly string[]).includes(String(v)) ? (v as CubeChannelTab) : "videos";
export const channelTabHref = (username: string, tab: CubeChannelTab) => `/cube/channel/${encodeURIComponent(username)}${tab === "videos" ? "" : `?tab=${tab}`}`;

// The member's #NotesApp profile (the main site's /u/{username}); the host is the visitor's family's main site (lib/host.ts mainSiteUrl).
export const notesAppProfilePath = (username: string) => `/u/${encodeURIComponent(username)}`;
