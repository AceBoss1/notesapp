// ClockIt-Na live wars (owner, 21 Dec 2026: "approved all your mocks-build", the ClockIt-Na live mockups). Going live from ClockIt-Na
// offers a kind of live: Just me (the free profile live as before), Fan wars, Tap wars, a Gifting challenge or, since v0.289.0, Stream a
// game (lib/live-games.ts; Play a friend live comes later and shows as "Coming soon"). The choice is kept on the room (RoomDoc.format)
// and a round is RoomDoc.battle.
// Pure and client-safe; the server side is lib/live-wars-server.ts.
//
// - Fan wars: the host invites another creator onto the stage (the usual invite), then starts a round of 3 or 5 minutes. Every paid gift
//   sent in the live to one of the two during the round adds to that side: 1 point for every ₦1 gifted. Viewers pick a side by who they
//   gift. The side with more points when the time ends wins; the forfeit both agreed is shown with the result.
// - Tap wars: free. Viewers tap their creator's half of the screen; each tap is a point. Phones send taps in batches about once a second
//   and the server keeps each viewer to TAP_RATE taps a second (a small bucket, so a short burst is fine; extra taps are dropped). With
//   "taps and gifts" a gift to a side also adds 1 point for every ₦10 gifted (TAP_GIFT_NAIRA).
// - Gifting challenge: the host alone sets a goal (a number of one catalogue gift, e.g. 50 Jollof Plates, or a naira total), a time limit
//   (5, 10 or 15 minutes) and, if they like, what they'll do when it's reached. Gifts to the host fill the bar.
//
// A presenter's round (Adams, 27 Dec 2026, the Valentine closing show): the host may leave themselves out and put any two people on stage
// against each other, or set a gifting challenge for someone on stage. The gifts go to the people playing, never to the presenter.
//
// Every side keeps its top three fans (who gave it the most points). Scores only go up, so keeping the top three as each gift or batch
// arrives is exact.

// A catalogue gift id (lib/gift-catalogue.ts GiftMotif). Kept as a plain string here: lib/rooms.ts uses these types and the live-rooms
// worker compiles lib/rooms.ts on its own, without the rest of the app.
type GiftMotif = string;

export const LIVE_FORMATS = ["solo", "fans", "taps", "goal", "game"] as const;
export type LiveFormat = (typeof LIVE_FORMATS)[number];
export const isLiveFormat = (v: unknown): v is LiveFormat => typeof v === "string" && (LIVE_FORMATS as readonly string[]).includes(v);
export type BattleKind = Exclude<LiveFormat, "solo" | "game">;
export const isBattleKind = (v: unknown): v is BattleKind => v === "fans" || v === "taps" || v === "goal";

// The Go live picker on ClockIt-Na. soon: shown, not chosen yet.
export const FORMAT_ROWS: { id: LiveFormat | "friend"; icon: string; label: string; hint: string; soon?: boolean }[] = [
  { id: "solo", icon: "🎙", label: "Just me", hint: "A free live from your profile, as always." },
  { id: "fans", icon: "⚔️", label: "Fan wars", hint: "Invite another creator on stage. Gifts to each of you fill your side of the bar. Most points when the time ends wins." },
  { id: "taps", icon: "👆", label: "Tap wars", hint: "Free for viewers: they tap their creator's half of the screen. Every tap is a point." },
  { id: "goal", icon: "🎯", label: "Gifting challenge", hint: "Just you: set a gift goal and a time limit. The bar fills as gifts come in." },
  { id: "game", icon: "🎮", label: "Stream a game", hint: "Play an Arcade game live: your camera or avatar in a corner, your voice on top. Viewers can vote on your moves, or invite a player." },
  { id: "friend", icon: "🤝", label: "Play a friend live", hint: "Coming soon.", soon: true },
];
export const FORMAT_LABEL: Record<BattleKind, string> = { fans: "Fan wars", taps: "Tap wars", goal: "Gifting challenge" };

