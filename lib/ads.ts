// Ads scaffold. Nothing renders until creatives exist (slots stay empty), so this
// is safe to ship before any ad is booked.
//
// Providers and the footer note each ad must carry:
//   notesapp — our own house banners (managed in /admin/ads)   "Sponsored: NotesApp Ads"
//   google   — Google ads (AdSense / Ad Manager on the web)      "Sponsored: Google Ads"
//   meta     — Meta ads                                          "Sponsored: Meta Ads"
//   admob    — Google AdMob (a MOBILE-APP SDK, not for websites)  "Sponsored: AdMob"
// Only `notesapp` is implemented. Third-party providers are intentionally NOT
// loaded: each needs its own account approval, a consent banner, and (Google)
// an ads.txt — see docs/BUILD_LOG.md "Ads scaffold".
export type AdProvider = "notesapp" | "google" | "meta" | "admob";

export const AD_FOOTER: Record<AdProvider, string> = {
  notesapp: "Sponsored: NotesApp Ads",
  google: "Sponsored: Google Ads",
  meta: "Sponsored: Meta Ads",
  admob: "Sponsored: AdMob",
};

// Where a banner can appear. "site" slots always show house ads; "publisher"
// slots sit on a publisher's own profile/posts and respect their ad setting.
// `where` is what /advertise/specifications says about each spot.
export const AD_PLACEMENTS = {
  home: { label: "Home page (middle)", scope: "site", where: "The middle of the home page." },
  journals: { label: "Journals list", scope: "site", where: "Between the posts in the journal feed." },
  trending: { label: "Trending page", scope: "site", where: "On Trending, under the tabs." },
  profile: { label: "Publisher profile", scope: "publisher", where: "On publishers' profiles, when they show adverts (their ad share)." },
  post: { label: "End of a post", scope: "publisher", where: "At the end of a journal, when its publisher shows adverts (their ad share)." },
  market: { label: "Notes Market", scope: "site", where: "In Notes Market, after the first row of For you and after Most viewed." },
  academy: { label: "Notes Academy", scope: "site", where: "In Notes Academy, between the course shelves." },
  explore: { label: "Explore", scope: "site", where: "On Explore, under the tabs." },
  search: { label: "Search results", scope: "site", where: "In search results (journals matching what was searched), after the 3rd result." },
  course: { label: "Free course pages", scope: "site", where: "On free course pages: under This course includes on a computer, after the curriculum on a phone. Never on paid courses, lessons or certificates." },
  digest: { label: "Monthly digest email", scope: "site", where: "In the monthly digest email, in its sponsored slots. Each email sent counts as an impression." },
  life: { label: "Notes Life billboards (in the game)", scope: "site", where: "On the roadside billboards in Notes Life, the free life game. Needs a billboard picture as well." },
  arcade: { label: "Notes Arcade (in the games)", scope: "site", where: "In Notes Arcade's free games: the strip under the board of every game (the advert picture, or the title if there's no picture), and Naija Run's roadside billboards if you add a billboard picture." },
  drama: { label: "NotesDrama (unlocking episodes)", scope: "site", where: "In NotesDrama, the adverts a viewer watches to unlock episodes after the free first part: full screen for at least 5 seconds (its picture, or a video advert that NotesApp adds), between episodes. Never in the free part." },
  cube: { label: "NotesCube (before and during videos)", scope: "site", where: "In NotesCube's sponsored breaks: \u201cSponsored ads coming up\u201d shows for a few seconds, then the advert plays over the video with \u201cSponsored ads... we'll be right back\u201d (its picture for a few seconds, or a video advert that NotesApp adds), before a video starts and every so often in long ones. Never on videos made for kids." },
  clockit: { label: "ClockIt-Na (between videos)", scope: "site", where: "In ClockIt-Na's full-screen feed, a sponsored slide after every few videos: a video advert that NotesApp adds plays to its end, or the advert's picture shows for a few seconds. Viewers can swipe past it like any video. Never in one creator's own videos." },
  arcadesq: { label: "Notes Arcade square spots (in the games)", scope: "site", where: "The square spots in Notes Arcade's games: the middle of the Ludo board and its four yards, and the tiles beside Naija Landlord's dice. Needs a square picture as well." },
} as const;
export type AdPlacement = keyof typeof AD_PLACEMENTS;
export const isPlacement = (v: unknown): v is AdPlacement => typeof v === "string" && v in AD_PLACEMENTS;

// The shape of an advert spot. A picture of one shape never goes in a spot of another (owner, 21 Nov 2026: "square can't fit
// in rectangle and vice versa"): a square spot takes only adverts with a square picture, a billboard only adverts with a
// billboard picture, and a wide spot takes any advert (its wide picture, or the title when there's none).
export type SpotShape = "wide" | "square" | "billboard";
type Pictures = { image?: string; billboard?: string; square?: string };
export function fitsSpot(ad: Pictures, shape: SpotShape): boolean {
  if (shape === "square") return !!ad.square;
  if (shape === "billboard") return !!ad.billboard;
  return true;
}
// Pinned adverts (owner, 21 Nov 2026: a different design for each Ludo yard and the centre). An advert with a pin shows only
// in that exact spot; a spot shows the adverts pinned to it if there are any, otherwise the unpinned ones, and never an advert
// pinned elsewhere. Pins: ludo-yard-0 … ludo-yard-3 (green, red, yellow, blue), ludo-centre, landlord-tile.
export function forSpot<T extends { pin?: string }>(ads: T[], pin?: string): T[] {
  const mine = pin ? ads.filter((a) => a.pin === pin) : [];
  return mine.length ? mine : ads.filter((a) => !a.pin);
}

// The picture to draw in a spot of that shape (undefined: none, show the title).
export function spotPicture(ad: Pictures, shape: SpotShape): string | undefined {
  return shape === "square" ? ad.square : shape === "billboard" ? ad.billboard : ad.image;
}

export type AdCreative = {
  id: string;
  title: string;
  text?: string;
  image?: string;
  billboard?: string; // the billboard picture (1600 × 900), for Notes Life and Naija Run's roadside boards
  square?: string; // the square picture (1080 × 1080), for Notes Arcade's square spots
  pin?: string; // shows only in this one spot (forSpot), e.g. "ludo-centre"
  video?: string; // a video advert's Cloudflare Stream id, for the spots that play video (lib/video-ads.ts: NotesCube, NotesDrama, ClockIt-Na; added on Admin → Content → NotesCube)
  videoSec?: number; // its length, set once Stream has it ready (until then the advert doesn't show)
  href: string;
  placements: AdPlacement[];
  weight: number; // 1–10, relative share of rotation
  // A paid campaign focused on a place (lib/promo-place.ts): the place, and (filled in when loaded, never stored) what it has delivered.
  place?: import("./promo-place").PromoPlace;
  impressionsBudget?: number;
  delivered?: number;
  inPlaceDelivered?: number;
  active: boolean;
  startsAt?: string;
  endsAt?: string;
  provider: AdProvider; // "notesapp" for house ads
};

// Free Standard/Basic journals always carry ads (no share). Pro/Business/
// Enterprise show them only if the publisher opted in (to earn their ad share).
export function publisherShowsAds(p: { accountTier?: string; adsOptIn?: boolean } | null | undefined): boolean {
  if (!p) return true;
  const paid = p.accountTier === "pro" || p.accountTier === "business" || p.accountTier === "enterprise";
  return paid ? p.adsOptIn === true : true;
}
