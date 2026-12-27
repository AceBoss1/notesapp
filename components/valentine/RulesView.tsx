import Link from "@/components/IntentLink";
import { valentineRules } from "@/lib/valentine-rules";
import type { ValentineSettings } from "@/lib/valentine";

// The challenge's rules, numbered through from the first group to the last.
export default function RulesView({ settings }: { settings: ValentineSettings }) {
  let n = 0;
  return (
    <article className="mx-auto max-w-2xl px-5 pb-16 pt-7">
      <p className="font-ui text-[11px] font-bold uppercase tracking-[0.1em] text-crimson-bright">Valentine challenge</p>
      <h1 className="mt-1 font-display text-4xl text-ink">The rules</h1>
      {valentineRules(settings).map((g) => { const start = n + 1; n += g.rules.length; return (
        <section key={g.title} className="mt-8">
          <h2 className="font-display text-2xl text-ink">{g.title}</h2>
          <ol start={start} className="mt-3 list-decimal space-y-2.5 pl-6 text-[15px] leading-relaxed text-ink marker:font-bold marker:text-crimson">{g.rules.map((r) => <li key={r}>{r}</li>)}</ol>
        </section>
      ); })}
      <p className="mt-8 text-sm text-slate"><Link href="/contact" className="font-semibold text-crimson">Contact us</Link> · <Link href="/privacy" className="font-semibold text-crimson">Privacy</Link></p>
    </article>
  );
}
