import { KNOWN_ROOTS } from "@/lib/host";
// The #NotesApp knowledge base: help articles that the public Help centre shows and Nana AI answers from. Pure and client-safe.
// Built-in articles live in lib/kb-articles.ts (they read the real prices and limits from code, so they cannot drift); staff add or
// override articles at Admin → Help & Nana, stored in Firestore (lib/kb-server.ts).
export type KbCategory = (typeof KB_CATEGORIES)[number];
export const KB_CATEGORIES = [
  "Getting started",
  "Plans and pricing",
  "Publishing and earning",
  "Selling",
  "Badges and trust",
  "Teams and organisations",
  "Safety and your data",
  "Company",
] as const;
export const isKbCategory = (v: unknown): v is KbCategory => typeof v === "string" && (KB_CATEGORIES as readonly string[]).includes(v);

export type KbArticle = {
  slug: string;
  title: string;
  category: KbCategory;
  body: string; // paragraphs split by a blank line; "- " bullets; **bold**; [text](/path) links
  updatedAt?: string;
  source: "built-in" | "staff";
};

export const KB_TITLE_MAX = 120;
export const KB_BODY_MAX = 6000;
export const articlePath = (slug: string) => `/help/${slug}`;

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
export const isSlug = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 60;

export class KbError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// A staff-written article, checked and tidied. Throws KbError with a plain-words message.
export function cleanArticle(input: { slug?: unknown; title?: unknown; category?: unknown; body?: unknown }): Omit<KbArticle, "source" | "updatedAt"> {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  if (!title) throw new KbError("Give the article a title.");
  if (title.length > KB_TITLE_MAX) throw new KbError(`Keep the title under ${KB_TITLE_MAX} characters.`);
  const slug = input.slug ? String(input.slug) : slugify(title);
  if (!isSlug(slug)) throw new KbError("The web address (slug) can only use lowercase letters, numbers and dashes.");
  if (!isKbCategory(input.category)) throw new KbError("Choose a category.");
  const body = String(input.body ?? "").replace(/\r\n/g, "\n").trim();
  if (body.length < 20) throw new KbError("Write at least a couple of sentences.");
  if (body.length > KB_BODY_MAX) throw new KbError(`Keep the article under ${KB_BODY_MAX} characters, or split it in two.`);
  return { slug, title, category: input.category, body };
}

// ---- links
// Where a link may point: our own pages (a path starting with a single slash), or an https address on one of our hosts.
const OWN_HOSTS = [...KNOWN_ROOTS.flatMap((r) => [r, `www.${r}`, `app.${r}`]), "notesapp.ng", "www.notesapp.ng"];
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^\/(?!\/)[A-Za-z0-9\-._~/%?=&#]*$/.test(h)) return h;
  try {
    const u = new URL(h);
    if (u.protocol === "https:" && OWN_HOSTS.includes(u.hostname)) return `${u.pathname}${u.search}${u.hash}` || "/";
  } catch { /* not a URL */ }
  return null;
}

// What Nana says is checked before it is shown: a link survives only if it points at a page of ours that exists. Anything else keeps its
// words and loses the link, so the assistant can never send someone to an invented or outside address.
export function sanitizeLinks(text: string, knownPaths: ReadonlySet<string>): string {
  return text.replace(/\[([^\]]{1,120})\]\(([^)\s]{1,300})\)/g, (_m, label: string, href: string) => {
    const safe = safeHref(href);
    if (!safe) return label;
    const path = safe.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
    return knownPaths.has(path) ? `[${label}](${safe})` : label;
  });
}

