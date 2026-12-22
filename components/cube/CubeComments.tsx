"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { cubeApi } from "@/lib/cube/client";
import { compactCount, timeAgo } from "@/lib/cube/format";
import { CUBE_COMMENT_MAX, type CubeComment, type CubeVideoView } from "@/lib/cube/types";
import { FanChips, useFanBadges, type FanBadge } from "@/components/fans/FanBadges";
import { giftsLabel, mayGiftComment } from "@/lib/cube/gifts";
import { CubeIcon } from "./icons";
import { CubeGiftButton } from "./CubeGift";
import OwnLinkCard from "@/components/OwnLinkCard";

// Comments under a NotesCube video (owner, 2 Dec 2026). Newest first (or Top, by likes, among those loaded); the creator's own comments
// carry a "Creator" mark; replies go one level deep, oldest first under the comment they answer, like YouTube. Signed-in members can add
// a comment or a reply; guests get a sign-in link. Off when the creator turned comments off or the video is made for kids (no comments
// on kids' videos). The API sends top-level comments and replies in one list; parentId tells them apart.
// Gifts and fans (owner, 2 Dec 2026): each comment but your own has a Gift action (the site's gift sheet, to the comment's author, with
// the comment as context; giftGate decides as everywhere) and shows how many gifts it has had; the creator's Top fans and subscribers
// carry their badges next to their names (lib/fans-server.ts fanBadges through /api/fans/badges, as on journals and in lives).
type Page = { comments: CubeComment[]; next?: string };

