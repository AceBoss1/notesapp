"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "@/components/IntentLink";
import { useAuthUser } from "@/components/jobs/useAuthUser";
import { LanguageSheet, TranslateButton, useNanaTranslate } from "@/components/nana/TranslateWithNana";
import { HTML_LANG, TRANSLATE_LANGUAGES, type Block } from "@/lib/translate";

// Translate with Nana on a journal (lib/translate.ts), in place of the Kiswahili-only NKENNEAi version. Any free-to-read journal, in
// any of the eight languages. Only its words go to Nana (title and blocks, read from its Markdown on the server); what is made is kept
// for every later reader in that language, and a journal that changes is translated afresh. `original` is the journal as the page
// already shows it.
export default function JournalTranslate({ title, blocks, cut, original }: { title: string; blocks: Block[]; cut: boolean; original: ReactNode }) {
  const user = useAuthUser();
  const texts = useMemo(() => [title, ...blocks.map((b) => b.text)], [title, blocks]);
  const t = useNanaTranslate(texts);
  const [picking, setPicking] = useState(false);
  const shown = t.lang && t.out;
  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {user === null
          ? <Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname)}`} className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-card px-3.5 py-1.5 font-ui text-sm font-semibold text-ink hover:border-crimson"><span aria-hidden="true">✨</span>Sign in to translate with Nana</Link>
          : <TranslateButton lang={t.lang} busy={t.busy} onOpen={() => setPicking(true)} onOriginal={t.original} />}
      </div>
      {t.error && <p role="alert" className="mt-2 text-sm text-red-700">{t.error}</p>}
      {shown ? (
        <div lang={HTML_LANG[t.lang!]}>
          <p className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-crimson/20 bg-crimson/5 px-3 py-2.5 text-sm text-ink">
            <span>✨ Translated into {TRANSLATE_LANGUAGES[t.lang!]} by Nana</span>
            {cut && <span className="text-xs text-slate">· the first part of a long journal</span>}
            <button type="button" onClick={t.original} className="ml-auto font-semibold text-crimson hover:underline">Show original</button>
          </p>
          <div className="prose-journal mt-6">
            <h2 className="font-display text-3xl text-ink">{t.out![0]}</h2>
            {blocks.map((b, i) => {
              const text = t.out![i + 1] ?? b.text;
              return b.kind === "h1" || b.kind === "h2" ? <h3 key={i} className="mt-8 font-display text-2xl text-ink">{text}</h3>
                : b.kind === "h3" ? <h4 key={i} className="mt-6 font-display text-xl text-ink">{text}</h4>
                : b.kind === "li" ? <p key={i} className="mt-2 pl-5 font-serif text-lg leading-relaxed text-ink before:-ml-4 before:mr-2 before:content-['•']">{text}</p>
                : b.kind === "quote" ? <blockquote key={i} className="mt-4 border-l-4 border-crimson/40 pl-4 font-serif text-lg italic text-ink/90">{text}</blockquote>
                : <p key={i} className="mt-4 whitespace-pre-line font-serif text-lg leading-relaxed text-ink">{text}</p>;
            })}
          </div>
        </div>
      ) : original}
      {picking && <LanguageSheet current={t.lang} onPick={(l) => void t.pick(l)} onClose={() => setPicking(false)} />}
    </>
  );
}
