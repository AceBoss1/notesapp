"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { RankChip, TierChip } from "@/components/fans/FanBadges";
import { useMember } from "@/lib/member-client";
import { useMainSiteUrl } from "@/lib/use-family-url";
import { FAN_ACTIONS, KOBO_PER_POINT, firstName, rankBadge } from "@/lib/fans";
import { giftNaira } from "@/lib/gift-catalogue";
import type { FanBoard } from "@/lib/fans-server";
import type { BoardRow } from "@/lib/gifts-server";
import { cubeHref } from "@/lib/cube/format";
import { channelTabHref } from "@/lib/cube/gifts";

// A channel's Fans tab (owner, 2 Dec 2026: "borrow fan and fan leaderboard from notes live"): the creator's Top fans, the same board as
// their #NotesApp page and their lives (GET /api/fans/board, lib/fans-server.ts fanBoard: the podium, places 4–99 with the rank and tier
// badges, and the viewer's own fan level), and their weekly Top gifters (GET /api/gifts/boards, lib/gifts-server.ts weeklyBoards).
// Comments, likes, shares and gifts on their NotesCube videos count towards the same fan points as everywhere else.
type Gifters = { week: string; gifters: BoardRow[] | null; creator: { displayName: string } | null };

const PODIUM: Record<number, string> = { 1: "bg-[#3a2c0b] ring-[#d4a64a]/60", 2: "bg-[#2a2c31] ring-[#9aa1ad]/50", 3: "bg-[#33231a] ring-[#c9875a]/50" };

