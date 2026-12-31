// Who may do what in the admin area. Pure functions, shared by the browser (to hide what you can't use) and the server (which is what actually
// decides: the API routes and the Firestore rules both check the same claims).
//
// Custom claims on an account:
//   admin: true                      any staff member
//   adminRole: "super" | "admin"     a super admin sees everything and manages the team; an admin sees only the departments below.
//                                    A bare `admin: true` with no adminRole (every account set up before roles existed) counts as super.
//   depts: ["support", ...]          the departments an admin works in
//   cos: true                        the Chief of Staff (an admin): until there is an HR team, assigns other admins to any department,
//                                    moves them between departments and removes their access; never their own, never a super admin's
// Hiring at #NotesApp (reviewing /careers applications and answering applicants) is canReviewHiring below: super admins, the Chief of
// Staff and admins in People & HR.
// The owner (OWNER_EMAIL, the founder) is a super admin who alone appoints and removes other super admins.

export const DEPARTMENTS = [
  { key: "support", label: "Customer care", blurb: "Looks up members, answers contact messages and leads, helps with organisations, stores and orders." },
  { key: "moderation", label: "Trust & safety", blurb: "Reports, suspensions and appeals, and removing content." },
  { key: "finance", label: "Finance", blurb: "Payments, revenue, payouts, ad share, merch and store orders, plans and tiers." },
  // "growth" kept its key when Marketing split from it (staff already given it keep their access); it is Sales & partnerships now.
  { key: "growth", label: "Sales & partnerships", blurb: "Advertisers and ad campaigns, Enterprise and organisations, leads and API partners, and the numbers." },
  { key: "marketing", label: "Marketing & user acquisition", blurb: "Campaigns, creators and user acquisition: discount codes, referrals, ads and the numbers, with the Marketing Brief." },
  { key: "content", label: "Editorial", blurb: "Journals and notes." },
  { key: "product", label: "Product & tech", blurb: "Errors, video storage, limits, site settings, API access and domains." },
  { key: "engineering", label: "Engineering", blurb: "Builds and ships the platform: the work board, errors, video storage, limits, API access and site settings, with Product & tech." },
  { key: "executive", label: "Executive office", blurb: "The Chief of Staff and executive assistants: the leadership's priorities, meetings and follow-ups, board papers, and people matters until there is an HR team." },
  // People & HR (owner, 26 Nov 2026: "whoever already reviews firms' job applications, probably owner or admin they appoint with hr
  // privilege"): #NotesApp's own HR privilege, given at Team access like any department. Until there is an HR team it works alongside
  // the Executive office, whose Chief of Staff keeps reviewing applications too (canReviewHiring).
  { key: "hr", label: "People & HR", blurb: "Hiring: roles, applications, replies to applicants and the #Nana-HR inbox, with Nana-HR's summaries and drafts. Until there is an HR team, alongside the Executive office." },
  { key: "legal", label: "Legal & compliance", blurb: "Reports and takedowns, member look-ups for data and legal requests, and the policies, contracts and templates in the staff library." },
] as const;
export type Dept = (typeof DEPARTMENTS)[number]["key"];
export const DEPT_KEYS = DEPARTMENTS.map((d) => d.key) as Dept[];
export const DEPT_LABEL = Object.fromEntries(DEPARTMENTS.map((d) => [d.key, d.label])) as Record<Dept, string>;
export const isDept = (d: unknown): d is Dept => typeof d === "string" && (DEPT_KEYS as string[]).includes(d);

export type AdminRole = "super" | "admin";
export type Access = { role: AdminRole; depts: Dept[]; cos?: boolean };

