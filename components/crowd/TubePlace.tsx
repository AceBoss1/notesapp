"use client";

import { useEffect, useState, type ReactNode } from "react";
import { capi } from "@/components/community/api";
import type { CrowdPlace } from "@/lib/crowd-tube";
import { electionHref, livesNow, type ElectionPageInfo, type OnNow } from "@/lib/election-page";
import CrowdPage, { isMember } from "./CrowdPage";

// An election live opened on NotesCube or ClockIt-Na while the crowd watches YouTube's player (lib/crowd-tube.ts; the samples were approved
// by the owner on 30 Dec 2026): the same player, both counts and the comments, in that app's own frame. Its host and team, and anyone with
// a place in the live, still get the live itself, and so does everyone when the crowd isn't on YouTube (children).
type Info = Pick<ElectionPageInfo, "links" | "promos" | "invite">;
export default function TubePlace({ id, place, media, info, below, children }: { below?: ReactNode; id: string; place: CrowdPlace; media: string; info: Info; children: ReactNode }) {
  const [on, setOn] = useState<OnNow | null | undefined>(undefined); // null: couldn't be read
  const [page, setPage] = useState<boolean | null>(null);
  const yt = on?.yt, live = livesNow(on).find((l) => l.id === id);
  const big = !!yt && yt.s > 100;
  useEffect(() => {
    let dead = false, t = 0;
    const look = async () => {
      let next: OnNow | null = null;
      try { const r = await fetch(media ? `${media}/live/on.json` : "/api/lives/crowd?on=1"); if (r.ok) next = (await r.json()) as OnNow; } catch { /* asked again below */ }
      if (!next && media) try { const r = await fetch("/api/lives/crowd?on=1"); if (r.ok) next = (await r.json()) as OnNow; } catch { /* keep what's on screen */ }
      if (!dead) setOn((cur) => next ?? cur ?? null);
    };
    const loop = async () => { if (document.visibilityState === "visible") await look(); if (!dead) t = window.setTimeout(loop, (big ? 30_000 : 10_000) + Math.random() * 4_000); };
    void loop();
    return () => { dead = true; window.clearTimeout(t); };
  }, [media, big]);
  // Whether they belong in the live itself; asked once, and never kept waiting for it.
  const crowd = !!yt && !!live;
  useEffect(() => {
    if (!crowd || page !== null) return;
    let dead = false;
    const t = window.setTimeout(() => { if (!dead) setPage(true); }, 4_000);
    void isMember().then((m) => (m ? capi<{ page: boolean }>("/api/lives/crowd", { action: "door", id }) : { page: true })).catch(() => ({ page: true })).then((r) => { if (!dead) setPage(r.page); });
    return () => { dead = true; window.clearTimeout(t); };
  }, [crowd, page, id]);

  if (on === undefined || (crowd && page === null)) return <p className="py-24 text-center text-sm text-white/70">Loading…</p>;
  if (!yt || !live || !page) return <>{children}</>;
  return <><CrowdPage key="tube" id={id} media={media} title={live.title} poster="" page place={place} tube={yt} rest={info} />{below}</>;
}

// ClockIt-Na has no other page for a live, so one that isn't on YouTube's player opens on the election's page.
export function ToElectionPage({ id }: { id: string }) {
  useEffect(() => { window.location.replace(electionHref(id)); }, [id]);
  return <p className="py-24 text-center text-sm text-white/70">Opening the live…</p>;
}
