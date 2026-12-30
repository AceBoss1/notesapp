// The "2027 volunteer election reporter" badge (docs/MEDIA_STUDIO_PRO.md "The election reporter's badge"; owner, 30 Dec 2026: "I need reporters
// to be verified with dojah so they get 2027 volunteer election reporter badge beside their name throughout the broadcast time and they can
// keep its display on or off only after the election and they're actually in participation"). Sample approved the same day. Pure, client-safe.
//
// It needs both an identity check that passed (Dojah) and the approval of a host on our election list. During the elections it always shows
// beside their name while they report, unless they're hidden for safety. Afterwards it's theirs to show on their profile or not, if they
// took part: they went on air, or a producer put their update on screen.
import { LEGACY_ROOT_DOMAIN, ROOT_DOMAIN, SITE_URL } from "./host";

export const ELECTION_BADGE = "2027 Volunteer Election Reporter";
export const ELECTION_BADGE_NOTE = "ID checked by Dojah. A volunteer, not an INEC official.";
// The governorship and state assembly elections are on 6 February 2027; the switch opens the day after, Lagos time.
export const BADGE_SWITCH_FROM = "2027-02-07T00:00:00+01:00";
export const afterElections = (now = Date.now()) => now >= Date.parse(BADGE_SWITCH_FROM);
// Which of our addresses a show tells people (owner, 30 Dec 2026: "Use notesapp.name.ng during the #NigeriaDecides2027 more"): the .ng one until
// the elections are over, then the main one. Every address opens the same site and the same accounts (lib/host.ts).
export const showDomain = (now = Date.now()) => (afterElections(now) ? ROOT_DOMAIN : LEGACY_ROOT_DOMAIN);
export const showSite = (now = Date.now()) => SITE_URL.replace(`//www.${ROOT_DOMAIN}`, `//www.${showDomain(now)}`);
export const ID_STARTS_MAX = 3; // identity checks one person may start: each costs money

// electionReporters/{uid}, server-only: the check, who approved them, and whether they took part.
export type ElectionReporter = {
  uid: string; startedAt?: string; starts?: number; dojah?: { passed: boolean; terminal: boolean } & Record<string, unknown>;
  tookPart?: string; show?: boolean;
};
export type BadgeView = { offered: boolean; id: "none" | "checking" | "failed" | "passed"; approved: boolean; badge: boolean; tookPart: boolean; mayShow: boolean; show: boolean };
// "checking": the widget was opened and no final answer has come.
export const idState = (e: ElectionReporter | null | undefined, passed: boolean): BadgeView["id"] => (passed ? "passed" : e?.dojah?.terminal ? "failed" : e?.startedAt ? "checking" : "none");
export const mayShowBadge = (e: Pick<ElectionReporter, "tookPart"> | null | undefined, badge: boolean, now = Date.now()) => badge && !!e?.tookPart && afterElections(now);