// What the claims on a signed-in account say. null = not staff.
export function accessFromClaims(claims: Record<string, unknown> | null | undefined): Access | null {
  if (!claims || claims.admin !== true) return null;
  if (claims.adminRole === undefined || claims.adminRole === "super") return { role: "super", depts: [] };
  const depts = Array.isArray(claims.depts) ? claims.depts.filter(isDept) : [];
  // anything else is the safe reading: an admin with only the departments listed
  return { role: "admin", depts: Array.from(new Set(depts)), ...(claims.cos === true ? { cos: true } : {}) };
}

export const isSuper = (a: Access | null | undefined) => a?.role === "super";
// The Chief of Staff (an admin with the cos claim) assigns departments until there is an HR team.
export const isChiefOfStaff = (a: Access | null | undefined) => a?.role === "admin" && a.cos === true;
// Who may open Team access and assign departments: super admins and the Chief of Staff.
export const canManageTeam = (a: Access | null | undefined) => isSuper(a) || isChiefOfStaff(a);
// Super admins have every department; an admin has the ones they were given.
export const hasDept = (a: Access | null | undefined, d: Dept) => !!a && (a.role === "super" || a.depts.includes(d));
export const hasAnyDept = (a: Access | null | undefined, ds: readonly Dept[]) => ds.some((d) => hasDept(a, d));
// Who reviews applications to #NotesApp's own roles (/careers): the ONE rule wherever they're reviewed: the reviewer check on every
// reply (lib/app-replies-server.ts context()) and the applicant's reply bell, the Admin #Nana-HR inbox (HR_INBOX_NEED), the team hub's
// hiring board, screening summaries, status changes and onboarding drafts (lib/careers-server.ts, /api/admin/hr) and who may sit on an
// interview (lib/interviews-server.ts). Owner, 26 Nov 2026: "whoever already reviews ... probably owner or admin they appoint with hr
// privilege": super admins (the owner among them), the Chief of Staff (who acts as HR until there is an HR team) and admins in People
// & HR ("hr").
export const canReviewHiring = (a: Access | null | undefined) => isChiefOfStaff(a) || hasDept(a, "hr");

// Every page in the admin area and who can open it: "all" (any staff), "super", "team" (super admins and the Chief of Staff),
// "hiring" (canReviewHiring), or the departments that include it.
export type Need = "all" | "super" | "team" | "hiring" | readonly Dept[];
import { activePage, groupPages, jumpTo, type MenuGroup } from "./side-menu";

// Arcade tournaments: Sales & partnerships sign the sponsors, Marketing runs the Arcade's campaigns, the executive office follows them, and
// Legal does the promotion-approval and Terms check before the first prize tournament (owner, 21 Nov 2026, §8.5). The API uses the same list.
export const TOURNAMENT_ADMIN_DEPTS = ["growth", "marketing", "executive", "legal"] as const satisfies readonly Dept[];

// #NotesApp inbox: the conversations of the official account @na-notesapp (owner, 24 Nov 2026: "Set OFFICIAL_MESSAGES_USERNAME is
// #NotesApp: naapp.tech/u/na-notesapp"), where tournament winners reply. Answering members is Customer care's work ("answers contact
// messages"); super admins, the owner among them, have every department. The API uses the same list.
export const OFFICIAL_INBOX_DEPTS = ["support"] as const satisfies readonly Dept[];

// #Nana-HR inbox (owner, 26 Nov 2026: "Admin → #Nana-HR inbox: HR reads and answers replies there"): applicants' replies on #NotesApp's
// own roles, for whoever reviews those applications (canReviewHiring: super admins, the Chief of Staff and People & HR). Notes Jobs
// conversations stay with each firm ("applications to other firms' jobs stay with those firms"), in the firm's own inbox at
// /profile/jobs/hr-inbox. The menu and /api/admin/hr-inbox use this value.
export const HR_INBOX_NEED = "hiring" as const satisfies Need;

// Election observers (lib/election-observers.ts): people's phone numbers and group contacts, so only Editorial, which runs the show, and super
// admins. The API uses the same list.
export const OBSERVER_DEPTS = ["content"] as const satisfies readonly Dept[];

