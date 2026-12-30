// "Live Field Reporting: Elections and Public Events", its certificate and the Volunteer Appreciation Pack (docs/FIELD_REPORTING.md; owner,
// 30 Dec 2026: "that is the only promise", "only for people who are selected", "passed through course without participation earns only
// certificate"; samples approved the same day: "Build it"). Pure and client-safe; the server is lib/field-reporting-server.ts.
//
// The course is free for everyone. The certificate is free for people our team selected on the observers' portal; everyone else pays
// #NotesApp's own certificate fee, with nothing added for the teacher. The pack is for someone who was selected, passed the course, took part
// and has a passed identity check. It starts switched off, and nobody sees a word about it until a super admin switches it on.
import { addMonths } from "./challenge";
import { GOLD_PRICING } from "./gold";
import { currentPricing } from "./pricing";
import { TIERS } from "./tiers";
import { BONUS_DAYS } from "./wallet";

export { REPORTING_KEY, REPORTING_SLUG, isReportingCourse } from "./course-media";

// What's in the pack. The election reporter's badge is the fourth thing: it's given while they report (lib/election-badge.ts), not here.
export const PACK_NAME = "Volunteer Appreciation Pack";
export const PACK = { goldMonths: 3, proMonths: 3, bonusKobo: 1_000_000, bonusDays: BONUS_DAYS } as const;
export type PackPart = "gold" | "pro" | "credits";
export const PACK_PARTS: PackPart[] = ["gold", "pro", "credits"];

