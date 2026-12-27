// Media Studio Pro, suites (docs/MEDIA_STUDIO_PRO.md 1D): the scoreboard for the sports suites and the run of show every suite brings.
// Pure and client-safe; it rides inside the studio (lib/studio.ts StudioState.score / .rundown, patched by applyStudioPatch), so every
// screen draws it from the room, like the rest of the graphics.
//
// Owner, 27 Dec 2026: "Suites: Events (weddings, church, conferences), Sports (football, boxing, basketball, wrestling, each with its own
// scoreboard), News and Podcast. A suite sets the graphics, the layouts and the run of show."

export const SPORTS = {
  football: { label: "Football", points: [1], periods: ["1st half", "2nd half", "Extra time", "Penalties"], clock: "up", startMs: 0, sides: ["HOME", "AWAY"] },
  basketball: { label: "Basketball", points: [1, 2, 3], periods: ["Q1", "Q2", "Q3", "Q4", "OT"], clock: "down", startMs: 10 * 60_000, sides: ["HOME", "AWAY"] },
  boxing: { label: "Boxing", points: [], periods: Array.from({ length: 12 }, (_, i) => `Round ${i + 1}`), clock: "down", startMs: 3 * 60_000, sides: ["RED", "BLUE"] },
  wrestling: { label: "Wrestling", points: [1, 2, 3, 4, 5], periods: ["Period 1", "Period 2", "Period 3"], clock: "down", startMs: 3 * 60_000, sides: ["RED", "BLUE"] },
} as const;
export type Sport = keyof typeof SPORTS;
export const isSport = (v: unknown): v is Sport => typeof v === "string" && v in SPORTS;

export type ScoreSide = { name: string; score: number };
// clock: `ms` on the clock at `at`; while running it moves from there (up or down, as the sport counts).
export type ScoreState = { on: boolean; sport: Sport; home: ScoreSide; away: ScoreSide; period: number; clock: { running: boolean; ms: number; at: string } };
export const SCORE_MAX = { name: 16, score: 999, clockMs: 99 * 60_000 } as const;

export const newScore = (sport: Sport, at = ""): ScoreState => ({
  on: false, sport, home: { name: SPORTS[sport].sides[0], score: 0 }, away: { name: SPORTS[sport].sides[1], score: 0 }, period: 0,
  clock: { running: false, ms: SPORTS[sport].startMs, at },
});

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const name = (v: unknown, fallback: string) => {
  // eslint-disable-next-line no-control-regex
  const s = String(typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, SCORE_MAX.name);
  return s || fallback;
};

// The clock as it reads now.
export function clockMs(s: Pick<ScoreState, "sport" | "clock">, now = Date.now()): number {
  if (!s.clock.running) return s.clock.ms;
  const gone = Math.max(0, now - (Date.parse(s.clock.at) || now));
  return SPORTS[s.sport].clock === "up" ? Math.min(SCORE_MAX.clockMs, s.clock.ms + gone) : Math.max(0, s.clock.ms - gone);
}
export const clockText = (ms: number) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
export const periodText = (s: Pick<ScoreState, "sport" | "period">) => SPORTS[s.sport].periods[s.period] ?? "";

// A change from the editor's Score panel, laid over the board as it stands. now: the server's time (it stamps the clock).
//   { on } · { sport } (a new board) · { home | away: { name } } · { add: { side, n } } (n one of the sport's points, or -1 to undo)
//   { period } · { clock: "start" | "stop" | "reset" } · { reset: true } (scores to 0, first period, clock reset)
export function applyScore(cur: ScoreState | undefined, input: unknown, now: Date): { ok: true; score: ScoreState } | { ok: false; error: string } {
  const p = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  if (!p) return { ok: false, error: "That scoreboard change wasn't understood." };
  const at = now.toISOString();
  let s: ScoreState = isSport(p.sport) && p.sport !== cur?.sport ? newScore(p.sport, at) : cur ? { ...cur, home: { ...cur.home }, away: { ...cur.away }, clock: { ...cur.clock } } : newScore("football", at);
  const sport = SPORTS[s.sport];
  if ("on" in p) s.on = p.on === true;
  for (const side of ["home", "away"] as const) {
    const v = p[side];
    if (v && typeof v === "object" && "name" in (v as object)) s[side].name = name((v as { name: unknown }).name, sport.sides[side === "home" ? 0 : 1]);
  }
  if (p.add && typeof p.add === "object") {
    const a = p.add as { side?: unknown; n?: unknown };
    if (a.side !== "home" && a.side !== "away") return { ok: false, error: "Choose which side scored." };
    const n = Number(a.n);
    if (!(n === -1 || (sport.points as readonly number[]).includes(n))) return { ok: false, error: `${sport.label} isn't scored that way.` };
    s[a.side].score = clamp(s[a.side].score + n, 0, SCORE_MAX.score);
  }
  if ("period" in p) {
    const i = Number(p.period);
    if (!Number.isInteger(i) || i < 0 || i >= sport.periods.length) return { ok: false, error: "Choose a period from the list." };
    if (i !== s.period) { s.period = i; s.clock = { running: false, ms: sport.startMs, at }; }
  }
  if (p.clock === "start" && !s.clock.running) s.clock = { running: true, ms: s.clock.ms, at };
  else if (p.clock === "stop" && s.clock.running) s.clock = { running: false, ms: clockMs(s, now.getTime()), at };
  else if (p.clock === "reset") s.clock = { running: false, ms: sport.startMs, at };
  if (p.reset === true) s = { ...newScore(s.sport, at), on: s.on, home: { name: s.home.name, score: 0 }, away: { name: s.away.name, score: 0 } };
  return { ok: true, score: s };
}

// The run of show: a suite's segments in order, and where the show is. Next puts the segment on the strap (the lower third's kicker).
export type Rundown = { items: string[]; at: number };
export const RUNDOWN_MAX = { items: 20, item: 40 } as const;
export function cleanRundown(cur: Rundown | undefined, input: unknown): { ok: true; rundown: Rundown } | { ok: false; error: string } {
  const p = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  if (!p) return { ok: false, error: "That running order wasn't understood." };
  const items = "items" in p
    ? (Array.isArray(p.items) ? p.items : []).map((x) => name(x, "")).filter(Boolean).map((x) => x.slice(0, RUNDOWN_MAX.item)).slice(0, RUNDOWN_MAX.items)
    : cur?.items ?? [];
  const at = "at" in p ? Number(p.at) : cur?.at ?? 0;
  if (!Number.isInteger(at) || at < 0 || (items.length && at >= items.length)) return { ok: false, error: "That segment isn't in the running order." };
  return { ok: true, rundown: { items, at: items.length ? at : 0 } };
}
