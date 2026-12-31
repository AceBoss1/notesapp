import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  runTransaction,
  collection,
  collectionGroup,
  query,
  where,
  orderBy,
  limit,
} from "firebase/firestore";
import { requestPass } from "./content-checks-client";
import { protectedNameIn, protectedNameMessage } from "./protected-names";
import { User as FirebaseUser } from "firebase/auth";
import { db } from "./firebase";
import { ADMIN_PROFILES, SocialLinks } from "./admin";
import { LEGAL_VERSION, Consent } from "./legal";
import { badgeIncluded, getTierConfig } from "./tiers";
import { ttlCache } from "./ttl-cache";
import type { AccountKind, OrgInfo } from "./org";
import type { Experience } from "./profile-work";
import { GOLD_BADGE_LIVE, GOLD_KIND_LIVE, BadgeLevel, GoldBadgeKind } from "./badges";
import { cleanWork, type Work } from "./profile-work";

export type UserRole = "admin" | "staff" | "volunteer" | "reader";
export type AppealStatus = "none" | "pending" | "upheld" | "rejected";

// "Free Standard" in the Terms of Service = accountTier "standard"
// (every account, by default) — reads, engages, books sessions, buys
// merch; never publishes, never earns anything. The rest of the
// ladder — "basic" through "enterprise" — all grant publish
// permission; what differs between them is ad revenue share and
// NotesApp's commission on that publisher's bookings, subscription
// unlocks, and merch sales. Full numbers live in lib/tiers.ts, not
// duplicated here.
export type AccountTier = "standard" | "basic" | "pro" | "business" | "enterprise";
export type TierRequestStatus = "none" | "pending" | "approved" | "rejected";

export type TierRequest = {
  status: TierRequestStatus;
  message: string;
  requestedAt: string;
  resolvedAt?: string;
  resolvedByUid?: string;
};

export type Suspension = {
  reason: string;
  suspendedAt: string;
  suspendedByUid: string;
  until?: string; // ISO: the scheduler lifts the suspension then; absent = until an admin lifts it
  appealStatus: AppealStatus;
  appealText?: string;
  appealedAt?: string;
  resolvedAt?: string;
  resolvedByUid?: string;
};

