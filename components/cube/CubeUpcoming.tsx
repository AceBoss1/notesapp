"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { cubeApi } from "@/lib/cube/client";
import { compactCount, countdown, cubeHref, formatStart, upcomingLabel } from "@/lib/cube/format";
import type { CubeMyState, CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { LiveTag } from "./CubeLive";

// Premieres and scheduled lives on NotesCube (Adams, 19 Dec 2026: "schedule a live with a cover image and link is generated for the live
// so people can start liking commenting sharing and subscribing", and "schedule a video drop date like a premiere"). The server side is
// lib/cube/upcoming-server.ts. Here: the stage that stands in for the player on the watch page (the cover, the countdown, Remind me, and
// for a live Join once it's on, then the replay), and the "Coming up" rows on Home, a channel and Subscriptions.

// Ticks every second while the time is under a day away (every 30 seconds before that), so the countdown moves and the page knows when
// the time has come.
export function useNow(startsAt?: string): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!startsAt) return;
    const far = Date.parse(startsAt) - Date.now() > 86_400_000;
    const t = setInterval(() => setNow(new Date()), far ? 30_000 : 1000);
    return () => clearInterval(t);
  }, [startsAt]);
  return now;
}

// Still waiting for its time: a premiere before startsAt, or a scheduled live that isn't on or over.
export const isWaiting = (v: Pick<CubeVideoView, "kind" | "startsAt" | "liveState">, now = new Date()) =>
  v.kind === "live" ? (v.liveState ?? "upcoming") === "upcoming" : !!v.startsAt && Date.parse(v.startsAt) > now.getTime();

