// Media Studio Pro: standby guests (docs/MEDIA_STUDIO_PRO.md "Standby guests"; owner, 30 Dec 2026: "we can get main presenters and commentators
// and party representatives on standby for reactions as the broadcast go"). Sample approved the same day. Pure and client-safe; the server
// side is lib/studio-standby-server.ts.
//
// - A standby guest is someone in the host's team (lib/studio-crew.ts) with a role: main presenter, commentator, or party representative.
//   They wait there, not backstage, and Bring in calls them up.
// - Every party's time on air is counted for each day (Lagos time), so producers see when one has had less than the others.
export type StandbyRole = "presenter" | "commentator" | "party";
export type StandbyInfo = { role: StandbyRole; party?: string; topic?: string }; // topic: "Results and turnout", "From 2 PM"
export const STANDBY_ROLES: { id: StandbyRole; label: string; group: string }[] = [
  { id: "presenter", label: "Main presenter", group: "Main presenters" }, { id: "commentator", label: "Commentator", group: "Commentators" }, { id: "party", label: "Party representative", group: "Party representatives" },
];
export const PARTY_MAX = 40, TOPIC_MAX = 60;
const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
// "" takes them off standby.
export function cleanStandby(b: Record<string, unknown>): { ok: true; standby: StandbyInfo | null } | { ok: false; error: string } {
  if (!b.role) return { ok: true, standby: null };
  if (!STANDBY_ROLES.some((r) => r.id === b.role)) return { ok: false, error: "Choose their part in the show." };
  const party = b.role === "party" ? line(b.party, PARTY_MAX) : "", topic = line(b.topic, TOPIC_MAX);
  if (b.role === "party" && !party) return { ok: false, error: "Write the party's name." };
  return { ok: true, standby: { role: b.role as StandbyRole, ...(party ? { party } : {}), ...(topic ? { topic } : {}) } };
}
// Beside their name on the picture.
export const standbyTitle = (s: Pick<StandbyInfo, "role" | "party"> | null | undefined) => (!s ? "" : s.role === "party" ? s.party ?? "Party" : s.role === "presenter" ? "Presenter" : "Commentator");

// ── Time on air ──
// studioAir/{hostUid}_{uid}, server-only: seconds on air for each Lagos day, and since when if they're on now.
export type AirDoc = { hostUid: string; uid: string; name: string; role: StandbyRole; party: string; room?: string; onAt?: string; days: Record<string, number> };
const LAGOS_MS = 3600_000, DAY = 86_400_000;
export const lagosDay = (t = Date.now()) => new Date(t + LAGOS_MS).toISOString().slice(0, 10);
// A stretch on air, shared between the days it crosses.
export function airSplit(from: number, to: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let a = from; a < to;) { const end = Math.min(to, Math.floor((a + LAGOS_MS) / DAY + 1) * DAY - LAGOS_MS); out[lagosDay(a)] = Math.round((end - a) / 1000); a = end; }
  return out;
}
export const secondsToday = (d: Pick<AirDoc, "onAt" | "days"> | undefined, now = Date.now()) => (d?.days?.[lagosDay(now)] ?? 0) + (d?.onAt ? airSplit(Date.parse(d.onAt), now)[lagosDay(now)] ?? 0 : 0);
export type PartyTime = { party: string; seconds: number; less: number }; // less: seconds behind the party with the most, when that's worth a word
export const partyKey = (p: string) => p.trim().toLowerCase();
export function partyTimes(rows: { party: string; seconds: number }[]): PartyTime[] {
  const by = new Map<string, { party: string; seconds: number }>();
  for (const r of rows) { const k = partyKey(r.party), x = by.get(k) ?? { party: r.party, seconds: 0 }; x.seconds += r.seconds; by.set(k, x); }
  const list = [...by.values()], most = Math.max(0, ...list.map((x) => x.seconds));
  return list.map((x) => ({ ...x, less: most - x.seconds >= 180 && x.seconds < most * 0.7 ? most - x.seconds : 0 })).sort((a, b) => a.party.localeCompare(b.party));
}
export const minutesText = (s: number) => (s < 60 ? (s ? "under a minute" : "0 min") : `${Math.round(s / 60)} min`);
// Campaigning stops 24 hours before voting starts, so the show keeps party guests off air on these days (the election plan).
export const PARTY_QUIET_DAYS = ["2027-01-15", "2027-01-16", "2027-02-05", "2027-02-06"];
export const partyQuiet = (now = Date.now()) => PARTY_QUIET_DAYS.includes(lagosDay(now));
export type StandbyRow = StandbyInfo & { uid: string; name: string; avatar: string; state: "air" | "backstage" | "called" | "ready" | "away"; seconds: number };