// ---- search
// Questions rarely use the article's own words ("how much does it cost?" vs "Plans and prices"), so words are reduced to a rough stem and a few
// everyday synonyms are folded together before matching.
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "how", "do", "does", "did", "i", "my", "me", "can", "what", "it", "with", "at", "be", "you", "your", "much", "many", "get", "want", "need", "like", "about", "tell", "please", "there", "this", "that", "if", "when", "where", "who", "why", "would", "should", "could", "will", "have", "has", "am", "us", "we", "any", "some", "own"]);
const SYN: Record<string, string> = {
  cost: "price", costs: "price", pricing: "price", prices: "price", fee: "price", fees: "price", cheap: "price", expensive: "price", plan: "price", plans: "price", subscription: "subscribe", subscriptions: "subscribe", subscribing: "subscribe",
  pay: "payout", paid: "payout", payouts: "payout", withdraw: "payout", withdrawal: "payout", earn: "payout", earnings: "payout", earning: "payout", salary: "payout", bank: "payout",
  cancel: "cancel", cancelling: "cancel", cancelled: "cancel", cancellation: "cancel", cancellations: "cancel", refund: "refund", refunds: "refund", refunded: "refund", "money-back": "refund",
  sell: "selling", sells: "selling", shop: "selling", store: "selling", stores: "selling", product: "selling", products: "selling", download: "selling", downloads: "selling",
  book: "booking", books: "booking", booked: "booking", session: "booking", sessions: "booking", appointment: "booking", calendar: "booking",
  tick: "badge", verified: "badge", verification: "badge", gold: "gold", endorsement: "gold", endorsed: "gold",
  login: "signin", "log-in": "signin", password: "signin", account: "account", delete: "delete", deleting: "delete", remove: "delete", deactivate: "delete", deactivating: "delete", deactivation: "delete",
  chat: "message", chats: "message", messages: "message", messaging: "message", dm: "message", group: "message", groups: "message",
  ad: "ads", advert: "ads", adverts: "ads", advertise: "ads", advertising: "ads", advertisement: "ads", boosts: "boost", boosting: "boost", promote: "boost",
  org: "organisation", organization: "organisation", organisations: "organisation", organizations: "organisation", company: "organisation", ngo: "organisation", team: "organisation", seats: "organisation", seat: "organisation",
  domain: "domain", domains: "domain", website: "domain", api: "api", console: "api", webhook: "api", webhooks: "api",
  report: "report", reporting: "report", block: "report", abuse: "report", suspended: "suspension", suspension: "suspension", appeal: "suspension", appeals: "suspension", safe: "safety", secure: "safety", security: "safety",
  data: "data", privacy: "data", gdpr: "data", contact: "contact", support: "contact", help: "contact", email: "contact",
  status: "moment", story: "moment", stories: "moment", moments: "moment", dp: "picture", avatar: "picture", photo: "picture", photos: "picture", pic: "picture", pics: "picture",
  crypto: "crypto", cryptocurrency: "crypto", bitcoin: "crypto", btc: "crypto", usdt: "crypto", usdc: "crypto", tether: "crypto", stablecoin: "crypto", stablecoins: "crypto", p2p: "crypto",
  job: "job", jobs: "job", vacancy: "job", vacancies: "job", hire: "job", hiring: "job", recruit: "job", recruiting: "job", recruitment: "job", employ: "job", employer: "job", employers: "job", employment: "job", candidate: "job", candidates: "job", applicant: "job", applicants: "job", cv: "job", resume: "job", career: "job", careers: "job",
  dollar: "currency", dollars: "currency", usd: "currency", forex: "currency", exchange: "currency", currencies: "currency",
  gbp: "currency", eur: "currency", euro: "currency", euros: "currency", pound: "currency", pounds: "currency", kes: "currency", shilling: "currency", shillings: "currency", cedi: "currency", cedis: "currency", ghs: "currency", rand: "currency", abroad: "currency", international: "currency", foreign: "currency", stripe: "currency", flutterwave: "currency",
};
const tokens = (s: string) => s.toLowerCase().replace(/₦/g, " naira ").replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 1);
const stem = (w: string) => SYN[w] ?? (w.length > 5 && w.endsWith("ing") ? w.slice(0, -3) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const queryWords = (s: string): string[] => Array.from(new Set(tokens(s).filter((w) => !STOP.has(w)).map(stem)));
export const tokenSet = (s: string): Set<string> => new Set(tokens(s).map(stem));
export const countMatches = (text: string, ws: string[]) => { const t = tokenSet(text); return ws.filter((w) => t.has(w)).length; };

// A simple ranking: words in the title count most, then the category, then the body.
export function searchArticles(all: KbArticle[], q: string, limit = 20): KbArticle[] {
  const ws = queryWords(q);
  if (!ws.length) return [];
  const scored = all.map((a) => {
    const T = tokenSet(a.title), C = tokenSet(a.category), B = tokenSet(a.body);
    let score = 0;
    for (const w of ws) score += (T.has(w) ? 5 : 0) + (C.has(w) ? 2 : 0) + (B.has(w) ? 1 : 0);
    return { a, score };
  });
  return scored.filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, limit).map((x) => x.a);
}

export const byCategory = (all: KbArticle[]) => KB_CATEGORIES.map((category) => ({ category, articles: all.filter((a) => a.category === category) })).filter((g) => g.articles.length);

// The first sentence or two, for meta descriptions and list previews.
export function summaryOf(body: string, max = 170): string {
  const plain = body.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "").replace(/^- /gm, "").replace(/\s+/g, " ").trim();
  return plain.length <= max ? plain : `${plain.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