export type UserProfile = {
  uid: string;
  // Server-written after accepting Terms + Privacy (see /api/consent).
  consent?: Consent;
  username: string;
  displayName: string;
  bio: string;
  avatar: string;
  social: SocialLinks;
  // Optional, member-written, shown on the public profile (see lib/profile-work.ts): what they do, their role and where they work.
  industry?: string;
  jobTitle?: string;
  workplace?: string;
  // Their place, only the part they chose to show (lib/member-place.ts publicPlace). Written only by the server (/api/place); the whole
  // place they saved is private, in places/{uid}.
  place?: { country: string; state?: string; city?: string };
  // "Open to work" (lib/work-badge-server.ts): how they can work, e.g. "Remote · Hybrid in Lagos State". Written only by the server, and
  // only while they need a job and chose to show it.
  openToWork?: string;
  experience?: Experience[]; // other roles, now and past (lib/profile-work.ts cleanExperience); the main one is jobTitle/workplace
  // "staff" = in-house writers, "volunteer" = external contributing
  // writers (Precheks' own terms, in parens so the mapping's explicit
  // wherever this is surfaced). Neither currently grants note-publish
  // permission — firestore.rules' notes/journals create rule still
  // only checks isAdmin() (the `admin` custom claim; never an email), not this
  // field. Wiring role-based publish permission is the same migration
  // the the build log's (docs/BUILD_LOG.md) "admin allowlist won't survive multi-tenant" section
  // already flags — Firebase custom claims via Admin SDK, not a
  // Firestore-document field a client could reason about. This field
  // is a label + moderation marker today, not an authorization grant.
  role: UserRole;
  // DEPRECATED — emails live only in Firebase Auth now. Older documents
  // may still carry one until scripts/strip-user-emails.mjs is run; nothing
  // writes it any more and firestore.rules forbids clients from doing so.
  email?: string;
  createdAt: string;
  // Not written by any path yet — this is where the "verified badge
  // for Pro/Business accounts that pass basic verification" roadmap
  // item lands once it's built. Until then this is always undefined
  // for every real account; only the 4 hardcoded official accounts
  // (lib/journals-directory.ts's VERIFIED_USERNAMES) show the badge.
  verified?: boolean;
  // Paid verified-badge add-on: ISO end of the paid period. Server-written
  // only (see lib/tier-billing.ts); firestore.rules stops clients editing it.
  badgeUntil?: string;
  // Gold badge (identity check / endorsement) — admin-written only, and
  // only displayed once GOLD_BADGE_LIVE (lib/badges.ts) is true.
  goldBadge?: { kind: GoldBadgeKind; grantedAt: string; note?: string; track?: "personal" | "corporate" };
  electionReporter?: { label: string }; // the 2027 election reporter's badge, if they show it (lib/election-badge.ts), set by the server only
  campusBadge?: "coordinator" | "lead" | "ambassador"; // the campus programme (lib/campus.ts), set by the server only
  // Paid gold badges lapse when the subscription period ends. Absent = an
  // admin grant with no expiry. Written only by the server.
  goldUntil?: string;
  accountTier: AccountTier;
  // Extra team seats for an organisation (lib/seat-packs.ts HeldPack). Written only by the server, when a seat pack is paid.
  seatPack?: { pack: string; seats: number; until: string; period?: string; reference?: string };
  tierRequest?: TierRequest;
  // Precheks built its own suspend feature independently, on the same
  // shared `users` collection, using a flat boolean — not the
  // `status` enum this used to be. That's now the canonical field
  // both apps read; NotesApp's richer appeal metadata (reason,
  // appealStatus, timestamps) lives alongside it in `suspension`,
  // additive and NotesApp-only, same pattern as `Note.premium`.
  // Precheks never reads or writes `suspension` — only `suspended`.
  suspended: boolean;
  // Present once a suspension has ever happened, even after it's
  // resolved — keeps a record rather than deleting history.
  suspension?: Suspension; // legacy — now lives in suspensions/{uid}
  // Pro/Business/Enterprise opt in to showing ads on their pages (set by the
  // server from /profile/publishing). Free tiers always show ads.
  adsOptIn?: boolean;
  // Shown in the Merch Store's "Individual Shops" directory unless the publisher switched it off (shopListed === false) or an admin hid it (shopHidden).
  shopListed?: boolean;
  shopHidden?: boolean;
  // Organisation accounts (server-written; see lib/org.ts). Absent = personal.
  accountKind?: AccountKind;
  siteTheme?: string; // Free Basic and above: the look of their own site (lib/site-themes.ts); written only by /api/site/theme and /api/site/kit
  siteSections?: { journals?: boolean; shop?: boolean; courses?: boolean; track?: boolean }; // what their site shows (lib/site-settings.ts); written only by /api/site/sections and /api/site/kit
  logistics?: { services?: string[] }; // logistics businesses: the services they offer (lib/shipments.ts servicesOf); written only by /api/shipments
  sitePages?: { about?: string; contact?: string; updatedAt?: string }; // their site's About and Contact pages, Markdown; written only by /api/site/pages
  org?: OrgInfo;
  trialUntil?: string; // a free trial's end (lib/trials.ts)
  fansChampion?: string; // won the Valentine show's last fan battle ("Valentine 2027"): a crown on the profile (lib/valentine-server.ts, server only)
  trialSource?: string; // "promo:<campaign>" when the trial fields carry a free plan from a promo code (lib/promos.ts), not a free trial
  trialTier?: AccountTier;
  trialUsedAt?: string; // the old 30-day organisation trial (counts as a Business trial, lib/trials.ts)
  trials?: { tier: string; startedAt: string; until: string }[]; // every free trial started (lib/trials.ts)
  lastPaidAt?: string; // the last time a plan was paid for: another free trial needs one after the last trial
  usernameChangedAt?: string; // set by /api/account/username
  roleFromAccess?: boolean; // the staff role (and so the team badge) came from team access; removing access takes it back (lib/admin-access-server.ts)
  previousUsername?: string;
};

