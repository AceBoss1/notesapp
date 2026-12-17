"use client";
import Link from "@/components/IntentLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { DRAMA_GENRES, DRAMA_LANGUAGES, type DramaGenre, type DramaHistoryCard, type DramaLanguage } from "@/lib/drama";
import { CHART_LABEL, CHART_WINDOWS, PREF_KEYS, compact, rankChart, readSetting, searchCards, type ChartWindow, type DramaHomeCard } from "@/lib/drama-home";
import { listenTime } from "@/lib/drama-voice";
import { useDramaHref } from "./links";
import { Poster, Row, finished, resumeEp, useHomeCards, useMine } from "./dramaData";
import DramaFeed from "./DramaFeed";

// NotesDrama's home (Adams, 17 Dec 2026: sample looks; layout and features only, in NotesDrama's own colours and with our own dramas):
// a search, tabs for For you, Top charts, New, Categories and Made with Nana, a hero carousel, Continue watching, the week's Top 3, and a
// small bar along the bottom to resume the last drama watched. There's no adults' tab: NotesDrama keeps every story fit for teenagers.
const TABS = ["foryou", "charts", "new", "categories", "nana"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { foryou: "For you", charts: "Top charts", new: "New", categories: "Categories", nana: "Made with Nana" };
const GENRE_ICON: Record<DramaGenre, string> = { romance: "💞", family: "🏠", comedy: "😂", thriller: "🔪", campus: "🎓", crime: "🚔", faith: "🙏", fantasy: "✨", historical: "🏛️", workplace: "💼" };
const MINI_KEY = "notesdrama-mini-closed";

export default function DramaHome() {
  const user = useAuthUser();
  const href = useDramaHref();
  const { cards, error } = useHomeCards();
  const history = useMine<DramaHistoryCard>(user, "history");
  const [tab, setTabState] = useState<Tab>("foryou");
  const [q, setQ] = useState("");
  const [lang, setLang] = useState<string>("");
  // The tab and search are kept in the address (?tab=charts), so Back and a shared link land on the same view.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if ((TABS as readonly string[]).includes(t ?? "")) setTabState(t as Tab);
    setLang(readSetting(PREF_KEYS.lang) ?? "");
  }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "foryou") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u.toString());
  };
  // The language picked in Me goes first; the rest follow, so nobody sees an empty page.
  const all = useMemo<DramaHomeCard[]>(() => {
    const c = cards ?? [];
    return lang ? [...c.filter((x) => x.language === lang), ...c.filter((x) => x.language !== lang)] : c;
  }, [cards, lang]);
  const found = q.trim() ? searchCards(all, q) : null;
  const watching = (history ?? []).filter((h) => !finished(h));

  return (
    <div className="mx-auto max-w-5xl px-4 pb-32 pt-4" data-drama-home>
      <label className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-white/50" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <span className="sr-only">Search dramas</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dramas, writers, tags" className="w-full bg-transparent text-sm text-white outline-none placeholder:text-white/40" data-drama-search />
      </label>
      {!found && (
        <nav className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="NotesDrama sections">
          {TABS.map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} data-home-tab={t}
              className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold ${tab === t ? "bg-[#d8b45a] text-black" : "border border-white/15 text-white/75"}`}>{TAB_LABEL[t]}</button>
          ))}
        </nav>
      )}
      {error && <p className="mt-6 text-sm text-red-300">{error}</p>}
      {!cards && !error && <p className="mt-6 text-sm text-white/60">Loading dramas…</p>}
      {cards && !cards.length && <Empty />}
      {cards && cards.length > 0 && (found
        ? <Grid title={found.length ? `${found.length} found` : "Nothing found"} cards={found} empty="Try other words: a title, a writer, a genre or a tag." />
        : tab === "foryou" ? <ForYou cards={all} watching={watching} signedIn={!!user} />
        : tab === "charts" ? <Charts cards={all} />
        : tab === "new" ? <Grid title="New on NotesDrama" cards={[...all].sort((a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")))} />
        : tab === "categories" ? <Categories cards={all} />
        : <Grid title="Made with Nana" note="Stories their writers developed with Nana, NotesApp's AI." cards={all.filter((c) => c.withNana)} empty="None yet. Make one in the studio: drop an idea and Nana builds it with you." />)}
      {!found && tab === "foryou" && cards && cards.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold">All series</h2>
          <DramaFeed />
        </section>
      )}
      {!found && <MiniPlayer h={watching[0]} />}
      <p className="mt-10 text-center text-xs text-white/40">Got a story? <Link href={href("/drama/studio")} className="text-[#d8b45a] underline">Create a series</Link>, with Nana if you like.</p>
    </div>
  );
}

function Empty() {
  const href = useDramaHref();
  return <p className="mt-6 rounded-2xl border border-white/10 p-6 text-sm text-white/70">No series yet. Be the first: drop an idea and let Nana build the story with you. <Link href={href("/drama/studio")} className="text-[#d8b45a] underline">Create a series</Link></p>;
}

function ForYou({ cards, watching, signedIn }: { cards: DramaHomeCard[]; watching: DramaHistoryCard[]; signedIn: boolean }) {
  const week = rankChart(cards, "weekly");
  const month = rankChart(cards, "monthly").filter((c) => c.plays.monthly > 0);
  const newest = [...cards].sort((a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? ""))).slice(0, 10);
  return (
    <>
      <Hero cards={week.slice(0, 5)} signedIn={signedIn} />
      {watching.length > 0 && (
        <Row title={`Continue watching (${watching.length})`} all={{ label: "All", href: "/drama/library?tab=history" }} id="continue">
          {watching.slice(0, 12).map((h) => (
            <li key={h.id} className="w-[30%] shrink-0 snap-start sm:w-[18%] lg:w-[14%]">
              <Poster c={h} ep={resumeEp(h) + 1} sub={`EP ${resumeEp(h) + 1}/${h.episodes}`} />
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/15" aria-hidden><div className="h-full bg-[#d8b45a]" style={{ width: `${Math.round((h.done / Math.max(1, h.episodes)) * 100)}%` }} /></div>
            </li>
          ))}
        </Row>
      )}
      <Row title="Top 3 this week" id="top3">
        {week.slice(0, 3).map((c, i) => (
          <li key={c.id} className="w-[30%] shrink-0 snap-start pl-4 sm:w-[18%] lg:w-[14%]">
            <Poster c={c} rank={i + 1} sub={`${compact(c.plays.weekly)} plays this week`} />
          </li>
        ))}
      </Row>
      {month.length > 0 && (
        <Row title="Popular this month" id="month">
          {month.slice(0, 10).map((c) => <li key={c.id} className="w-[30%] shrink-0 snap-start sm:w-[18%] lg:w-[14%]"><Poster c={c} /></li>)}
        </Row>
      )}
      <Row title="New releases" id="new">
        {newest.map((c) => <li key={c.id} className="w-[30%] shrink-0 snap-start sm:w-[18%] lg:w-[14%]"><Poster c={c} sub={`${c.episodes} episodes${c.listenSec ? ` · ${listenTime(c.listenSec)}` : ""}`} /></li>)}
      </Row>
    </>
  );
}

// The big slides at the top: the week's most-watched dramas, one at a time, moving on every few seconds; swipe or tap a dot to pick.
function Hero({ cards, signedIn }: { cards: DramaHomeCard[]; signedIn: boolean }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  useEffect(() => {
    if (cards.length < 2) return;
    const t = setInterval(() => {
      const el = box.current;
      if (!el || document.hidden) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % cards.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    }, 6000);
    return () => clearInterval(t);
  }, [cards.length]);
  if (!cards.length) return null;
  const save = async (id: string) => {
    setNote("");
    const add = !saved[id];
    setSaved((s) => ({ ...s, [id]: add }));
    try { await jobsApi(user, "/api/drama", { action: "mylist", id, add }); } catch (e) { setSaved((s) => ({ ...s, [id]: !add })); setNote((e as Error).message); }
  };
  return (
    <section className="mt-5" aria-label="Top this week" data-hero>
      <div ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))} className="flex snap-x snap-mandatory overflow-x-auto rounded-3xl [scrollbar-width:none]">
        {cards.map((c) => (
          <article key={c.id} className="relative flex w-full shrink-0 snap-start items-end gap-4 overflow-hidden rounded-3xl border border-white/10 bg-[#1a0d0d] p-4 sm:p-6">
            {c.cover && <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-xl" />
            </>}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" aria-hidden />
            <Link href={href(`/drama/${c.id}`)} className="relative aspect-[9/16] w-28 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[#120808] sm:w-40">
              {c.cover
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={c.cover} alt={`${c.title} poster`} className="h-full w-full object-cover" />
                : <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,#9b1b1b,transparent_60%)]" />}
            </Link>
            <div className="relative min-w-0 flex-1 pb-1">
              <p className="text-[11px] uppercase tracking-widest text-[#d8b45a]">{c.genre} · {DRAMA_LANGUAGES[c.language]}</p>
              <h2 className="mt-1 line-clamp-2 text-xl font-bold leading-tight text-white sm:text-2xl">{c.title}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-white/75">{c.logline}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={href(`/drama/${c.id}`)} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">▶ Play</Link>
                {signedIn
                  ? <button type="button" onClick={() => save(c.id)} aria-pressed={!!saved[c.id]} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${saved[c.id] ? "border border-[#d8b45a]/70 bg-[#d8b45a]/15 text-[#e8cf8a]" : "border border-white/30 text-white"}`}>{saved[c.id] ? "✓ Saved" : "＋ My list"}</button>
                  : <Link href={`/login?next=${encodeURIComponent(href("/drama"))}`} className="rounded-full border border-white/30 px-4 py-1.5 text-sm text-white">＋ My list</Link>}
              </div>
            </div>
          </article>
        ))}
      </div>
      {cards.length > 1 && (
        <div className="mt-2 flex justify-center gap-1.5" role="tablist" aria-label="Slides">
          {cards.map((c, i) => <button key={c.id} type="button" role="tab" aria-selected={i === at} aria-label={`Slide ${i + 1}: ${c.title}`} onClick={() => box.current?.scrollTo({ left: i * box.current.clientWidth, behavior: "smooth" })} className={`h-1.5 rounded-full transition-all ${i === at ? "w-5 bg-[#d8b45a]" : "w-1.5 bg-white/30"}`} />)}
        </div>
      )}
      {note && <p role="alert" className="mt-2 text-sm text-red-300">{note}</p>}
    </section>
  );
}

