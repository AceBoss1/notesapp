"use client";
import Link from "@/components/IntentLink";
import { useEffect, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { DRAMA_LANGUAGES, type DramaListCard } from "@/lib/drama";
import { PREF_KEYS, compact, rankChart, readSetting } from "@/lib/drama-home";
import { useDramaHref } from "./links";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { useHomeCards, useMine } from "./dramaData";

// Discover (Adams, 17 Dec 2026: sample looks): one drama a screen, swiped up like the player, each with its poster filling the screen,
// its logline, title and genre, Save and Share on the side, and Watch episode 1. The week's most-watched first, the viewer's chosen
// language (Me) ahead of the rest.
export default function DramaDiscover() {
  const user = useAuthUser();
  const href = useDramaHref();
  const { cards, error } = useHomeCards();
  const list = useMine<DramaListCard>(user, "list");
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [at, setAt] = useState(0);
  const [note, setNote] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [lang, setLang] = useState("");
  useEffect(() => setLang(readSetting(PREF_KEYS.lang) ?? ""), []);
  useEffect(() => { if (list) setSaved(Object.fromEntries(list.map((x) => [x.id, true]))); }, [list]);
  const ranked = rankChart(cards ?? [], "weekly");
  const shown = lang ? [...ranked.filter((c) => c.language === lang), ...ranked.filter((c) => c.language !== lang)] : ranked;
  const save = async (id: string) => {
    setNote("");
    const add = !saved[id];
    setSaved((s) => ({ ...s, [id]: add }));
    try { await jobsApi(user, "/api/drama", { action: "mylist", id, add }); } catch (e) { setSaved((s) => ({ ...s, [id]: !add })); setNote((e as Error).message); }
  };
  // The #NotesApp share sheet: your chats first, then Moments and Journals, then other apps.
  const [sharing, setSharing] = useState<{ id: string; title: string } | null>(null);
  const share = (id: string, title: string) => setSharing({ id, title });
  return (
    <div className="relative h-[calc(100dvh-3.6rem-env(safe-area-inset-bottom))]" data-drama-discover>
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-4">
        <p className="text-lg font-bold text-white drop-shadow">Discover</p>
        <Link href={href("/drama")} className="rounded-full bg-black/50 px-3 py-1 text-xs text-white">Home</Link>
      </div>
      {error && <p className="p-6 pt-20 text-sm text-red-300">{error}</p>}
      {!cards && !error && <p className="p-6 pt-20 text-sm text-white/60">Loading dramas…</p>}
      {cards && !cards.length && <p className="p-6 pt-20 text-sm text-white/70">No series yet. <Link href={href("/drama/studio")} className="text-[#d8b45a] underline">Create the first one</Link>.</p>}
      <div ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollTop / Math.max(1, e.currentTarget.clientHeight)))} className="h-full snap-y snap-mandatory overflow-y-auto">
        {shown.map((c, i) => (
          <section key={c.id} className="relative flex h-full snap-start flex-col justify-end overflow-hidden" data-discover-card={c.id}>
            {c.cover
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={c.cover} alt="" loading={i < 2 ? "eager" : "lazy"} className="absolute inset-0 h-full w-full object-cover" />
              : <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,#5a1010,#0b0505_70%)]" />}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/30" />
            <div className="absolute bottom-28 right-3 z-[1] flex flex-col items-center gap-4">
              {user
                ? <Pill label={saved[c.id] ? "Saved" : "Save"} on={!!saved[c.id]} onClick={() => save(c.id)} icon="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" />
                : <Link href={`/login?next=${encodeURIComponent(href("/drama/discover"))}`} className="flex flex-col items-center"><PillIcon on={false} icon="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" /><span className="mt-0.5 text-[11px] font-semibold text-white drop-shadow">Save</span></Link>}
              <Pill label="Share" onClick={() => share(c.id, c.title)} icon="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v13M7 8l5-5 5 5" />
              <Link href={href(`/drama/${c.id}`)} className="flex flex-col items-center" aria-label={`Details of ${c.title}`}><PillIcon on={false} icon="M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" /><span className="mt-0.5 text-[11px] font-semibold text-white drop-shadow">Details</span></Link>
            </div>
            <div className="relative space-y-2 p-5 pb-6 pr-20">
              <p className="line-clamp-3 text-[15px] italic text-white/85">{c.logline}</p>
              <h2 className="text-2xl font-bold leading-tight text-white">{c.title}</h2>
              <p className="flex flex-wrap items-center gap-2 text-xs text-white/70">
                <span className="rounded-full bg-[#d8b45a] px-2 py-0.5 font-semibold capitalize text-black">{c.genre}</span>
                <span>{DRAMA_LANGUAGES[c.language]}</span><span>·</span><span>{c.episodes} episodes</span>
                {c.plays.weekly > 0 && <><span>·</span><span>{compact(c.plays.weekly)} plays this week</span></>}
              </p>
              <Link href={href(`/drama/${c.id}?ep=1`)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[#9b1b1b] py-3 font-semibold text-white">▶ Watch episode 1</Link>
            </div>
          </section>
        ))}
      </div>
      {shown.length > 1 && <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10" aria-hidden><div className="h-full bg-[#d8b45a] transition-all" style={{ width: `${((at + 1) / shown.length) * 100}%` }} /></div>}
      {sharing && <ShareMenu shareRef={{ kind: "drama", id: sharing.id }} url={`${window.location.origin}${href(`/drama/${sharing.id}`)}`} title={sharing.title} onClose={() => setSharing(null)} />}
      {note && <p role="status" className="absolute inset-x-4 top-16 z-20 rounded-2xl bg-[#120808]/95 p-3 text-sm text-white shadow-xl" onClick={() => setNote("")}>{note}</p>}
    </div>
  );
}
function PillIcon({ icon, on }: { icon: string; on: boolean }) {
  return (
    <span aria-hidden className={`grid h-11 w-11 place-items-center rounded-full backdrop-blur ${on ? "bg-[#d8b45a] text-black" : "bg-black/55 text-white"}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
    </span>
  );
}
function Pill({ label, icon, on = false, onClick }: { label: string; icon: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="flex flex-col items-center">
      <PillIcon icon={icon} on={on} /><span className="mt-0.5 text-[11px] font-semibold text-white drop-shadow">{label}</span>
    </button>
  );
}