// Admin, staff, and volunteer all get the ✔ automatically — per the
// Terms of Service's explicit claim that "all accounts properly
// designated within these specific administrative and internal
// management tiers automatically receive the official #NotesApp
// verified badge." The 4 hardcoded official accounts
// (lib/journals-directory.ts's VERIFIED_USERNAMES) are verified for a
// different reason (they're the platform itself, not a role), checked
// separately wherever the badge renders.
export function isVerifiedProfile(profile: UserProfile): boolean {
  return profile.role === "admin" || profile.role === "staff" || profile.role === "volunteer";
}

// Everything that earns the ✔ for a real account: an internal role, the
// admin `verified` flag, a Business/Enterprise plan (badge included), or
// an active paid badge add-on. Suspended accounts never show it.
export function hasVerifiedBadge(profile: UserProfile): boolean {
  if (profile.suspended === true) return false;
  if (isVerifiedProfile(profile) || profile.verified) return true;
  const paid = badgeIncluded(profile.accountTier) || (!!profile.badgeUntil && new Date(profile.badgeUntil).getTime() > Date.now());
  // An organisation's ✔ also needs its registration confirmed: until then it
  // is labelled "unverified organisation" instead (see lib/org.ts).
  if (profile.accountKind === "organisation") return paid && profile.org?.rcStatus === "verified";
  return paid;
}

// #NotesApp team mark (beside the ✔): staff, guest writers and admins —
// i.e. the internal roles. Official accounts are handled by
// VERIFIED_USERNAMES where they render.
export function isTeamMember(profile: UserProfile): boolean {
  return profile.suspended !== true && isVerifiedProfile(profile);
}

// Which ✔ to draw: gold outranks the standard one, and only once gold
// is live. Suspended accounts show none.
export function badgeLevel(profile: UserProfile): BadgeLevel {
  if (profile.suspended === true) return null;
  if (
    GOLD_BADGE_LIVE &&
    profile.goldBadge &&
    GOLD_KIND_LIVE[profile.goldBadge.kind] &&
    (!profile.goldUntil || new Date(profile.goldUntil).getTime() > Date.now())
  ) return "gold";
  return hasVerifiedBadge(profile) ? "verified" : null;
}

export { FOUNDER_USERNAMES, effectiveTier } from "./effective-tier";
import { effectiveTier } from "./effective-tier";

// #NotesApp-only framing for the two founders — display text only, never written back into the
// shared `users` or `notes` documents.
export const FOUNDER_ROLE_LABELS: Record<string, string> = {
  emmanuel: "Founder & CEO, #NotesApp",
  chimdinma: "Guest Writer, #NotesApp",
};

// The one line under a person's name, everywhere (profile, journal byline, new posts) so the same
// account never reads differently in two places.
export function roleLabelFor(p: Pick<UserProfile, "username" | "role" | "accountTier">): string {
  if (FOUNDER_ROLE_LABELS[p.username]) return FOUNDER_ROLE_LABELS[p.username];
  if (p.role === "staff") return "Staff Writer";
  if (p.role === "volunteer") return "Guest Writer";
  if (effectiveTier(p) === "standard") return "Viewer";
  return getTierConfig(effectiveTier(p)).label.replace(/^Free /, "") + " Publisher";
}

// The profile behind a journal entry. Entries shared with Precheks carry no author uid, only a
// display name — and more than one account can share a name — so the two founders resolve by their
// fixed usernames instead of "whichever Emmanuel Adams comes back first".
export async function getAuthorProfile(note: { authorUid?: string; author: string }): Promise<UserProfile | null> {
  if (note.authorUid) {
    const byUid = await getUserByUid(note.authorUid);
    if (byUid) return byUid;
  }
  const founder = Object.values(ADMIN_PROFILES).find((p) => p.displayName === note.author);
  if (founder) {
    const f = await getUserByUsername(founder.username);
    if (f) return f;
  }
  return getUserByDisplayName(note.author);
}

// Which kind of gold ✔ an account shows (undefined unless it is showing gold).
export function goldKindOf(profile: UserProfile | null | undefined): GoldBadgeKind | undefined {
  return profile && badgeLevel(profile) === "gold" ? profile.goldBadge?.kind : undefined;
}

// Can this account publish its own journal entries? Every tier except
// "standard" grants it, same as an internal role (admin/staff/
// volunteer) does. firestore.rules' isPublisher() must be kept in
// sync with this — it can't import a TS function, rules aren't JS.
export function canPublish(profile: UserProfile): boolean {
  return profile.role !== "reader" || profile.accountTier !== "standard";
}

