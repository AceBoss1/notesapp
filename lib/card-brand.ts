// Organisation staff cards (owner, 21 Dec 2026): an organisation sets one card design on the Team hub (its logo, an accent colour from
// this small fixed palette, an optional tagline) and everyone on its team can turn on a matching contact card, with the organisation's
// logo and accent and the job title the organisation gave them, around their own photo and links (lib/staff-cards-server.ts).
// Every accent is a dark face with the #NotesApp gold trim, so the white name and the gold role stay readable on every card: the palette
// is fixed rather than any colour, and tests/cards/card-brand.test.ts checks the contrast of each. Pure and client-safe.

export type AccentId = "crimson" | "navy" | "forest" | "teal" | "plum" | "charcoal" | "cocoa";
// deep → mid → bright: the face's gradient (the darkest corner to the brightest); trim and light: the gold rule and the role's text.
export type Accent = { id: AccentId; label: string; deep: string; mid: string; bright: string; trim: string; light: string };

const GOLD = "#E2B659", GOLD_LIGHT = "#F4D88C";
export const ACCENTS: Accent[] = [
  { id: "crimson", label: "#NotesApp crimson", deep: "#2A000D", mid: "#7A0328", bright: "#A6093D", trim: GOLD, light: GOLD_LIGHT },
  { id: "navy", label: "Navy", deep: "#050B24", mid: "#12245C", bright: "#1D3A8A", trim: GOLD, light: GOLD_LIGHT },
  { id: "forest", label: "Forest green", deep: "#021A10", mid: "#0B4A2E", bright: "#136B43", trim: GOLD, light: GOLD_LIGHT },
  { id: "teal", label: "Teal", deep: "#02191C", mid: "#0A4A52", bright: "#0E6B75", trim: GOLD, light: GOLD_LIGHT },
  { id: "plum", label: "Plum", deep: "#1A0520", mid: "#4A1259", bright: "#6B1D80", trim: GOLD, light: GOLD_LIGHT },
  { id: "charcoal", label: "Charcoal", deep: "#0B0B0E", mid: "#2A2A33", bright: "#44444F", trim: GOLD, light: GOLD_LIGHT },
  { id: "cocoa", label: "Cocoa", deep: "#1F0E02", mid: "#5C2D06", bright: "#82420C", trim: GOLD, light: GOLD_LIGHT },
];
export const DEFAULT_ACCENT: AccentId = "crimson";
export const isAccent = (v: unknown): v is AccentId => typeof v === "string" && ACCENTS.some((a) => a.id === v);
export const accentOf = (id?: unknown): Accent => ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];

// The face of a card in an accent: the same dotted texture and diagonal gradient as the #NotesApp card (ContactCardMessage.tsx).
export const faceBackground = (a: Accent) =>
  `radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1.2px) 0 0 / 9px 9px, linear-gradient(135deg, ${a.deep} 0%, ${a.mid} 62%, ${a.bright} 100%)`;

// What an organisation sets once (orgCardDesigns/{orgUid}, server-written).
export const TAGLINE_LEN = 60;
export type CardDesign = { accent: AccentId; tagline: string; showLogo: boolean };
export type CardDesignDoc = CardDesign & { orgUid: string; updatedAt: string; updatedBy: string };
export const DEFAULT_DESIGN: CardDesign = { accent: DEFAULT_ACCENT, tagline: "", showLogo: true };

export class CardDesignError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// A design from a form: an accent from the palette (anything else is refused, never stored), a tagline on one line, and whether the
// organisation's logo shows.
export function cleanDesign(input: { accent?: unknown; tagline?: unknown; showLogo?: unknown }): CardDesign {
  const accent = input.accent === undefined || input.accent === "" ? DEFAULT_ACCENT : input.accent;
  if (!isAccent(accent)) throw new CardDesignError("Pick one of the card colours.");
  const tagline = typeof input.tagline === "string" ? input.tagline.replace(/\s+/g, " ").trim() : "";
  if (tagline.length > TAGLINE_LEN) throw new CardDesignError(`Keep the tagline to ${TAGLINE_LEN} characters.`);
  return { accent, tagline, showLogo: input.showLogo !== false };
}

// The organisation's look on a staff card (ContactCard.brand). logo is "" when the organisation turned it off or has no picture.
export type CardBrand = { orgUid: string; orgName: string; orgUsername: string; logo: string; accent: AccentId; tagline: string };

// ---- contrast (WCAG 2), so the palette can be checked ----
const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// "rgb(122, 3, 40)" for Apple Wallet's pass colours.
export function rgb(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
