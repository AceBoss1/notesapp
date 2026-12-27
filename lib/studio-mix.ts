// Media Studio Pro, sound (docs/MEDIA_STUDIO_PRO.md 1C). Pure and client-safe; the server side is studioStep "mix" and "lat" in
// lib/rooms-server.ts.
//
// Owner, 27 Dec 2026:
// - "Same-room sound. When most cameras are in one hall, the producer's screen decides which microphones are open, so phones next to each
//   other don't feed back."  → hall mode: only the open microphones reach viewers (the relay doesn't forward the others to them).
// - "Sync is automatic, with a slider kept as an override. The studio measures each camera's delay and holds the others back to match.
//   ... a Wi-Fi camera is 1 to 3 seconds late, so the show waits for it."  → each camera reports how late it is (lat); every screen holds
//   the earlier cameras back by the difference (holdBack), plus the producer's own slider (offset).
// - The producer's mixer: a volume for each person (gain), applied on every viewer's screen.

export const MIX = { gainMin: 0, gainMax: 1, offsetMin: -500, offsetMax: 3000, holdMax: 3000, latMax: 5000, latStep: 40 } as const;

export type MixState = {
  hall: boolean; // same-room sound: only `open` microphones reach viewers
  open: string[]; // in hall mode, whose microphones are open
  gain: Record<string, number>; // 0..1, 1 = as sent (a browser plays a received stream at 100% at most)
  offset: Record<string, number>; // ms the producer adds (or takes off) by hand
  auto: boolean; // automatic sync on
  lat: Record<string, number>; // ms each camera reports it is behind (written by that camera's own device)
};
export const DEFAULT_MIX: MixState = { hall: false, open: [], gain: {}, offset: {}, auto: true, lat: {} };
export const mixOf = (r: { mix?: Partial<MixState> | null }): MixState => ({ ...DEFAULT_MIX, ...(r.mix ?? {}) });

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// May viewers hear this person's microphone? Always, unless hall mode is on and the producer hasn't opened it.
export const micLive = (m: Pick<MixState, "hall" | "open">, uid: string) => !m.hall || m.open.includes(uid);

// A change from the producer's mixer. seats: who has a seat now (host and speakers); anything about anyone else is dropped.
export function cleanMixPatch(cur: MixState, input: unknown, seats: readonly string[]): { ok: true; mix: MixState } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "Nothing to change in the sound." };
  const p = input as Record<string, unknown>;
  const next: MixState = { ...cur, gain: { ...cur.gain }, offset: { ...cur.offset }, open: [...cur.open], lat: { ...cur.lat } };
  if ("hall" in p) next.hall = p.hall === true;
  if ("auto" in p) next.auto = p.auto === true;
  if ("open" in p) {
    if (!Array.isArray(p.open)) return { ok: false, error: "Choose whose microphones are open." };
    next.open = [...new Set(p.open.map(String))].filter((u) => seats.includes(u));
  }
  for (const [key, lo, hi] of [["gain", MIX.gainMin, MIX.gainMax], ["offset", MIX.offsetMin, MIX.offsetMax]] as const) {
    const v = p[key];
    if (v === undefined) continue;
    if (!v || typeof v !== "object") return { ok: false, error: "That sound change wasn't understood." };
    for (const [u, raw] of Object.entries(v as Record<string, unknown>)) {
      if (!seats.includes(u)) continue;
      const n = num(raw);
      if (n === null) return { ok: false, error: "That sound change wasn't understood." };
      next[key][u] = key === "gain" ? Math.round(clamp(n, lo, hi) * 100) / 100 : Math.round(clamp(n, lo, hi));
    }
  }
  // Keep only people who still have a seat.
  for (const k of ["gain", "offset", "lat"] as const) for (const u of Object.keys(next[k])) if (!seats.includes(u)) delete next[k][u];
  next.open = next.open.filter((u) => seats.includes(u));
  return { ok: true, mix: next };
}

// A camera's own report of how late it is (ms). null: not a number, so nothing is written.
export const cleanLatency = (v: unknown): number | null => { const n = num(v); return n === null ? null : Math.round(clamp(n, 0, MIX.latMax)); };
// Worth writing: a first report, or a change of more than latStep (a room is written a few times a minute at most).
export const latencyChanged = (cur: number | undefined, next: number) => cur === undefined || Math.abs(cur - next) > MIX.latStep;
// A camera's latency estimated from its own send statistics: half the round trip to the relay, plus the camera and encoder (about 80 ms
// on a phone). Phones differ by about a tenth of a second; Wi-Fi a lot more.
export const latencyFrom = (rttSeconds: number | null | undefined, captureMs = 80) => (rttSeconds == null || !Number.isFinite(rttSeconds) ? null : Math.round(rttSeconds * 500 + captureMs));

// How long each screen holds each camera back (ms), so they all line up with the latest one: with automatic sync, the latest camera's
// delay minus this one's; then the producer's slider; never below 0 or above holdMax.
export function holdBack(m: Pick<MixState, "auto" | "lat" | "offset">, uids: readonly string[]): Record<string, number> {
  const known = uids.map((u) => m.lat[u]).filter((n): n is number => typeof n === "number");
  const latest = known.length ? Math.max(...known) : 0;
  const out: Record<string, number> = {};
  for (const u of uids) {
    const auto = m.auto && typeof m.lat[u] === "number" ? latest - m.lat[u] : 0;
    out[u] = Math.round(clamp(auto + (m.offset[u] ?? 0), 0, MIX.holdMax));
  }
  return out;
}
export const gainOf = (m: Pick<MixState, "gain">, uid: string) => clamp(m.gain[uid] ?? 1, MIX.gainMin, MIX.gainMax);