// Top charts: most plays today, this week, this month or of all time. #1 gets a big card; the rest are a numbered list.
function Charts({ cards }: { cards: DramaHomeCard[] }) {
  const href = useDramaHref();
  const [w, setW] = useState<ChartWindow>("weekly");
  const ranked = rankChart(cards, w).slice(0, 20);
  const [first, ...rest] = ranked;
  return (
    <section className="mt-5" data-charts={w}>
      <div className="flex gap-2" role="tablist" aria-label="Chart">
        {CHART_WINDOWS.map((x) => <button key={x} type="button" role="tab" aria-selected={w === x} onClick={() => setW(x)} className={`rounded-full px-3 py-1 text-xs font-semibold ${w === x ? "bg-white text-black" : "border border-white/15 text-white/70"}`}>{CHART_LABEL[x]}</button>)}
      </div>
      {first && (
        <Link href={href(`/drama/${first.id}`)} className="relative mt-4 flex items-end gap-4 overflow-hidden rounded-3xl border border-[#d8b45a]/30 bg-[#1a0d0d] p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {first.cover && <img src={first.cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-xl" />}
          <span className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#120808]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {first.cover && <img src={first.cover} alt="" className="h-full w-full object-cover" />}
          </span>
          <span className="relative min-w-0">
            <span className="text-4xl font-black italic text-[#e8cf8a]">#1</span>
            <span className="mt-1 block text-lg font-bold leading-tight text-white">{first.title}</span>
            <Stats c={first} w={w} />
          </span>
        </Link>
      )}
      <ol className="mt-3 divide-y divide-white/10">
        {rest.map((c, i) => (
          <li key={c.id}>
            <Link href={href(`/drama/${c.id}`)} className="flex items-center gap-3 py-3">
              <span className={`w-7 shrink-0 text-center text-lg font-black italic ${i < 2 ? "text-[#e8cf8a]" : "text-white/45"}`}>{i + 2}</span>
              <span className="relative aspect-[9/16] w-14 shrink-0 overflow-hidden rounded-lg bg-[#1a0d0d]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.cover && <img src={c.cover} alt="" loading="lazy" className="h-full w-full object-cover" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 font-semibold text-white">{c.title}</span>
                <span className="mt-0.5 inline-block rounded-full bg-white/10 px-2 py-0.5 text-[10px] capitalize text-white/70">{c.genre}</span>
                <Stats c={c} w={w} />
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
function Stats({ c, w }: { c: DramaHomeCard; w: ChartWindow }) {
  return (
    <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-white/55">
      <span>{c.episodes} episodes</span>
      <span>▶ {compact(c.plays[w])} plays</span>
      {c.saves > 0 && <span>🔖 {compact(c.saves)} saved</span>}
    </span>
  );
}

function Categories({ cards }: { cards: DramaHomeCard[] }) {
  const [g, setG] = useState<DramaGenre | "">("");
  const [lang, setLang] = useState<DramaLanguage | "">("");
  const has = DRAMA_GENRES.filter((x) => cards.some((c) => c.genre === x));
  const langs = (Object.keys(DRAMA_LANGUAGES) as DramaLanguage[]).filter((x) => cards.some((c) => c.language === x));
  const shown = cards.filter((c) => (!g || c.genre === g) && (!lang || c.language === lang));
  return (
    <section className="mt-5">
      {!g && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Genres">
          {has.map((x) => {
            const n = cards.filter((c) => c.genre === x).length;
            const cover = cards.find((c) => c.genre === x && c.cover)?.cover;
            return (
              <li key={x}>
                <button type="button" onClick={() => setG(x)} className="relative flex h-24 w-full items-end overflow-hidden rounded-2xl border border-white/10 bg-[#1a0d0d] p-3 text-left" data-genre={x}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {cover && <img src={cover} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-35" />}
                  <span className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" aria-hidden />
                  <span className="relative">
                    <span className="block text-xl" aria-hidden>{GENRE_ICON[x]}</span>
                    <span className="block font-semibold capitalize text-white">{x}</span>
                    <span className="block text-[11px] text-white/60">{n} series</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {g && (
        <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <button type="button" onClick={() => setG("")} className="shrink-0 rounded-full border border-white/15 px-3 py-1 text-xs text-white/75">‹ All genres</button>
            {has.map((x) => <button key={x} type="button" onClick={() => setG(x)} aria-pressed={g === x} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold capitalize ${g === x ? "bg-[#d8b45a] text-black" : "border border-white/15 text-white/75"}`}>{x}</button>)}
          </div>
          {langs.length > 1 && (
            <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Language">
              <button type="button" onClick={() => setLang("")} aria-pressed={!lang} className={`shrink-0 rounded-full px-3 py-1 text-xs ${!lang ? "bg-white text-black" : "border border-white/15 text-white/70"}`}>Any language</button>
              {langs.map((x) => <button key={x} type="button" onClick={() => setLang(x)} aria-pressed={lang === x} className={`shrink-0 rounded-full px-3 py-1 text-xs ${lang === x ? "bg-white text-black" : "border border-white/15 text-white/70"}`}>{DRAMA_LANGUAGES[x]}</button>)}
            </div>
          )}
          <Grid title={`${g[0].toUpperCase()}${g.slice(1)}`} cards={shown} empty="Nothing in this language yet." />
        </>
      )}
    </section>
  );
}

function Grid({ title, cards, note, empty }: { title: string; cards: DramaHomeCard[]; note?: string; empty?: string }) {
  return (
    <section className="mt-5">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {note && <p className="mt-1 text-sm text-white/60">{note}</p>}
      {cards.length
        ? <ul className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">{cards.map((c) => <li key={c.id}><Poster c={c} /></li>)}</ul>
        : <p className="mt-4 text-sm text-white/60">{empty ?? "Nothing here yet."}</p>}
    </section>
  );
}

// The bar along the bottom with the drama last watched: tap to carry on, × to hide it for this visit.
function MiniPlayer({ h }: { h?: DramaHistoryCard }) {
  const href = useDramaHref();
  const [closed, setClosed] = useState<string | null>("?");
  useEffect(() => { try { setClosed(sessionStorage.getItem(MINI_KEY)); } catch { setClosed(null); } }, []);
  if (!h || closed === "?" || closed === h.id) return null;
  const ep = resumeEp(h);
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.6rem+env(safe-area-inset-bottom))] z-20 px-3" data-mini-player>
      <div className="mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-white/10 bg-[#120808]/95 p-2 shadow-xl backdrop-blur">
        <Link href={href(`/drama/${h.id}?ep=${ep + 1}`)} className="flex min-w-0 flex-1 items-center gap-3">
          <span className="relative aspect-[9/16] w-9 shrink-0 overflow-hidden rounded-md bg-[#1a0d0d]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {h.cover && <img src={h.cover} alt="" className="h-full w-full object-cover" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white">{h.title}</span>
            <span className="block text-[11px] text-white/55">Episode {ep + 1} of {h.episodes}</span>
          </span>
          <span className="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#d8b45a] text-black" aria-label={`Carry on with ${h.title}`}>▶</span>
        </Link>
        <button type="button" onClick={() => { setClosed(h.id); try { sessionStorage.setItem(MINI_KEY, h.id); } catch { /* private mode */ } }} aria-label="Hide" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/60">×</button>
      </div>
    </div>
  );
}
