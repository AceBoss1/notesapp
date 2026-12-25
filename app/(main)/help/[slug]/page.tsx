import Link from "@/components/IntentLink";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import Markdownish from "@/components/Markdownish";
import { getAdminDb } from "@/lib/firebase-admin";
import { articlePath, summaryOf, type KbArticle } from "@/lib/kb";
import { builtInArticles } from "@/lib/kb-articles";
import { getArticles } from "@/lib/kb-server";
import { SITE } from "@/lib/site";
import { helpVideo, videoLength } from "@/lib/help-videos";
import { helpScreenshots } from "@/lib/help-screenshots";

export const revalidate = 3600; // an hour (was a minute): prices are rebuilt at once when Admin → Pricing is saved (owner, 14 Dec 2026: fewer requests)
// Each article is rendered on its first visit, then cached (see above).
export async function generateStaticParams() {
  return [];
}

const load = async (): Promise<KbArticle[]> => getArticles(getAdminDb()).catch(() => builtInArticles());

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const a = (await load()).find((x) => x.slug === params.slug);
  return a ? { title: a.title, description: summaryOf(a.body, 155) } : { title: "Help centre" };
}

export default async function HelpArticlePage({ params }: { params: { slug: string } }) {
  const all = await load();
  // The Kiswahili (NKENNEAi) article became Translate with Nana on 19 Dec 2026; old links still land on it.
  if (params.slug === "kiswahili-journals") redirect("/help/translate-with-nana");
  const a = all.find((x) => x.slug === params.slug);
  if (!a) notFound();
  const video = helpVideo(a.slug);
  const shots = helpScreenshots(a.slug);
  const related = all.filter((x) => x.category === a.category && x.slug !== a.slug).slice(0, 4);
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <p className="font-ui text-sm"><Link href="/help" className="text-crimson underline">Help centre</Link> <span className="text-slate">/ {a.category}</span></p>
      <h1 className="mt-4 font-display text-4xl text-ink sm:text-5xl">{a.title}</h1>
      {video && (
        <figure className="card mt-8 overflow-hidden">
          <video controls playsInline preload="metadata" poster={video.poster} className="block w-full bg-black" aria-label={video.title}>
            <source src={video.src} type="video/mp4" />
          </video>
          <figcaption className="px-5 py-3 font-ui text-sm text-slate">Watch it done: {video.title} ({videoLength(video.seconds)}, no sound)</figcaption>
        </figure>
      )}
      <div className="card mt-8 p-6 sm:p-8">
        <Markdownish text={a.body} external className="space-y-1 text-base leading-relaxed text-ink [&>p:first-child]:text-lg [&>p:first-child]:text-slate [&_ul]:marker:text-crimson" />
      </div>
      {shots.length > 0 && (
        <section className="mt-8 space-y-6" aria-label="Screenshots" data-help-shots>
          {shots.map((sh, i) => (
            <figure key={sh.src} className="card overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sh.src} alt={sh.caption} width={sh.width} height={sh.height} loading="lazy" className={`block h-auto w-full ${sh.height > sh.width ? "mx-auto max-w-xs" : ""}`} />
              <figcaption className="px-5 py-3 font-ui text-sm text-slate"><span className="font-bold text-crimson">{i + 1}.</span> {sh.caption}</figcaption>
            </figure>
          ))}
        </section>
      )}
      {a.updatedAt && <p className="mt-6 font-mono text-xs text-slate">Updated {new Date(a.updatedAt).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}</p>}

      <div className="card mt-10 p-6">
        <p className="font-ui text-sm font-bold text-ink">Still stuck?</p>
        <p className="mt-1 text-sm text-slate">Ask Nana, our AI helper, with the chat button at the bottom of the page, ask the community on <a href={SITE.discord} target="_blank" rel="noopener noreferrer" className="text-crimson underline">our Discord</a>, or <Link href="/contact" className="text-crimson underline">contact the team</Link> and a person will help.</p>
      </div>

      {related.length > 0 && (
        <section className="mt-10" aria-labelledby="related">
          <h2 id="related" className="font-display text-xl text-ink">More in {a.category}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {related.map((r) => <li key={r.slug}><Link href={articlePath(r.slug)} className="text-crimson underline underline-offset-2">{r.title}</Link></li>)}
          </ul>
        </section>
      )}
    </article>
  );
}
