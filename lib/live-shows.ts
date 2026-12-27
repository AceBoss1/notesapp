// Go live with Media Studio Pro (docs/MEDIA_STUDIO_PRO.md; owner, 27 Dec 2026: "having a go live with MEDIA_STUDIO_PRO button from start
// will be good so one can setup important things before the live"). A show is set up off air: nothing is live and nobody else sees it
// until the host presses Go on air, which starts an ordinary profile live (lib/profile-lives-server.ts startProfileLive) with everything
// the show holds, and puts its graphics on air. Pure and client-safe; the server side is lib/live-shows-server.ts.
//
// The basic, free Go live now stays as it was beside it (owner, 27 Dec 2026: "clockit-na should still be able to switch to basic free
// version of this Media Studio Pro V2 and play their fan games or stream arcade or do solo"): Just me, Fan wars, Tap wars, a Gifting
// challenge and Stream a game are chosen there.
import { DEFAULT_STUDIO, STUDIO_MAX, cleanLine, type StudioLayout, type StudioState, type StudioTheme, type LowerStyle } from "./studio";
import { ALL_MOD_PERMS, PROFILE_LIVE_AUDIENCES, type ModPerm, type ProfileLiveAudience } from "./rooms";
import { STREAM_KINDS, STREAMS_MAX, type StreamKind } from "./stream-destinations";
import { newScore, type Sport } from "./studio-score";

export const SHOW_PRODUCT = "Media Studio Pro";
export const SHOWS_MAX = 10; // shows a member keeps getting ready at once
export const SHOW_TEAM_MAX = 10; // the same as a live's moderators (lib/rooms.ts ROOM_MODS_MAX)

// Suites (owner, 27 Dec 2026: "events, sports; football, boxing, basketball, wrestling, news, podcast modes or you can call them suites"):
// each starts the graphics in a look that suits it. Everything can still be changed.
// 1D: each suite also brings a running order, and each sport its own scoreboard (lib/studio-score.ts).
export type ShowSuite = { id: string; group: string; label: string; emoji: string; theme: StudioTheme; layout: StudioLayout; lower: LowerStyle; show: string; kicker: string; tickerTag: string; rundown: readonly string[]; sport?: Sport };
export const SHOW_SUITES: readonly ShowSuite[] = [
  { id: "wedding", group: "Events", label: "Wedding", emoji: "💍", theme: "ivory", layout: "solo", lower: "headline", show: "OUR WEDDING", kicker: "THE GRAND ENTRANCE", tickerTag: "WELL-WISHES", rundown: ["Guests arrive","The grand entrance","Vows and rings","First dance","Speeches","Cutting the cake","Thank you"] },
  { id: "church", group: "Events", label: "Church service", emoji: "⛪", theme: "ivory", layout: "solo", lower: "headline", show: "SUNDAY SERVICE", kicker: "TODAY'S MESSAGE", tickerTag: "PRAYER POINTS", rundown: ["Opening prayer","Praise and worship","Announcements","Today's message","Offering","Closing prayer"] },
  { id: "event", group: "Events", label: "Conference or event", emoji: "🎤", theme: "midnight", layout: "spotlight", lower: "headline", show: "LIVE EVENT", kicker: "ON STAGE NOW", tickerTag: "PROGRAMME", rundown: ["Welcome","Opening keynote","Panel","Questions from the floor","Closing remarks"] },
  { id: "football", group: "Sports", label: "Football", emoji: "⚽", theme: "midnight", layout: "pip", lower: "name", show: "MATCH DAY", kicker: "KICK-OFF", tickerTag: "SCORES", rundown: ["Pre-match","Kick-off","Half-time","Second half","Full-time"], sport: "football" },
  { id: "boxing", group: "Sports", label: "Boxing", emoji: "🥊", theme: "crimson", layout: "solo", lower: "name", show: "FIGHT NIGHT", kicker: "MAIN EVENT", tickerTag: "FIGHT CARD", rundown: ["Undercard","Ring walks","Main event","The decision"], sport: "boxing" },
  { id: "basketball", group: "Sports", label: "Basketball", emoji: "🏀", theme: "midnight", layout: "pip", lower: "name", show: "GAME NIGHT", kicker: "TIP-OFF", tickerTag: "SCORES", rundown: ["Pre-game","Tip-off","Half-time","Fourth quarter","Final buzzer"], sport: "basketball" },
  { id: "wrestling", group: "Sports", label: "Wrestling", emoji: "🤼", theme: "crimson", layout: "solo", lower: "name", show: "WRESTLING LIVE", kicker: "IN THE RING", tickerTag: "BOUTS", rundown: ["Opening bout","Featured bout","Main event","Results"], sport: "wrestling" },
  { id: "news", group: "News", label: "News", emoji: "📰", theme: "crimson", layout: "spotlight", lower: "breaking", show: "NEWS", kicker: "BREAKING", tickerTag: "HEADLINES", rundown: ["Headlines","Top story","Around the country","Business","Sport","Weather","Goodbye"] },
  { id: "podcast", group: "Podcast", label: "Podcast", emoji: "🎙️", theme: "midnight", layout: "grid", lower: "name", show: "THE PODCAST", kicker: "THIS EPISODE", tickerTag: "COMING UP", rundown: ["Intro","Guest introduction","Main conversation","Listener questions","Outro"] },
] as const;
export const suiteOf = (id: unknown): ShowSuite | null => SHOW_SUITES.find((s) => s.id === id) ?? null;

