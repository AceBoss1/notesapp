// Signed-out visitors on ClockIt-Na, NotesCube and NotesDrama (Adams, 18 Dec 2026: "non logged in members could be able to watch
// ClockIt-Na and NotesCube and NotesDrama and their views count, only they won't watch any paid only one, but they can watch ad unlocked
// ones and they cant react or comment, but they can share"). Pure: no Firestore or request here (lib/guest-viewers-server.ts has those).
//
// - A view counts once per visitor per item per Lagos day: a member by their account, a visitor by a hash of their address and browser
//   (never stored as such). Reloading, coming back the same day or opening it on a second tab doesn't count again.
// - Crawlers, link previews and headless browsers never count (the NotesCube, ads and tournaments rule).
// - A visitor's NotesDrama ad unlocks are kept under their device's guest cookie (GUEST_COOKIE): a random id that names no one, kept as
//   a hash. Paying stays for members, and so do reactions, comments, saving and following.

export const GUEST_COOKIE = "na_guest";
export const GUEST_COOKIE_DAYS = 365;
// How long a view's "already counted today" mark is kept (a Firestore TTL on viewOnce.expireAt clears them).
export const VIEW_ONCE_DAYS = 2;
// A visitor's NotesDrama unlocks are kept this long after their last unlock ad (a TTL on dramaUnlocks.expireAt; members' docs have none).
export const GUEST_UNLOCK_DAYS = 365;

// Link previews, crawlers, headless browsers and scripts. An empty user agent counts as one too.
export const looksLikeBot = (ua: string | null | undefined) =>
  !ua || /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|whatsapp|lighthouse|curl|wget|python|go-http|java\/|okhttp|axios|node-fetch|undici|scrapy|httpclient|phantom|puppeteer|playwright|selenium/i.test(ua);

// A guest cookie's value as we made it (lib/guest-viewers-server.ts newGuestId): 24 to 64 URL-safe characters. Anything else is ignored.
export const cleanGuestId = (v: unknown): string | null => (typeof v === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(v) ? v : null);

// The key a visitor's NotesDrama unlocks are kept under (dramaUnlocks/{key}_{seriesId}): "guest-" and the hashed cookie, so it can
// never be taken for a member's uid.
export const guestUnlockKey = (hash: string) => `guest-${hash}`;
export const isGuestUnlockKey = (key: string) => key.startsWith("guest-");

// One "counted today" mark: viewOnce/{scope}_{id}_{visitor}_{YYYYMMDD}.
export type ViewScope = "media" | "drama";
export const viewOnceId = (scope: ViewScope, id: string, visitor: string, day: string) => `${scope}_${id}_${visitor}_${day}`;
// The Lagos day, as YYYYMMDD (the NotesCube and ads form).
export const lagosDayKey = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).replace(/-/g, "");
