import type { ContactCard } from "./contact-card";

// The digital contact card's own records (owner, 21 Dec 2026), beside the card itself (lib/contact-card.ts):
// - Exchange contacts: a signed-in visitor on /cc/<username> sends the owner their own contact card, and each goes on the other's
//   "People I've met" list (My account → People I've met, /profile/contacts).
// - Scan counts: how often the card was opened, by where from (its QR code, an NFC tag, a plain link), saved (Save contact) and exchanged.
// Pure and client-safe (tests/messages/card-contacts.test.ts); the reads and writes are in lib/card-contacts-server.ts.

// How the card was opened. The QR code on a card encodes ?s=qr and an NFC tag ?s=nfc; anything else (a link in a chat, a bio, a browser
// bar) counts as a link.
export const CARD_SOURCES = ["qr", "nfc", "link"] as const;
export type CardSource = (typeof CARD_SOURCES)[number];
export const SOURCE_PARAM = "s";
export const cardSource = (v: unknown): CardSource => (v === "qr" || v === "nfc" ? v : "link");
// The card's address as its QR code carries it: ?s=qr added, so a scan counts as one. The footer still shows the short address.
export function qrUrl(url: string): string {
  if (!url) return "";
  return `${url}${url.includes("?") ? "&" : "?"}${SOURCE_PARAM}=qr`;
}

// What a visitor can do on the card that's counted: open it, save it (Save contact), exchange contacts.
export const CARD_EVENTS = ["open", "save", "exchange"] as const;
export type CardEvent = (typeof CARD_EVENTS)[number];
export const isCardEvent = (v: unknown): v is CardEvent => CARD_EVENTS.includes(v as CardEvent);

// Where two people met, on each one's list: on the card (a link), or by scanning its QR code, or by touching an NFC tag.
export type MetWhere = "card" | "qr" | "nfc";
export const metWhere = (s: CardSource): MetWhere => (s === "link" ? "card" : s);
export const WHERE_WORDS: Record<MetWhere, string> = { card: "Exchanged on the digital card", qr: "Exchanged after scanning the QR code", nfc: "Exchanged by tapping an NFC card" };

// One person on someone's list (cardContacts/{ownerUid}/met/{uid}).
export type MetDoc = { uid: string; at: string; where: MetWhere; note?: string };
export type MetPerson = MetDoc & { card: ContactCard | null }; // with their card as it is now (null: no longer shown)
export const NOTE_MAX = 200;
export const cleanMetNote = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
export const MET_LIST_MAX = 300; // the newest this many are shown

// A day's counters (cardStats/{uid}_{yyyymmdd}), and the totals the owner sees.
export type CardStatsDay = { day?: string; open?: Partial<Record<CardSource, number>>; save?: number; exchange?: number };
export type CardTotals = { days: number; opens: number; open: Record<CardSource, number>; saves: number; exchanges: number };
export const STATS_DAYS = 30;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
export function cardTotals(days: (CardStatsDay | undefined | null)[], span = STATS_DAYS): CardTotals {
  const open: Record<CardSource, number> = { qr: 0, nfc: 0, link: 0 };
  let saves = 0, exchanges = 0;
  for (const d of days) {
    if (!d) continue;
    for (const s of CARD_SOURCES) open[s] += n(d.open?.[s]);
    saves += n(d.save); exchanges += n(d.exchange);
  }
  return { days: span, opens: open.qr + open.nfc + open.link, open, saves, exchanges };
}

// "yyyymmdd" for the last `span` days up to and including `now` (UTC days, like the other view counters).
export function lastDays(now: Date, span = STATS_DAYS): string[] {
  const out: string[] = [];
  for (let i = span - 1; i >= 0; i--) out.push(new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10).replace(/-/g, ""));
  return out;
}

// "Today", "Yesterday", "3 days ago", or the date: when you met.
export function metWhen(at: string, now = Date.now()): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return "";
  const day = (x: number) => Math.floor(x / 86_400_000);
  const ago = day(now) - day(t);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (ago < 7) return `${ago} days ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}