// ── Settings ── serverConfig/volunteerPack
export type PackSettings = { on: boolean; gold: boolean; pro: boolean; credits: boolean; most: number; opensOn: string; closesOn: string }; // the days in Lagos
export const LAST_VOTE = "2027-02-06"; // the same day as lib/election-observers.ts VOTES (checked in tests/field-reporting)
export const PACK_DEFAULTS: PackSettings = { on: false, gold: true, pro: true, credits: true, most: 372, opensOn: "2027-02-07", closesOn: "2027-03-07" };
// Who was selected is deleted 30 days after the last vote (lib/election-observers.ts OBSERVERS_DELETE_AT), so the pack can't be opened after that.
export const PACK_LAST_DAY = "2027-03-08";
export const PACK_MOST = 5_000;
const isDay = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export function cleanPackSettings(cur: PackSettings, b: Record<string, unknown>): { ok: true; settings: PackSettings } | { ok: false; error: string } {
  const s = { ...cur };
  for (const k of ["on", "gold", "pro", "credits"] as const) if (k in b) s[k] = b[k] === true;
  if ("most" in b) {
    const n = typeof b.most === "number" ? b.most : /^\d{1,5}$/.test(String(b.most ?? "").trim()) ? Number(b.most) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > PACK_MOST) return { ok: false, error: `Most people: a whole number up to ${PACK_MOST.toLocaleString("en-GB")}.` };
    s.most = n;
  }
  for (const k of ["opensOn", "closesOn"] as const) if (k in b) { if (!isDay(b[k])) return { ok: false, error: "Choose the day it opens and the day it closes." }; s[k] = b[k]; }
  if (s.closesOn < s.opensOn) return { ok: false, error: "It has to close after it opens." };
  if (s.closesOn > PACK_LAST_DAY) return { ok: false, error: "The latest closing day is 8 March 2027. After that, who was selected has been deleted." };
  if (s.on && !PACK_PARTS.some((p) => s[p])) return { ok: false, error: "Leave at least one thing in the pack, or switch it off." };
  return { ok: true, settings: s };
}
const lagosDay = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
export type PackPhase = "before" | "open" | "closed";
export const packPhase = (s: Pick<PackSettings, "opensOn" | "closesOn">, now: Date): PackPhase => { const d = lagosDay(now); return d < s.opensOn ? "before" : d > s.closesOn ? "closed" : "open"; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dayText = (d: string, year = false) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}${year ? ` ${d.slice(0, 4)}` : ""}`;

// ── Who earns it ──
export type PackSteps = { selected: boolean; passed: boolean; tookPart: boolean; checked: boolean };
export const STEP_LABEL: Record<keyof PackSteps, string> = { selected: "Selected by the team", passed: "Course passed", tookPart: "Went on air, or had an update used", checked: "Identity checked by Dojah" };
export const PACK_STEPS = Object.keys(STEP_LABEL) as (keyof PackSteps)[];
export const earned = (s: PackSteps) => PACK_STEPS.every((k) => s[k]);

// ── What each part does for this account ──
// start: from now (or after the free time it already has), ending by itself. hold: they pay for it now, so it waits until what they paid for
// ends and then starts by itself. none: they already have it with no end date, or a bigger plan, so there's nothing to add.
export type PartPlan = { do: "start"; until: string } | { do: "hold"; after: string } | { do: "none" };
export type PackUser = { accountTier?: string; role?: string; trialTier?: string; trialUntil?: string; goldBadge?: { kind?: string } | null; goldUntil?: string };
export type PackSub = { status?: string; tier?: string; currentPeriodEnd?: string } | undefined;
const ahead = (iso: string | undefined, now: Date) => !!iso && Date.parse(iso) > now.getTime();
// Still paid for: an active subscription, or one cancelled with days left on it.
const paying = (s: PackSub, now: Date) => !!s && (s.status === "active" || (s.status === "cancelled" && ahead(s.currentPeriodEnd, now)));
const RANK: Record<string, number> = { standard: 0, basic: 1, pro: 2, business: 3, enterprise: 4 };
export function goldPlan(u: PackUser, sub: PackSub, now: Date): PartPlan {
  if (paying(sub, now)) return { do: "hold", after: sub!.currentPeriodEnd ?? now.toISOString() };
  if (u.goldBadge && !u.goldUntil) return { do: "none" };
  return { do: "start", until: addMonths(u.goldBadge ? u.goldUntil : undefined, now, PACK.goldMonths) };
}
export function proPlan(u: PackUser, sub: PackSub, now: Date): PartPlan {
  if (paying(sub, now)) return { do: "hold", after: sub!.currentPeriodEnd ?? now.toISOString() };
  if (ahead(u.trialUntil, now)) return u.trialTier === "pro" ? { do: "start", until: addMonths(u.trialUntil, now, PACK.proMonths) } : { do: "hold", after: u.trialUntil! };
  if ((RANK[u.accountTier ?? ""] ?? 0) >= RANK.pro) return { do: "none" };
  return { do: "start", until: addMonths(undefined, now, PACK.proMonths) };
}
export const HOLD_MONTHS = 12; // a part that waits is given up after a year
// What the plan rides on, so it ends by itself and doesn't count as their own free trial (lib/tier-billing.ts expireOrgTrials).
export const PACK_SOURCE = "promo:volunteers";

// Why this account can't open it even though the person earned it, or "".
export function accountProblem(u: (PackUser & { suspended?: boolean; accountKind?: string; teen?: boolean }) | undefined): string {
  if (!u) return "Finish setting up your profile first.";
  if (u.suspended === true) return "Your account can't open it while it's suspended.";
  if (u.accountKind === "organisation") return "It's for a person's own account, not an organisation's.";
  if (u.teen === true) return "It's for people who are 18 or over.";
  if (u.role === "reader" || !u.accountTier || u.accountTier === "standard") return "Pro needs a publishing account. Switch to Free Basic first (Settings → Plan). It's free.";
  return "";
}

// ── The record ── volunteerPacks/{uid}, server-only. Someone our team marked as having taken part has one before they open anything.
export type PartRecord = { state: "started"; until: string } | { state: "held"; after: string } | { state: "none" } | { state: "over" };
export type PackRecord = {
  uid: string; openedAt?: string; parts?: Partial<Record<PackPart, PartRecord>>; held?: boolean; holdUntil?: string;
  tookPart?: { at: string; byUid: string; byEmail: string };
};
// What their own page gets. Nothing at all (null) while it's switched off, unless they've already opened one.
export type PackView = {
  steps: PackSteps; phase: PackPhase; opensOn: string; closesOn: string; offer: PackPart[]; full: boolean; problem: string;
  openedAt?: string; parts?: Partial<Record<PackPart, PartRecord>>;
};
export const mayOpen = (v: PackView) => !v.openedAt && v.phase === "open" && !v.full && !v.problem && earned(v.steps);

// ── What it costs ── if everyone up to the cap opens one. The first list is money we'd really pay out: Dojah's own price for a check (their
// quote, 2026) and what Pro's extra AI use can cost us, both the most it could be. The second is what we'd normally charge.
export const DOJAH_CHECK_KOBO = 90_000;
export const PRO_AI_MONTH_KOBO = 70_000;
export type CostLine = { label: string; kobo: number };
export function packCost(most: number, s: Pick<PackSettings, PackPart>): { pay: CostLine[]; payKobo: number; worth: CostLine[] } {
  const pro = TIERS.find((t) => t.tier === "pro")?.monthlyKobo ?? 0;
  const pay = [{ label: "Dojah checks, one each at ₦900", kobo: DOJAH_CHECK_KOBO * most }, ...(s.pro ? [{ label: `Nana's extra AI use on Pro, ${PACK.proMonths} months`, kobo: PRO_AI_MONTH_KOBO * PACK.proMonths * most }] : [])];
  const worth = [
    ...(s.credits ? [{ label: "Bonus Credits", kobo: PACK.bonusKobo * most }] : []), ...(s.pro ? [{ label: `Pro, ${PACK.proMonths} months`, kobo: pro * PACK.proMonths * most }] : []),
    ...(s.gold ? [{ label: `Gold ✓, ${PACK.goldMonths} months`, kobo: GOLD_PRICING.personal.monthlyKobo * PACK.goldMonths * most }] : []),
    { label: "Free certificates", kobo: currentPricing().coursePackages.certificateMinKobo * most },
  ];
  return { pay, payKobo: pay.reduce((n, l) => n + l.kobo, 0), worth };
}

// ── What our team sees ── (Admin → Live Field Reporting, super admins only)
export type PackPerson = { uid: string; name: string; tag?: string; state: string; passed: boolean; checked: boolean; tookPart: boolean; byHand: boolean; checkIns: number; opened: boolean };
export type PackCounts = Record<keyof PackSteps, number> & { opened: number };
export const countPeople = (p: PackPerson[], opened: number): PackCounts => ({
  selected: p.length, passed: p.filter((x) => x.passed).length, tookPart: p.filter((x) => x.tookPart).length, checked: p.filter((x) => x.checked).length, opened,
});
