// The account menu (owner, 21 Nov 2026: "see how clean and easily accessible Facebook is… borrow ideas"). One list for the phone menu
// (components/shell/AccountSheet.tsx) and the computer's menu (components/AuthNav.tsx), so the two never drift apart again. Pure.
//   1. Your profile, with ▾ to switch to a community you run, your store or your organisation (components/shell/AccountMenu.tsx)
//   2. Your shortcuts: what you opened from this menu lately (kept in this browser)
//   3. Four tiles, the places people use most, then "See more" for the rest
//   4. Sections that fold: Settings and privacy, Business and jobs, Upgrades, Help and support, More from #NotesApp
// Every page of your own is somewhere here (owner, 22 Nov 2026: "I didn't see my sounds… make sure we accommodate everything"); the
// test (tests/account/account-menu.test.ts) checks each My account page (lib/account-nav.ts) is in the menu.
//   5. Sign out
// #NotesApp staff (admin claim, lib/admin-access.ts) also get "#NotesApp staff" first among the sections, with the Admin dashboard, so they
// can open it or pin it to their shortcuts (owner, 11 Dec 2026: "make it possible for logged in staff to be able to add admin dashboard to
// shortcuts in the menu"), then the staff pages they use most (owner, 22 Dec 2026: "add important shortcuts in the attached area"): only
// those their role and departments open. The browser only hides them from everyone else; /admin and its API check the claims themselves.
// Icons are keys into components/shell/menuIcons.tsx: one line-icon set, no emoji. Our products show their own logo instead
// (lib/brand-icons.ts, by href; owner, 25 Dec 2026).

import { ADMIN_SECTIONS, canOpen, canReviewHiring, type Access } from "./admin-access";

export type IconKey =
  | "journal" | "messages" | "calendar" | "store" | "wallet" | "saved" | "bookings" | "orders" | "live" | "tickets" | "giving" | "shipments"
  | "invites" | "cycle" | "interests" | "family" | "profile" | "account" | "payouts" | "org" | "plans" | "badge" | "boost" | "stats"
  | "ads" | "nana" | "help" | "contact" | "terms" | "privacy" | "arcade" | "life" | "academy" | "ventures" | "market" | "explore"
  | "trending" | "exam" | "community" | "link" | "jobs" | "studio" | "sounds" | "media" | "books" | "inventory" | "hotel" | "site"
  | "discount" | "coupon" | "referral" | "jobsearch" | "events" | "affiliate" | "tasks" | "admin" | "drama" | "clockit" | "people" | "time";

export type MenuItem = { href: string; label: string; icon: IconKey; badge?: number; note?: string };
export type MenuSection = { key: "staff" | "settings" | "business" | "upgrades" | "help" | "apps"; label: string; icon: "admin" | "settings" | "business" | "upgrades" | "help" | "apps"; items: MenuItem[] };
export type MenuCtx = {
  username: string | null; // null: not signed in
  canPublish: boolean;
  isOrg: boolean;
  goLive: boolean; // Go live is on for this account
  cycle: boolean; // My Cycle is for this account
  calToday: number; // today's calendar count; -1: no calendar (a child profile)
  wallet: boolean;
  messages: boolean;
  unreadDms: number;
  media?: boolean; // Media on profiles is on (lib/media-rules.ts MEDIA_LIVE)
  staff?: Access | null; // a #NotesApp staff member's role and departments (the admin claims); shows the staff pages they can open
};
export type AccountMenu = { tiles: MenuItem[]; more: MenuItem[]; sections: MenuSection[] };

// Four tiles (owner, 22 Nov 2026: eight pushed Sign out out of reach); the rest are one tap away under See more.
export const TILE_COUNT = 4;