export default function CubeFans({ username, name }: { username: string; name: string }) {
  const { user } = useMember();
  const [board, setBoard] = useState<FanBoard | null>(null);
  const [err, setErr] = useState("");
  const [which, setWhich] = useState<"this" | "last">("this");
  const [gifters, setGifters] = useState<Gifters | null>(null);
  const allFans = useMainSiteUrl(`/u/${encodeURIComponent(username)}/fans`);

  useEffect(() => {
    if (user === undefined) return;
    let gone = false;
    (async () => {
      const headers: Record<string, string> = user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {};
      const r = await fetch(`/api/fans/board?username=${encodeURIComponent(username)}`, { headers });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load the fans.");
      if (!gone) setBoard(j);
    })().catch((e) => { if (!gone) setErr((e as Error).message); });
    return () => { gone = true; };
  }, [user, username]);

  useEffect(() => {
    if (user === undefined) return;
    let gone = false;
    (async () => {
      const headers: Record<string, string> = user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {};
      const r = await fetch(`/api/gifts/boards?week=${which}&creator=${encodeURIComponent(username)}`, { headers }).catch(() => null);
      const j = r?.ok ? await r.json() : null;
      if (!gone) setGifters(j);
    })();
    return () => { gone = true; };
  }, [user, username, which]);

  const fn = firstName(board?.creator.displayName || name);
  const rows = board?.rows ?? [];
  const pod = [rows.find((r) => r.place === 2), rows.find((r) => r.place === 1), rows.find((r) => r.place === 3)];
  const rest = rows.filter((r) => r.place > 3);
  const giftRows = gifters?.gifters ?? [];

  return (
    <section className="grid gap-6 py-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" aria-label="Fans">
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[18px] font-semibold text-white">Top fans</h2>
          <a href={allFans} className="cube-focus rounded text-[13px] font-semibold text-[#e8c77d] hover:underline">On #NotesApp</a>
        </div>
        <div className="mt-3 overflow-hidden rounded-2xl border border-[#272727] bg-[#141414]" data-cube-fans>
          {err ? <p role="alert" className="p-5 text-[14px] text-[#e7a3b3]">{err}</p>
            : !board ? <div className="space-y-3 p-5" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="cube-shimmer h-10 rounded-lg" />)}</div>
            : board.hidden ? <p className="p-5 text-[14px] text-[#a3a3a3]">{fn} keeps their Top fans list private. Fan badges still show next to names on {fn}&apos;s videos.</p>
            : rows.length === 0 ? <p className="p-5 text-[14px] text-[#a3a3a3]">No fans on the list yet. Comments, likes, shares and gifts on {fn}&apos;s videos all count, and so does subscribing on #NotesApp.</p>
            : (
              <>
                <div className="grid grid-cols-3 items-end gap-2 p-3 sm:gap-3 sm:p-4">
                  {pod.map((r, i) => r ? (
                    <Link key={r.uid} href={cubeHref.channel(r.username)} className={`cube-focus min-w-0 rounded-2xl px-1.5 py-3 text-center ring-1 ${PODIUM[r.place]} ${i === 1 ? "pt-5" : ""}`}>
                      <span className="mx-auto block w-fit"><Avatar src={r.avatar} alt={r.displayName} size={i === 1 ? 56 : 42} className="!border-[#2a2a2a]" /></span>
                      <b className="mt-1 block truncate text-[14px] text-white">{r.displayName}</b>
                      <span className="mt-1 block text-[12px] font-semibold text-[#e8c77d]">{r.points.toLocaleString("en-NG")} pts</span>
                      <span className="mt-1 flex flex-col items-center gap-1 [&>span]:whitespace-normal [&>span]:text-center"><RankChip rank={r.badge} />{r.tier && <TierChip tier={r.tier} />}</span>
                    </Link>
                  ) : <span key={i} />)}
                </div>
                {rest.map((r) => (
                  <Link key={r.uid} href={cubeHref.channel(r.username)} className="cube-focus flex items-center gap-3 border-t border-[#272727] px-4 py-2.5 hover:bg-[#1c1c1c]">
                    <span className="w-7 text-center font-extrabold text-[#8f8f8f]">{r.place}</span>
                    <Avatar src={r.avatar} alt={r.displayName} size={36} className="!border-[#2a2a2a]" />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[14px] text-white">{r.displayName}</b><span className="flex flex-wrap gap-1"><RankChip rank={r.badge} />{r.tier && <TierChip tier={r.tier} />}</span></span>
                    <span className="font-extrabold text-[#e8c77d]">{r.points.toLocaleString("en-NG")}</span>
                  </Link>
                ))}
              </>
            )}
        </div>
      </div>

      <div className="min-w-0 space-y-4">
        {board?.me && (
          <div className="rounded-2xl border border-[#272727] bg-[#141414] p-4" data-cube-my-fan-level>
            <b className="text-[15px] text-white">Your fan level with {fn}</b>
            <p className="mt-1 text-[13px] text-[#a3a3a3]">{board.me.place ? `#${board.me.place} of ${board.me.fans.toLocaleString("en-NG")} fans` : "Not on the list yet"} · {board.me.points.toLocaleString("en-NG")} points</p>
            {board.me.place && rankBadge(board.me.place, fn) && <div className="mt-2"><RankChip rank={rankBadge(board.me.place, fn)!} /></div>}
            {board.me.next && <p className="mt-2 text-[12px] text-[#a3a3a3]">{board.me.next.needed.toLocaleString("en-NG")} more point{board.me.next.needed === 1 ? "" : "s"} to reach {board.me.next.place === 1 ? "#1" : `the top ${board.me.next.place}`}.</p>}
          </div>
        )}
        {user === null && <p className="rounded-2xl border border-[#272727] bg-[#141414] p-4 text-[13px] text-[#a3a3a3]"><Link href={`/login?next=${encodeURIComponent(channelTabHref(username, "fans"))}`} className="font-semibold text-[#e8c77d]">Sign in</Link> to see your fan level with {fn}.</p>}

        <div className="rounded-2xl border border-[#272727] bg-[#141414] p-4" data-cube-gifters>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-[15px] text-white">🏆 Top gifters for {fn}</b>
            <span className="flex gap-1" role="group" aria-label="Which week">
              {(["this", "last"] as const).map((w) => (
                <button key={w} type="button" onClick={() => setWhich(w)} aria-pressed={which === w} className="cube-chip !px-3 !py-1 text-[12px]">{w === "this" ? "This week" : "Last week"}</button>
              ))}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-[#8f8f8f]">{which === "this" ? "Resets at midnight going into Monday (Lagos time)." : "Last week, as it finished."} Anonymous gifts aren&apos;t listed.</p>
          {gifters && giftRows.length === 0 && <p className="mt-3 text-[13px] text-[#a3a3a3]">No gifts {which === "this" ? "yet this week" : "last week"}.</p>}
          <ol className="mt-3 space-y-2">
            {giftRows.map((r) => (
              <li key={r.uid} className="flex items-center gap-3">
                <span className="w-5 text-right font-mono text-[12px] text-[#8f8f8f]">{r.place}</span>
                <Avatar src={r.avatar} alt="" size={28} className="!border-[#2a2a2a]" />
                <Link href={cubeHref.channel(r.username)} className="cube-focus min-w-0 flex-1 truncate rounded text-[14px] text-white hover:underline">{r.displayName}</Link>
                <span className="font-mono text-[12px] text-[#e8c77d]">{giftNaira(r.kobo)}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="rounded-2xl border border-[#272727] bg-[#141414] p-4 text-[12px] text-[#bdbdbd]">
          <b className="text-[14px] text-white">How fan points are earned</b>
          <table className="mt-2 w-full">
            <tbody>
              <tr><td className="py-1">Gifts (on videos, comments or the channel)</td><td className="text-right font-bold text-white">1 point per ₦{(KOBO_PER_POINT / 100).toLocaleString("en-NG")}</td></tr>
              <tr><td className="py-1">Comment on a video</td><td className="text-right"><b className="text-white">{FAN_ACTIONS.comment.points}</b> ({FAN_ACTIONS.comment.perDay} a day)</td></tr>
              <tr><td className="py-1">Like a video</td><td className="text-right"><b className="text-white">{FAN_ACTIONS.reaction.points}</b> ({FAN_ACTIONS.reaction.perDay} a day)</td></tr>
              <tr><td className="py-1">Share a video</td><td className="text-right"><b className="text-white">{FAN_ACTIONS.share.points}</b> ({FAN_ACTIONS.share.perDay} a day)</td></tr>
              <tr><td className="py-1">Subscribe on #NotesApp (Premium, VIP or VVIP)</td><td className="text-right font-bold text-white">1 point per ₦{(KOBO_PER_POINT / 100).toLocaleString("en-NG")}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-[#8f8f8f]">🥇 #1 · 🥈 #2 · 🥉 #3 · 🏅 #4–10 · 🎖 #11–99 show next to your name on {fn}&apos;s videos and across #NotesApp.</p>
        </div>
      </div>
    </section>
  );
}
