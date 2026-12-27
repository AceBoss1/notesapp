// Where a live goes out, and where each chat message came from (owner, 2 Dec 2026: "Go live in NotesCube Studio opens the existing Notes
// Live Studio. A live can go out to #NotesApp, NotesCube and LinkedIn. Comments from all of them arrive in one Studio chat, each marked
// with its source"). Pure: the pages and the server share it. docs/CUBE_LIVE.md.
//
// A live always goes out on #NotesApp (it is a #NotesApp room). NotesCube: the live also shows on NotesCube (the Live now row, the
// channel's LIVE badge, cube.<domain>/live/<id>), and its replay is saved to the host's NotesCube studio. LinkedIn: the room recorder sends
// the programme to LinkedIn Live, and LinkedIn comments come into the chat; switched off until the stream key (and, for comments, the
// comments token) are set, and never shown as connected before then (lib/linkedin-live-server.ts).
// ClockIt-Na (Adams, 19 Dec 2026: "by default except a creator unchecked it... that same live should be seen on ClockIt-Na simultaneously
// as seen on Cube and notesapp"): ticked by default. The live shows in ClockIt-Na's Live now row and on the creator's ClockIt-Na videos, and
// people who open it from there chat marked ClockIt-Na. A recorded live's replay leaves a highlight on ClockIt-Na that links to the full
// live on NotesCube (lib/live-highlights-server.ts). Rooms from before this have no clockit field and count as on (they showed there).

// YouTube and Facebook (Media Studio Pro Phase 2; owner, 27 Dec 2026: "start with YouTube and build them at once. #NotesApp #ClockIt-Na
// #NotesCube #YouTube #Facebook"): comments on the creator's own YouTube or Facebook live come into the same chat (lib/platform-comments-server.ts).
export type ChatSource = "notesapp" | "cube" | "clockit" | "linkedin" | "youtube" | "facebook";
export const CHAT_SOURCES: ChatSource[] = ["notesapp", "cube", "clockit", "linkedin", "youtube", "facebook"];
export const CHAT_SOURCE_LABEL: Record<ChatSource, string> = { notesapp: "#NotesApp", cube: "NotesCube", clockit: "ClockIt-Na", linkedin: "LinkedIn", youtube: "YouTube", facebook: "Facebook" };
// Small marks beside a name in the chat (colours that read on the dark room and the feed).
export const CHAT_SOURCE_STYLE: Record<ChatSource, string> = {
  notesapp: "bg-[#9b1b30] text-white",
  cube: "bg-[#d4a64a] text-[#1a1208]",
  clockit: "bg-[#FE2C55] text-white",
  linkedin: "bg-[#0a66c2] text-white",
  youtube: "bg-[#FF0000] text-white",
  facebook: "bg-[#1877F2] text-white",
};

// What the room keeps (RoomDoc.profile): cube on or off, and LinkedIn only once it was really started (postUrn: the LinkedIn post whose
// comments come in; since: the newest LinkedIn comment already brought in, in ms).
export type RoomLinkedIn = { postUrn?: string; since?: number };
// clockit: false only when the host unticked ClockIt-Na; missing (older rooms) counts as on.
// youtube / facebook: the creator's own live there whose comments come in (lib/platform-comments-server.ts).
export type RoomYouTube = { videoId: string; chatId: string; page?: string; next?: number };
export type RoomFacebook = { videoId: string; since?: number; next?: number };
export type RoomDestinations = { cube?: boolean; clockit?: boolean; linkedin?: RoomLinkedIn; youtube?: RoomYouTube; facebook?: RoomFacebook };

// The setup's choices, cleaned: LinkedIn only when it's connected (the server's check, never the browser's). ClockIt-Na is on unless the
// setup says false (an older app that doesn't know about it still goes out there, as before).
export function cleanDestinations(v: unknown, linkedinReady: boolean): { cube: boolean; clockit: boolean; linkedin: boolean } {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return { cube: o.cube === true, clockit: o.clockit !== false, linkedin: linkedinReady && o.linkedin === true };
}
// A profile live shows on ClockIt-Na unless its host unticked it.
export const onClockit = (p: RoomDestinations | undefined | null) => !!p && p.clockit !== false;

// A message's source: no mark means #NotesApp (every message before this, and everyone on the main site and the app).
export const chatSourceOf = (m: { src?: unknown }): ChatSource => (m.src === "cube" || m.src === "clockit" || m.src === "linkedin" || m.src === "youtube" || m.src === "facebook" ? m.src : "notesapp");
// Marks are shown only in a live that goes out to more than #NotesApp (one source needs no label). ClockIt-Na counts only once it was
// chosen on purpose (clockit: true), so lives from before it existed keep their chat as it was.
export const showsSources = (p: RoomDestinations | undefined | null) => !!p && (p.cube === true || p.clockit === true || !!p.linkedin || !!p.youtube || !!p.facebook);

// Opened from ClockIt-Na: its links into a live carry ?via=clockit, so the chat there is marked ClockIt-Na.
export const clockitLiveHref = (id: string) => `/live/${encodeURIComponent(id)}?via=clockit`;
// Where the person typing is: on NotesCube (cube.<domain>, or /cube/… on one host) their messages are marked NotesCube; in a live they
// opened from ClockIt-Na (?via=clockit), ClockIt-Na.
export function clientChatSource(): "cube" | "clockit" | undefined {
  // Read through globalThis: this file is also built into the live-rooms worker, which has no browser types (no window there).
  const loc = (globalThis as { location?: { hostname: string; pathname: string; search?: string } }).location;
  if (!loc) return undefined;
  const { hostname, pathname } = loc;
  if (hostname.startsWith("cube.") || pathname === "/cube" || pathname.startsWith("/cube/")) return "cube";
  return viaClockit(loc.search) ? "clockit" : undefined;
}
export const viaClockit = (search: string | undefined | null) => /[?&]via=clockit(?:&|$)/.test(search ?? "");
// What the server accepts from a browser: "cube" only in a live that goes out to NotesCube, "clockit" only in one that goes out to
// ClockIt-Na. LinkedIn lines are written by our server alone (lib/linkedin-live-server.ts).
export const acceptedSource = (src: unknown, p: RoomDestinations | undefined | null): "cube" | "clockit" | undefined =>
  src === "cube" && p?.cube === true ? "cube" : src === "clockit" && onClockit(p) ? "clockit" : undefined;

// The LinkedIn post a live's comments are read from, from what the host pasted: a post link or a URN.
// linkedin.com/feed/update/urn:li:activity:123…, urn:li:ugcPost:123, urn:li:share:123.
export function linkedinPostUrn(v: unknown): string | null {
  const m = /urn:li:(activity|ugcPost|share|liveVideo):(\d{6,25})/.exec(String(v ?? "").replace(/%3A/gi, ":"));
  return m ? `urn:li:${m[1]}:${m[2]}` : null;
}