export function accountMenu(c: MenuCtx): AccountMenu {
  if (!c.username) {
    return { tiles: [], more: [], sections: [help(), apps(!!c.media)] };
  }
  const u = c.username;
  // The places people use most, in order; the first eight are tiles, the rest go under "See more".
  const places: MenuItem[] = [
    c.canPublish ? { href: "/write", label: "My journal", icon: "journal" } : { href: "/profile/publishing", label: "Start publishing", icon: "journal" },
    ...(c.messages ? [{ href: "/messages", label: "Messages", icon: "messages" as const, ...(c.unreadDms ? { badge: c.unreadDms } : {}) }] : []),
    ...(c.calToday !== -1 ? [{ href: "/calendar", label: "Calendar", icon: "calendar" as const, ...(c.calToday ? { note: `${c.calToday} today` } : {}) }] : []),
    { href: `/u/${u}/store`, label: "My store", icon: "store" },
    ...(c.wallet ? [{ href: "/profile/wallet", label: "Wallet", icon: "wallet" as const }] : []),
    { href: "/saved", label: "Saved", icon: "saved" },
    { href: "/bookings", label: "Bookings", icon: "bookings" },
    { href: "/orders", label: "Orders & parcels", icon: "orders" },
    ...(c.goLive ? [{ href: "/lives/start", label: "Go live", icon: "live" as const }] : []),
    { href: "/profile/sounds", label: "My sounds", icon: "sounds" },
    ...(c.media ? [{ href: "/profile/media", label: "My media", icon: "media" as const }] : []),
    { href: "/profile/analytics", label: "Analytics", icon: "stats" },
    { href: "/profile/recap", label: "My recap", icon: "stats" }, // your month and year on #NotesApp (lib/recap.ts)
    { href: "/tickets", label: "My tickets", icon: "tickets" },
    { href: "/giving", label: "My giving", icon: "giving" },
    ...(c.canPublish ? [{ href: "/shipments", label: "Shipments", icon: "shipments" as const }] : []),
    { href: "/invites", label: "Co-author invites", icon: "invites" },
    ...(c.cycle ? [{ href: "/cycle", label: "My Cycle", icon: "cycle" as const }] : []),
    { href: "/community", label: "Communities", icon: "community" },
  ];
  return {
    tiles: places.slice(0, TILE_COUNT),
    more: places.slice(TILE_COUNT),
    sections: [
      ...(c.staff ? [staff(c.staff)] : []),
      {
        key: "settings", label: "Settings and privacy", icon: "settings", items: [
          { href: "/profile/edit", label: "Edit profile", icon: "profile" },
          { href: "/profile/account", label: "Account: email and username", icon: "account" },
          { href: "/profile/publishing", label: c.canPublish ? "Rates and payouts" : "Start publishing", icon: "payouts" },
          { href: "/profile/family", label: "Family: child profiles", icon: "family" },
          { href: "/interests", label: "Your interests", icon: "interests" },
          // Personal accounts see the way to convert too (owner, 14 Dec 2026: "people who make same mistake should be able to upgrade…
          // didn't see the button"); before, it was only a line at the foot of Edit profile and on the Jobs page.
          c.isOrg ? { href: "/organisation", label: "Organisation setup", icon: "org" } : { href: "/organisation", label: "Make this an organisation", icon: "org" },
        ],
      },
      {
        key: "business", label: "Business and jobs", icon: "business", items: [
          { href: "/profile/books", label: "Business books", icon: "books" },
          { href: "/profile/inventory", label: "Inventory", icon: "inventory" },
          { href: "/profile/site", label: "Your website", icon: "site" },
          { href: "/profile/hotel", label: "Your hotel", icon: "hotel" },
          { href: "/profile/discounts", label: "Discount codes", icon: "discount" },
          { href: "/profile/coupons", label: "My coupons", icon: "coupon" },
          { href: "/profile/referrals", label: "Referrals", icon: "referral" },
          { href: "/affiliates", label: "Promote and earn", icon: "affiliate" },
          { href: "/events", label: "Events", icon: "events" },
          { href: "/profile/book-a-call", label: "Book a call link", icon: "calendar" }, // lib/book-call.ts
          { href: "/profile/contacts", label: "People I've met", icon: "people" }, // lib/card-contacts.ts: exchanged on a digital card
          { href: "/profile/tasks", label: "My tasks", icon: "tasks" },
          { href: "/profile/applications", label: "My job search", icon: "jobsearch" },
          // an organisation's own jobs, and #NotesApp's roles for whoever reviews our hiring
          ...(c.isOrg || canReviewHiring(c.staff) ? [{ href: "/profile/jobs", label: "Jobs you post", icon: "jobs" as const }] : []),
        ],
      },
      {
        key: "upgrades", label: "Upgrades", icon: "upgrades", items: [
          { href: "/pricing", label: "Plans: Pro, Business, Enterprise", icon: "plans" },
          { href: "/badges", label: "Verification badges", icon: "badge" },
          { href: "/boost", label: "Boost a post", icon: "boost" },
          { href: "/profile/boosts", label: "Boost performance", icon: "boost" },
          { href: "/advertise/campaigns", label: "My ad campaigns", icon: "ads" },
        ],
      },
      help(),
      apps(!!c.media),
    ],
  };
}