// The graphics a suite starts with: the show's name in the corner, its own kicker and ticker tag, the look and layout. Only fields the host
// hasn't typed are filled, so changing the suite never wipes what they wrote.
export function suiteStudio(cur: StudioState, suite: ShowSuite, title: string): StudioState {
  return {
    ...cur, theme: suite.theme, layout: suite.layout,
    bug: { ...cur.bug, show: cur.bug.show && cur.bug.show !== DEFAULT_STUDIO.bug.show ? cur.bug.show : suite.show },
    lower: { ...cur.lower, on: cur.lower.on || !!(cur.lower.head || title.trim()), style: suite.lower, kicker: cur.lower.kicker || suite.kicker, head: cur.lower.head || cleanLine(title, STUDIO_MAX.head) },
    ticker: { ...cur.ticker, tag: cur.ticker.tag && cur.ticker.tag !== DEFAULT_STUDIO.ticker.tag ? cur.ticker.tag : suite.tickerTag },
    // A running order the host hasn't changed is the suite's; a sport brings its own board (kept if it's already that sport's).
    rundown: cur.rundown.items.length && !SHOW_SUITES.some((x) => x.rundown.join("|") === cur.rundown.items.join("|")) ? cur.rundown : { items: [...suite.rundown], at: 0 },
    score: suite.sport ? (cur.score?.sport === suite.sport ? cur.score : { ...newScore(suite.sport), on: true }) : null,
  };
}

export type ShowTeamRole = "producer" | "editor" | "moderator";
export const SHOW_TEAM_ROLES: { id: ShowTeamRole; label: string; hint: string }[] = [
  { id: "producer", label: "Producer", hint: "Everything you can do except end the live: the stage, graphics, comments on air and the chat." },
  { id: "editor", label: "Editor", hint: "The graphics: logo, straps, ticker, clips and comments on air." },
  { id: "moderator", label: "Moderator", hint: "Keeps the chat kind: removes messages, mutes and puts comments on air." },
];
// Each role as the room's moderator permissions (lib/rooms.ts MOD_PERMS).
export const ROLE_PERMS: Record<ShowTeamRole, ModPerm[]> = {
  producer: ALL_MOD_PERMS.filter((p) => p !== "end"), // as the Full preset: ending the live stays with the host
  editor: ["pin", "poster", "studio", "onair"], // as the Editor preset
  moderator: ["chatRemove", "chatMute", "ban", "slow", "onair"],
};
export type ShowTeamMember = { username: string; role: ShowTeamRole };

// Where it goes out (as in Go live now): #NotesApp always, ClockIt-Na, NotesCube, and the host's own saved stream keys.
export type ShowWhere = { clockit: boolean; cube: boolean; streams: StreamKind[] };

