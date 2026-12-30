"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import { workApi } from "@/lib/work-posts-client";
import { WORK_CHOICE, WORK_POST_KINDS, WORK_WORDS_MAX, type WorkCardData, type WorkPostKind, type WorkRole } from "@/lib/work-posts";
import WorkCard from "./WorkCard";

// "Share your news?", right after a member saves a new role or workplace (lib/work-posts.ts workNews decides when). They see the card as
// it will look, choose what it says, add a few words if they like, then Post it or Not now. Nothing goes out by itself. The server is
// asked first: when this member can't post one (teen mode, a child profile, an organisation…), nothing shows at all.
export default function WorkPostOffer({ role, suggest, onClose }: { role: WorkRole; suggest: WorkPostKind; onClose: () => void }) {
  const [card, setCard] = useState<WorkCardData | null>(null);
  const [kind, setKind] = useState<WorkPostKind>(suggest);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [posted, setPosted] = useState("");
  const close = useRef(onClose); close.current = onClose;
  const sheet = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    workApi<{ card: WorkCardData }>(`?offer=1&title=${encodeURIComponent(role.title)}&org=${encodeURIComponent(role.org)}`)
      .then((r) => { if (live) setCard(r.card); }).catch(() => { if (live) close.current(); });
    return () => { live = false; };
  }, [role.title, role.org]);
  const shown = !!card;
  useEffect(() => {
    if (!shown) return;
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("keydown", key);
    const scroll = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = scroll; before?.focus?.(); };
  }, [shown]);

  async function post() {
    setBusy(true); setError("");
    try { setPosted((await workApi<{ href: string }>("", { kind, title: role.title, org: role.org, words })).href); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't post it."); }
    finally { setBusy(false); }
  }
  if (!card || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-end justify-center bg-black/55 sm:items-center sm:p-4" onClick={onClose}>
      <section ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="work-offer-h" onClick={(e) => e.stopPropagation()}
        className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-t-[26px] border-t border-rule bg-paper px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 outline-none sm:rounded-[26px] sm:border sm:px-6">
        <span className="mx-auto block h-1 w-10 rounded-full bg-rule sm:hidden" aria-hidden="true" />
        <p className="mt-4 font-ui text-sm font-semibold text-slate" role="status">{posted ? "It's in the feed and on your profile" : "Your profile is saved"}</p>
        <h2 id="work-offer-h" className="mt-0.5 font-display text-[1.7rem] font-semibold leading-tight text-ink">{posted ? "Your news is out" : "Share your news?"}</h2>
        {!posted && (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="What it says">
            {WORK_POST_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
                className={`rounded-full px-3.5 py-2 font-ui text-sm font-semibold ${kind === k ? "border border-transparent bg-crimson text-paper" : "border border-rule bg-card text-ink hover:border-crimson"}`}>{WORK_CHOICE[k]}</button>
            ))}
          </div>
        )}
        <div className="mt-4"><WorkCard card={{ ...card, kind }} small links={false} /></div>
        {posted ? (
          <div className="mt-5 flex gap-3">
            <button type="button" onClick={onClose} className="btn-ghost flex-1 !px-4">Done</button>
            <Link href={posted} className="btn-primary flex-1 !px-4">See your post</Link>
          </div>
        ) : (
          <>
            <textarea value={words} onChange={(e) => setWords(e.target.value)} maxLength={WORK_WORDS_MAX} rows={words ? 3 : 1} aria-label="Add a few words" placeholder="Add a few words (optional)"
              className="mt-3 block w-full resize-none rounded-xl border border-rule bg-card px-4 py-3 text-[15px] text-ink outline-none placeholder:text-slate focus:border-crimson" />
            <p className="mt-3 text-[13px] leading-snug text-slate">Everyone can see it in the feed and on your profile. You can delete it any time.</p>
            {error && <p role="alert" className="mt-2 text-sm text-crimson">{error}</p>}
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={onClose} className="btn-ghost flex-1 !px-4">Not now</button>
              <button type="button" onClick={post} disabled={busy} className="btn-primary flex-1 !px-4 disabled:opacity-60">{busy ? "Posting…" : "Post it"}</button>
            </div>
          </>
        )}
      </section>
    </div>, document.body);
}