function signInHref() {
  return `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

// The watch page's stage for a premiere waiting or a scheduled live. `onTime`: the countdown reached zero (the page reads the video
// again, so a premiere starts playing and a live shows Join once the host is on).
export function UpcomingStage({ video, me, signedIn, mine, onReminder, onTime }: {
  video: CubeVideoView; me?: CubeMyState; signedIn: boolean; mine: boolean;
  onReminder: (reminded: boolean, reminders: number) => void; onTime: () => void;
}) {
  const now = useNow(video.startsAt);
  const left = video.startsAt ? Date.parse(video.startsAt) - now.getTime() : 0;
  const live = video.kind === "live";
  const state = live ? video.liveState ?? "upcoming" : left > 0 ? "upcoming" : "started";
  const [fired, setFired] = useState(false);
  useEffect(() => {
    if (fired || left > 0 || (live && state !== "upcoming")) return;
    setFired(true);
    onTime();
  }, [fired, live, state, left, onTime]);
  // Past its time and still waiting (the host isn't on yet, or this device's clock is a little ahead of ours): look again every 15 seconds.
  const pastTime = left <= 0 && (live ? state === "upcoming" : true);
  useEffect(() => {
    if (!pastTime) return;
    const t = setInterval(onTime, 15_000);
    return () => clearInterval(t);
  }, [pastTime, onTime]);

  const cd = countdown(left);
  const headline = live
    ? state === "live" ? "Live now" : state === "ended" ? "This live has ended" : state === "missed" ? "This live didn't go ahead" : cd ? `Live in ${cd}` : "Starting soon"
    : cd ? `Premieres in ${cd}` : "Premiering now";
  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black sm:rounded-2xl" data-cube-upcoming={live ? "live" : "premiere"}>
      {video.thumbnail
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={video.thumbnail} alt="" className={`absolute inset-0 h-full w-full object-cover ${state === "upcoming" ? "" : "brightness-50"}`} />
        : <span className="cube-pattern absolute inset-0" />}
      <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-5">
        <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#f0d79a]">
          {live ? (state === "live" ? <LiveTag /> : <span className="rounded bg-[#7A0328] px-1.5 py-px text-[10px] font-extrabold text-white">Live</span>) : <span className="rounded bg-[#d4a64a] px-1.5 py-px text-[10px] font-extrabold text-black">Premiere</span>}
          <span className="text-white/80 normal-case tracking-normal">{formatStart(video.startsAt)}</span>
        </p>
        <p className="mt-1 text-[22px] font-bold leading-tight text-white sm:text-[30px]" role="timer" aria-live="off">{headline}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {live && state === "live" && video.liveRoomId && <Link href={cubeHref.live(video.liveRoomId)} className="cube-btn cube-btn-maroon"><CubeIcon name="live" size={18} /> Join the live</Link>}
          {live && state === "ended" && video.replayId && <Link href={cubeHref.watch(video.replayId)} className="cube-btn cube-btn-white"><CubeIcon name="play" size={18} /> Watch the replay</Link>}
          {state === "upcoming" && !mine && <RemindButton video={video} reminded={!!me?.reminded} signedIn={signedIn} onChange={onReminder} />}
          {state === "upcoming" && mine && live && <Link href={cubeHref.studioVideo(video.id)} className="cube-btn cube-btn-maroon"><CubeIcon name="live" size={18} /> Go live from the studio</Link>}
          {(video.reminders ?? 0) > 0 && state === "upcoming" && <span className="text-[13px] text-white/80">{compactCount(video.reminders ?? 0)} waiting</span>}
        </div>
        {state === "upcoming" && <p className="mt-2 text-[12px] text-white/70">{live ? "Like, comment, share and subscribe now. Tap Remind me and we'll tell you when it starts." : "Like, comment, share and subscribe now. It plays here at its time."}</p>}
      </div>
    </div>
  );
}

export function RemindButton({ video, reminded, signedIn, onChange, small = false }: {
  video: Pick<CubeVideoView, "id" | "reminders">; reminded: boolean; signedIn: boolean; onChange: (reminded: boolean, reminders: number) => void; small?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function toggle() {
    if (!signedIn) { location.href = signInHref(); return; }
    setBusy(true); setErr("");
    try {
      const r = await cubeApi<{ reminded: boolean; reminders: number }>(`/api/cube/videos/${encodeURIComponent(video.id)}/remind`, { body: { on: !reminded }, signedIn: true });
      onChange(r.reminded, r.reminders);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={reminded} className={`cube-btn ${reminded ? "cube-btn-ghost" : "cube-btn-white"} ${small ? "!px-3 !py-1.5 !text-[13px]" : ""}`} data-cube-remind>
        <CubeIcon name={reminded ? "bellOn" : "bell"} size={small ? 16 : 18} className={reminded ? "text-[#d4a64a]" : ""} /> {reminded ? "Reminder set" : "Remind me"}
      </button>
      {err && <span role="alert" className="basis-full text-[12px] text-[#f1b5c3]">{err}</span>}
    </>
  );
}

// "Coming up": premieres and scheduled lives, soonest first. `query`: "" (everyone's, Home), "channel=<username>" or "subs=1". Nothing
// shows when nothing is coming up.
export function ComingUpRow({ query = "", title = "Coming up", signedIn = false }: { query?: string; title?: string; signedIn?: boolean }) {
  const [videos, setVideos] = useState<CubeVideoView[] | null>(null);
  useEffect(() => {
    let on = true;
    cubeApi<{ videos: CubeVideoView[] }>(`/api/cube/upcoming${query ? `?${query}` : ""}`, { signedIn: query.startsWith("subs") })
      .then((d) => on && setVideos(Array.isArray(d.videos) ? d.videos : []))
      .catch(() => on && setVideos([]));
    return () => { on = false; };
  }, [query, signedIn]);
  if (!videos?.length) return null;
  return (
    <section aria-labelledby={`cube-coming-up-${query || "all"}`} className="mb-6" data-cube-coming-up>
      <h2 id={`cube-coming-up-${query || "all"}`} className="mb-3 flex items-center gap-2 text-[18px] font-bold text-white"><CubeIcon name="clock" size={20} className="text-[#d4a64a]" /> {title}</h2>
      <ul className="cube-scroll-x flex gap-4">
        {videos.map((v) => <li key={v.id} className="w-[260px] shrink-0 sm:w-[300px]"><UpcomingCard v={v} /></li>)}
      </ul>
    </section>
  );
}

export function UpcomingCard({ v }: { v: CubeVideoView }) {
  const label = upcomingLabel(v);
  return (
    <Link href={cubeHref.watch(v.id)} className="cube-focus group block rounded-xl" aria-label={`${v.title}, by ${v.channel.name}. ${label}`}>
      <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1a1a1a]">
        {v.thumbnail
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={v.thumbnail} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105 motion-reduce:transition-none" />
          : <span className="cube-pattern absolute inset-0" />}
        <span className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${v.kind === "live" ? "bg-[#7A0328] text-white" : "bg-[#d4a64a] text-black"}`}>{v.kind === "live" ? "Live" : "Premiere"}</span>
        <span className="absolute bottom-2 left-2 right-2 truncate rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-semibold text-white">{formatStart(v.startsAt)}</span>
      </span>
      <span className="mt-2.5 flex gap-2.5">
        <Avatar src={v.channel.avatar} alt="" size={32} className="!border-[#2a2a2a]" />
        <span className="min-w-0">
          <b className="line-clamp-2 text-[14px] font-semibold leading-snug text-white">{v.title}</b>
          <span className="block truncate text-[12.5px] text-[#a3a3a3]">{v.channel.name}{(v.reminders ?? 0) > 0 ? ` · ${compactCount(v.reminders ?? 0)} waiting` : ""}</span>
        </span>
      </span>
    </Link>
  );
}
