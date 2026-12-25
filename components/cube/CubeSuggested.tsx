"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref, formatSubscribers } from "@/lib/cube/format";
import { useMember } from "@/lib/member-client";
import type { Suggested } from "@/lib/suggestions";
import { followedFromSuggestions, useNear, useSuggestions } from "@/lib/suggestions-client";
import { CubeIcon } from "./icons";
import { ChannelTick } from "./ui";

// "Channels you may like" on NotesCube (Adams, 24 Dec 2026: "we should have suggested following on both feed and ClockIt-Na and
// NotesCube"): a row of channels to subscribe to, each with its newest video, its subscribers and why it's here. The button is Subscribe,
// not Follow, because that is what brings a channel's videos to Subscriptions. The same picks as Suggested accounts
// (lib/suggestions-server.ts), for people with a public NotesCube video. Draws nothing until it has a channel to show.
export default function CubeSuggested({ className = "" }: { className?: string }) {
  const [ref, near] = useNear<HTMLDivElement>();
  const { people, dismiss } = useSuggestions("channels", near);
  if (people && !people.length) return null;
  return (
    // While it loads it takes no room (the negative margin cancels the grid's gap).
    <div ref={ref} className={`${className} ${people ? "" : "-mb-7 h-0"}`} data-suggested="cube">
      {people && (
        <section aria-labelledby="cube-suggested" className="border-y border-[#222] py-5">
          <h2 id="cube-suggested" className="mb-4 flex items-center gap-2 text-[17px] font-bold text-white"><CubeIcon name="subs" size={20} className="text-[#d4a64a]" />Channels you may like</h2>
          <ul className="cube-scroll-x flex gap-3">
            {people.map((p) => <ChannelCard key={p.uid} p={p} onDismiss={() => dismiss(p.uid)} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

function ChannelCard({ p, onDismiss }: { p: Suggested; onDismiss: () => void }) {
  const router = useRouter();
  const { user } = useMember();
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");
  const v = p.videos[0];
  const href = cubeHref.channel(p.username);
  async function subscribe() {
    if (!user) return router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    setOn(true); setError("");
    try {
      await cubeApi(`/api/cube/channels/${encodeURIComponent(p.username)}/subscribe`, { body: { subscribed: true }, signedIn: true });
      followedFromSuggestions("channels", p.uid);
    } catch (e) { setOn(false); setError((e as Error).message); }
  }
  return (
    <li className="cube-card relative w-[212px] shrink-0 p-3 text-center" data-suggested-row={p.username}>
      <button type="button" onClick={onDismiss} aria-label={`Don't suggest ${p.name}`} className="cube-focus absolute right-1.5 top-1.5 z-10 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white/85 hover:text-white"><CubeIcon name="close" size={16} /></button>
      <Link href={v?.href ?? href} className="cube-focus block rounded-xl" aria-label={v ? `${v.title}, by ${p.name}` : p.name}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {v ? <img src={v.cover} alt="" loading="lazy" className="aspect-video w-full rounded-xl bg-[#1d1d1d] object-cover" /> : <span className="cube-pattern block aspect-video w-full rounded-xl" />}
      </Link>
      <Link href={href} className="cube-focus relative z-[1] mx-auto -mt-7 block w-14 rounded-full" tabIndex={-1} aria-hidden><Avatar src={p.avatar} alt="" size={56} className="!border-[3px] !border-[#121212]" /></Link>
      <p className="mt-1.5 truncate text-[15px] font-semibold text-white"><Link href={href} className="cube-focus rounded hover:text-[#f0d79a]">{p.name}</Link><ChannelTick verified={!!p.badges?.level} size={13} /></p>
      <p className="truncate text-[12.5px] text-[#a3a3a3]">{formatSubscribers(p.subscribers ?? 0)}</p>
      <p className="mt-0.5 truncate text-[12.5px] text-[#e8c77d]">{p.why}</p>
      {on
        ? <p className="mt-3 py-2 text-[14px] font-semibold text-[#d6d6d6]" role="status">Subscribed</p>
        : <button type="button" onClick={() => void subscribe()} aria-label={`Subscribe to ${p.name}`} className="cube-btn cube-btn-white mt-3 w-full">Subscribe</button>}
      {error && <p role="alert" className="mt-2 text-[12px] text-[#e7a3b3]">{error}</p>}
    </li>
  );
}
