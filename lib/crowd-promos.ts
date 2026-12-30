// What NotesApp says about itself under a crowd live (owner, 30 Dec 2026: "a sign-in/sign-up link that gently nudges visitors ... we will
// advertise our running program while the event goes on too"; sample approved the same day: "Yes add it"). Pure and client-safe.
//   - the invitation to join: only for people without an account, after they've watched for a while, under the picture, closed with one tap;
//   - our own programmes: the ones ticked in Admin → Election coverage, and any an admin adds. Never a party's or a candidate's message.
// What a programme says about being open comes from the programme's own switch, so nothing is promised here before it is there.
import { KNOWN_ROOTS } from "./host";

export const INVITE_AFTER_MS = 2 * 60_000;
export const PROMO_IDS = ["challenge", "valentine", "ventures", "refer"] as const;
export type PromoId = (typeof PROMO_IDS)[number];
export const PROMO: Record<PromoId, { name: string; line: string; go: string; href: string }> = {
  challenge: { name: "#1MillionNaira NotesApp Challenge", line: "₦1,000,000 for creators who bring the crowd.", go: "See how to enter", href: "/challenge" },
  valentine: { name: "Valentine challenge: Love did what?", line: "Tell your love story, good or bad.", go: "See what's coming", href: "/valentine" },
  ventures: { name: "NotesApp Ventures: Rewrite the Playbook", line: "Got an idea for a product or a business? Pitch it to us.", go: "Pitch your idea", href: "/ventures" },
  refer: { name: "Refer a friend", line: "Share your link, and earn when a friend takes a plan.", go: "See how it works", href: "/affiliates" },
};
export type OwnPromo = { name: string; line: string; href: string };
export type CrowdPromos = { invite: boolean; show: PromoId[]; own: OwnPromo[] };
export const DEFAULT_PROMOS: CrowdPromos = { invite: true, show: ["challenge", "valentine"], own: [] };
export const OWN_PROMOS_MAX = 4;
export type PromoState = "now" | "soon" | "off";
export type PromoCard = { id: string; label: string; name: string; line: string; go: string; href: string };

// A link on NotesApp, kept as its path, so it opens on whichever of our addresses the visitor is on.
export function ownPath(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || s.length > 300) return null;
  if (/^\/(?![/\\])[^\s\\]*$/.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`), h = u.hostname.toLowerCase();
    if (u.username || u.password || u.port || !KNOWN_ROOTS.some((r) => h === r || h === `www.${r}` || h === `app.${r}`)) return null;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch { return null; }
}
export function cleanPromos(input: unknown): { ok: true; promos: CrowdPromos } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, promos: DEFAULT_PROMOS };
  const o = input as { invite?: unknown; show?: unknown; own?: unknown };
  const list = Array.isArray(o.own) ? (o.own as Partial<OwnPromo>[]) : [];
  const own: OwnPromo[] = [];
  for (const x of list) {
    const name = String(x?.name ?? "").trim(), line = String(x?.line ?? "").trim();
    if (!name && !line && !String(x?.href ?? "").trim()) continue;
    const href = ownPath(x?.href);
    if (!name || name.length > 60) return { ok: false, error: "Give your programme a name of up to 60 letters." };
    if (line.length > 100) return { ok: false, error: `Keep the line about ${name} to 100 letters.` };
    if (!href) return { ok: false, error: `The link for ${name} has to be a page on NotesApp.` };
    own.push({ name, line, href });
  }
  if (own.length > OWN_PROMOS_MAX) return { ok: false, error: `You can add ${OWN_PROMOS_MAX} of your own.` };
  return { ok: true, promos: { invite: o.invite !== false, show: PROMO_IDS.filter((p) => Array.isArray(o.show) && o.show.includes(p)), own } };
}
export function promoCards(p: CrowdPromos, state: Partial<Record<PromoId, PromoState>>): PromoCard[] {
  return [
    ...p.show.flatMap((id) => { const s = state[id] ?? "now"; return s === "off" ? [] : [{ id, label: s === "soon" ? "Coming soon from NotesApp" : "On now from NotesApp", ...PROMO[id], ...(id === "valentine" && s === "now" ? { go: "See how to enter" } : id === "challenge" && s === "soon" ? { go: "Read about it" } : {}) }]; }),
    ...p.own.map((o, i) => ({ id: `own-${i}`, label: "From NotesApp", name: o.name, line: o.line, go: "See more", href: o.href })),
  ];
}
