// A #NotesApp link in a message (a journal, a store item, a course or a profile) shows as a card with what it is, a picture and a button,
// instead of the ordinary web preview. Pure: which links count, read from the address alone (tests/messages/chat-tools.test.ts).
export type CardKind = "journal" | "item" | "course" | "profile" | "replay" | "booking" | "clockitProfile" | "clockit" | "cubeChannel" | "cube" | "drama" | "dramaProfile";
export type CardRef = { kind: CardKind; id: string };
export type ChatCard = { kind: CardKind; href: string; title: string; subtitle: string; image: string; cta: string; badge?: string };

const PATHS: [RegExp, CardKind][] = [
  [/^\/journals\/([a-z0-9][a-z0-9-]{0,120})\/?$/i, "journal"],
  [/^\/shop\/([A-Za-z0-9_-]{1,64})\/?$/, "item"],
  [/^\/academy\/([a-z0-9][a-z0-9-]{0,120})\/?$/i, "course"],
  [/^\/u\/([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "profile"],
  [/^\/replays\/([A-Za-z0-9_-]{6,80})\/?$/, "replay"],
  // A Book a call link (owner, 21 Dec 2026: "sharing the booking link on notesapp platform be it comment or chat should show a preview
  // with button to book").
  [/^\/book\/([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "booking"],
  // Profiles and videos on ClockIt-Na, NotesCube and NotesDrama (Adams, 22 Dec 2026: "sharing any profile link from notesapp anywhere on
  // notesapp atleast should have a preview be it .../clockit/u/emmanuel or drama profile, or cube profile same way the contents on each").
  [/^\/clockit\/u\/@?([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "clockitProfile"],
  [/^\/cube\/channel\/@?([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "cubeChannel"],
  [/^\/cube\/watch\/([A-Za-z0-9_-]{6,128})\/?$/, "cube"],
  [/^\/drama\/([A-Za-z0-9]{20})\/?$/, "drama"],
  [/^\/drama\/u\/@?([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "dramaProfile"], // a NotesDrama writer's profile (#527)
];
// NotesCube and NotesDrama standing alone at cube.<domain> and drama.<domain> (middleware.ts) use short paths.
const CUBE_SHORT: [RegExp, CardKind][] = [
  [/^\/@([a-z0-9][a-z0-9._-]{1,40})\/?$/i, "cubeChannel"],
  [/^\/channel\/@?([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "cubeChannel"],
  [/^\/watch\/([A-Za-z0-9_-]{6,128})\/?$/, "cube"],
];
const DRAMA_SHORT: [RegExp, CardKind][] = [
  [/^\/([A-Za-z0-9]{20})\/?$/, "drama"],
  [/^\/(?:u\/@?|@)([a-z0-9][a-z0-9._-]{0,40})\/?$/i, "dramaProfile"],
];
const VIDEO_ID = /^[A-Za-z0-9_-]{6,128}$/;
const LOWER: CardKind[] = ["journal", "course", "profile", "booking", "clockitProfile", "cubeChannel", "dramaProfile"]; // usernames and slugs, matched without case
const RESERVED = new Set(["teach", "new", "notesapp"]); // pages, not things

// `roots`: our own domains (lib/host.ts KNOWN_ROOTS); www., app. and the bare domain all count.
export function parseCardLink(raw: string, roots: string[]): CardRef | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const sub = roots.some((r) => host === `cube.${r}`) ? "cube" : roots.some((r) => host === `drama.${r}`) ? "drama" : null;
  if (!sub && !roots.some((r) => host === r || host === `www.${r}` || host === `app.${r}`)) return null;
  // A ClockIt-Na video: /clockit?v=<id> (any feed), or the creator's Media page opened on it, /u/<name>/media?post=<id>.
  const v = u.searchParams.get(u.pathname.replace(/\/$/, "") === "/clockit" ? "v" : "post");
  if (!sub && v && VIDEO_ID.test(v) && (u.pathname.replace(/\/$/, "") === "/clockit" || /^\/u\/[a-z0-9][a-z0-9._-]{0,40}\/media\/?$/i.test(u.pathname))) return { kind: "clockit", id: v };
  for (const [re, kind] of sub === "cube" ? CUBE_SHORT : sub === "drama" ? DRAMA_SHORT : PATHS) {
    const m = u.pathname.match(re);
    if (!m || RESERVED.has(m[1].toLowerCase())) continue;
    // A NotesDrama episode: ?ep=<n> on the series.
    if (kind === "drama") { const ep = u.searchParams.get("ep"); return { kind, id: ep && /^[1-9][0-9]{0,3}$/.test(ep) ? `${m[1]}~${ep}` : m[1] }; }
    return { kind, id: LOWER.includes(kind) ? m[1].toLowerCase() : m[1] };
  }
  return null;
}