// #NotesApp staff only: the Admin dashboard, then the staff pages used most, in this order. Everyone on staff has the first six; the rest
// show to the departments that work in them. Who can open each is ADMIN_SECTIONS' own answer (lib/admin-access.ts), so the menu and /admin
// can't disagree.
export const ADMIN_DASHBOARD = "/admin";
export const STAFF_PAGES: { href: string; icon: IconKey; label?: string }[] = [
  { href: ADMIN_DASHBOARD, icon: "admin", label: "Admin dashboard" },
  { href: "/admin/team", icon: "tasks" },
  { href: "/admin/team/library", icon: "books" },
  { href: "/admin/team/messages", icon: "messages" },
  { href: "/admin/team/time", icon: "time" },
  { href: "/admin/team/hr", icon: "jobs" },
  { href: "/admin/official-inbox", icon: "account" },
  { href: "/admin/reports", icon: "privacy" },
  { href: "/admin/team/payroll", icon: "payouts" },
  { href: "/admin/access", icon: "people" },
];
const staff = (a: Access): MenuSection => ({
  key: "staff", label: "#NotesApp staff", icon: "admin", items: STAFF_PAGES.flatMap((p) => {
    const s = ADMIN_SECTIONS.find((x) => x.href === p.href);
    return s && canOpen(a, s.need) ? [{ href: p.href, label: p.label ?? s.label, icon: p.icon }] : [];
  }),
});

const help = (): MenuSection => ({
  key: "help", label: "Help and support", icon: "help", items: [
    { href: "/nana", label: "Ask Nana", icon: "nana" },
    { href: "/help", label: "Help centre", icon: "help" },
    { href: "/contact", label: "Contact us or report a problem", icon: "contact" },
    { href: "/terms", label: "Terms of Service", icon: "terms" },
    { href: "/privacy", label: "Privacy Policy", icon: "privacy" },
  ],
});