export type Section ={ href: string; label: string; need: Need; exact?: boolean; group: string };
export const ADMIN_SECTIONS: Section[] = [
  { href: "/admin", label: "Dashboard", need: "all", exact: true, group: "Workspace" },
  { href: "/admin/team", label: "Team hub", need: "all", group: "Workspace" },
  { href: "/admin/team/vision", label: "Vision model", need: "all", group: "Workspace" },
  { href: "/admin/team/messages", label: "Message hub", need: "all", group: "Workspace" },
  { href: "/admin/team/library", label: "Staff library", need: "all", group: "Workspace" },
  { href: "/admin/team/time", label: "Time", need: "all", group: "Workspace" },
  { href: "/admin/team/hr", label: "Nana-HR & hiring", need: "all", group: "Workspace" },
  { href: "/admin/hr-inbox", label: "#Nana-HR inbox", need: HR_INBOX_NEED, group: "Workspace" }, // applicants' replies on our own roles
  { href: "/admin/team/finance", label: "Money ledger", need: ["finance", "product"], group: "Workspace" },
  { href: "/admin/team/grants", label: "Grants & subscriptions", need: ["finance", "product"], group: "Workspace" },
  { href: "/admin/journals", label: "Journals", need: ["content", "moderation"], group: "Content" },
  { href: "/admin/notes", label: "Notes", need: ["content", "moderation"], group: "Content" },
  // One page per content product, each with its numbers (Admin → Content → <product>) and the settings that apply to it (v0.236.0). Editing
  // those settings stays with Product & tech, as on Admin → Limits; the others see them read-only.
  { href: "/admin/clockit", label: "ClockIt-Na", need: ["content", "moderation", "product"], group: "Content" },
  { href: "/admin/cube", label: "NotesCube", need: ["content", "moderation", "product"], group: "Content" },
  { href: "/admin/lives", label: "Notes Live", need: ["content", "moderation", "product"], group: "Content" },
  { href: "/admin/election", label: "Election coverage", need: "super", group: "Content" }, // lives, groups and hosts without the usual limits (lib/election-coverage.ts)
  { href: "/admin/picture", label: "Picture size", need: "super", group: "Content" }, // accounts approved for 720p, and 1080p on an event's screen (lib/picture-size.ts)
  { href: "/admin/observers", label: "Observers", need: OBSERVER_DEPTS, group: "Content" }, // the election observers' portal (lib/election-observers.ts)
  { href: "/admin/viewing", label: "Viewing centres", need: OBSERVER_DEPTS, group: "Content" }, // big screens for the election (lib/viewing-centres.ts)
  { href: "/admin/field-reporting", label: "Live Field Reporting", need: "super", group: "Content" }, // our reporting course: the teacher's recordings, and the volunteers' appreciation pack (lib/field-reporting.ts)
  { href: "/admin/events", label: "Events", need: ["content", "moderation", "product"], group: "Content" },
  { href: "/admin/market", label: "Notes Market", need: ["content", "moderation", "product", "support"], group: "Content" },
  { href: "/admin/academy", label: "Academy", need: ["content", "moderation"], group: "Content" },
  { href: "/admin/exam-prep", label: "Naija Exam Prep", need: ["content", "finance", "product"], group: "Content" },
  { href: "/admin/topics", label: "Topics", need: ["content", "moderation"], group: "Content" },
  { href: "/admin/sounds", label: "Sounds", need: ["content", "moderation", "finance"], group: "Content" },
  { href: "/admin/drama", label: "NotesDrama", need: ["content", "moderation", "product"], group: "Content" }, // NotesDrama in admin: Analytics and Settings (v0.236.0); Seeds, long dramas loaded as shows in seasons (lib/drama-seeds.ts)
  { href: "/admin/users", label: "Users", need: ["support", "moderation", "finance", "legal"], group: "People & Trust" },
  { href: "/admin/throwaway-emails", label: "Throwaway emails", need: ["support", "moderation"], group: "People & Trust" },
  { href: "/admin/organisations", label: "Organisations", need: ["support", "growth"], group: "People & Trust" },
  { href: "/admin/revenue", label: "Revenue", need: ["finance"], group: "Money" },
  { href: "/admin/payments", label: "Payments", need: ["finance"], group: "Money" },
  { href: "/admin/team/payroll", label: "Payroll", need: ["finance"], group: "Money" },
  { href: "/admin/merch", label: "Merch", need: ["finance", "support"], group: "Money" },
  { href: "/admin/discounts", label: "Discount codes", need: ["marketing", "growth", "finance"], group: "Growth" },
  { href: "/admin/referrals", label: "Referrals", need: ["marketing", "growth", "finance"], group: "Growth" },
  { href: "/admin/challenge", label: "#1MillionNaira Challenge", need: ["marketing", "growth", "moderation", "finance"], group: "Growth" },
  { href: "/admin/valentine", label: "Valentine challenge", need: ["marketing", "growth", "moderation", "finance"], group: "Growth" },
  { href: "/admin/ads", label: "Ads", need: ["marketing", "growth", "finance"], group: "Growth" },
  { href: "/admin/ad-share", label: "Ad share", need: ["finance"], group: "Money" },
  { href: "/admin/help", label: "Help & Nana", need: ["support", "product"], group: "People & Trust" },
  { href: "/admin/leads", label: "Leads", need: ["support", "growth"], group: "People & Trust" },
  { href: "/admin/official-inbox", label: "#NotesApp inbox", need: OFFICIAL_INBOX_DEPTS, group: "People & Trust" },
  { href: "/admin/reports", label: "Reports", need: ["moderation", "legal"], group: "People & Trust" },
  { href: "/admin/content-checks", label: "Content checks", need: ["moderation", "legal"], group: "People & Trust" }, // AI content checks: the review queue, strikes, figures, Legal's child-safety queue
  { href: "/admin/recordings", label: "Live recordings", need: ["moderation", "legal"], group: "People & Trust" },
  { href: "/admin/tasks", label: "Tasks", need: ["moderation", "legal", "support"], group: "People & Trust" }, // Notes Tasks: who really posted, money held, removing a task
  { href: "/admin/view-log", label: "View log", need: ["legal"], group: "People & Trust" },
  { href: "/admin/ventures", label: "Ventures (Rewrite the Playbook)", need: ["executive", "growth"], group: "Growth" },
  { href: "/admin/promos", label: "Promos (DAVIDO-at-34)", need: ["executive", "growth", "finance"], group: "Growth" },
  // Notes Arcade tournaments (owner, 21 Nov 2026: "start tournaments"; docs/ARCADE_TOURNAMENTS.md): sponsors are signed by Sales & partnerships.
  { href: "/admin/arcade-tournaments", label: "Arcade tournaments", need: TOURNAMENT_ADMIN_DEPTS, group: "Growth" },
  { href: "/admin/partners", label: "Partner Network", need: ["growth", "executive", "marketing"], group: "Growth" },
  { href: "/admin/traction", label: "Traction", need: ["marketing", "growth", "finance"], group: "Growth" },
  { href: "/admin/growth", label: "Growth", need: ["marketing", "growth", "finance"], group: "Growth" },
  { href: "/admin/places", label: "Where people are", need: ["marketing", "growth", "finance"], group: "Growth" }, // visitors, members, customers, engagers and viewers by place (lib/visit-places.ts) // where members come from and whether they stay (docs/GROWTH.md)
  { href: "/admin/digest", label: "Monthly digest", need: "super", group: "Growth" },
  { href: "/admin/announcements", label: "Announcements", need: "super", group: "Growth" },
  { href: "/admin/errors", label: "Errors", need: ["product", "engineering"], group: "Platform" },
  { href: "/admin/enterprise", label: "Enterprise", need: ["growth"], group: "Growth" },
  { href: "/admin/shops", label: "Shops", need: ["support", "moderation"], group: "People & Trust" },
  { href: "/admin/stream", label: "Video storage", need: ["product", "engineering"], group: "Platform" },
  { href: "/admin/pricing", label: "Pricing", need: "super", group: "Money" },
  { href: "/admin/credits", label: "Credits", need: "super", group: "Money" },
  { href: "/admin/paylony", label: "Paylony", need: ["finance"], group: "Money" },
  { href: "/admin/treasury", label: "Treasury", need: ["finance"], group: "Money" }, // global subscriptions: currency pools, rates, payouts
  { href: "/admin/api-access", label: "API & domains", need: ["product", "engineering"], group: "Platform" },
  { href: "/admin/domains", label: "Domain sales", need: ["product"], group: "Platform" },
  { href: "/admin/limits", label: "Limits", need: ["product", "engineering"], group: "Platform" },
  { href: "/admin/settings", label: "Settings", need: ["product", "engineering"], group: "Platform" },
  { href: "/admin/maintenance", label: "Maintenance", need: "super", group: "Admin" },
  { href: "/admin/backups", label: "Backups", need: "super", group: "Admin" }, // the owner only; the page says so to other super admins
  { href: "/admin/seed", label: "Seed", need: "super", group: "Admin" },
  { href: "/admin/access", label: "Team access", need: "team", group: "Admin" },
];