export default function CubeComments({ video, signedIn, myUid, myName, myAvatar }: { video: CubeVideoView; signedIn: boolean; myUid?: string; myName?: string; myAvatar?: string }) {
  const off = !!video.commentsOff || !!video.madeForKids;
  const [items, setItems] = useState<CubeComment[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [sort, setSort] = useState<"newest" | "top">("newest");
  const [replyTo, setReplyTo] = useState<string | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (cursor) setMore(true); else { setItems(null); setError(""); }
    try {
      const d = await cubeApi<Page>(`/api/cube/videos/${encodeURIComponent(video.id)}/comments${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      const got = Array.isArray(d.comments) ? d.comments : [];
      setItems((prev) => {
        if (!cursor) return got;
        const seen = new Set((prev ?? []).map((c) => c.id));
        return [...(prev ?? []), ...got.filter((c) => !seen.has(c.id))];
      });
      setNext(d.next);
    } catch (e) {
      if (cursor) setError((e as Error).message); else { setItems([]); setError((e as Error).message); }
    } finally {
      setMore(false);
    }
  }, [video.id]);
  useEffect(() => { if (!off) load(); }, [off, load]);

  const { top, replies } = useMemo(() => {
    const all = items ?? [];
    const replies = new Map<string, CubeComment[]>();
    for (const c of all) if (c.parentId) replies.set(c.parentId, [...(replies.get(c.parentId) ?? []), c]);
    replies.forEach((list) => list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    const top = all.filter((c) => !c.parentId).sort((a, b) =>
      Number(!!b.pinned) - Number(!!a.pinned) || (sort === "top" ? b.likes - a.likes : 0) || b.createdAt.localeCompare(a.createdAt));
    return { top, replies };
  }, [items, sort]);

  const added = (c: CubeComment) => { setItems((prev) => [c, ...(prev ?? [])]); setReplyTo(null); };
  // Fan badges for everyone in the thread, in the creator's space (one request per set of names, cached a minute).
  const badges = useFanBadges(video.channel.username, (items ?? []).map((c) => c.uid));
  const gifted = (id: string, q: number) => setItems((prev) => prev && prev.map((c) => (c.id === id ? { ...c, gifts: (c.gifts ?? 0) + q } : c)));
  const liked = (id: string, r: { likes: number; liked: boolean }) => setItems((prev) => prev && prev.map((c) => (c.id === id ? { ...c, likes: r.likes, liked: r.liked } : c)));
  const ctx: ItemCtx = { creatorUid: video.channelUid, videoId: video.id, myUid, signedIn, badges, gifted, liked };

  return (
    <section className="mt-6" aria-labelledby="cube-comments">
      <div className="flex items-center gap-6">
        <h2 id="cube-comments" className="text-[18px] font-bold text-white">{off ? "Comments" : `${video.comments.toLocaleString("en-NG")} ${video.comments === 1 ? "Comment" : "Comments"}`}</h2>
        {!off && (
          <label className="flex items-center gap-2 text-[13px] text-[#d6d6d6]">
            <CubeIcon name="sort" size={18} /><span className="sr-only">Sort comments</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as "newest" | "top")} className="cube-focus rounded-md bg-transparent py-1 pr-1 font-semibold text-white">
              <option value="newest" className="bg-[#181818]">Newest first</option>
              <option value="top" className="bg-[#181818]">Top comments</option>
            </select>
          </label>
        )}
      </div>

      {off ? (
        <p className="mt-4 rounded-xl bg-[#151515] px-4 py-3 text-[14px] text-[#a3a3a3]">{video.madeForKids ? "Comments are off on videos made for kids." : "Comments are turned off for this video."}</p>
      ) : (
        <>
          <div className="mt-4">
            {signedIn ? (
              <Composer videoId={video.id} avatar={myAvatar} name={myName} onDone={added} />
            ) : (
              <p className="text-[14px] text-[#a3a3a3]"><SignInLink /> to add a comment.</p>
            )}
          </div>
          {error && <p role="alert" className="mt-4 text-[13px] text-[#e7a3b3]">{error} <button type="button" className="cube-focus rounded font-semibold text-white underline" onClick={() => load()}>Try again</button></p>}
          {items === null ? (
            <div className="mt-6 space-y-5" aria-busy="true" aria-label="Loading comments">
              {[0, 1, 2].map((i) => <div key={i} className="flex gap-3"><div className="cube-shimmer h-10 w-10 rounded-full" /><div className="flex-1 space-y-2"><div className="cube-shimmer h-3 w-40 rounded" /><div className="cube-shimmer h-3 w-3/4 rounded" /></div></div>)}
            </div>
          ) : top.length === 0 && !error ? (
            <p className="mt-6 text-[14px] text-[#8f8f8f]">No comments yet. {signedIn ? "Be the first to say something." : ""}</p>
          ) : (
            <ul className="mt-6 space-y-6">
              {top.map((c) => (
                <li key={c.id}>
                  <CommentItem c={c} ctx={ctx} onReply={signedIn ? () => setReplyTo(replyTo === c.id ? null : c.id) : undefined} />
                  <div className="ml-[52px]">
                    {replyTo === c.id && <div className="mt-3"><Composer videoId={video.id} parentId={c.id} avatar={myAvatar} name={myName} onDone={added} onCancel={() => setReplyTo(null)} small /></div>}
                    {(replies.get(c.id)?.length ?? 0) > 0 && <Replies list={replies.get(c.id)!} ctx={ctx} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {next && items && (
            <div className="mt-6 text-center">
              <button type="button" onClick={() => load(next)} disabled={more} className="cube-btn cube-btn-ghost">{more ? "Loading…" : "More comments"}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function SignInLink() {
  const [href, setHref] = useState("/login");
  useEffect(() => setHref(`/login?next=${encodeURIComponent(location.pathname)}`), []);
  return <Link href={href} className="cube-focus rounded font-semibold text-[#e8c77d] hover:underline">Sign in</Link>;
}

type ItemCtx = {
  creatorUid: string; videoId: string; myUid?: string; signedIn: boolean; badges: Record<string, FanBadge>; gifted: (id: string, quantity: number) => void;
  liked: (id: string, r: { likes: number; liked: boolean }) => void;
};

// The thumb under a comment (Adams, 17 Dec 2026: "Comments cant be liked"): tap to like, tap again to take it back. It moves at once and
// goes back if the server says no; signed out, it opens sign-in.
function CommentLike({ c, ctx }: { c: CubeComment; ctx: ItemCtx }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const on = !!c.liked;
  async function toggle() {
    if (!ctx.signedIn) { location.href = `/login?next=${encodeURIComponent(location.pathname)}`; return; }
    if (busy) return;
    const before = { likes: c.likes, liked: on };
    setBusy(true); setErr("");
    ctx.liked(c.id, { likes: Math.max(0, c.likes + (on ? -1 : 1)), liked: !on });
    try {
      const r = await cubeApi<{ likes: number; liked: boolean }>(`/api/cube/videos/${encodeURIComponent(ctx.videoId)}/comments/${encodeURIComponent(c.id)}/like`, { body: { liked: !on }, signedIn: true });
      ctx.liked(c.id, { likes: Number(r?.likes ?? 0), liked: !!r?.liked });
    } catch (e) {
      ctx.liked(c.id, before);
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} aria-label={on ? `Unlike (${c.likes} ${c.likes === 1 ? "like" : "likes"})` : `Like this comment (${c.likes} ${c.likes === 1 ? "like" : "likes"})`}
        className={`cube-focus inline-flex items-center gap-1 rounded-full px-2 py-1 hover:bg-white/10 ${on ? "text-[#d4a64a]" : ""}`} data-comment-like>
        <CubeIcon name="like" size={16} filled={on} />{c.likes > 0 ? compactCount(c.likes) : ""}
      </button>
      {err && <span role="alert" className="text-[#e7a3b3]">{err}</span>}
    </>
  );
}

function Replies({ list, ctx }: { list: CubeComment[]; ctx: ItemCtx }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="cube-focus flex items-center gap-2 rounded-full px-3 py-1.5 text-[14px] font-semibold text-[#e8c77d] hover:bg-[#d4a64a]/10">
        <span aria-hidden="true">{open ? "▴" : "▾"}</span> {list.length} {list.length === 1 ? "reply" : "replies"}
      </button>
      {open && <ul className="mt-3 space-y-4">{list.map((r) => <li key={r.id}><CommentItem c={r} ctx={ctx} small /></li>)}</ul>}
    </div>
  );
}

function CommentItem({ c, ctx, onReply, small = false }: { c: CubeComment; ctx: ItemCtx; onReply?: () => void; small?: boolean }) {
  const byCreator = c.byCreator || c.uid === ctx.creatorUid;
  if (c.removed) return <p className="text-[13px] italic text-[#6f6f6f]">This comment was removed.</p>;
  return (
    <article className="flex gap-3">
      <Avatar src={c.avatar} alt="" size={small ? 26 : 40} className="!border-[#2a2a2a]" />
      <div className="min-w-0 flex-1">
        {c.pinned && <p className="mb-0.5 text-[12px] text-[#a3a3a3]">Pinned by the creator</p>}
        <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <span className={byCreator ? "rounded-full bg-[#7A0328] px-2 py-0.5 font-semibold text-white" : "font-semibold text-white"}>
            @{c.username}
          </span>
          <NameBadgeIcons username={c.username} size={13} onDark />
          {byCreator && <span className="rounded bg-[#d4a64a]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#e8c77d]">Creator</span>}
          {!byCreator && <FanChips badge={ctx.badges[c.uid]} />}
          <span className="text-[#8f8f8f]">{timeAgo(c.createdAt)}</span>
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[#e5e5e5]">{c.text}</p>
        <OwnLinkCard text={c.text} />
        <div className="mt-1 flex items-center gap-3 text-[12px] text-[#a3a3a3]">
          <CommentLike c={c} ctx={ctx} />
          {onReply && <button type="button" onClick={onReply} className="cube-focus rounded-full px-2 py-1 font-semibold text-white hover:bg-white/10">Reply</button>}
          {(c.gifts ?? 0) > 0 && <span className="inline-flex items-center gap-1 text-[#e8c77d]" data-comment-gifts={c.gifts}><span aria-hidden="true">🎁</span>{giftsLabel(c.gifts, compactCount)}</span>}
          {mayGiftComment(c, ctx.myUid) && (
            <CubeGiftButton to={{ uid: c.uid, username: c.username, name: c.name }} context="comment" toKind="commenter" cubeVideoId={ctx.videoId} cubeCommentId={c.id}
              variant="small" check={false} onSent={(g) => ctx.gifted(c.id, g.quantity)} />
          )}
        </div>
      </div>
    </article>
  );
}

function Composer({ videoId, parentId, avatar, name, onDone, onCancel, small = false }: {
  videoId: string; parentId?: string; avatar?: string; name?: string; onDone: (c: CubeComment) => void; onCancel?: () => void; small?: boolean;
}) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(!!parentId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const id = `cube-c-${parentId || "top"}`;
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true); setErr("");
    try {
      const r = await cubeApi<{ comment: CubeComment }>(`/api/cube/videos/${encodeURIComponent(videoId)}/comments`, { body: { text: t, ...(parentId ? { parentId } : {}) }, signedIn: true });
      setText(""); setFocused(!!parentId);
      if (r?.comment) onDone(r.comment);
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send} className="flex gap-3">
      <Avatar src={avatar || ""} alt="" size={small ? 26 : 40} className="!border-[#2a2a2a]" />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">{parentId ? "Your reply" : `Add a comment${name ? ` as ${name}` : ""}`}</label>
        <textarea id={id} value={text} onChange={(e) => setText(e.target.value.slice(0, CUBE_COMMENT_MAX))} onFocus={() => setFocused(true)} rows={focused ? 2 : 1} autoFocus={!!parentId}
          placeholder={parentId ? "Add a reply…" : "Add a comment…"} className="w-full resize-y border-b border-[#3a3a3a] bg-transparent pb-1 text-[14px] text-white placeholder:text-[#7d7d7d] focus:border-[#d4a64a] focus:outline-none" />
        {err && <p role="alert" className="mt-1 text-[12px] text-[#e7a3b3]">{err}</p>}
        {focused && (
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-[#6f6f6f]">{text.length}/{CUBE_COMMENT_MAX}</span>
            <button type="button" className="cube-btn !px-3 text-[#d6d6d6] hover:bg-white/10" onClick={() => { setText(""); setFocused(false); setErr(""); onCancel?.(); }}>Cancel</button>
            <button type="submit" disabled={!text.trim() || busy} className="cube-btn cube-btn-maroon !px-4">{busy ? "Posting…" : parentId ? "Reply" : "Comment"}</button>
          </div>
        )}
      </div>
    </form>
  );
}
