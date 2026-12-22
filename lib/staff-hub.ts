import { canManageTeam, canReviewHiring, hasDept, type Access, type Dept } from "./admin-access";
import type { StaffDoc } from "./staff-ops";

// The staff Team hub (/admin/team) brought up to date with the Team hub organisations have (owner, 22 Dec 2026: "NotesApp staff needs
// updated teamhub"): People & duties, Reviews, Compliance and Staff cards for #NotesApp's own staff. Pure rules; lib/staff-hub-server.ts
// keeps the documents. The records sit in the same server-only collections as the organisations' (lib/org-hub.ts, lib/card-brand.ts)
// under this one reserved id, so the rules, the reminders and the card code are shared. It is not an account: nobody can sign in as it,
// and /api/org/* refuses it, because it has no user document and no orgMembers.
export const STAFF_ORG = "notesapp-staff-team";
export const STAFF_ORG_NAME = "NotesApp Technologies Ltd";

// Who may change what. Everyone on staff sees People & duties, their own shared reviews, the filings they look after and their own card.
export type StaffRights = { people: boolean; reviews: boolean; compliance: boolean; cards: boolean };
export const staffRights = (a: Access | null | undefined): StaffRights => ({
  people: canReviewHiring(a), // super admins, the Chief of Staff and People & HR
  reviews: canReviewHiring(a),
  compliance: canManageTeam(a) || hasDept(a, "legal") || hasDept(a, "finance"),
  cards: canManageTeam(a), // super admins and the Chief of Staff
});

// The hub's tabs, in the organisations' order. The board, the library, Time and Payroll are the pages staff already had.
export type StaffTab = { href: string; label: string; need?: Dept };
export const STAFF_TABS: StaffTab[] = [
  { href: "/admin/team", label: "Board" },
  { href: "/admin/team/people", label: "People & duties" },
  { href: "/admin/team/library", label: "SOPs & policies" },
  { href: "/admin/team/time", label: "Time & attendance" },
  { href: "/admin/team/reviews", label: "Reviews" },
  { href: "/admin/team/compliance", label: "Compliance" },
  { href: "/admin/team/payroll", label: "Payroll", need: "finance" },
  { href: "/admin/team/payslips", label: "My payslips" },
  { href: "/admin/team/cards", label: "Staff cards" },
];
export const staffTabs = (a: Access | null | undefined) => STAFF_TABS.filter((t) => !t.need || hasDept(a, t.need));

// ---- The staff library on the pages it matters to (owner, 22 Dec 2026: "I hope teams library files will be seen at important pages in
// the staff portal"). Each page names the departments whose files belong there, and any seeded documents by key (lib/staff-library-seed.ts).
// A page with neither is a "your files" page: everyone's documents and the reader's own departments'.
export type LibraryPlace = { depts?: Dept[]; keys?: string[] };
export const LIBRARY_PLACES: Record<string, LibraryPlace> = {
  "/admin": {},
  "/admin/team": {},
  "/admin/team/people": { depts: ["hr"], keys: ["handbook", "sop-overview", "briefs-overview"] },
  "/admin/team/time": { keys: ["handbook"] },
  "/admin/team/reviews": { depts: ["hr"], keys: ["handbook"] },
  "/admin/team/compliance": { depts: ["legal", "finance"] },
  "/admin/team/payroll": { depts: ["finance"], keys: ["handbook"] },
  "/admin/team/payslips": { keys: ["handbook"] },
  "/admin/team/finance": { depts: ["finance"] },
  "/admin/team/hr": { depts: ["executive", "hr"], keys: ["handbook"] },
  "/admin/hr-inbox": { depts: ["executive", "hr"] },
  "/admin/official-inbox": { depts: ["support"] },
  "/admin/leads": { depts: ["support", "growth"] },
  "/admin/users": { depts: ["support", "moderation"] },
  "/admin/reports": { depts: ["moderation", "legal"] },
  "/admin/content-checks": { depts: ["moderation", "legal"] },
  "/admin/journals": { depts: ["content"] },
  "/admin/academy": { depts: ["content"] },
  "/admin/ads": { depts: ["marketing", "growth"] },
  "/admin/organisations": { depts: ["growth", "support"] },
  "/admin/partners": { depts: ["growth"] },
  "/admin/payments": { depts: ["finance"] },
  "/admin/errors": { depts: ["engineering", "product"] },
};
export const LIBRARY_MAX = 4;
// The page's own file list, or none: exact addresses only, so a page inside another (one meeting, one report) doesn't repeat it.
export const libraryPlace = (path: string): LibraryPlace | null => LIBRARY_PLACES[path.replace(/\/+$/, "") || "/"] ?? null;

type PickDoc = Pick<StaffDoc, "id" | "title" | "category" | "scope" | "dept" | "depts" | "seedKey" | "requiresAck" | "archived" | "updatedAt"> & { acked: boolean };
const deptsOf = (d: Pick<PickDoc, "dept" | "depts">) => (d.depts?.length ? d.depts : d.dept ? [d.dept] : []);
// Which of the documents this person may open (already filtered) show on a page: those still to confirm first, then the page's own
// departments, then everyone's; newest first within each. The handbook, while it's still to confirm, ranks with the page's own.
export function pickLibrary<T extends PickDoc>(docs: T[], place: LibraryPlace, mine: readonly Dept[], max = LIBRARY_MAX): T[] {
  const yours = !place.depts?.length && !place.keys?.length;
  const fits = (d: T) => (yours
    ? d.scope !== "dept" || deptsOf(d).some((x) => mine.includes(x))
    : (!!d.seedKey && !!place.keys?.includes(d.seedKey)) || (d.scope === "dept" && deptsOf(d).some((x) => place.depts?.includes(x))));
  const rank = (d: T) => (d.requiresAck && !d.acked ? (d.category === "handbook" ? -1 : 0) : 2) + (d.scope === "all" ? 1 : 0);
  return docs.filter((d) => !d.archived && fits(d)).sort((a, b) => rank(a) - rank(b) || (b.updatedAt || "").localeCompare(a.updatedAt || "") || a.title.localeCompare(b.title)).slice(0, max);
}
