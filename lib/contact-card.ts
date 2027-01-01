// A contact card in a chat (Adams, 21 Dec 2026: "create a share a contact card in chat that will look almost like a contact card with
// avatar in rectangle like the booking call card will have a qrcode as well as links the person added already represented by icons...
// like click to contact me on #[na] [fb] [Li] will have their most recent work office and position... just like a complimentary card").
// The message stores only whose card it is (their uid, messages.contactCard); what the card shows is read from their public profile
// each time it is drawn (lib/contact-card-server.ts, /api/messages/contact-card), so a new job or a new link shows on cards already sent.
// Pure and client-safe (tests/messages/contact-card.test.ts).
import type { SocialLinks } from "./admin";
import { cleanExperience, headline } from "./profile-work";
import { socialHref } from "./social-links";
import { isKidUid } from "./kids";
import type { CardBrand } from "./card-brand";

export type ContactLinkKey = "notesapp" | keyof SocialLinks;
export type ContactLink = { key: ContactLinkKey; label: string; href: string };
export type ContactCard = {
  uid: string; username: string; name: string; avatar: string; isOrg: boolean;
  title: string; org: string; // the most recent role: position and where (either can be empty)
  links: ContactLink[]; // #NotesApp first, always; then the links they added to their profile, in LINK_ORDER
  profilePath: string; // /u/<username>
  cardPath: string; // /cc/<username>: the digital card (app/(main)/cc/[username]), where the QR code leads
  bookPath?: string; // /book/<username> when their Book a call link is on (lib/contact-card-server.ts)
  // Set when the member turned on their organisation's staff card (lib/staff-cards-server.ts): the organisation's logo, accent and
  // tagline; title and org are then the job title the organisation gave them and the organisation's name.
  brand?: CardBrand;
};

// The digital card's address (owner, 21 Dec 2026: "instead of the qrcode opening notesapp profile, can it actually open a digital card
// [naapp.tech/cc/username] with true links stated there and information on the card").
export const CC_PATH = "/cc";
// "naapp.tech/cc/emmanuel" for the card's footer: the address without https:// and www.
export const shortAddress = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");

// "Contact me on #[na] [fb] [Li]": Facebook and LinkedIn first, as the owner put them, then the rest. Email and phone numbers are never on
// a profile for others to see, so a card has none; WhatsApp only when the member put it on their profile themselves.
export const LINK_ORDER: { key: keyof SocialLinks; label: string }[] = [
  { key: "facebook", label: "Facebook" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "twitter", label: "X" },
  { key: "instagram", label: "Instagram" },
  { key: "tiktok", label: "TikTok" },
  { key: "telegram", label: "Telegram" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "website", label: "Website" },
];

export const CONTACT_CARD_LABEL = "👤 Contact card";
// What the chat list, a reply's quote and a kept message say for one: "👤 Contact card: Ada Okafor".
export const contactCardPreview = (name?: string) => (name ? `${CONTACT_CARD_LABEL}: ${name}`.slice(0, 120) : CONTACT_CARD_LABEL);

type ProfileLike = {
  username?: unknown; displayName?: unknown; avatar?: unknown; accountKind?: unknown; suspended?: unknown;
  jobTitle?: unknown; workplace?: unknown; experience?: unknown; social?: unknown;
};
const str = (v: unknown) => (typeof v === "string" ? v : "");

// The role on the card: the main role the member chose for the line under their name on their profile (Edit profile → What do you do), and
// when they gave none, their latest current role from Work. A past role is never put on a card as if they still held it.
export function latestRole(u: ProfileLike): { title: string; org: string } {
  const title = str(u.jobTitle), org = str(u.workplace);
  if (headline({ jobTitle: title, workplace: org })) {
    const main = cleanExperience([{ title, org, current: true }])[0];
    return { title: main?.title ?? "", org: main?.org ?? "" };
  }
  const now = cleanExperience(u.experience).find((e) => e.current);
  return now ? { title: now.title, org: now.org } : { title: "", org: "" };
}

// "Founder & CEO · Adams Consults", or either alone.
export const roleLine = (r: { title: string; org: string }) => [r.title, r.org].filter(Boolean).join(" · ");

// The links on the card: #NotesApp (their profile) always first, then every link they added that we can read (lib/social-links.ts).
export function contactLinks(username: string, social: unknown, origin: string): ContactLink[] {
  const s = (social && typeof social === "object" ? social : {}) as SocialLinks;
  const out: ContactLink[] = [{ key: "notesapp", label: "#NotesApp", href: `${origin}/u/${username}` }];
  for (const l of LINK_ORDER) {
    const href = socialHref(l.key, typeof s[l.key] === "string" ? s[l.key] : undefined);
    if (href) out.push({ key: l.key, label: l.label, href });
  }
  return out;
}

// The card for a profile, or null when it can't be shown: no profile, no username, suspended, or a child's profile. The same rule as a
// shared profile link's card (lib/chat-cards-server.ts), so a card is shown exactly when the profile card would be.
export function contactCardFrom(uid: string, u: ProfileLike | undefined | null, origin: string): ContactCard | null {
  const username = str(u?.username).toLowerCase();
  if (!u || !username || u.suspended === true || isKidUid(uid)) return null;
  const role = latestRole(u);
  return {
    uid, username, name: str(u.displayName).trim() || `@${username}`, avatar: str(u.avatar), isOrg: u.accountKind === "organisation",
    title: role.title, org: role.org, links: contactLinks(username, u.social, origin), profilePath: `/u/${username}`, cardPath: `${CC_PATH}/${username}`,
  };
}

// Whose card a sender asked for: { uid } or { username } (Share a contact card's picker sends one of them). Anything else is null.
export function contactCardTarget(v: unknown): { uid: string } | { username: string } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.uid === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(o.uid)) return { uid: o.uid };
  if (typeof o.username === "string") {
    const n = o.username.trim().replace(/^@/, "").toLowerCase();
    if (/^[a-z0-9][a-z0-9._-]{0,40}$/.test(n)) return { username: n };
  }
  return null;
}