export type ShowStep = "basics" | "suite" | "graphics" | "cameras" | "where" | "team" | "sound";
export const SHOW_STEPS: { id: ShowStep; label: string }[] = [
  { id: "basics", label: "Title and who can watch" },
  { id: "suite", label: "Suite" },
  { id: "graphics", label: "Graphics: logo, strap, ticker" },
  { id: "cameras", label: "Camera check" },
  { id: "where", label: "Where it goes out" },
  { id: "team", label: "Team: producer, editor, moderators" },
  { id: "sound", label: "Sound check" },
];

export type ShowDoc = {
  hostUid: string; title: string; audience: ProfileLiveAudience; suite: string; category: string;
  gifts: boolean; notify: boolean; guests: boolean; record: boolean;
  where: ShowWhere; team: ShowTeamMember[]; studio: StudioState;
  // What the host has checked on their own device (a camera and a microphone that work). Kept so the list stays ticked when they come back.
  checked: { cameras?: boolean; sound?: boolean };
  status: "draft" | "aired"; roomId?: string; createdAt: string; updatedAt: string;
};
export type ShowView = ShowDoc & { id: string };

export const newShow = (uid: string, title: string, now: Date, clockit: boolean): ShowDoc => ({
  hostUid: uid, title, audience: "everyone", suite: "", category: "", gifts: true, notify: true, guests: true, record: false,
  where: { clockit, cube: false, streams: [] }, team: [], studio: { ...DEFAULT_STUDIO, bug: { ...DEFAULT_STUDIO.bug, show: "" } },
  checked: {}, status: "draft", createdAt: now.toISOString(), updatedAt: now.toISOString(),
});

// Which steps are ready. A step that isn't ready is simply not used on air: the host can go on air any time once there is a title.
export function showChecklist(s: Pick<ShowDoc, "title" | "suite" | "studio" | "where" | "team" | "checked">): Record<ShowStep, boolean> {
  const g = s.studio;
  return {
    basics: s.title.trim().length >= 3,
    suite: !!suiteOf(s.suite),
    graphics: !!(g.bug.logo || g.bug.show.trim() || (g.lower.head.trim() || g.lower.name.trim()) || g.ticker.lines.length),
    cameras: s.checked.cameras === true,
    where: true, // #NotesApp is always on
    team: s.team.length > 0,
    sound: s.checked.sound === true,
  };
}
export const readyCount = (c: Record<ShowStep, boolean>) => Object.values(c).filter(Boolean).length;

// ── Cleaning what the host sends ──
const USERNAME = /^[a-z0-9_.]{1,40}$/;
export function cleanTeam(v: unknown): { ok: true; team: ShowTeamMember[] } | { ok: false; error: string } {
  if (!Array.isArray(v)) return { ok: true, team: [] };
  const seen = new Set<string>();
  const team: ShowTeamMember[] = [];
  for (const x of v) {
    const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const username = String(o.username ?? "").trim().replace(/^@/, "").toLowerCase();
    if (!username) continue;
    if (!USERNAME.test(username)) return { ok: false, error: `@${username.slice(0, 40)} isn't a username.` };
    if (seen.has(username)) continue;
    seen.add(username);
    team.push({ username, role: SHOW_TEAM_ROLES.some((r) => r.id === o.role) ? (o.role as ShowTeamRole) : "moderator" });
  }
  if (team.length > SHOW_TEAM_MAX) return { ok: false, error: `Up to ${SHOW_TEAM_MAX} people in the team.` };
  return { ok: true, team };
}
export function cleanWhere(v: unknown, cur: ShowWhere): ShowWhere {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const streams = Array.isArray(o.streams) ? [...new Set(o.streams.filter((k): k is StreamKind => (STREAM_KINDS as readonly string[]).includes(String(k))))].slice(0, STREAMS_MAX) : cur.streams;
  return { clockit: typeof o.clockit === "boolean" ? o.clockit : cur.clockit, cube: typeof o.cube === "boolean" ? o.cube : cur.cube, streams };
}
export const cleanAudience = (v: unknown, cur: ProfileLiveAudience): ProfileLiveAudience => ((PROFILE_LIVE_AUDIENCES as readonly string[]).includes(String(v)) ? (v as ProfileLiveAudience) : cur);
// The team as the live's moderators (lib/rooms-server.ts resolveMods takes { who, perms }).
export const teamMods = (team: readonly ShowTeamMember[]) => team.map((m) => ({ who: `@${m.username}`, perms: ROLE_PERMS[m.role] }));
