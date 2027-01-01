// Every #NotesApp brand (Adams, 17 Dec 2026: "Update brand page with all our brands including logo pages, also add the brands to our emoji
// packs"). /brand lists them, each has its own logo page at /brand/<slug> (app/(main)/brand/[slug]/page.tsx), each is an emoji in the
// "Our brands" pack (lib/emoji-packs.ts) and its logos are chat stickers (lib/stickers.ts), and scripts/brand-pack.mjs puts their marks in the logo pack. To add a brand: add it here
// with its files under public/, a 96 px emoji picture in public/images/emoji/brands/, then run the logo pack script.
import { LOOKS, SEASONAL_BRANDS, stickerFile } from "./seasonal-looks";

export type BrandMark = {
  file: string; // served path under public/
  label: string; // "Icon", "Wordmark"…
  use: string; // where it goes
  width: number;
  height: number;
  dark?: boolean; // shown on a dark panel (the art has a black or night background, or light lettering)
  pack?: string; // its path inside the logo pack zip; left out of the pack when missing
  sticker?: false; // left out of the chat stickers (lib/stickers.ts): light art on a clear background, a duplicate or a product photo
};
export type BrandColour = { name: string; hex: string };

export type Brand = {
  slug: string;
  name: string;
  kind: string; // the small line over the name: "The platform", "Short dramas"…
  tagline: string;
  about: string;
  href: string; // where the brand lives
  where: string; // that address written out
  marks: BrandMark[];
  glyph?: string; // a brand whose mark is an emoji (ClockIt-Na's 👌), drawn large in place of a picture
  colours: BrandColour[];
  emoji: { code: string; label: string; src?: string; glyph?: string };
  notes: string[];
};