const USERS = "users";
const USERNAMES = "usernames"; // reservation collection, doc id = username

export async function isUsernameTaken(username: string): Promise<boolean> {
  const snap = await getDoc(doc(db, USERNAMES, username));
  return snap.exists();
}

export async function getUserByUid(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, USERS, uid));
  return snap.exists() ? (snap.data() as UserProfile) : null;
}

export async function getUserByUsername(
  username: string
): Promise<UserProfile | null> {
  const reservation = await getDoc(doc(db, USERNAMES, username));
  if (reservation.exists()) {
    const found = await getUserByUid(reservation.data().uid);
    if (found) return found;
  }
  return adminFallbackProfile(username);
}

// Founder profiles are only written to Firestore the first time that
// founder signs in (ensureAdminProfile) — and are missing entirely
// after a migration to a fresh project. Until then, /u/<username>
// rendered "Profile not found". Serve the known static profile instead.
function adminFallbackProfile(username: string): UserProfile | null {
  const entry = Object.entries(ADMIN_PROFILES).find(([, a]) => a.username === username);
  if (!entry) return null;
  const [, a] = entry;
  return {
    uid: `admin:${a.username}`,
    username: a.username,
    displayName: a.displayName,
    bio: a.bio,
    avatar: a.avatar,
    social: a.social,
    role: "admin",
    createdAt: "",
    accountTier: "basic",
    suspended: false,
  };
}

export async function getUserByDisplayName(
  displayName: string
): Promise<UserProfile | null> {
  const q = query(
    collection(db, USERS),
    where("displayName", "==", displayName),
    limit(1)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].data() as UserProfile;
}

// Sign-up: reserves the username and creates the profile atomically.
export async function signUpProfile(params: {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  work?: Work; // optional: what they do, role, workplace
  social?: SocialLinks; // optional: a LinkedIn sign-up's own profile link (components/SignupFlow.tsx)
}): Promise<void> {
  const { uid, email, username, displayName } = params;
  const w = cleanWork(params.work);
  const usernameRef = doc(db, USERNAMES, username);
  const admin0 = ADMIN_PROFILES[email];
  // No company's or public body's name (lib/protected-names.ts; firestore.rules refuse it too), and the name goes through the AI
  // content check before the profile exists, like any later change of name (19 Dec 2026).
  const shownName = admin0?.displayName || displayName;
  if (!admin0) {
    const hit = protectedNameIn(shownName) ?? protectedNameIn(username);
    if (hit) throw new Error(protectedNameMessage(hit));
  }
  const social = admin0?.social || params.social || {};
  const checkPass = admin0 ? null : await requestPass("profile", {
    displayName: shownName, bio: "", avatar: "/images/headshots/default-avatar.png", social,
    industry: w.industry ?? "", jobTitle: w.jobTitle ?? "", workplace: w.workplace ?? "",
  });

  await runTransaction(db, async (tx) => {
    const existing = await tx.get(usernameRef);
    if (existing.exists()) {
      throw new Error("That username is already taken.");
    }
    const admin = ADMIN_PROFILES[email];
    const profile: UserProfile = {
      uid,
      username,
      displayName: admin?.displayName || displayName,
      bio: admin?.bio || "",
      avatar: admin?.avatar || "/images/headshots/default-avatar.png",
      social: admin?.social || params.social || {},
      ...(checkPass ? { checkPass } : {}),
      role: admin ? "admin" : "reader",
      createdAt: new Date().toISOString(),
      accountTier: admin ? "basic" : "standard",
      suspended: false,
      consent: { version: LEGAL_VERSION, acceptedAt: new Date().toISOString() },
      // Only what they filled in (the rules allow these keys but nothing is required).
      ...(w.industry ? { industry: w.industry } : {}),
      ...(w.jobTitle ? { jobTitle: w.jobTitle } : {}),
      ...(w.workplace ? { workplace: w.workplace } : {}),
    };
    tx.set(usernameRef, { uid });
    tx.set(doc(db, USERS, uid), profile);
  });
}