// "Also from Meta" → the rest of the #NotesApp family (owner, 21 Nov 2026: Arcade, Notes Life, Academy, Exam Prep, Ventures, Notes Jobs,
// Nana, Notes Live, Media Live Studio PRO). NotesDrama and 👌 ClockIt-Na joined on 14 Dec 2026 (Adams: "More from NotesApp is missing
// NotesDrama"); ClockIt-Na only while Media is on (lib/media-rules.ts MEDIA_LIVE), as in the bottom tabs. "Add a shortcut" lists the same.
const apps = (clockit = false): MenuSection => ({
  key: "apps", label: "More from #NotesApp", icon: "apps", items: [
    { href: "/arcade", label: "Notes Arcade", icon: "arcade" },
    { href: "/cube", label: "NotesCube", icon: "media" }, // #NotesApp's own video platform (owner, 2 Dec 2026)
    { href: "/drama", label: "NotesDrama", icon: "drama" }, // short drama series (components/drama)
    ...(clockit ? [{ href: "/clockit", label: "ClockIt-Na", icon: "clockit" as const }] : []), // short videos (lib/clockit.ts)
    { href: "/challenge", label: "#1MillionNairaNotesAppChallenge", icon: "events" }, // owner, 21 Dec 2026: "for now"
    { href: "/NigeriaDecides2027", label: "#NigeriaDecides2027", icon: "events" }, // owner, 31 Dec 2026: "just below the #1m naira challenge link"
    { href: "/life", label: "Notes Life", icon: "life" },
    { href: "/academy", label: "Notes Academy", icon: "academy" },
    { href: "/exam-prep", label: "Naija Exam Prep", icon: "exam" },
    { href: "/ventures", label: "NotesApp Ventures", icon: "ventures" },
    { href: "/jobs", label: "NotesJob", icon: "jobs" },
    { href: "/teams", label: "TeamHub", icon: "people" }, // owner, 25 Dec 2026: the products with a logo are all here
    { href: "/tasks", label: "Notes Tasks", icon: "tasks" },
    { href: "/nana", label: "Nana", icon: "nana" },
    { href: "/lives", label: "Notes Live", icon: "live" },
    { href: "/studio", label: "Media Live Studio PRO", icon: "studio" },
  ],
});

// Shortcuts (owner, 21 Nov 2026: "there should be a way to add/remove items in the shortcut"): the places you pinned, in the order you
// pinned them, then what you opened from this menu lately. Both are kept in this browser only (a per-viewer convenience). "Edit" adds
// any menu place as a pin, and removes a pin or a recent one.
export const RECENT_KEY = "notesapp-menu-recent";
export const PINNED_KEY = "notesapp-menu-pinned";
export const RECENT_MAX = 6;
export const PINNED_MAX = 12;
export const SHORTCUTS_MAX = 12;
export function pushRecent(list: string[], href: string): string[] {
  return [href, ...list.filter((h) => h !== href)].slice(0, RECENT_MAX);
}
export const pin = (pinned: string[], href: string): string[] => (pinned.includes(href) ? pinned : [...pinned, href].slice(-PINNED_MAX));
export const unpin = (pinned: string[], href: string): string[] => pinned.filter((h) => h !== href);
export const forget = (recent: string[], href: string): string[] => recent.filter((h) => h !== href);
// Every place in the menu once, for the "Add a shortcut" list: staff see their staff pages first, then the tiles, See more and the sections.
export function allPlaces(menu: AccountMenu): MenuItem[] {
  const seen = new Set<string>();
  const staffItems = menu.sections.filter((s) => s.key === "staff").flatMap((s) => s.items);
  return [...staffItems, ...menu.tiles, ...menu.more, ...menu.sections.flatMap((s) => s.items)].filter((i) => (seen.has(i.href) ? false : (seen.add(i.href), true)));
}
export type Shortcut = MenuItem & { pinned: boolean };
// The shortcuts to show: pins first (any place, tiles included), then recent ones that aren't a tile or a pin; only places still in the menu.
export function shortcutsFrom(recent: string[], menu: AccountMenu, pinned: string[] = []): Shortcut[] {
  const all = new Map(allPlaces(menu).map((i) => [i.href, i]));
  const tiles = new Set(menu.tiles.map((t) => t.href));
  const pins = pinned.map((h) => all.get(h)).filter((i): i is MenuItem => !!i).map((i) => ({ ...i, pinned: true }));
  const recents = recent.filter((h) => !tiles.has(h) && !pinned.includes(h)).map((h) => all.get(h)).filter((i): i is MenuItem => !!i).slice(0, RECENT_MAX).map((i) => ({ ...i, pinned: false }));
  return [...pins, ...recents].slice(0, SHORTCUTS_MAX);
}
