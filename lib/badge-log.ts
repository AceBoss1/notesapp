// Who gave a member's badge, and when (owner, 14 Dec 2026: "whoever admin gives a badge, the log should show which admin gave our
// gold badge or even maroon badge … even verified by Dojah should show"). Pure and client-safe: the shapes, the words, and how the
// Badges part of Admin → Users → a member works out the giver. The server half (writing and reading the log) is
// lib/badge-log-server.ts.
//
// The log, badgeGrants/{auto}, is private: only the server writes or reads it (firestore.rules), and admins see it through
// /api/admin/members. Admin names never go on the member's own account, because public profiles send out the gold badge details.
//
// Badges given before the log existed have no line in it. For those, the Badges part reads the older records (the member's change
// History from the Users page, and the gold application's approval) and marks what it finds "from older records". Where no record
// says who gave it, it says "admin not recorded". It never guesses a name.

export type LoggedBadge = "gold" | "maroon";
export type BadgeAction = "given" | "removed" | "renewed" | "lapsed" | "approved" | "declined" | "checked";
// How it happened: an admin on an admin page, a payment, Dojah's identity check, or an organisation's registration being confirmed.
export type BadgeHow = "admin" | "payment" | "dojah" | "organisation" | "challenge" | "volunteer";

export type DojahResult = { passed: boolean; status: string; at: string };

export type BadgeLogEntry = {
  id: string;
  uid: string;
  badge: LoggedBadge;
  action: BadgeAction;
  how: BadgeHow;
  goldKind?: "identity" | "endorsement";
  byUid: string | null; // the admin, "system" (payments, renewals, lapses), "dojah", or null when no record says
  byName: string; // "" when not recorded
  at: string;
  note?: string;
  ref?: string; // a payment reference or "badgeRequests/<uid>"
  dojah?: DojahResult;
  older?: true; // read from older records, not written to the log at the time
};

export const NOT_RECORDED = "admin not recorded";
export const SYSTEM = "system";
export const DOJAH = "dojah";

export const BADGE_NAME: Record<LoggedBadge, string> = { gold: "Gold ✔", maroon: "Maroon ✔" };

const ACTION_WORD: Record<BadgeAction, string> = {
  given: "given", removed: "removed", renewed: "renewed", lapsed: "lapsed", approved: "application approved", declined: "application declined", checked: "identity checked",
};

// Who, in words: an admin's name, "Dojah (automatic)", "payment", or "admin not recorded".
export function byWords(e: Pick<BadgeLogEntry, "byUid" | "byName" | "how">): string {
  if (e.byUid === DOJAH) return "Dojah (automatic)";
  if (e.byUid === SYSTEM) return e.how === "payment" ? "payment" : "the system";
  return e.byName || NOT_RECORDED;
}

// One line of the log: "Gold ✔ (endorsed) given by Ada Obi" · "Gold ✔ identity checked by Dojah: passed".
export function logLine(e: BadgeLogEntry): string {
  const kind = e.goldKind ? ` (${e.goldKind === "identity" ? "identity checked" : "endorsed"})` : "";
  if (e.action === "checked") return `${BADGE_NAME[e.badge]} identity checked by Dojah: ${e.dojah?.passed ? "passed" : "not passed"}${e.dojah?.status ? ` (${e.dojah.status})` : ""}`;
  const via = e.how === "organisation" ? " (organisation registration confirmed)" : "";
  return `${BADGE_NAME[e.badge]}${kind} ${ACTION_WORD[e.action]}${via} by ${byWords(e)}`;
}

export const newestFirst = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);

// ── Older records (before the log) ────────────────────────────────────────────────────────────────────────────────────────────────

export type HistoryLine = { id: string; what: string; detail: string; byUid: string; byName: string; at: string };
export type ApplicationRecord = {
  status?: string; kind?: "identity" | "endorsement"; resolvedAt?: string; resolvedByUid?: string; resolvedByName?: string;
  dojah?: { verificationStatus?: string; passed?: boolean; terminal?: boolean; receivedAt?: string };
};

