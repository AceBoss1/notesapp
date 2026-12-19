import Image from "next/image";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import { Emoji } from "@/components/NotesAppEmoji";
import { BRANDS, brandBySlug } from "@/lib/brands";
import { ARCADE_GAMES } from "@/lib/arcade/catalogue";

// One brand's logo page (lib/brands.ts): its marks, colours, its emoji and the notes that are its own. The general rules, the logo pack
// and the legal notes stay on /brand, which links here.
export function generateStaticParams() {
  return BRANDS.map((b) => ({ slug: b.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const b = brandBySlug(params.slug);
  if (!b) return { title: "Brand" };
  return { title: `${b.name} logos`, description: `The ${b.name} logos, colours and emoji, and how to use them. ${b.tagline}` };
}

export default function BrandLogoPage({ params }: { params: { slug: string } }) {
  const b = brandBySlug(params.slug);
  if (!b) notFound();
  const i = BRANDS.indexOf(b);
  const next = BRANDS[(i + 1) % BRANDS.length];
  return (
    <>
      <PageHero eyebrow="Company / Brand" title={<>{b.glyph ? `${b.glyph} ` : ""}{b.name}</>}>
        <p>{b.tagline}</p>
      </PageHero>
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <p className="font-ui text-sm"><Link href="/brand#brands" className="text-crimson underline">All our brands</Link></p>

        <section className="mt-8">
          <p className="eyebrow">{b.kind}</p>
          <p className="mt-3 max-w-3xl text-sm text-slate">{b.about}</p>
          <p className="mt-2 text-sm text-slate">Lives at <a href={b.href} className="text-crimson underline">{b.where}</a>.</p>
        </section>

        <section id="logos" className="mt-12 scroll-mt-24">
          <p className="eyebrow">{b.marks.length ? "Logos" : "Mark"}</p>
          <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
            {b.glyph && (
              <div className="card overflow-hidden text-center">
                <div className="flex h-48 items-center justify-center bg-paper p-6"><span role="img" aria-label={`${b.name} mark`} className="text-[96px] leading-none">{b.glyph}</span></div>
                <p className="border-t border-rule px-4 pt-3 font-ui text-sm font-semibold text-ink">The {b.glyph} mark</p>
                <p className="px-4 pb-4 text-xs text-slate">Written before the name, the same size as the letters: {b.glyph} {b.name}.</p>
              </div>
            )}
            {b.marks.map((m) => (
              <div key={m.file} className="card overflow-hidden text-center">
                <div className={`flex h-48 items-center justify-center p-6 ${m.dark ? "bg-ink" : "bg-paper"}`}>
                  <Image src={m.file} alt={`${b.name} ${m.label.toLowerCase()}`} width={m.width} height={m.height} unoptimized={m.file.endsWith(".svg")}
                    className="max-h-full w-auto max-w-full object-contain" />
                </div>
                <p className="border-t border-rule px-4 pt-3 font-ui text-sm font-semibold text-ink">{m.label}</p>
                <p className="px-4 pb-4 text-xs text-slate">{m.use}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 max-w-3xl text-sm text-slate">
            {b.marks.some((m) => m.pack) ? <>These files are in the <Link href="/brand#logo-pack" className="text-crimson underline">logo pack</Link>, under {b.slug}/.</> : <>{b.name} has nothing in the logo pack yet.</>}
            {" "}The <Link href="/brand#guidelines" className="text-crimson underline">general guidelines</Link> and <Link href="/brand#prohibited" className="text-crimson underline">prohibited uses</Link> apply to every brand.
          </p>
        </section>

        <section className="mt-12">
          <p className="eyebrow">Colour</p>
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {b.colours.map((c) => (
              <div key={c.hex + c.name} className="overflow-hidden rounded-xl2 border border-rule">
                <div className="h-20 border-b border-rule" style={{ background: c.hex }} />
                <div className="p-3">
                  <p className="font-ui text-xs font-semibold text-ink">{c.name}</p>
                  <p className="font-mono text-[11px] text-slate">{c.hex}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 card flex items-center gap-4 p-6">
          <span className="text-4xl leading-none"><Emoji e={b.emoji.code} /></span>
          <div>
            <p className="font-ui text-sm font-semibold text-ink">In chat: <span className="font-mono text-[13px]">{b.emoji.code}</span></p>
            <p className="mt-1 text-xs text-slate">{b.name} is in the Our brands emoji pack, free for every member: in Messages, open Emoji and pick Our brands, or type the code.{b.marks.some((m) => m.sticker !== false) ? " Its logos are stickers too, under Our brands in Stickers." : ""}</p>
          </div>
        </section>

        {b.slug === "notes-arcade" && (
          <section className="mt-12">
            <p className="eyebrow">The games</p>
            <p className="mt-3 text-sm text-slate">Every game below is a Notes Arcade game and carries the Notes Arcade mark, not a logo of its own.</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {ARCADE_GAMES.map((g) => <li key={g.slug}><a href={g.path} className="inline-block rounded-full border border-rule px-3 py-1 font-ui text-xs font-semibold text-ink hover:border-crimson hover:text-crimson">{g.name}</a></li>)}
            </ul>
          </section>
        )}

        {b.notes.length > 0 && (
          <section className="mt-12">
            <p className="eyebrow">Notes for {b.name}</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate">{b.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </section>
        )}

        <p className="mt-14 border-t border-rule pt-6 font-ui text-sm">Next: <Link href={`/brand/${next.slug}`} className="text-crimson underline">{next.name} logos</Link></p>
      </div>
    </>
  );
}