export const BATTLE_MINUTES: Record<BattleKind, readonly number[]> = { fans: [3, 5], taps: [3, 5], goal: [5, 10, 15] };
export const FORFEIT_MAX = 120;
export const PROMISE_MAX = 120;
export const GOAL_GIFTS_MAX = 999;
export const GOAL_NAIRA_MAX = 10_000_000;
export const FANS_KEPT = 3;
// Tap wars.
export const TAP_RATE = 12; // taps a second each viewer may add
export const TAP_BURST = 24; // the bucket: two seconds' worth, so a batch that arrives late isn't cut
export const TAP_SEND_MS = 1_000; // how often a phone sends its taps
export const TAP_BATCH_MAX = 60; // the most one request may carry
export const TAP_REFRESH_MS = 2_000; // the room's totals are brought up to date at most this often (one write, not one a tap)
export const TAP_SHARDS = 10; // tap counters per round, so many viewers never queue on one document
export const TAP_GIFT_NAIRA = 10; // taps and gifts: 1 point for every ₦10 gifted

export type BattleFan = { uid: string; name: string; n: number };
export type BattleSide = { uid: string; name: string; username: string; score: number; fans: BattleFan[] };
export type BattleGoal = { giftId?: GiftMotif; giftName?: string; target: number; promise?: string; reachedAt?: string };
// communityRooms/{id}.battle (server-written). status "on" while the round runs, "done" once it's counted (kept until the next round,
// so the result card stays up and the highlight can name the winner). winner: a side's uid, or "" for a draw (and for a challenge, the
// host's uid when the goal was reached).
export type LiveBattle = {
  kind: BattleKind; round: number; status: "on" | "done";
  sides: BattleSide[]; minutes: number; startedAt: string; endsAt: string; endedAt?: string;
  forfeit?: string; gifts?: boolean; goal?: BattleGoal; winner?: string; countedAt?: string;
};

export const cleanLine = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// The host's choice when they start a round, checked. Returns what to store, or why not.
export type BattleSetup = { kind: unknown; minutes?: unknown; forfeit?: unknown; gifts?: unknown; goal?: { giftId?: unknown; target?: unknown; promise?: unknown } };
export type CleanSetup = { kind: BattleKind; minutes: number; forfeit?: string; gifts?: boolean; goal?: BattleGoal };
export function cleanSetup(s: BattleSetup, giftName: (id: unknown) => { id: GiftMotif; name: string } | null): { ok: true; setup: CleanSetup } | { ok: false; error: string } {
  if (!isBattleKind(s.kind)) return { ok: false, error: "Choose Fan wars, Tap wars or a Gifting challenge." };
  const kind = s.kind;
  const minutes = Number(s.minutes);
  if (!BATTLE_MINUTES[kind].includes(minutes)) return { ok: false, error: `Choose ${BATTLE_MINUTES[kind].join(", ")} minutes.` };
  if (kind === "goal") {
    const g = s.goal ?? {};
    const target = Math.floor(Number(g.target));
    const gift = g.giftId ? giftName(g.giftId) : null;
    if (g.giftId && !gift) return { ok: false, error: "That gift isn't available." };
    const max = gift ? GOAL_GIFTS_MAX : GOAL_NAIRA_MAX;
    if (!Number.isFinite(target) || target < 1 || target > max) return { ok: false, error: gift ? `Set a goal of 1 to ${GOAL_GIFTS_MAX} gifts.` : "Set a goal in naira." };
    const promise = cleanLine(g.promise, PROMISE_MAX);
    return { ok: true, setup: { kind, minutes, goal: { ...(gift ? { giftId: gift.id, giftName: gift.name } : {}), target, ...(promise ? { promise } : {}) } } };
  }
  const forfeit = cleanLine(s.forfeit, FORFEIT_MAX);
  return { ok: true, setup: { kind, minutes, ...(forfeit ? { forfeit } : {}), ...(kind === "taps" ? { gifts: s.gifts === true } : {}) } };
}

