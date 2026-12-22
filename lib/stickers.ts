import { CAMPAIGN_MARKS, ICON_MARKS, SEASONAL, WORDMARK_MARKS } from "./brand-marks";
import { BRANDS } from "./brands";
import { LOOKS, SEASONAL_BRANDS, stickerFile } from "./seasonal-looks";

const BRAND_NAMES: Record<string, string> = { notesapp: "#NotesApp", "notes-arcade": "Notes Arcade", notesdrama: "NotesDrama", notescube: "NotesCube", "clockit-na": "ClockIt-Na" };

// Chat stickers: moment packs for big national days (MOMENT_PACKS, shown first), our brands' logos (BRAND_STICKERS) and every icon on the /brand page, each sent as a message
// of its own. A message stores only the sticker's id; the picture is one of our own static files, so nothing is uploaded and anything not
// in this list is refused.
export type Sticker = { id: string; label: string; src: string; wide?: boolean };

// Moment packs: stickers for a big national moment, first in the picker while it's fresh. Our own drawings (public/images/stickers/),
// each carrying the "na" mark. Add a pack at the top; older packs stay sendable (messages store only the id).
export const MOMENT_PACKS: { name: string; stickers: Sticker[] }[] = [
  // The seasonal looks (lib/seasonal-looks.ts): every platform's icon dressed for Christmas, Valentine, Easter and Independence Day with
  // our launch anniversary, one pack each. The Christmas ids (xmas-<brand>) were the first and stay as they are.
  ...LOOKS.map((l) => ({
    name: l.label,
    stickers: SEASONAL_BRANDS.map((brand) => ({ id: `${l.id}-${brand}`, label: `${BRAND_NAMES[brand]} ${l.label}`, src: stickerFile(l.id, brand) })),
  })),
  {
    // Nigeria's Flamingos win the U-17 Women's World Cup, beating Japan 2-1 (7 November 2026).
    name: "Flamingos: world champions",
    stickers: [
      ["flamingos-champions", "Champions!"], ["flamingos-flamingo", "Flamingos!"], ["flamingos-score", "Full time: Nigeria 2, Japan 1"],
      ["flamingos-proud", "Proudly Naija"], ["flamingos-oshey", "Oshey Flamingos!"], ["flamingos-world-champions", "U-17 Women's World Champions 2026"],
    ].map(([id, label]) => ({ id, label, src: `/images/stickers/${id}.webp` })),
  },
];

// Our brands (Adams, 18 Dec 2026: "Brand should be added to NotesApp stickers not just emoji"): every other brand's logos from its logo page
// (lib/brands.ts), shown after the moment packs. NotesApp's own marks are below, under #NotesApp. The id is fixed from the brand and the
// mark's label, so a sent sticker keeps working; a wide mark (a wordmark or lockup) gets a whole row.
const kebab = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const BRAND_STICKERS: Sticker[] = BRANDS.filter((b) => b.slug !== "notesapp").flatMap((b) =>
  b.marks.filter((m) => m.sticker !== false).map((m) => ({
    id: `brand-${b.slug}-${kebab(m.label)}`, label: `${b.name} ${m.label.toLowerCase()}`, src: m.file, ...(m.width / m.height > 1.6 ? { wide: true } : {}),
  })),
);

export const STICKERS: Sticker[] = [
  ...MOMENT_PACKS.flatMap((p) => p.stickers),
  ...BRAND_STICKERS,
  ...ICON_MARKS.map((m) => ({ id: m.id, label: m.label, src: m.file })),
  ...WORDMARK_MARKS.map((m) => ({ id: m.id, label: m.label, src: m.file, wide: true })),
  ...CAMPAIGN_MARKS.map((m) => ({ id: m.id, label: m.label, src: m.file, wide: true })),
  ...SEASONAL.map((s) => {
    const id = s.file.replace(/\.png$/, "");
    return { id, label: s.label, src: `/images/seasonal/${id}.webp` };
  }),
];

export const stickerById = (id: unknown): Sticker | undefined => STICKERS.find((s) => s.id === id);