export const BRANDS: Brand[] = [
  {
    slug: "notesapp", name: "NotesApp", kind: "The platform", tagline: "Where Africa publishes, books and gets paid.",
    about: "The red “na” monogram reads as a notepad tab. The icon goes on app tiles, favicons and avatars; the full wordmark goes where the name needs to be read. Notes Life, Notes Market and Notes Jobs use the NotesApp marks.",
    href: "/", where: "notesapp.name.ng · naapp.tech",
    marks: [
      { file: "/images/brand/notesapp-icon.webp", label: "Icon", use: "Favicons, app tiles, avatars, anywhere space is tight.", width: 891, height: 891, pack: "notesapp/notesapp-icon.webp" },
      { file: "/images/brand/notesapp-logo-full.webp", label: "Full wordmark", use: "Headers, decks and anywhere the name needs to be read.", width: 800, height: 533, pack: "notesapp/notesapp-logo-full.webp" },
      { file: "/images/brand/notesapp-icon-alt.webp", label: "Alternate icon", use: "A second cut of the icon for small sizes.", width: 800, height: 800, pack: "notesapp/notesapp-icon-alt.webp" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0328" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "Ink", hex: "#1A1210" }, { name: "Paper", hex: "#FBF6F2" }],
    emoji: { code: ":x-notesapp:", label: "NotesApp", src: "/images/emoji/na.png" },
    notes: ["naapp.tech is NotesApp's second address: the same brand and the same marks.", "Seasonal and festival versions of the icon are on the main brand page."],
  },
  {
    slug: "noteschat", name: "NotesChat", kind: "Messaging", tagline: "Chat on #NotesApp, and on your own website.",
    about: "NotesChat is #NotesApp's messaging: chats, groups, your team inbox and the chat button for websites. Its mark is two speech bubbles in conversation, the front one with the “na” monogram (Adams, 25 Dec 2026). It is the chat button on #NotesApp sites and on members' own websites.",
    href: "/noteschat", where: "notesapp.name.ng/noteschat",
    marks: [
      { file: "/images/brand/noteschat-icon-512.png", label: "Icon", use: "Chat icons, menus, stickers and anywhere on a light background.", width: 512, height: 512, pack: "noteschat/noteschat-icon-512.png" },
      { file: "/images/brand/noteschat-mark.svg", label: "Icon (vector)", use: "Print and any size: the same icon as a vector.", width: 196, height: 192, sticker: false, pack: "noteschat/noteschat-mark.svg" },
      { file: "/images/brand/noteschat-button-512.png", label: "Chat button", use: "The round chat button on websites and #NotesApp sites.", width: 512, height: 512, pack: "noteschat/noteschat-button-512.png" },
      { file: "/images/brand/noteschat-app-icon-512.png", label: "App icon", use: "Home-screen and store tiles.", width: 512, height: 512, pack: "noteschat/noteschat-app-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "Blush", hex: "#F3D9E1" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-noteschat:", label: "NotesChat", src: "/images/emoji/brands/noteschat.png" },
    notes: ["Write it as NotesChat, one word with a capital C.", "The front bubble, with “na” in it, always sits in front and to the left; don't flip the mark.", "On crimson, use the chat button or the app icon, not the icon on its own."],
  },
  {
    slug: "notescube", name: "NotesCube", kind: "Video", tagline: "Premium, private by design, African tech.",
    about: "NotesCube is NotesApp's video platform: channels, uploads, lives and playlists. Its mark is the maroon play cube on a patterned black field, with gold lettering.",
    href: "/cube", where: "notesapp.name.ng/cube · naapp.tech/cube",
    marks: [
      { file: "/images/brand/notescube-icon-512.png", label: "Icon", use: "App icon, favicon and channel avatar.", width: 512, height: 512, pack: "notescube/notescube-icon-512.png" },
      { file: "/images/brand/notescube-logo.webp", label: "Lockup", use: "Splash screens, banners and decks.", width: 1280, height: 853, dark: true, pack: "notescube/notescube-lockup.webp" },
      { file: "/images/brand/notescube-wordmark.png", label: "Wordmark", use: "The top bar and anywhere the name sits on a line.", width: 882, height: 160, dark: true, sticker: false, pack: "notescube/notescube-wordmark.png" },
    ],
    colours: [{ name: "Black", hex: "#0B0B0B" }, { name: "Maroon", hex: "#7A0328" }, { name: "Maroon Bright", hex: "#9B1035" }, { name: "Gold", hex: "#D4A64A" }],
    emoji: { code: ":x-notescube:", label: "NotesCube", src: "/images/emoji/brands/notescube.png" },
    notes: ["The LIVE badge is maroon, never red."],
  },
  {
    slug: "notesdrama", name: "NotesDrama", kind: "Short dramas", tagline: "Premium, addictive short series.",
    about: "NotesDrama is NotesApp's app for short drama series, told in episodes. Its mark is the play mark in a maroon frame over a gold pattern.",
    href: "/drama", where: "notesapp.name.ng/drama",
    marks: [
      { file: "/drama/icon-512.png", label: "Icon", use: "App icon and favicon.", width: 512, height: 512, pack: "notesdrama/notesdrama-icon-512.png" },
      { file: "/drama/lockup.webp", label: "Lockup", use: "Splash screens, posters and decks.", width: 880, height: 790, dark: true, pack: "notesdrama/notesdrama-lockup.webp" },
      { file: "/drama/wordmark.png", label: "Wordmark", use: "Headers and title cards.", width: 794, height: 113, pack: "notesdrama/notesdrama-wordmark.png" },
    ],
    colours: [{ name: "Night", hex: "#120808" }, { name: "Maroon", hex: "#9B1B1B" }, { name: "Gold", hex: "#D8B45A" }, { name: "Pale gold", hex: "#E8CF8A" }],
    emoji: { code: ":x-notesdrama:", label: "NotesDrama", src: "/images/emoji/brands/notesdrama.png" },
    notes: ["Season covers belong to each show, not to the NotesDrama brand."],
  },
  {
    slug: "clockit-na", name: "ClockIt-Na", kind: "Short videos", tagline: "clock it. make it. done.",
    about: "ClockIt-Na by NotesApp is the full-screen feed of short videos, with remixes, gifts and a studio. Its mark is the 👌 hand holding a clock, in three versions (Adams, 25 Dec 2026): the illustrated hand with the crimson swoosh and sparkles, the white hand on a crimson app tile, and the crimson line icon. The icon goes on avatars and stickers, the app tile on home screens and the line icon at small sizes; the landscape logo puts the name and “by NotesApp” beside it for headers, decks and merchandise.",
    href: "/clockit", where: "notesapp.name.ng/clockit",
    marks: [
      { file: "/images/brand/clockit-na-icon-512.png", label: "Icon", use: "Social avatar, sticker and anywhere ClockIt-Na needs its full mark, on any background.", width: 512, height: 512, pack: "clockit-na/clockit-na-icon-512.png" },
      { file: "/images/brand/clockit-na-app-tile-512.png", label: "App icon", use: "Home-screen and store tiles: the white hand on a glossy crimson tile.", width: 512, height: 512, pack: "clockit-na/clockit-na-app-icon-512.png" },
      { file: "/images/brand/clockit-na-line-512.png", label: "Line icon", use: "Small sizes, menus and one-colour print: the hand and clock in crimson line.", width: 512, height: 512, pack: "clockit-na/clockit-na-line-512.png" },
      { file: "/images/brand/clockit-lockup.webp", label: "Landscape logo", use: "Website headers, presentations and merchandise on white.", width: 1102, height: 412, pack: "clockit-na/clockit-na-landscape.webp" },
      { file: "/images/brand/clockit-lockup-dark.webp", label: "Landscape logo on black", use: "The same on black and dark backgrounds.", width: 1100, height: 402, dark: true, pack: "clockit-na/clockit-na-landscape-on-black.webp" },
      { file: "/images/brand/clockit-logo-stacked.webp", label: "Stacked logo", use: "Square spaces, with the line “clock it. make it. done.”", width: 892, height: 836, pack: "clockit-na/clockit-na-stacked.webp" },
      { file: "/images/brand/clockit-brand-sheet.webp", label: "Brand sheet", use: "The whole system on one page: icon, logos, colours, lettering and clear space.", width: 1027, height: 1280, sticker: false, pack: "clockit-na/clockit-na-brand-sheet.webp" },
    ],
    colours: [{ name: "Crimson", hex: "#A6093D" }, { name: "Deep crimson", hex: "#7A0026" }, { name: "White", hex: "#FFFFFF" }, { name: "Brown (skin tone, accent only)", hex: "#C6825A" }],
    emoji: { code: ":x-clockit-na:", label: "ClockIt-Na", src: "/images/emoji/brands/clockit-na.png" },
    notes: [
      "Write the name with a capital C, a capital I, a hyphen and a capital N: ClockIt-Na. The logo letters it “Clockit-Na”; in text, keep ClockIt-Na.",
      "The lettering is bold, rounded and energetic. Always keep the red underline swoosh and the sparkles.",
      "Clear space around the icon: at least the height of the clock on every side.",
      "Use the logo on the matching background (white, black or crimson) and don't stretch, recolour or change its proportions.",
      "Where only text can go (titles, tab names, share text), the 👌 sign before the name still stands for ClockIt-Na: 👌 ClockIt-Na.",
    ],
  },
  {
    slug: "notes-arcade", name: "Notes Arcade", kind: "Games", tagline: "Our own games, free to play.",
    about: "Notes Arcade is NotesApp's games app. Its mark is the “na” monogram in green. Every game in it is our own build.",
    href: "/arcade", where: "notesapp.name.ng/arcade",
    marks: [
      { file: "/images/brand/arcade-icon-512.png", label: "Icon", use: "App icon, favicon and tournament cards.", width: 512, height: 512, pack: "notes-arcade/notes-arcade-icon-512.png" },
      { file: "/images/brand/arcade-icon-maskable-512.png", label: "App icon (maskable)", use: "Home-screen icons that phones crop to a shape.", width: 512, height: 512, sticker: false, pack: "notes-arcade/notes-arcade-icon-maskable-512.png" },
    ],
    colours: [{ name: "Arcade green", hex: "#2B6A01" }, { name: "Night green", hex: "#17251F" }],
    emoji: { code: ":x-notes-arcade:", label: "Notes Arcade", src: "/images/emoji/brands/notes-arcade.png" },
    notes: ["The green monogram is for Notes Arcade only; everywhere else the monogram stays crimson."],
  },
  {
    slug: "notes-academy", name: "Notes Academy", kind: "Courses", tagline: "Courses and certificates from African teachers.",
    about: "Notes Academy is where members take and teach courses and earn verifiable certificates. Its logo puts the “na” monogram under a graduation cap over an open book.",
    href: "/academy", where: "notesapp.name.ng/academy",
    marks: [
      { file: "/images/academy/notes-academy-logo.webp", label: "Logo", use: "Course pages, certificates and decks.", width: 1536, height: 1024, pack: "notes-academy/notes-academy-logo.webp" },
      { file: "/images/emoji/academy.svg", label: "Line icon", use: "Small places: menus, badges, chat.", width: 96, height: 96, sticker: false, pack: "notes-academy/notes-academy-line-icon.svg" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0328" }, { name: "Navy", hex: "#0F2747" }],
    emoji: { code: ":x-notes-academy:", label: "Notes Academy", src: "/images/emoji/academy.svg" },
    notes: ["Being a teacher on Notes Academy doesn't make you a NotesApp partner."],
  },
  {
    slug: "naija-exam-prep", name: "Naija Exam Prep", kind: "Exam practice", tagline: "Built for your next breakthrough.",
    about: "A student rising out of an open book under a graduation cap, with a gold tick. The mark sits on a white rounded square; it's for Naija Exam Prep only.",
    href: "https://prep.notesapp.name.ng", where: "prep.notesapp.name.ng · prep.naapp.tech",
    marks: [
      { file: "/images/exam-prep/icon-512.png", label: "Icon", use: "App icon and favicon.", width: 512, height: 512, pack: "naija-exam-prep/naija-exam-prep-512.png" },
      { file: "/images/exam-prep/wordmark.png", label: "Wordmark", use: "Headers and printed material.", width: 1200, height: 437, pack: "naija-exam-prep/naija-exam-prep-wordmark.png" },
    ],
    colours: [{ name: "Navy", hex: "#0F2747" }, { name: "Green", hex: "#1E8E5A" }, { name: "Gold", hex: "#C9A227" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-naija-exam-prep:", label: "Naija Exam Prep", src: "/images/emoji/brands/naija-exam-prep.png" },
    notes: [],
  },
  {
    slug: "nana-ai", name: "Nana AI", kind: "AI helper", tagline: "The #NotesApp helper.",
    about: "Nana is NotesApp's AI helper, in help, chat, the games and Nana Studio's portraits. The Nana avatar is a friendly robot in crimson and white, wearing the “na” monogram.",
    href: "/nana", where: "notesapp.name.ng/nana",
    marks: [
      { file: "/images/nana/nana.webp", label: "Nana avatar", use: "Help pages, chat and anywhere Nana speaks.", width: 512, height: 512, pack: "nana-ai/nana-avatar.webp" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0328" }, { name: "White", hex: "#FFFFFF" }, { name: "Ink", hex: "#1A1210" }],
    emoji: { code: ":x-nana:", label: "Nana AI", src: "/images/emoji/brands/nana.png" },
    notes: ["Write it as Nana or Nana AI."],
  },
  {
    slug: "teamhub", name: "TeamHub", kind: "Workplace", tagline: "An app for every workplace: remote, on location and hybrid.",
    about: "TeamHub is #NotesApp's app for every workplace: remote, on location and hybrid. Its mark is three people together on a crimson tile. (Adams, 25 Dec 2026.)",
    href: "/teams", where: "notesapp.name.ng/teams",
    marks: [
      { file: "/images/brand/teamhub-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "teamhub/teamhub-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-teamhub:", label: "TeamHub", src: "/images/emoji/brands/teamhub.png" },
    notes: ["Write it as TeamHub, one word with a capital H.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notesjob", name: "NotesJob", kind: "Careers and hiring", tagline: "Career and job hunt for employers and job seekers.",
    about: "NotesJob is #NotesApp's career and job hunt, for employers and job seekers, with Nana AI and Nana HR helping both. Its mark is a briefcase under a magnifying glass on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/jobs", where: "notesapp.name.ng/jobs",
    marks: [
      { file: "/images/brand/notesjob-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notesjob/notesjob-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notesjob:", label: "NotesJob", src: "/images/emoji/brands/notesjob.png" },
    notes: ["Write it as NotesJob, one word with a capital J.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notes-live", name: "Notes Live", kind: "Lives", tagline: "Free and paid lives.",
    about: "Notes Live is #NotesApp's lives, free and paid. Its mark is a REC badge in a ring on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/lives", where: "notesapp.name.ng/lives",
    marks: [
      { file: "/images/brand/notes-live-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notes-live/notes-live-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notes-live:", label: "Notes Live", src: "/images/emoji/brands/notes-live.png" },
    notes: ["Write it as Notes Live, two words.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "live-studio-pro", name: "MLS PRO by NotesApp", kind: "Live production", tagline: "Your live, with a professional finish.",
    about: "Media Live Studio PRO by NotesApp (MLS PRO): your live, with a professional finish. Its mark is a video camera on a deep crimson tile with a PRO tag. (Adams, 25 Dec 2026.)",
    href: "/studio", where: "notesapp.name.ng/studio",
    marks: [
      { file: "/images/brand/live-studio-pro-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "live-studio-pro/live-studio-pro-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-live-studio-pro:", label: "MLS PRO", src: "/images/emoji/brands/live-studio-pro.png" },
    notes: ["Write PRO in capitals, and keep the PRO tag on the icon.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "business-books", name: "Business books", kind: "Bookkeeping", tagline: "Your shop's books, beside your online store.",
    about: "Business books keeps your shop's books, beside your online store. Its mark is a ledger with the naira sign on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/books", where: "notesapp.name.ng/books",
    marks: [
      { file: "/images/brand/business-books-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "business-books/business-books-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-business-books:", label: "Business books", src: "/images/emoji/brands/business-books.png" },
    notes: ["Write it as Business books, with a small b on books.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notescycle", name: "NotesCycle", kind: "Wellness", tagline: "A cycle and wellness companion for women and girls.",
    about: "NotesCycle is a cycle and wellness companion for women and girls. Its mark is a lotus on a rose-to-crimson tile. (Adams, 25 Dec 2026.)",
    href: "/my-cycle", where: "notesapp.name.ng/my-cycle",
    marks: [
      { file: "/images/brand/notescycle-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notescycle/notescycle-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notescycle:", label: "NotesCycle", src: "/images/emoji/brands/notescycle.png" },
    notes: ["Write it as NotesCycle, one word with a capital C.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notescalendar", name: "NotesCalendar", kind: "Bookings", tagline: "Everything booking, in one place.",
    about: "NotesCalendar is everything booking, in one place. Its mark is a calendar with a tick on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/my-calendar", where: "notesapp.name.ng/my-calendar",
    marks: [
      { file: "/images/brand/notescalendar-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notescalendar/notescalendar-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notescalendar:", label: "NotesCalendar", src: "/images/emoji/brands/notescalendar.png" },
    notes: ["Write it as NotesCalendar, one word with a capital C.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notesapp-ventures", name: "NotesApp Ventures", kind: "Ventures", tagline: "Rewrite the Playbook.",
    about: "NotesApp Ventures: Rewrite the Playbook. Its mark is a pen nib drawing a rising arrow on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/ventures", where: "notesapp.name.ng/ventures",
    marks: [
      { file: "/images/brand/notesapp-ventures-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notesapp-ventures/notesapp-ventures-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notesapp-ventures:", label: "NotesApp Ventures", src: "/images/emoji/brands/notesapp-ventures.png" },
    notes: ["Write it as NotesApp Ventures; the line is “Rewrite the Playbook”.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notes-market", name: "Notes Market", kind: "Marketplace", tagline: "Every #NotesApp store in one place.",
    about: "Notes Market is every #NotesApp store in one place. Its mark is a shopfront with an awning on a glossy crimson tile. (Adams, 25 Dec 2026.)",
    href: "/shop", where: "notesapp.name.ng/shop",
    marks: [
      { file: "/images/brand/notes-market-icon-512.png", label: "Icon", use: "App icon, menus, stickers and anywhere the product needs its mark.", width: 512, height: 512, pack: "notes-market/notes-market-icon-512.png" },
    ],
    colours: [{ name: "Crimson", hex: "#7A0026" }, { name: "Crimson Bright", hex: "#A6093D" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notes-market:", label: "Notes Market", src: "/images/emoji/brands/notes-market.png" },
    notes: ["Write it as Notes Market, two words.", "Use the icon as it is, on its tile; don't recolour or crop it."],
  },
  {
    slug: "notesphone", name: "NotesPhone", kind: "Phone", tagline: "A phone with #NotesApp built in.",
    about: "NotesPhone is our phone, with #NotesApp and Nana built in. Its mark is the “na” monogram in silver, and its name is written with Notes in crimson and Phone in silver (Adams, 18 Dec 2026).",
    href: "/devices#notesphone", where: "notesapp.name.ng/devices",
    marks: [
      { file: "/images/brand/notesphone-icon-512.png", label: "Icon", use: "App icon, the box and anywhere space is tight.", width: 512, height: 512, pack: "notesphone/notesphone-icon-512.png" },
      { file: "/images/brand/notesphone-wordmark.png", label: "Wordmark", use: "Headers, the box and printed material: Notes in crimson, Phone in silver.", width: 867, height: 127, pack: "notesphone/notesphone-wordmark.png" },
      { file: "/images/brand/notesphone-lockup.png", label: "Lockup", use: "Banners, decks and the reservation page.", width: 1167, height: 260, pack: "notesphone/notesphone-lockup.png" },
    ],
    colours: [{ name: "Silver", hex: "#C9CBCF" }, { name: "Phone silver", hex: "#8A8D93" }, { name: "Crimson", hex: "#7A0328" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notesphone:", label: "NotesPhone", src: "/images/emoji/brands/notesphone.png" },
    notes: ["Notes is crimson and Phone silver; don't write the whole name in one colour.", "On a dark background, such as the phone's own screen, Notes is white and Phone stays silver.", "The silver monogram is for NotesPhone only.", "The devices page and the drawn phone on it use these marks."],
  },
  {
    slug: "anya", name: "Anya", kind: "Smart glasses", tagline: "Anya Display, Anya Nana and Anya Audio.",
    about: "Anya is our range of smart glasses; anya means \"eye\" in Igbo. Its mark is the word anya drawn as a face wearing glasses: two light, see-through crimson glasses arms rise from hinges joined to the a's by short dashes (the a's are the lenses, the last one mirrored to face the first), curve over and end above the gaps between the letters, and the y, joined to the n, drops into the nose. (Adams, 25 Dec 2026, from his own sketch.)",
    href: "/anya", where: "notesapp.name.ng/anya",
    marks: [
      { file: "/images/brand/anya-icon-512.png", label: "Icon", use: "Menus, stickers, the Anya page and anywhere the product needs its mark, on light backgrounds.", width: 512, height: 512, pack: "anya/anya-icon-512.png" },
      { file: "/images/brand/anya-tile-512.png", label: "App tile", use: "App icon and dark or crimson backgrounds: the mark in white on a crimson tile.", width: 512, height: 512, pack: "anya/anya-tile-512.png" },
      { file: "/images/brand/anya-mark.svg", label: "Mark (SVG)", use: "Print and large sizes: the same mark as a vector.", width: 240, height: 240, pack: "anya/anya-mark.svg", sticker: false },
      { file: "/anya/anya-display-hero.webp", label: "Anya Display", use: "Product photo.", width: 1672, height: 941, sticker: false },
      { file: "/anya/anya-nana-hero.webp", label: "Anya Nana", use: "Product photo.", width: 1672, height: 941, sticker: false },
      { file: "/anya/anya-audio-hero.webp", label: "Anya Audio", use: "Product photo.", width: 1672, height: 941, sticker: false },
    ],
    colours: [{ name: "Crimson", hex: "#7A0328" }, { name: "Crimson frame (42% crimson)", hex: "#7A0328" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-anya:", label: "Anya", src: "/images/emoji/brands/anya.png" },
    notes: ["Write it as Anya, with a capital A; the mark itself is lowercase.", "Keep the arms light and see-through and the same on both sides; don't fill them solid.", "Product photos aren't logos: don't crop them into an icon."],
  },
  {
    slug: "notes-tasks", name: "Notes Tasks", kind: "Paid tasks", tagline: "Paid tasks, held before you start.",
    about: "Notes Tasks is #NotesApp's paid tasks: one-off tasks from verified organisations and verified members, with the reward held before you start. Its mark is a clipboard with a tick for the task done, and a gold Naira coin clipped on for the reward. (Adams, 25 Dec 2026.)",
    href: "/tasks", where: "notesapp.name.ng/tasks",
    marks: [
      { file: "/images/brand/notes-tasks-icon-512.png", label: "Icon", use: "Menus, stickers and anywhere the product needs its mark, on light backgrounds.", width: 512, height: 512, pack: "notes-tasks/notes-tasks-icon-512.png" },
      { file: "/images/brand/notes-tasks-tile-512.png", label: "App tile", use: "App icon and dark or crimson backgrounds: the mark in white on a crimson tile, with the gold coin.", width: 512, height: 512, pack: "notes-tasks/notes-tasks-tile-512.png" },
      { file: "/images/brand/notes-tasks-mark.svg", label: "Mark (SVG)", use: "Print and large sizes: the same mark as a vector.", width: 240, height: 240, pack: "notes-tasks/notes-tasks-mark.svg", sticker: false },
    ],
    colours: [{ name: "Crimson", hex: "#7A0328" }, { name: "Naira gold", hex: "#F2B705" }, { name: "White", hex: "#FFFFFF" }],
    emoji: { code: ":x-notes-tasks:", label: "Notes Tasks", src: "/images/emoji/brands/notes-tasks.png" },
    notes: ["Write it as Notes Tasks, two words, both capitalised.", "Keep the coin gold and the Naira sign on it; don't swap it for another currency."],
  },
];

export const brandBySlug = (slug: string) => BRANDS.find((b) => b.slug === slug);

// Seasonal icons (lib/seasonal-looks.ts): each platform's icon in every look's accessory, on its logo page and in the logo pack.
for (const b of BRANDS) {
  if (!(SEASONAL_BRANDS as readonly string[]).includes(b.slug)) continue;
  for (const l of LOOKS) b.marks.push({ file: stickerFile(l.id, b.slug), label: `${l.label} icon`, use: `${l.name} (${l.when}): the icon dressed for it.`, width: 512, height: 512, sticker: false, pack: `${b.slug}/seasonal/${b.slug}-${l.id}.webp` });
}
