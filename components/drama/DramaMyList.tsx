"use client";
import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { useDramaHref } from "./links";
import { jobsApi } from "@/components/jobs/useAuthUser";
import type { DramaListCard } from "@/lib/drama";
import { listenTime } from "@/lib/drama-voice";

// My list (owner, 3 Dec 2026: "notesdrama should have saved that favorites ... in my saved on both the app and notesapp"): the series
// a member kept with ＋ My list on a series, with how far they got (watched 3 of 12 · up to episode 4). Shown two ways:
//   "drama": a row at the top of the NotesDrama feed, in NotesDrama's dark look;
//   "saved": a section of Saved (/saved) on the main site and the app, in the site's look, with Remove.
// Hidden when the list is empty, so neither page grows an empty heading.
export type MyListVariant = "drama" | "saved";
const progressText = (s: DramaListCard) =>
  s.done >= s.episodes && s.episodes > 0 ? "Finished" : s.seen ? `Watched ${s.done} of ${s.episodes}${s.last !== null ? ` · up to episode ${s.last + 1}` : ""}` : "Not started";

export default function DramaMyList({ user, variant }: { user: User | null | undefined; variant: MyListVariant }) {
  const href = useDramaHref();
  const [list, setList] = useState<DramaListCard[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!user) { setList(null); return; }
    let live = true;
    jobsApi<{ series: DramaListCard[] }>(user, "/api/drama?list=1").then((j) => { if (live) setList(j.series ?? []); }).catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, [user]);
  const remove = async (id: string) => {
    setBusy(id);
    try { await jobsApi(user, "/api/drama", { action: "mylist", id, add: false }); setList((l) => l?.filter((s) => s.id !== id) ?? l); } catch { /* stays on the list */ } finally { setBusy(null); }
  };
  if (!list?.length) return null;

  if (variant === "drama") {
    return (
      <section className="mt-10" aria-labelledby="drama-mylist">
        <h2 id="drama-mylist" className="mb-4 text-lg font-semibold">My list</h2>
        <ul className="flex gap-3 overflow-x-auto pb-2">
          {list.map((s) => (
            <li key={s.id} className="w-32 shrink-0 sm:w-36">
              <Link href={href(`/drama/${s.id}`)} className="group block">
                <div className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-[#1a0d0d]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.cover ? <img src={s.cover} alt="" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" /> : <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,#9b1b1b,transparent_60%)]" />}
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15"><div className="h-full bg-[#d8b45a]" style={{ width: `${s.episodes ? Math.round((s.done / s.episodes) * 100) : 0}%` }} /></div>
                </div>
                <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-tight text-white">{s.title}</p>
                <p className="mt-0.5 text-[11px] text-white/55">{progressText(s)}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="mt-10" aria-labelledby="saved-drama">
      <h2 id="saved-drama" className="font-display text-2xl text-ink">NotesDrama</h2>
      <p className="mt-1 text-sm text-slate">Series you added to My list on NotesDrama, with how far you got.</p>
      <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {list.map((s) => (
          <li key={s.id} className="card group overflow-hidden">
            <a href={`/drama/${s.id}`} className="block" aria-label={`${s.title}: ${progressText(s)}`}>
              <span className="relative block aspect-[9/16] overflow-hidden bg-[#1a0d0d]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.cover ? <img src={s.cover} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]" /> : <span className="flex h-full items-end p-3 text-base font-bold leading-tight text-white">{s.title}</span>}
                <span className="absolute inset-x-0 bottom-0 h-1 bg-black/30"><span className="block h-full bg-crimson" style={{ width: `${s.episodes ? Math.round((s.done / s.episodes) * 100) : 0}%` }} /></span>
              </span>
              <span className="block px-3 pt-2.5">
                <b className="line-clamp-2 font-ui text-[15px] font-semibold leading-snug text-ink">{s.title}</b>
                <span className="mt-0.5 block text-xs text-slate">{s.episodes} episodes{s.listenSec ? ` · ${listenTime(s.listenSec)}` : ""} · {progressText(s)}</span>
              </span>
            </a>
            <div className="flex justify-end px-3 pb-2.5 pt-1">
              <button type="button" onClick={() => remove(s.id)} disabled={busy === s.id} className="rounded-full px-3 py-1 text-xs font-semibold text-crimson hover:bg-crimson/5 disabled:opacity-50">
                {busy === s.id ? "Removing…" : "Remove"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