// Called after an admin signs in via /admin/login — auto-creates their
// public profile the first time, using the known mapping in lib/admin.ts,
// so admin accounts created directly in the Firebase console still get a
// matching @username profile without going through /signup.
export async function ensureAdminProfile(user: FirebaseUser): Promise<void> {
  if (!user.email || !(user.email in ADMIN_PROFILES)) return;
  const existing = await getUserByUid(user.uid);
  if (existing) return;

  const admin = ADMIN_PROFILES[user.email];
  const usernameRef = doc(db, USERNAMES, admin.username);
  const reserved = await getDoc(usernameRef);
  if (reserved.exists()) return; // username somehow already taken, skip

  const profile: UserProfile = {
    uid: user.uid,
    username: admin.username,
    displayName: admin.displayName,
    bio: admin.bio,
    avatar: admin.avatar,
    social: admin.social,
    role: "admin",
    createdAt: new Date().toISOString(),
    accountTier: "basic",
    suspended: false,
  };
  await setDoc(usernameRef, { uid: user.uid });
  await setDoc(doc(db, USERS, user.uid), profile);
}

export async function updateProfile(
  uid: string,
  data: Partial<Pick<UserProfile, "displayName" | "bio" | "avatar" | "social" | "industry" | "jobTitle" | "workplace" | "experience">>
): Promise<void> {
  // AI content checks: a new name, bio, picture, links or work lines are checked first (firestore.rules ask for the pass, for exactly
  // what is saved). Throws if it breaks the rules.
  if (data.displayName !== undefined) {
    const hit = protectedNameIn(data.displayName);
    if (hit) {
      // Allowed only for that organisation once its registration is confirmed (firestore.rules verifiedOrg).
      const me = (await getDoc(doc(db, USERS, uid))).data() as { accountKind?: string; org?: { rcStatus?: string } } | undefined;
      if (!(me?.accountKind === "organisation" && me.org?.rcStatus === "verified")) throw new Error(protectedNameMessage(hit));
    }
  }
  const shown = (["displayName", "bio", "avatar", "social", "industry", "jobTitle", "workplace", "experience"] as const).some((k) => data[k] !== undefined);
  const checkPass = shown
    ? await requestPass("profile", { displayName: data.displayName, bio: data.bio, avatar: data.avatar, social: data.social, industry: data.industry, jobTitle: data.jobTitle, workplace: data.workplace, experience: data.experience })
    : null;
  await updateDoc(doc(db, USERS, uid), { ...data, ...(checkPass ? { checkPass } : {}) });
}

async function readUsersFromFirestore(): Promise<UserProfile[]> {
  const q = query(collection(db, USERS), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as UserProfile);
}

// Public directory reads are cached (see lib/ttl-cache.ts): on the server
// in-process, in the browser via /api/public/users (CDN-cached and with
// private fields such as email stripped). The admin screen needs the real
// documents and uses getAllUsersForAdmin().
// Teen mode (Naija Exam Prep, lib/exam-prep-server.ts setTeen): under-18s aren't listed in the directory, search or suggestions.
const serverPublicUsers = ttlCache(5 * 60_000, async () => (await readUsersFromFirestore()).filter((u) => (u as { teen?: boolean }).teen !== true && (u as { keepHidden?: boolean }).keepHidden !== true));
const browserPublicUsers = ttlCache(2 * 60_000, async () => {
  const res = await fetch("/api/public/users");
  if (!res.ok) throw new Error("Couldn't load people right now.");
  return ((await res.json()).users as UserProfile[]) || [];
});

export async function getAllUsers(): Promise<UserProfile[]> {
  return typeof window === "undefined" ? serverPublicUsers() : browserPublicUsers();
}

export function getAllUsersForAdmin(): Promise<UserProfile[]> {
  return readUsersFromFirestore();
}

export type CommentActivity = {
  id: string;
  noteId: string;
  noteSlug: string;
  noteTitle: string;
  content: string;
  createdAt: string;
};

export async function getCommentsByUser(
  uid: string,
  max = 10
): Promise<CommentActivity[]> {
  const q = query(
    collectionGroup(db, "comments"),
    where("authorUid", "==", uid),
    orderBy("createdAt", "desc"),
    limit(max)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      noteId: data.noteId,
      noteSlug: data.noteSlug,
      noteTitle: data.noteTitle,
      content: data.content,
      createdAt: data.createdAt,
    };
  });
}