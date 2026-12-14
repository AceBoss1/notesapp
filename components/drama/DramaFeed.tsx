"use client";
import Link from "@/components/IntentLink";
import { useDramaHref } from "./links";
import { useEffect, useState } from "react";
import { DRAMA_LANGUAGES, type DramaCard } from "@/lib/drama";
import { useAuthUser } from "@/components/jobs/useAuthUser";
import DramaMyList from "./DramaMyList";

// The NotesDrama feed: published series, newest first, as tall phone cards. Tapping one opens the player (/drama/<id>).
// Signed in, the member's My list comes first (components/drama/DramaMyList.tsx).
export function DramaMyListRow() {
  const user = useAuthUser();
  return <DramaMyList user={user} variant="drama" />;
}
export default function DramaFeed() {
  const href = useDramaHref();
  const [series, setSeries] = useState<DramaCard[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/drama").then((r) => r.json()).then((j) => (j.error ? setError(j.error) : setSeries(j.series ?? []))).catch(() => setError("The feed couldn't load. Please try again."));
  }, []);
  if (error) return <p className="text-sm text-red-300">{error}</p>;
  if (!series) return <p className="text-sm text-white/60">Loading dramas…</p>;
  if (!series.length) return <p className="rounded-2xl border border-white/10 p-6 text-sm text-white/70">No series yet. Be the first: drop an idea and let Nana build the story with you.</p>;
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
      {series.map((s) => (
        <li key={s.id}>
          {/* The poster on top, the details under it, so a cover with its own title on it isn't covered by ours. */}
          <Link href={href(`/drama/${s.id}`)} className="group block">
            <div className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-[#1a0d0d]">
              {s.cover
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={s.cover} alt="" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
                : <div className="absolute inset-0 flex items-end bg-[radial-gradient(circle_at_30%_20%,#9b1b1b,transparent_60%)] p-3"><p className="text-lg font-bold leading-tight text-white">{s.title}</p></div>}
            </div>
            <div className="px-1 pt-2">
              <p className="text-[11px] uppercase tracking-wider text-[#d8b45a]">{s.genre} · {DRAMA_LANGUAGES[s.language]} · {s.episodes} ep</p>
              <p className="mt-0.5 font-semibold leading-tight text-white">{s.title}</p>
              <p className="mt-1 line-clamp-2 text-xs text-white/70">{s.logline}</p>
              <p className="mt-1 text-[11px] text-white/50">by {s.ownerName}{s.views ? ` · ${s.views.toLocaleString("en-NG")} views` : ""}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
