// Our products' own logos wherever the product shows up in the frame (owner, 25 Dec 2026: "all already branded items sitewide should use
// the new logos, generate wireframe active and inactive version"). Pure data, safe in the browser (lib/brands.ts is too heavy to ship).
//   full: the product's logo in colour, small (its 96 px emoji picture, the same file as lib/brands.ts's emoji.src)
//   line: the same logo as a one-colour line picture, used as a mask so it takes the text colour (public/images/brand/line/)
// Menus and app cards show the full logo; the sidebar and phone tabs show the line logo and switch to the full logo on the page you're on.
// tests/brand/brand-icons.test.ts checks each entry against lib/brands.ts and that every file exists.

export type BrandIcon = { slug: string; name: string; full: string; line: string };

const b = (slug: string, name: string, full = `/images/emoji/brands/${slug}.png`, line = `/images/brand/line/${slug}.png`): BrandIcon => ({ slug, name, full, line });

export const BRAND_ICONS: BrandIcon[] = [
  b("noteschat", "NotesChat"),
  b("notescube", "NotesCube"),
  b("notesdrama", "NotesDrama"),
  b("clockit-na", "ClockIt-Na"),
  b("notes-arcade", "Notes Arcade"),
  b("notes-academy", "Notes Academy", "/images/emoji/academy.svg", "/images/brand/line/notes-academy.svg"),
  b("naija-exam-prep", "Naija Exam Prep"),
  b("nana-ai", "Nana AI", "/images/emoji/brands/nana.png", "/images/brand/line/nana-ai.svg"),
  b("teamhub", "TeamHub"),
  b("notesjob", "NotesJob"),
  b("notes-live", "Notes Live"),
  b("live-studio-pro", "Media Live Studio PRO"),
  b("business-books", "Business books"),
  b("notescycle", "NotesCycle"),
  b("notescalendar", "NotesCalendar"),
  b("notesapp-ventures", "NotesApp Ventures"),
  b("notes-market", "Notes Market"),
  b("anya", "Anya", "/images/emoji/brands/anya.png", "/images/brand/line/anya.svg"),
  b("notes-tasks", "Notes Tasks", "/images/emoji/brands/notes-tasks.png", "/images/brand/line/notes-tasks.svg"),
];

// Which product each place belongs to. A page inside a product (e.g. /academy/course-x) belongs to it too.
export const BRAND_HREFS: Record<string, string> = {
  "/messages": "noteschat",
  "/noteschat": "noteschat",
  "/cube": "notescube",
  "/drama": "notesdrama",
  "/clockit": "clockit-na",
  "/arcade": "notes-arcade",
  "/academy": "notes-academy",
  "/exam-prep": "naija-exam-prep",
  "/nana": "nana-ai",
  "/teams": "teamhub",
  "/jobs": "notesjob",
  "/lives": "notes-live",
  "/lives/start": "notes-live",
  "/studio": "live-studio-pro",
  "/books": "business-books",
  "/profile/books": "business-books",
  "/my-cycle": "notescycle",
  "/cycle": "notescycle",
  "/my-calendar": "notescalendar",
  "/ventures": "notesapp-ventures",
  "/shop": "notes-market",
  "/anya": "anya",
  "/tasks": "notes-tasks",
};

export const brandIcon = (slug: string): BrandIcon | undefined => BRAND_ICONS.find((x) => x.slug === slug);

export function brandIconForHref(href: string): BrandIcon | undefined {
  const path = href.split(/[?#]/)[0];
  const hit = Object.keys(BRAND_HREFS)
    .filter((h) => path === h || path.startsWith(`${h}/`))
    .sort((x, y) => y.length - x.length)[0];
  return hit ? brandIcon(BRAND_HREFS[hit]) : undefined;
}
