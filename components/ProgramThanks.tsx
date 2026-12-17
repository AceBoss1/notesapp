// A thank-you to the programmes that back #NotesApp: what each one gave us, in their own words, with their logos. Logos belong to their owners.
// Shown on the home page (compact) and on About. Below the cards: awards we've won, and the one application we name in public.
const GIVEN: { name: string; logo: string; round?: boolean; what: string[]; thanks: string }[] = [
  {
    name: "Claude Startups",
    logo: "/images/partners/claude.png",
    what: ["12 months of the Claude Team plan, up to $625 a month off (2-seat minimum)", "$1,000 in API credits"],
    thanks: "Thank you, Anthropic. Claude is the AI behind Nana, our helper.",
  },
  {
    name: "Moda",
    logo: "/images/partners/moda.svg",
    what: ["3 months of Moda Pro free, with up to $3,000 in AI credits"],
    thanks: "Thank you, Moda. Our new look was drawn there.",
  },
  {
    name: "Granola",
    logo: "/images/partners/granola.svg",
    round: true,
    what: ["3 months of Granola Business free, for up to 10 seats"],
    thanks: "Thank you, Granola, for the AI notepad for our team's meetings.",
  },
  {
    name: "Cloudflare for Startups",
    logo: "/images/partners/cloudflare.svg",
    what: ["US$100,000 in Cloudflare credits, valid for 12 months (granted December 2026)"],
    thanks: "Thank you, Cloudflare. Our storage, video and calls run on Cloudflare.",
  },
];

// Awards #NotesApp has won. Only add one with the organiser's own word that we won it.
const AWARDS: { title: string; when: string; detail: string }[] = [
  {
    title: "Special Recognition, Build With NKENNEAi Hackathon",
    when: "October 2026",
    detail:
      "For #NotesApp in Kiswahili: journals and lessons translated, read aloud and transcribed with NKENNEAi, so readers in Kenya and across East Africa can read and listen in their own language. Thank you, NKENNEAi.",
  },
  {
    title: "Founding Member, NKENNEAi community",
    when: "December 2026",
    detail: "NKENNEAi named our founder a Founding Member of its community.",
  },
];

// Applications we name in public, each with where it stands, never shown as a win. The owner asked for No Excuses (17 Dec 2026)
// and the US$125,000 SAFE from The Bridge by Entrepreneur First, which was still being prepared then.
// Remove a line once the decision is in, or move it up as a win.
const APPLIED: { title: string; status: string; detail: string }[] = [
  {
    title: ".tech No Excuses Fund",
    status: "Applied, waiting to hear",
    detail: "An equity-free grant. We applied on 25 November 2026, and the fund decides on 15 January 2027.",
  },
  {
    title: "The Bridge by Entrepreneur First",
    status: "Applying",
    detail: "A US$125,000 SAFE with an 8-week residency. Applications close on 10 January 2027.",
  },
];

// The founder's own work outside #NotesApp, in their words (17 Dec 2026).
const FOUNDER_NOTE = "Our founder is also a major contributor to GodCode, a programming language.";

// Together, in US dollars: the Claude credit ($1,000), Claude Team at its stated ceiling ($625 a month off for 12 months, per account, not per seat),
// Moda's stated AI credits ($3,000, which includes the Pro months), Granola Business at list price (10 seats x $14 x 3 months)
// and the Cloudflare for Startups credits ($100,000 for 12 months).
const TOTAL = 1000 + 625 * 12 + 3000 + 10 * 14 * 3 + 100000;

export default function ProgramThanks({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <section className={className} aria-labelledby="thanks-h">
      <p id="thanks-h" className="eyebrow">With thanks</p>
      {!compact && <h2 className="mt-2 font-display text-2xl text-ink sm:text-3xl">Programmes that back #NotesApp</h2>}
      <p className="mt-2 max-w-2xl text-sm text-slate">We are a young company, and these programmes have given us tools and credits that let us build faster. We are grateful.</p>
      <p className="mt-4 rounded-2xl bg-crimson-deep px-5 py-4 text-paper">
        <span className="font-display text-3xl sm:text-4xl">Worth up to ${TOTAL.toLocaleString("en-US")}</span>
        <span className="mt-1 block text-sm text-paper/80">in credits and free plans, put together. It is a ceiling: what we use will be less.</span>
      </p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {GIVEN.map((g) => (
          <li key={g.name} className="card flex flex-col p-5">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={g.logo} alt="" width={44} height={44} className={`h-11 w-11 shrink-0 object-contain ${g.round ? "rounded-xl" : ""}`} />
              <p className="font-ui text-base font-bold text-ink">{g.name}</p>
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate">
              {g.what.map((w) => <li key={w}>{w}</li>)}
            </ul>
            <p className="mt-3 flex-1 text-sm font-semibold text-ink">{g.thanks}</p>
          </li>
        ))}
      </ul>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">Awarded</p>
          {AWARDS.map((a) => (
            <div key={a.title} className="mt-3">
              <p className="font-ui text-base font-bold text-ink">{a.title}</p>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-eyebrow text-slate">{a.when}</p>
              {!compact && <p className="mt-2 text-sm text-slate">{a.detail}</p>}
            </div>
          ))}
        </div>
        <div className="card p-5">
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">Applications</p>
          {APPLIED.map((a) => (
            <div key={a.title} className="mt-3">
              <p className="font-ui text-base font-bold text-ink">{a.title}</p>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-eyebrow text-slate">{a.status}</p>
              <p className="mt-2 text-sm text-slate">{a.detail}</p>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-4 text-sm text-slate">{FOUNDER_NOTE}</p>
      <p className="mt-4 text-xs text-slate">The total adds each programme&apos;s own stated maximum: $1,000 API credits, Claude Team at up to $625 a month for 12 months (that cap is per account, not per seat), up to $3,000 of Moda AI credits, Granola Business for 10 seats for 3 months at its list price of $14 a seat ($420), and $100,000 of Cloudflare credits for 12 months. It counts credits and free plans only: awards and applications are not in it. Logos and names are the property of their owners and are shown here to thank them. They do not imply endorsement.</p>
    </section>
  );
}
