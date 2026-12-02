"use client";
import Link from "next/link";
import { useDramaHref } from "./links";
import { useEffect, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { streamPlayer } from "@/lib/media-rules";
import { DRAMA_LANGUAGES, type DramaSeries } from "@/lib/drama";

// Watching a series: one full-height panel per scene, swiped up like Shorts, with the lines as captions. An episode ends on its hook
// (the cliffhanger) before the next one starts. Voices and translations come later (docs/NOTES_DRAMA.md).
export default function DramaPlayer({ id }: { id: string }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const [series, setSeries] = useState<DramaSeries | null>(null);
  const [mine, setMine] = useState(false);
  const [error, setError] = useState("");
  const counted = useRef(false);
  useEffect(() => {
    if (user === undefined) return;
    jobsApi<{ series: DramaSeries; mine: boolean }>(user, `/api/drama?id=${encodeURIComponent(id)}${counted.current ? "" : "&view=1"}`)
      .then((j) => { counted.current = true; setSeries(j.series); setMine(j.mine); })
      .catch((e: Error) => setError(e.message));
  }, [id, user]);

  if (error) return <Shell><p className="p-6 text-sm text-red-300">{error}</p></Shell>;
  if (!series) return <Shell><p className="p-6 text-sm text-white/60">Loading…</p></Shell>;
  const speakers = new Set(series.characters.map((c) => c.name));
  return (
    <Shell>
      <div className="h-[100dvh] snap-y snap-mandatory overflow-y-auto">
        <section className="relative flex h-full snap-start flex-col justify-end p-6">
          {series.cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={series.cover} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-transparent" />
          <div className="relative">
            <p className="text-xs uppercase tracking-widest text-[#d8b45a]">NotesDrama · {series.genre} · {DRAMA_LANGUAGES[series.language]}</p>
            <h1 className="mt-2 text-3xl font-bold text-white">{series.title}</h1>
            <p className="mt-2 text-white/80">{series.logline}</p>
            <p className="mt-2 text-sm text-white/50">by {series.ownerName} · {series.episodes.length} episodes{series.status === "draft" ? " · draft (only you can see it)" : ""}</p>
            {mine && <Link href={href(`/drama/studio/${series.id}`)} className="mt-3 inline-block rounded-full border border-white/30 px-4 py-1.5 text-sm text-white">Edit in studio</Link>}
            <p className="mt-6 animate-pulse text-sm text-white/60">Swipe up to watch ↑</p>
          </div>
        </section>
        {series.episodes.map((ep, i) => [
          ep.video ? (
            <section key={`${i}-video`} className="relative h-full snap-start bg-black">
              <iframe src={`${streamPlayer(ep.video)}?preload=true&loop=false`} title={`Episode ${i + 1}${ep.title ? `: ${ep.title}` : ""}`}
                allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
              <p className="absolute left-4 top-4 z-[1] rounded-full bg-black/50 px-3 py-1 text-xs text-white/80">Ep {i + 1}{ep.title ? ` · ${ep.title}` : ""}</p>
            </section>
          ) : null,
          ...(ep.video ? [] : ep.scenes).map((sc, j) => (
            <section key={`${i}-${j}`} className="relative flex h-full snap-start flex-col justify-end overflow-hidden">
              {sc.image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={sc.image} alt={sc.setting} className="absolute inset-0 h-full w-full object-cover" />
                : <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,#5a1010,#0b0505_70%)]" />}
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/40" />
              <p className="absolute left-4 top-4 z-[1] rounded-full bg-black/50 px-3 py-1 text-xs text-white/80">Ep {i + 1}{ep.title ? ` · ${ep.title}` : ""} · {j + 1}/{ep.scenes.length}</p>
              <div className="relative space-y-2 p-5 pb-8">
                {sc.setting && <p className="text-xs uppercase tracking-wider text-[#d8b45a]">{sc.setting}</p>}
                {sc.action && <p className="text-sm italic text-white/75">{sc.action}</p>}
                {sc.lines.map((l, k) => (
                  <p key={k} className="text-base text-white drop-shadow">
                    {l.who && <span className={speakers.has(l.who) ? "font-semibold text-[#e2463f]" : "font-semibold text-white/70"}>{l.who}: </span>}{l.text}
                  </p>
                ))}
              </div>
            </section>
          )),
          ep.hook ? (
            <section key={`${i}-hook`} className="flex h-full snap-start flex-col items-center justify-center bg-black p-8 text-center">
              <p className="text-xs uppercase tracking-widest text-[#d8b45a]">End of episode {i + 1}</p>
              <p className="mt-4 text-2xl font-semibold text-white">{ep.hook}</p>
              {i + 1 < series.episodes.length && <p className="mt-6 text-sm text-white/60">Episode {i + 2} next ↑</p>}
            </section>
          ) : null,
        ])}
        <section className="flex h-full snap-start flex-col items-center justify-center gap-4 bg-black p-8 text-center">
          <p className="text-lg text-white">That&rsquo;s the series so far.</p>
          <Link href={href("/drama")} className="rounded-full bg-[#9b1b1b] px-5 py-2 text-sm font-semibold text-white">More dramas</Link>
          <Link href={href("/drama/studio")} className="text-sm text-[#d8b45a] underline">Make your own with Nana</Link>
        </section>
      </div>
    </Shell>
  );
}
// Full screen, over the site's header and tab bar, like Shorts; × goes back to the feed.
function Shell({ children }: { children: React.ReactNode }) {
  const href = useDramaHref();
  return (
  <div className="fixed inset-0 z-[100] bg-black">
    <div className="relative mx-auto h-full max-w-md">
      {children}
      <Link href={href("/drama")} aria-label="Close" className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-lg text-white">×</Link>
    </div>
  </div>
  );
}