// History lines from the Users page ("gold": "none → endorsement"; "badge request": "Approved") and the gold application, as log
// entries marked `older`. Only what came before the member's first real log line, so nothing shows twice.
export function olderEntries(uid: string, history: HistoryLine[], app: ApplicationRecord | null, logStart: string | null): BadgeLogEntry[] {
  const before = (at: string) => !logStart || at < logStart;
  const out: BadgeLogEntry[] = [];
  for (const h of history) {
    if (!before(h.at)) continue;
    if (h.what === "gold") {
      const to = h.detail.split("→").pop()?.trim().split(/\s/)[0] ?? "";
      const goldKind = to === "identity" || to === "endorsement" ? to : undefined;
      out.push({ id: `h_${h.id}`, uid, badge: "gold", action: goldKind ? "given" : "removed", how: "admin", ...(goldKind ? { goldKind } : {}), byUid: h.byUid || null, byName: h.byName || "", at: h.at, older: true });
    } else if (h.what === "badge request" && /^(Approved|Declined)/.test(h.detail)) {
      out.push({ id: `h_${h.id}`, uid, badge: "gold", action: h.detail.startsWith("Approved") ? "approved" : "declined", how: "admin", byUid: h.byUid || null, byName: h.byName || "", at: h.at, older: true });
    }
  }
  if (app?.dojah?.terminal && app.dojah.receivedAt && before(app.dojah.receivedAt)) {
    out.push({ id: "app_dojah", uid, badge: "gold", action: "checked", how: "dojah", goldKind: "identity", byUid: DOJAH, byName: "Dojah", at: app.dojah.receivedAt, dojah: { passed: !!app.dojah.passed, status: app.dojah.verificationStatus ?? "", at: app.dojah.receivedAt }, older: true });
  }
  // The application's approval, unless a History line already recorded it (same decision within ten minutes).
  if (app?.resolvedAt && before(app.resolvedAt) && ["approved", "rejected", "active"].includes(app.status ?? "")) {
    const approved = app.status !== "rejected";
    const near = out.some((e) => (e.action === "approved" || e.action === "declined") && Math.abs(Date.parse(e.at) - Date.parse(app.resolvedAt!)) < 10 * 60_000);
    if (!near) {
      const auto = app.resolvedByUid === DOJAH;
      out.push({ id: "app_decision", uid, badge: "gold", action: approved ? "approved" : "declined", how: auto ? "dojah" : "admin", ...(app.kind ? { goldKind: app.kind } : {}), byUid: auto ? DOJAH : app.resolvedByUid || null, byName: auto ? "Dojah" : app.resolvedByName || "", at: app.resolvedAt, older: true });
    }
  }
  return out.sort(newestFirst);
}

// ── The Badges part: each badge held now, and who gave it ────────────────────────────────────────────────────────────────────────

export type BadgeProfile = {
  role?: string; verified?: boolean; accountTier?: string; badgeUntil?: string; accountKind?: string; suspended?: boolean; kid?: boolean;
  goldBadge?: { kind: "identity" | "endorsement"; grantedAt: string; note?: string; track?: string }; goldUntil?: string;
  org?: { rcStatus?: string; rcVerifiedAt?: string; rcNote?: string } | null;
};

export type Giver = { by: string; at: string | null; how: BadgeHow | "plan" | "role" | "unknown"; older?: boolean; approvedBy?: string };
export type GoldNow = { kind: "identity" | "endorsement"; grantedAt: string; until: string | null; giver: Giver; dojah: DojahResult | null };
export type MaroonNow = { because: string; giver: Giver | null; until: string | null; registration?: Giver | null };

const INTERNAL_ROLES = ["admin", "staff", "volunteer"];
const ROLE_WORD: Record<string, string> = { admin: "Admin role", staff: "Staff writer role", volunteer: "Guest writer role" };
const PLAN_WORD: Record<string, string> = { business: "Business plan", enterprise: "Enterprise plan" };

// The newest entry in `log` (log or older) that matches.
const latest = (log: BadgeLogEntry[], f: (e: BadgeLogEntry) => boolean) => log.filter(f).sort(newestFirst)[0];
const latestHistory = (history: HistoryLine[], what: string, to: (d: string) => boolean) =>
  history.filter((h) => h.what === what && to(h.detail.split("→").pop()?.trim() ?? "")).sort(newestFirst)[0];