export function canOpen(a: Access | null | undefined, need: Need): boolean {
  if (!a) return false;
  if (need === "all") return true;
  if (need === "super") return a.role === "super";
  if (need === "team") return canManageTeam(a);
  if (need === "hiring") return canReviewHiring(a);
  return hasAnyDept(a, need);
}

export const sectionFor = (pathname: string): Section | undefined =>
  ADMIN_SECTIONS.filter((s) => (s.exact ? pathname === s.href : pathname === s.href || pathname.startsWith(`${s.href}/`))).sort((x, y) => y.href.length - x.href.length)[0];

// The login page is open to everyone; every other admin page needs its section's access. A page we have no section for is for super admins only.
export function pathAllowed(a: Access | null | undefined, pathname: string): boolean {
  if (pathname.startsWith("/admin/login")) return true;
  // Campus (lib/campus.ts) decides for itself: coordinators and ambassadors aren't staff, and the API checks every request.
  if (pathname === "/admin/campus" || pathname.startsWith("/admin/campus/")) return true;
  const s = sectionFor(pathname);
  return canOpen(a, s ? s.need : "super");
}

// The menu shows related pages together: groups in this order, pages within a group in the order listed above.
export const GROUP_ORDER = ["Workspace", "Content", "People & Trust", "Money", "Growth", "Campus", "Platform", "Admin"];
export const allowedSections = (a: Access | null | undefined) =>
  ADMIN_SECTIONS.filter((s) => canOpen(a, s.need)).sort((x, y) => GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group));

// The admin sidebar (components/admin/AdminShell.tsx, lib/side-menu.ts).
export type AdminGroup = MenuGroup<Section>;
export const activeSection = (sections: Section[], pathname: string) => activePage(sections, pathname);
export const groupSections = (sections: Section[]): AdminGroup[] => groupPages(sections, GROUP_ORDER);
export const jumpMatches = (sections: Section[], q: string) => jumpTo(sections, q);

export function roleLabel(a: Access | null | undefined, owner = false): string {
  if (!a) return "";
  return owner ? "Owner" : a.role === "super" ? "Super admin" : a.cos ? "Chief of Staff" : "Admin";
}
export const deptSummary = (a: Access | null | undefined) => (a?.role === "super" ? "Everything" : (a?.depts ?? []).map((d) => DEPT_LABEL[d]).join(", ") || "No departments");
