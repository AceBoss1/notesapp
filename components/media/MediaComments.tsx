"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import LinkedText from "@/components/LinkedText";
import OwnLinkCard from "@/components/OwnLinkCard";
import { auth } from "@/lib/firebase";
import { mediaApi } from "@/lib/media-client";
import { likeComment } from "@/lib/clockit-client";
import { compact } from "@/lib/media-rules";
import { MEDIA_COMMENT_MAX, threadOrder, type MediaComment, type MediaCommentThread } from "@/lib/media-comments";

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
};

// The comments sheet for one Media post (a 👌 ClockIt-Na video, Adams, 11 Dec 2026): newest first, replies one level deep under the
// comment they answer, Reply and Remove, and a box to add one. It looks and works like the profile-picture comments sheet, so the two
// can become one later. The server decides who may comment (lib/media-comments.ts mediaCommentRefusal); `onCount` keeps the
// count on the button that opened it right.
export default function MediaComments({ postId, title, onClose, onCount }: { postId: string; title: string; onClose: () => void; onCount?: (n: number) => void }) {
  const [t, setT] = useState<MediaCommentThread | null>(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<MediaComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const path = `/api/media/posts/${encodeURIComponent(postId)}/comments`;

  useEffect(() => {
    let live = true;
    setT(null); setNote(""); setReplyTo(null);
    mediaApi<{ thread: MediaCommentThread }>(path).then((r) => { if (live) { setT(r.thread); onCount?.(r.thread.commentsCount); } })
      .catch((e) => { if (live) setNote(e instanceof Error ? e.message : "Couldn't load the comments."); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const send = async () => {
    if (!t || !text.trim()) return;
    setBusy(true); setNote("");
    try {
      const r = await mediaApi<{ comment: MediaComment; commentsCount: number }>(path, { body: { action: "comment", text, parentId: replyTo?.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: [r.comment, ...x.comments], commentsCount: r.commentsCount } : x));
      onCount?.(r.commentsCount);
      setText(""); setReplyTo(null);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't post your comment."); }
    finally { setBusy(false); }
  };
  const remove = async (c: MediaComment) => {
    if (!confirm("Remove this comment?")) return;
    try {
      const r = await mediaApi<{ commentsCount: number }>(path, { body: { action: "remove", commentId: c.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: x.comments.filter((y) => y.id !== c.id), commentsCount: r.commentsCount } : x));
      onCount?.(r.commentsCount);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't remove it."); }
  };
  // Like a comment, or take it back: shown at once, put right if the server says no.
  const like = async (c: MediaComment) => {
    const on = !c.liked;
    const put = (v: Partial<MediaComment>) => setT((x) => (x ? { ...x, comments: x.comments.map((y) => (y.id === c.id ? { ...y, ...v } : y)) } : x));
    put({ liked: on, likes: Math.max(0, (c.likes ?? 0) + (on ? 1 : -1)) }); setNote("");
    try { const r = await likeComment(postId, c.id, on); put({ liked: r.liked, likes: r.likes }); }
    catch (e) { put({ liked: c.liked, likes: c.likes }); setNote(e instanceof Error ? e.message : "Couldn't like it just now."); }
  };
  const more = async () => {
    if (!t?.next) return;
    try { const r = await mediaApi<{ thread: MediaCommentThread }>(`${path}?cursor=${encodeURIComponent(t.next)}`); setT((x) => (x ? { ...x, comments: [...x.comments, ...r.thread.comments], next: r.thread.next } : x)); }
    catch { /* the button stays; try again */ }
  };

  const me = auth.currentUser?.uid;
  const row = (c: MediaComment, reply = false) => (
    <li key={c.id} className={`flex gap-2.5 ${reply ? "ml-10 mt-2" : "mt-3"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.avatar ? <img src={c.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <span className="h-8 w-8 shrink-0 rounded-full bg-rule" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-slate"><Link href={`/u/${c.username}`} className="font-ui font-bold text-ink">{c.name}</Link>{c.byOwner && <span className="ml-1 rounded bg-crimson/10 px-1 font-ui text-[10px] font-bold text-crimson">Creator</span>} · {ago(c.createdAt)}</p>
        <p className="whitespace-pre-line break-words text-sm text-ink"><LinkedText text={c.text} linkClass="font-semibold text-crimson" /></p>
        <OwnLinkCard text={c.text} />
        <p className="mt-0.5 flex gap-3 font-ui text-xs font-semibold text-slate">
          {t && !t.refusal && <button type="button" onClick={() => { setReplyTo(c); setText(c.username ? `@${c.username} ` : ""); }} className="hover:text-ink">Reply</button>}
          {(t?.mine || c.uid === me) && <button type="button" onClick={() => void remove(c)} className="hover:text-crimson">Remove</button>}
        </p>
      </div>
      {((t && !t.refusal) || !!c.likes) && (
        <button type="button" onClick={() => void like(c)} disabled={!t || (!!t.refusal && !c.liked)} aria-pressed={!!c.liked} aria-label={`${c.liked ? "Take back your like of" : "Like"} ${c.name}'s comment${c.likes ? `, ${c.likes} like${c.likes === 1 ? "" : "s"}` : ""}`}
          className={`flex min-w-[32px] shrink-0 flex-col items-center self-start pt-1 font-ui text-[11px] font-semibold ${c.liked ? "text-crimson" : "text-slate hover:text-ink"}`}>
          <span aria-hidden className="text-base leading-none">{c.liked ? "♥" : "♡"}</span>{c.likes ? compact(c.likes) : ""}
        </button>
      )}
    </li>
  );
  const groups = t ? threadOrder(t.comments) : [];
  const next = typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Comments on ${title}`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[78vh] w-full max-w-[520px] flex-col rounded-t-3xl bg-white text-ink shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-rule px-5 py-3">
          <p className="font-ui text-sm font-bold">{t?.commentsCount ? `${compact(t.commentsCount)} comment${t.commentsCount === 1 ? "" : "s"}` : "Comments"}</p>
          <button type="button" onClick={onClose} aria-label="Close comments" className="h-8 w-8 rounded-full text-xl leading-none hover:bg-paper">×</button>
        </div>
        <ul className="min-h-[120px] flex-1 overflow-y-auto px-5 pb-3">
          {!t && !note && <li className="mt-6 text-center text-sm text-slate">Loading comments…</li>}
          {t && groups.length === 0 && <li className="mt-6 text-center text-sm text-slate">No comments yet.{t.refusal ? "" : " Be the first."}</li>}
          {groups.map((g) => <li key={g.top.id} className="list-none"><ul>{row(g.top)}{g.replies.map((r) => row(r, true))}</ul></li>)}
          {t?.next && <li className="mt-3 text-center"><button type="button" onClick={() => void more()} className="font-ui text-sm font-semibold text-crimson">Older comments</button></li>}
        </ul>
        <div className="border-t border-rule px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          {note && <p role="status" className="mb-2 text-xs text-crimson">{note}</p>}
          {t && (t.refusal ? (
            <p className="text-center text-sm text-slate">{t.refusal === "Sign in to comment." ? <><Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-crimson">Sign in</Link> to comment.</> : t.refusal}</p>
          ) : (
            <>
              {replyTo && <p className="mb-1.5 flex items-center justify-between text-xs text-slate">Replying to {replyTo.name}<button type="button" onClick={() => { setReplyTo(null); setText(""); }} className="font-semibold">Cancel</button></p>}
              <div className="flex items-end gap-2">
                <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, MEDIA_COMMENT_MAX))} rows={1} placeholder="Add a comment…" aria-label="Your comment"
                  className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-rule px-3 py-2 text-sm focus:border-crimson focus:outline-none" />
                <button type="button" disabled={busy || !text.trim()} onClick={() => void send()} className="rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white disabled:opacity-40">{busy ? "…" : "Post"}</button>
              </div>
            </>
          ))}
        </div>
      </div>
    </div>
  );
}
