// How captions look, chosen by each member (Adams, 18 Dec 2026, with a picture of Android's Caption preference: "Could we have these
// functions added to captions on our individual apps that use subtitles"). Like the phone's own setting: a preview, Show captions,
// Caption size and style, and More options (font, how see-through the box behind the words is, and where on the picture they sit).
//
// One choice for the whole of NotesApp, kept on the member's account (userPrefs/{uid}.captions, through /api/captions/prefs) with a copy
// on the device, and on the device alone for someone signed out (lib/caption-prefs-client.ts). Used by the apps that draw their own
// captions: NotesDrama's lines (and its picture-in-picture window) and Moments' captions. NotesCube's captions are drawn by Cloudflare's
// player, which takes only on or off: Show captions turns them on there once a member has made a choice. Every look keeps the words 12%
// in from each side (lib/screen-modes.ts CAPTION_SIDE_PCT).
//
// "app" (the default style, font and position) means "as the app shows them": NotesDrama's own colours, a creator's caption look on a
// moment, where the creator put them. Any other choice overrides that.

export const CAPTION_SIZES = ["small", "normal", "large", "xlarge"] as const;
export type CaptionSize = (typeof CAPTION_SIZES)[number];
export const CAPTION_SIZE_LABEL: Record<CaptionSize, string> = { small: "Small", normal: "Normal", large: "Large", xlarge: "Very large" };
export const CAPTION_SIZE_SCALE: Record<CaptionSize, number> = { small: 0.8, normal: 1, large: 1.25, xlarge: 1.5 };

// The styles Android offers, plus "As the app shows it".
export const CAPTION_STYLES = ["app", "white-on-black", "black-on-white", "yellow-on-black", "yellow-on-blue", "white-clear"] as const;
export type CaptionStyle = (typeof CAPTION_STYLES)[number];
export const CAPTION_STYLE_LABEL: Record<CaptionStyle, string> = {
  app: "As the app shows it", "white-on-black": "White on black", "black-on-white": "Black on white",
  "yellow-on-black": "Yellow on black", "yellow-on-blue": "Yellow on blue", "white-clear": "White, no box",
};
// Text colour and box colour (as r,g,b; the box's see-through amount is the member's background opacity). null: no box.
const STYLE_COLOURS: Record<Exclude<CaptionStyle, "app">, { text: string; box: [number, number, number] | null }> = {
  "white-on-black": { text: "#ffffff", box: [0, 0, 0] },
  "black-on-white": { text: "#000000", box: [255, 255, 255] },
  "yellow-on-black": { text: "#ffd400", box: [0, 0, 0] },
  "yellow-on-blue": { text: "#ffd400", box: [0, 40, 140] },
  "white-clear": { text: "#ffffff", box: null },
};

export const CAPTION_FONTS = ["app", "sans", "serif", "mono", "rounded"] as const;
export type CaptionFont = (typeof CAPTION_FONTS)[number];
export const CAPTION_FONT_LABEL: Record<CaptionFont, string> = { app: "As the app shows it", sans: "Plain", serif: "Serif", mono: "Typewriter", rounded: "Rounded" };
export const CAPTION_FONT_FAMILY: Record<Exclude<CaptionFont, "app">, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  rounded: "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Trebuchet MS', sans-serif",
};

export const CAPTION_OPACITIES = [0, 25, 50, 75, 100] as const;
export type CaptionOpacity = (typeof CAPTION_OPACITIES)[number];

export const CAPTION_POSITIONS = ["app", "bottom", "middle", "top"] as const;
export type CaptionPosition = (typeof CAPTION_POSITIONS)[number];
export const CAPTION_POSITION_LABEL: Record<CaptionPosition, string> = { app: "As the app shows it", bottom: "Bottom", middle: "Middle", top: "Top" };

export type CaptionPrefs = {
  show: boolean;
  size: CaptionSize;
  style: CaptionStyle;
  font: CaptionFont;
  opacity: CaptionOpacity; // the box behind the words, in %
  position: CaptionPosition;
  chosen: boolean; // the member has saved a choice (NotesCube only turns its captions on by itself then)
};
export const CAPTION_DEFAULTS: CaptionPrefs = { show: true, size: "normal", style: "app", font: "app", opacity: 75, position: "app", chosen: false };

const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : d);

// Anything (a saved copy, a request body) → a choice that is safe to use. Unknown keys are dropped.
export function cleanCaptionPrefs(x: unknown): CaptionPrefs {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const op = typeof o.opacity === "number" ? o.opacity : Number.NaN;
  return {
    show: typeof o.show === "boolean" ? o.show : CAPTION_DEFAULTS.show,
    size: pick(CAPTION_SIZES, o.size, CAPTION_DEFAULTS.size),
    style: pick(CAPTION_STYLES, o.style, CAPTION_DEFAULTS.style),
    font: pick(CAPTION_FONTS, o.font, CAPTION_DEFAULTS.font),
    opacity: (CAPTION_OPACITIES as readonly number[]).includes(op) ? (op as CaptionOpacity) : CAPTION_DEFAULTS.opacity,
    position: pick(CAPTION_POSITIONS, o.position, CAPTION_DEFAULTS.position),
    chosen: o.chosen === true,
  };
}

// "Normal / White on black", as Android's row says it.
export function captionSummary(p: CaptionPrefs): string {
  if (!p.show) return "Off";
  return `${CAPTION_SIZE_LABEL[p.size]} / ${p.style === "app" ? "As the app shows it" : CAPTION_STYLE_LABEL[p.style]}`;
}

// What a player draws with. `color`, `background` and `fontFamily` are null where the app's own look stays; `scale` multiplies the
// app's own text size; `place` is null where the app (or the creator) decides.
export type CaptionLook = {
  scale: number;
  color: string | null;
  background: string | null; // rgba(…) for the box behind each line, or null
  fontFamily: string | null;
  shadow: boolean; // words with no box get a shadow so they read on any picture
  place: Exclude<CaptionPosition, "app"> | null;
};
export function captionLook(p: CaptionPrefs): CaptionLook {
  const style = p.style === "app" ? null : STYLE_COLOURS[p.style];
  const box = style?.box ?? null;
  return {
    scale: CAPTION_SIZE_SCALE[p.size],
    color: style?.text ?? null,
    background: box && p.opacity > 0 ? `rgba(${box[0]},${box[1]},${box[2]},${p.opacity / 100})` : null,
    fontFamily: p.font === "app" ? null : CAPTION_FONT_FAMILY[p.font],
    shadow: !box || p.opacity < 50,
    place: p.position === "app" ? null : p.position,
  };
}