export function newBattle(setup: CleanSetup, sides: { uid: string; name: string; username: string }[], round: number, now: Date): LiveBattle {
  return {
    kind: setup.kind, round, status: "on", minutes: setup.minutes, startedAt: now.toISOString(), endsAt: new Date(now.getTime() + setup.minutes * 60_000).toISOString(),
    sides: sides.map((s) => ({ ...s, score: 0, fans: [] })),
    ...(setup.forfeit ? { forfeit: setup.forfeit } : {}), ...(setup.gifts !== undefined ? { gifts: setup.gifts } : {}), ...(setup.goal ? { goal: setup.goal } : {}),
  };
}

// Who plays a round: what the host asked for (guest: one person on stage; sides: two of them, with the host presenting), checked against
// who is on stage. Without either, the host plays (against the only other person up, in a war). Returns the uids, or why not.
export function pickSides(kind: BattleKind, hostUid: string, stage: readonly string[], ask: { guest?: unknown; sides?: unknown }): { ok: true; sides: string[] } | { ok: false; error: string } {
  const others = stage.filter((u) => u !== hostUid);
  const guest = String(ask.guest ?? "");
  if (kind === "goal") {
    if (!guest || guest === hostUid) return { ok: true, sides: [hostUid] };
    return others.includes(guest) ? { ok: true, sides: [guest] } : { ok: false, error: "They need to be on stage for the challenge." };
  }
  if (Array.isArray(ask.sides) && ask.sides.length) {
    const two = ask.sides.map(String);
    if (two.length !== 2 || two[0] === two[1]) return { ok: false, error: "Choose the two people who play." };
    return two.every((u) => u === hostUid || others.includes(u)) ? { ok: true, sides: two } : { ok: false, error: "Both of them need to be on stage for the round." };
  }
  const one = guest || (others.length === 1 ? others[0] : "");
  if (!one) return { ok: false, error: others.length ? "Choose who you're playing against." : "Invite another creator on stage first." };
  return others.includes(one) ? { ok: true, sides: [hostUid, one] } : { ok: false, error: "They need to be on stage for the round." };
}

export const sideIndex = (b: Pick<LiveBattle, "sides">, uid: string) => b.sides.findIndex((s) => s.uid === uid);
export const battleOn = (b: Pick<LiveBattle, "status" | "endsAt"> | null | undefined, now = Date.now()): boolean => !!b && b.status === "on" && now < Date.parse(b.endsAt);
export const timeUp = (b: Pick<LiveBattle, "status" | "endsAt">, now = Date.now()) => b.status === "on" && now >= Date.parse(b.endsAt);
export const secondsLeft = (b: Pick<LiveBattle, "endsAt">, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(b.endsAt) - now) / 1000));
export const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

// What a paid gift adds, in points (0: it doesn't count). Fan wars: ₦1 a point. Tap wars with gifts on: ₦TAP_GIFT_NAIRA a point.
// Gifting challenge: the number of the chosen gift, or naira when the goal is a total.
export function giftPoints(b: Pick<LiveBattle, "kind" | "gifts" | "goal">, g: { kobo: number; animId?: string; quantity?: number }): number {
  const naira = Math.floor(Math.max(0, g.kobo) / 100);
  if (b.kind === "fans") return naira;
  if (b.kind === "taps") return b.gifts ? Math.floor(naira / TAP_GIFT_NAIRA) : 0;
  if (b.goal?.giftId) return g.animId === b.goal.giftId ? Math.max(1, Math.floor(g.quantity ?? 1)) : 0;
  return naira;
}

// The top FANS_KEPT of a side, with this fan's new total (totals only grow, so this is exact).
export function withFan(fans: readonly BattleFan[], fan: BattleFan): BattleFan[] {
  return [...fans.filter((f) => f.uid !== fan.uid), fan].sort((a, b) => b.n - a.n).slice(0, FANS_KEPT);
}
// Points to one side, from one fan whose total for that side is now `total`.
export function addToSide(b: LiveBattle, side: number, pts: number, fan: { uid: string; name: string; total: number } | null): LiveBattle {
  if (!b.sides[side] || pts <= 0) return b;
  const sides = b.sides.map((s, i) => (i !== side ? s : { ...s, score: s.score + pts, fans: fan ? withFan(s.fans, { uid: fan.uid, name: fan.name, n: fan.total }) : s.fans }));
  return { ...b, sides };
}

