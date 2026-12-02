"use client";
import Link from "next/link";
import { useDramaHref } from "./links";
import { useEffect, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { streamPlayer } from "@/lib/media-rules";
import { DRAMA_LANGUAGES, type DramaSeries } from "@/lib/drama";
import { DEFAULT_EPISODE_PRICE_KOBO, DRAMA_AD_SECONDS, type EpisodeAccess } from "@/lib/drama-unlock";
import { loadAds, weightedOrder, type Ad } from "@/components/AdSlot";

type Part = { episodes: number[]; ads: number; priceKobo: number };
type Watch = { series: DramaSeries; access: EpisodeAccess[]; parts: Part[]; paidLive: boolean; mine: boolean };
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG")}`;

// Watching a series: one full-height panel per scene, swiped up like Shorts, with the lines as captions. An episode ends on its hook
// (the cliffhanger) before the next one starts. Voices and translations come later (docs/NOTES_DRAMA.md).
export default function DramaPlayer({ id }: { id: string }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const [w, setW] = useState<Watch | null>(null);
  const [error, setError] = useState("");
  const [adFor, setAdFor] = useState<number | null>(null); // the episode an ad is playing for
  const counted = useRef(false);
  useEffect(() => {
    if (user === undefined) return;
    jobsApi<Watch>(user, `/api/drama?id=${encodeURIComponent(id)}${counted.current ? "" : "&view=1"}`)
      .then((j) => { counted.current = true; setW(j); })
      .catch((e: Error) => setError(e.message));
  }, [id, user]);

  if (error && !w) return <Shell><p className="p-6 text-sm text-red-300">{error}</p></Shell>;
  if (!w) return <Shell><p className="p-6 text-sm text-white/60">Loading…</p></Shell>;
  const { series, access, parts, mine } = w;
  const speakers = new Set(series.characters.map((c) => c.name));
  const firstLocked = access.findIndex((a) => a.state !== "open");
  const shown = firstLocked < 0 ? series.episodes : series.episodes.slice(0, firstLocked);
  const adDone = async (ep: number) => {
    setAdFor(null); setError("");
    try { setW({ ...(await jobsApi<Watch>(user, "/api/drama", { action: "ad", id, episode: ep })) }); } catch (e) { setError((e as Error).message); }
  };
  // Paying to unlock, from NotesApp Credit and Bonus Credits (Bonus Credits first). Asks first, with the price.
  const pay = async (body: Record<string, unknown>, what: string, kobo: number) => {
    setError("");
    if (!window.confirm(`Unlock ${what} for ${naira(kobo)} from your NotesApp Credit? Bonus Credits are used first.`)) return;
    try { setW({ ...(await jobsApi<Watch>(user, "/api/drama", { action: "unlock", id, ...body })) }); } catch (e) { setError((e as Error).message); }
  };
  return (
    <Shell>
      <div className="h-[100dvh] snap-y snap-mandatory overflow-y-auto">
        <section className="relative flex h-full snap-start flex-col justify-end gap-4 overflow-hidden p-6">
          {/* The poster shown whole (it may carry its own title), over a blurred copy of itself; the details sit under it. */}
          {series.cover && <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={series.cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl" />
            <div className="relative flex min-h-0 flex-1 items-center justify-center pt-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={series.cover} alt={`${series.title} poster`} className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" />
            </div>
          </>}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black via-black/80 to-transparent" />
          <div className="relative">
            <p className="text-xs uppercase tracking-widest text-[#d8b45a]">NotesDrama · {series.genre} · {DRAMA_LANGUAGES[series.language]}</p>
            <h1 className="mt-2 text-2xl font-bold text-white">{series.title}</h1>
            <p className="mt-2 text-white/80">{series.logline}</p>
            <p className="mt-2 text-sm text-white/50">by {series.ownerName} · {series.episodes.length} episodes{series.status === "draft" ? " · draft (only you can see it)" : ""}</p>
            {parts.length > 1 && (
              <div className="mt-4 flex gap-1" aria-label="Parts">
                {parts.map((p, n) => {
                  const open = p.episodes.every((e) => access[e]?.state === "open");
                  return (
                    <div key={n} title={n === 0 ? "Part 1: free" : `Part ${n + 1}: ${p.ads} ad${p.ads === 1 ? "" : "s"} an episode, or ${naira(p.priceKobo)}`}
                      className={`h-1.5 flex-1 rounded-full ${open ? "bg-[#d8b45a]" : "bg-white/20"}`} />
                  );
                })}
              </div>
            )}
            {parts.length > 1 && <p className="mt-2 text-xs text-white/50">Part 1 is free. Then a few short ads unlock each episode, or unlock straight away.</p>}
            {mine && <Link href={href(`/drama/studio/${series.id}`)} className="mt-3 inline-block rounded-full border border-white/30 px-4 py-1.5 text-sm text-white">Edit in studio</Link>}
            <p className="mt-6 animate-pulse text-sm text-white/60">Swipe up to watch ↑</p>
          </div>
        </section>
        {shown.map((ep, i) => [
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
              {parts.length > 1 && i + 1 < series.episodes.length && access[i + 1]?.part !== access[i]?.part && <p className="mt-2 text-xs text-[#d8b45a]">Part {(access[i + 1]?.part ?? 0) + 1} starts</p>}
            </section>
          ) : null,
        ])}
        {firstLocked >= 0 && (
          <Locked ep={firstLocked} title={series.episodes[firstLocked].title} a={access[firstLocked]} part={parts[access[firstLocked].part]}
            paidLive={w.paidLive} error={error} signedIn={!!user} episodeKobo={series.prices?.episodeKobo ?? DEFAULT_EPISODE_PRICE_KOBO}
            onAd={() => setAdFor(firstLocked)} onPay={pay} />
        )}
        {firstLocked < 0 && <section className="flex h-full snap-start flex-col items-center justify-center gap-4 bg-black p-8 text-center">
          <p className="text-lg text-white">That&rsquo;s the series so far.</p>
          <Link href={href("/drama")} className="rounded-full bg-[#9b1b1b] px-5 py-2 text-sm font-semibold text-white">More dramas</Link>
          <Link href={href("/drama/studio")} className="text-sm text-[#d8b45a] underline">Make your own with Nana</Link>
        </section>}
      </div>
      {adFor !== null && <AdBreak onDone={() => adDone(adFor)} onClose={() => setAdFor(null)} />}
    </Shell>
  );
}
// The first locked episode: watch its ads (parts open in order, one new part a day), or pay for it or its part.
function Locked({ ep, title, a, part, paidLive, error, signedIn, episodeKobo, onAd, onPay }: {
  ep: number; title: string; a: EpisodeAccess; part?: Part; paidLive: boolean; error: string; signedIn: boolean; episodeKobo: number;
  onAd: () => void; onPay: (b: Record<string, unknown>, what: string, kobo: number) => void;
}) {
  const href = useDramaHref();
  const n = a.part + 1;
  const watched = a.state === "ads" ? a.watched : 0;
  const needed = a.state === "ads" || a.state === "wait" ? a.needed : part?.ads ?? 0;
  return (
    <section className="flex h-full snap-start flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_25%,#4a0d0d,#000_70%)] p-8 text-center">
      <p className="text-xs uppercase tracking-widest text-[#d8b45a]">Part {n} · Episode {ep + 1}</p>
      <p className="mt-3 text-2xl font-semibold text-white">{title || `Episode ${ep + 1}`}</p>
      <div className="mt-2 text-4xl" aria-hidden>🔒</div>
      {a.state === "signin" && <>
        <p className="mt-4 text-white/80">Part 1 was free. Sign in to keep watching.</p>
        <Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? href("/drama") : window.location.pathname)}`} className="mt-5 rounded-full bg-[#9b1b1b] px-6 py-2.5 font-semibold text-white">Sign in to continue</Link>
      </>}
      {a.state === "ads" && <>
        <p className="mt-4 text-white/80">Watch {needed} short ad{needed === 1 ? "" : "s"} to unlock this episode.</p>
        <div className="mt-3 flex gap-1.5">{Array.from({ length: needed }, (_, k) => <span key={k} className={`h-2 w-6 rounded-full ${k < watched ? "bg-[#d8b45a]" : "bg-white/20"}`} />)}</div>
        <button onClick={onAd} className="mt-5 rounded-full bg-[#9b1b1b] px-6 py-2.5 font-semibold text-white">▶ Watch ad {watched + 1} of {needed}</button>
      </>}
      {a.state === "wait" && <p className="mt-4 text-white/80">{a.reason === "daily" ? "You've unlocked a new part with ads today. The next part opens with ads tomorrow." : "Unlock the part before this one first."}</p>}
      {signedIn && part && part.priceKobo > 0 && (
        <div className="mt-6 w-full max-w-xs space-y-2">
          <p className="text-xs text-white/50">{a.state === "ads" ? "Or skip the ads:" : "Or unlock now:"}</p>
          <button onClick={() => onPay({ episode: ep }, `episode ${ep + 1}`, episodeKobo)} className="w-full rounded-full border border-white/25 px-4 py-2 text-sm text-white">Unlock this episode · {naira(episodeKobo)}</button>
          {part.episodes.length > 1 && <button onClick={() => onPay({ part: a.part }, `all of part ${n}`, part.priceKobo)} className="w-full rounded-full border border-[#d8b45a]/60 px-4 py-2 text-sm text-[#e8cf8a]">Unlock all of part {n} ({part.episodes.length} episodes) · {naira(part.priceKobo)}</button>}
          {paidLive
            ? <p className="text-[11px] text-white/50">Paid from your NotesApp Credit; Bonus Credits count. <a href="/profile/wallet" className="underline">Top up</a></p>
            : <p className="text-[11px] text-white/40">Paying to unlock opens soon.</p>}
        </div>
      )}
      {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
    </section>
  );
}

// One unlock ad, full screen, at least DRAMA_AD_SECONDS before it can be closed as watched. Uses the NotesDrama advert spot.
function AdBreak({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [ad, setAd] = useState<Ad | null | undefined>(undefined);
  const [left, setLeft] = useState(DRAMA_AD_SECONDS);
  useEffect(() => { loadAds("drama").then((l) => setAd(weightedOrder(l.ads)[0] ?? null)); }, []);
  // The view and any click count for the advertiser and the month's ad revenue per view (adStats), like any other ad spot.
  const track = (event: "impression" | "click", adId: string) => {
    try { navigator.sendBeacon?.("/api/ads/track", new Blob([JSON.stringify({ adId, event, placement: "drama" })], { type: "application/json" })); } catch { /* never breaks the player */ }
  };
  useEffect(() => { if (ad) track("impression", ad.id); }, [ad]);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((x) => x - 1), 1000); return () => clearTimeout(t); }, [left]);
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-black">
      <div className="flex items-center justify-between p-3 text-xs text-white/60">
        <span>{ad ? "Sponsored: NotesApp Ads" : "Advert"}</span>
        <button onClick={onClose} className="text-white/60">Cancel</button>
      </div>
      <a href={ad?.href || "#"} onClick={() => ad && track("click", ad.id)} target="_blank" rel="noopener sponsored" className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        {ad?.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={ad.image} alt="" className="max-h-[60%] w-full rounded-2xl object-contain" />
          : <div className="grid aspect-[1.91] w-full place-items-center rounded-2xl bg-[#1a0d0d] text-white/40">{ad === undefined ? "Loading advert…" : "NotesApp"}</div>}
        <p className="text-lg font-semibold text-white">{ad?.title ?? "Thanks for watching: ads keep NotesDrama free."}</p>
        {ad?.text && <p className="text-sm text-white/70">{ad.text}</p>}
      </a>
      <div className="p-4">
        <button disabled={left > 0} onClick={onDone} className="w-full rounded-full bg-[#9b1b1b] py-3 font-semibold text-white disabled:opacity-50">{left > 0 ? `Continue in ${left}` : "Continue"}</button>
      </div>
    </div>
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
