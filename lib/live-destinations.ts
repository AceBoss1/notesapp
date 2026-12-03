// Where a live goes out, and where each chat message came from (owner, 2 Dec 2026: "Go live in NotesCube Studio opens the existing Notes
// Live Studio. A live can go out to #NotesApp, NotesCube and LinkedIn. Comments from all of them arrive in one Studio chat, each marked
// with its source"). Pure: the pages and the server share it. docs/CUBE_LIVE.md.
//
// A live always goes out on #NotesApp (it is a #NotesApp room). NotesCube: the live also shows on NotesCube (the Live now row, the
// channel's LIVE badge, cube.<domain>/live/<id>), and its replay is saved to the host's NotesCube studio. LinkedIn: the room recorder sends
// the programme to LinkedIn Live, and LinkedIn comments come into the chat; switched off until the stream key (and, for comments, the
// comments token) are set, and never shown as connected before then (lib/linkedin-live-server.ts).

export type ChatSource = "notesapp" | "cube" | "linkedin";
export const CHAT_SOURCES: ChatSource[] = ["notesapp", "cube", "linkedin"];
export const CHAT_SOURCE_LABEL: Record<ChatSource, string> = { notesapp: "#NotesApp", cube: "NotesCube", linkedin: "LinkedIn" };
// Small marks beside a name in the chat (colours that read on the dark room and the feed).
export const CHAT_SOURCE_STYLE: Record<ChatSource, string> = {
  notesapp: "bg-[#9b1b30] text-white",
  cube: "bg-[#d4a64a] text-[#1a1208]",
  linkedin: "bg-[#0a66c2] text-white",
};

// What the room keeps (RoomDoc.profile): cube on or off, and LinkedIn only once it was really started (postUrn: the LinkedIn post whose
// comments come in; since: the newest LinkedIn comment already brought in, in ms).
export type RoomLinkedIn = { postUrn?: string; since?: number };
export type RoomDestinations = { cube?: boolean; linkedin?: RoomLinkedIn };

// The setup's choices, cleaned: LinkedIn only when it's connected (the server's check, never the browser's).
export function cleanDestinations(v: unknown, linkedinReady: boolean): { cube: boolean; linkedin: boolean } {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return { cube: o.cube === true, linkedin: linkedinReady && o.linkedin === true };
}

// A message's source: no mark means #NotesApp (every message before this, and everyone on the main site and the app).
export const chatSourceOf = (m: { src?: unknown }): ChatSource => (m.src === "cube" || m.src === "linkedin" ? m.src : "notesapp");
// Marks are shown only in a live that goes out to more than #NotesApp (one source needs no label).
export const showsSources = (p: RoomDestinations | undefined | null) => !!p && (p.cube === true || !!p.linkedin);

// Where the person typing is: on NotesCube (cube.<domain>, or /cube/… on one host) their messages are marked NotesCube.
export function clientChatSource(): "cube" | undefined {
  // Read through globalThis: this file is also built into the live-rooms worker, which has no browser types (no window there).
  const loc = (globalThis as { location?: { hostname: string; pathname: string } }).location;
  if (!loc) return undefined;
  const { hostname, pathname } = loc;
  return hostname.startsWith("cube.") || pathname === "/cube" || pathname.startsWith("/cube/") ? "cube" : undefined;
}
// What the server accepts from a browser: only "cube", and only in a live that goes out to NotesCube. LinkedIn lines are written by our
// server alone (lib/linkedin-live-server.ts).
export const acceptedSource = (src: unknown, p: RoomDestinations | undefined | null): "cube" | undefined => (src === "cube" && p?.cube === true ? "cube" : undefined);

// The LinkedIn post a live's comments are read from, from what the host pasted: a post link or a URN.
// linkedin.com/feed/update/urn:li:activity:123…, urn:li:ugcPost:123, urn:li:share:123.
export function linkedinPostUrn(v: unknown): string | null {
  const m = /urn:li:(activity|ugcPost|share|liveVideo):(\d{6,25})/.exec(String(v ?? "").replace(/%3A/gi, ":"));
  return m ? `urn:li:${m[1]}:${m[2]}` : null;
}