export const goalReached = (b: Pick<LiveBattle, "kind" | "goal" | "sides">) => b.kind === "goal" && !!b.goal && (b.sides[0]?.score ?? 0) >= b.goal.target;
// Who won: a war, the side with more points ("" when level); a challenge, the host if the goal was reached ("" if not).
export function winnerOf(b: Pick<LiveBattle, "kind" | "goal" | "sides">): string {
  if (b.kind === "goal") return goalReached(b) ? b.sides[0].uid : "";
  const [a, c] = b.sides;
  if (!a || !c || a.score === c.score) return "";
  return a.score > c.score ? a.uid : c.uid;
}
export function finished(b: LiveBattle, now: Date): LiveBattle {
  const { countedAt: _c, ...rest } = b; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...rest, status: "done", endedAt: now.toISOString(), winner: winnerOf(b) };
}

// The tap bucket of one viewer: up to TAP_BURST, refilled at TAP_RATE a second. take: how many of the n taps count.
export type TapBucket = { tokens: number; at: number };
export function takeTaps(prev: TapBucket | null | undefined, n: number, now: number): { take: number; bucket: TapBucket } {
  const want = Math.max(0, Math.min(TAP_BATCH_MAX, Math.floor(Number(n) || 0)));
  const start = prev && Number.isFinite(prev.tokens) && Number.isFinite(prev.at) ? Math.min(TAP_BURST, prev.tokens + (Math.max(0, now - prev.at) / 1000) * TAP_RATE) : TAP_BURST;
  const take = Math.min(want, Math.floor(start));
  return { take, bucket: { tokens: start - take, at: now } };
}
export const refreshDue = (b: Pick<LiveBattle, "countedAt">, now: number) => !b.countedAt || now - Date.parse(b.countedAt) >= TAP_REFRESH_MS;

const num = (n: number) => n.toLocaleString("en-GB");
const at = (s: Pick<BattleSide, "username" | "name">) => (s.username ? `@${s.username}` : s.name);
export const unitOf = (b: Pick<LiveBattle, "kind" | "goal">, n: number) => (b.kind === "goal" ? (b.goal?.giftId ? `${num(n)} ${b.goal.giftName ?? "gifts"}${n === 1 || /s$/.test(b.goal.giftName ?? "") ? "" : "s"}` : `₦${num(n)}`) : `${num(n)} ${n === 1 ? "point" : "points"}`);
export const goalText = (b: Pick<LiveBattle, "kind" | "goal">) => (b.goal ? unitOf(b, b.goal.target) : "");

// The line for the chat when a round ends ("Fan wars: @emmanuel vs @amaka · …"), and for the highlight's caption (seen from `me`:
// "Fan wars with @amaka · …").
export function resultLine(b: LiveBattle, me?: string): string {
  if (b.kind === "goal") {
    const s = b.sides[0];
    return goalReached(b) ? `🎯 Gifting challenge: ${at(s)} reached ${goalText(b)}!` : `🎯 Gifting challenge: ${unitOf(b, s.score)} of ${goalText(b)}`;
  }
  const [a, c] = b.sides;
  if (!a || !c) return FORMAT_LABEL[b.kind];
  // Seen from one of the two (a highlight's caption): "with" the other one; in the chat: both, "@a vs @c".
  const head = me ? `${FORMAT_LABEL[b.kind]} with ${at(me === c.uid ? a : c)}` : `${FORMAT_LABEL[b.kind]}: ${at(a)} vs ${at(c)}`;
  const win = b.winner ?? winnerOf(b);
  if (!win) return `${head} · a draw at ${num(a.score)} each`;
  const w = win === a.uid ? a : c, l = win === a.uid ? c : a;
  return `${head} · ${at(w)} won ${num(w.score)} to ${num(l.score)}`;
}
export const highlightCaptionFor = (b: LiveBattle, me: string) => resultLine(b, me).slice(0, 200);
// A finished war worth a highlight for both creators.
export const warForHighlight = (b: LiveBattle | null | undefined): b is LiveBattle => !!b && b.status === "done" && (b.kind === "fans" || b.kind === "taps") && b.sides.length === 2;
