"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { loadRemixes } from "@/lib/clockit-client";
import { CLOCKIT_CREATE_PATH, clockitHref, type RemixSort } from "@/lib/clockit";
import { REMIX_KIND_LABEL, compact, isRemixKind } from "@/lib/media-rules";
import type { RemixTile } from "@/lib/clockit-server";

// The pile behind a video's 🔁 count (Adams, 21 Dec 2026: "clicking counter should show a pile of remix created from such original"):
// every remix made from it, most watched or newest, each marked with its kind. A tile opens the Remixes feed on it, so they play one
// after another; "Remix it too" starts your own.
export default function RemixPile({ postId, username, remixable, signedIn, onClose }: { postId: string; username: string; remixable: boolean; signedIn: boolean; onClose: () => void }) {
  const [sort, setSort] = useState<RemixSort>("top");
  const [data, setData] = useState<{ total: number; tiles: RemixTile[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setData(null); setError("");
    loadRemixes(postId, sort).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e instanceof Error ? e.message : "Couldn't load the remixes."); });
    return () => { live = false; };
  }, [postId, sort]);
  const remixHref = `${CLOCKIT_CREATE_PATH}?remix=${postId}`;
  const n = data?.total ?? 0;
  return (
    <div className="absolute inset-0 z-50 flex items-end bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} data-remix-pile>
      <div className="flex max-h-[78%] w-full flex-col rounded-t-[22px] bg-[#151012] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-white" role="dialog" aria-label="Remixes">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-ui text-[15px] font-bold">🔁 {data ? `${n.toLocaleString("en-NG")} ${n === 1 ? "remix" : "remixes"}` : "Remixes"} of @{username}&apos;s video</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-lg">×</button>
        </div>
        <div className="mt-3 flex gap-1.5" role="radiogroup" aria-label="Order">
          {(["top", "new"] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={sort === s} onClick={() => setSort(s)}
              className={`rounded-full px-3 py-1 font-ui text-xs font-bold ${sort === s ? "bg-white text-black" : "border border-white/25 text-white"}`}>{s === "top" ? "Most watched" : "Newest"}</button>
          ))}
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {error ? <p className="py-10 text-center text-sm text-white/70">{error}</p>
            : !data ? <p className="py-10 text-center text-sm text-white/70">Loading…</p>
            : data.tiles.length === 0 ? <p className="py-10 text-center text-sm text-white/70">No remixes you can see yet.</p>
            : (
              <ul className="grid grid-cols-3 gap-1.5">
                {data.tiles.map((t) => (
                  <li key={t.id}>
                    <Link href={clockitHref({ remixesOf: postId, start: t.id })} className="relative block aspect-[9/16] overflow-hidden rounded-lg bg-[#1a0b10]" aria-label={`@${t.username}'s remix${t.caption ? `: ${t.caption}` : ""}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {t.cover && <img src={t.cover} alt="" loading="lazy" className="h-full w-full object-cover" />}
                      <span className="absolute right-1 top-1 rounded bg-black/60 px-1 font-ui text-[9px] font-bold">{isRemixKind(t.kind) ? REMIX_KIND_LABEL[t.kind] : "Remix"}</span>
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 pt-6">
                        <span className="block truncate font-ui text-[11px] font-bold">@{t.username}</span>
                        <span className="block text-[10px] text-white/75">▶ {compact(t.viewCount)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </div>
        {remixable && (
          <div className="mt-3 text-center">
            <Link href={signedIn ? remixHref : `/login?next=${encodeURIComponent(remixHref)}`} className="inline-block rounded-full bg-crimson-bright px-5 py-2.5 font-ui text-sm font-bold">🔁 Remix it too</Link>
          </div>
        )}
      </div>
    </div>
  );
}