export function goldNow(p: BadgeProfile, log: BadgeLogEntry[], app: ApplicationRecord | null): GoldNow | null {
  const g = p.goldBadge;
  if (!g) return null;
  const until = p.goldUntil ?? null;
  const dojahLine = latest(log, (e) => e.action === "checked" && !!e.dojah);
  const dojah = dojahLine?.dojah ?? null;
  // The newest "given" counts only if no removal came after it (a removal then a grant made outside any admin page has no giver).
  const given = latest(log, (e) => e.badge === "gold" && e.action === "given");
  const removed = latest(log, (e) => e.badge === "gold" && e.action === "removed");
  const firstGiven = given && (!removed || removed.at < given.at) ? given : undefined;
  const approval = latest(log, (e) => e.badge === "gold" && e.action === "approved");
  const approvedBy = approval ? byWords(approval) : app?.resolvedAt && app.status !== "rejected" ? (app.resolvedByUid === DOJAH ? "Dojah (automatic)" : app.resolvedByName || NOT_RECORDED) : undefined;
  let giver: Giver;
  if (firstGiven) {
    giver = { by: byWords(firstGiven), at: firstGiven.at, how: firstGiven.how, ...(firstGiven.older ? { older: true } : {}), ...(firstGiven.how === "payment" && approvedBy ? { approvedBy } : {}) };
  } else if (g.track && app?.status === "active") {
    // A paid gold badge switched on before the log: the payment turned it on; the admin's part was approving the application.
    giver = { by: "payment", at: g.grantedAt, how: "payment", older: true, ...(approvedBy ? { approvedBy } : {}) };
  } else {
    giver = { by: NOT_RECORDED, at: g.grantedAt, how: "unknown", older: true };
  }
  return { kind: g.kind, grantedAt: g.grantedAt, until, giver, dojah };
}

// Why the maroon ✔ shows (the same order as lib/users.ts hasVerifiedBadge), and who did the thing that gave it.
export function maroonNow(p: BadgeProfile, log: BadgeLogEntry[], history: HistoryLine[], now = Date.now()): MaroonNow | null {
  if (p.suspended === true) return null;
  const fromHistory = (h: HistoryLine | undefined, how: Giver["how"]): Giver => h ? { by: h.byName || NOT_RECORDED, at: h.at, how, older: true } : { by: NOT_RECORDED, at: null, how: "unknown", older: true };
  const role = p.role ?? "reader";
  if (INTERNAL_ROLES.includes(role)) return { because: ROLE_WORD[role], giver: fromHistory(latestHistory(history, "role", (to) => to === role), "role"), until: null };
  if (p.verified === true) return { because: "Verified mark set on the account", giver: { by: NOT_RECORDED, at: null, how: "unknown", older: true }, until: null };
  const tier = p.accountTier ?? "standard";
  const addonUntil = p.badgeUntil && Date.parse(p.badgeUntil) > now ? p.badgeUntil : null;
  const plan = tier === "business" || tier === "enterprise";
  if (!plan && !addonUntil) return null;
  const registration = p.accountKind === "organisation" ? registrationGiver(p, log) : undefined;
  if (p.accountKind === "organisation" && p.org?.rcStatus !== "verified") return null;
  if (plan) {
    const h = latestHistory(history, "tier", (to) => to === tier);
    return { because: PLAN_WORD[tier], giver: h ? fromHistory(h, "plan") : { by: "the plan (paid or trial)", at: null, how: "plan" }, until: null, ...(registration !== undefined ? { registration } : {}) };
  }
  const paid = latest(log, (e) => e.badge === "maroon" && e.how === "payment" && (e.action === "given" || e.action === "renewed"));
  return { because: "Paid badge add-on", giver: paid ? { by: "payment", at: paid.at, how: "payment" } : { by: "payment", at: null, how: "payment", older: true }, until: addonUntil, ...(registration !== undefined ? { registration } : {}) };
}

function registrationGiver(p: BadgeProfile, log: BadgeLogEntry[]): Giver | null {
  if (p.org?.rcStatus !== "verified") return null;
  const e = latest(log, (x) => x.how === "organisation" && x.action === "given");
  if (e) return { by: byWords(e), at: e.at, how: "organisation" };
  if (p.org.rcNote === "Confirmed by corporate identity check") return { by: "Dojah (corporate identity check)", at: p.org.rcVerifiedAt ?? null, how: "dojah", older: true };
  return { by: NOT_RECORDED, at: p.org.rcVerifiedAt ?? null, how: "unknown", older: true };
}
