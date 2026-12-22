"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import LinkedText from "@/components/LinkedText";
import { auth } from "@/lib/firebase";
import { mediaApi } from "@/lib/media-client";
import { compact } from "@/lib/media-rules";
import { PICTURE_COMMENT_MAX, type PictureComment, type PictureThread } from "@/lib/picture-reactions";
import OwnLinkCard from "@/components/OwnLinkCard";

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
};

// Like and comment on one profile picture (owner, 11 Dec 2026), on the dark picture viewer (components/PictureViewer.tsx): a heart with
// the count and a speech bubble that opens the comments over the picture, newest first, with replies one level deep. `pictureRef` is the
// picture's id, or "u:<uid>" for a member's picture now. The server decides who may react (lib/picture-reactions.ts pictureRefusal).
export default function PictureReactions({ pictureRef, ownerName, openComments = false }: { pictureRef: string; ownerName: string; openComments?: boolean }) {
  const [t, setT] = useState<PictureThread | null>(null);
  const [sheet, setSheet] = useState(openComments);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<PictureComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const path = `/api/media/pictures/${encodeURIComponent(pictureRef)}`;

  useEffect(() => {
    let live = true;
    setT(null); setNote(""); setReplyTo(null);
    mediaApi<{ thread: PictureThread }>(path).then((r) => { if (live) setT(r.thread); }).catch((e) => { if (live) setNote(e instanceof Error ? e.message : ""); });
    return () => { live = false; };
  }, [path]);

  const like = async () => {
    if (!t) return;
    setNote("");
    const before = t;
    setT({ ...t, liked: !t.liked, likes: Math.max(0, t.likes + (t.liked ? -1 : 1)) }); // shown at once; put back if the server says no
    try { const r = await mediaApi<{ liked: boolean; likes: number }>(path, { body: { action: "like" }, signedIn: true }); setT((x) => (x ? { ...x, liked: r.liked, likes: r.likes } : x)); }
    catch (e) { setT(before); setNote(e instanceof Error ? e.message : "Couldn't like it."); }
  };
  const send = async () => {
    if (!t || !text.trim()) return;
    setBusy(true); setNote("");
    try {
      const r = await mediaApi<{ comment: PictureComment; commentsCount: number }>(path, { body: { action: "comment", text, parentId: replyTo?.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: [r.comment, ...x.comments], commentsCount: r.commentsCount } : x));
      setText(""); setReplyTo(null);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't post your comment."); }
    finally { setBusy(false); }
  };
  const remove = async (c: PictureComment) => {
    if (!confirm("Remove this comment?")) return;
    try {
      const r = await mediaApi<{ commentsCount: number }>(path, { body: { action: "remove", commentId: c.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: x.comments.filter((y) => y.id !== c.id), commentsCount: r.commentsCount } : x));
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't remove it."); }
  };
  const more = async () => {
    if (!t?.next) return;
    try { const r = await mediaApi<{ thread: PictureThread }>(`${path}?cursor=${encodeURIComponent(t.next)}`); setT((x) => (x ? { ...x, comments: [...x.comments, ...r.thread.comments], next: r.thread.next } : x)); }
    catch { /* the button stays; try again */ }
  };

  if (!t) return note ? <p className="px-4 pb-2 text-center text-xs text-white/60">{note}</p> : <div className="h-11" aria-hidden="true" />;
  const closedToMe = !t.mine && !t.open;
  // Replies sit under the comment they answer (one level), the rest newest first.
  const top = t.comments.filter((c) => !c.parentId || !t.comments.some((p) => p.id === c.parentId));
  const repliesOf = (id: string) => t.comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const row = (c: PictureComment, reply = false) => (
    <li key={c.id} className={`flex gap-2.5 ${reply ? "ml-10 mt-2" : "mt-3"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.avatar ? <img src={c.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <span className="h-8 w-8 shrink-0 rounded-full bg-rule" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-slate"><Link href={`/u/${c.username}`} className="font-ui font-bold text-ink">{c.name}</Link>{c.byOwner && <span className="ml-1 rounded bg-crimson/10 px-1 font-ui text-[10px] font-bold text-crimson">Owner</span>} · {ago(c.createdAt)}</p>
        <p className="whitespace-pre-line break-words text-sm text-ink"><LinkedText text={c.text} linkClass="font-semibold text-crimson" /></p>
        <OwnLinkCard text={c.text} />
        <p className="mt-0.5 flex gap-3 font-ui text-xs font-semibold text-slate">
          {!t.refusal && <button type="button" onClick={() => { setReplyTo(c); setText(c.username ? `@${c.username} ` : ""); }} className="hover:text-ink">Reply</button>}
          {(t.mine || c.uid === auth.currentUser?.uid) && <button type="button" onClick={() => void remove(c)} className="hover:text-crimson">Remove</button>}
        </p>
      </div>
    </li>
  );

  return (
    <>
      {!closedToMe && (
        <div className="flex items-center justify-center gap-6 px-4 pb-2 font-ui text-sm font-bold text-white" role="group" aria-label="Like or comment">
          <button type="button" onClick={() => void like()} aria-pressed={t.liked} aria-label={t.liked ? "Take back your like" : "Like this picture"} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-white/10">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill={t.liked ? "#ef4444" : "none"} stroke={t.liked ? "#ef4444" : "currentColor"} strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z" /></svg>
            {t.likes ? compact(t.likes) : "Like"}
          </button>
          <button type="button" onClick={() => setSheet(true)} aria-label="Comments" className="flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-white/10">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z" /></svg>
            {t.commentsCount ? compact(t.commentsCount) : "Comment"}
          </button>
        </div>
      )}
      {t.mine && !t.open && <p className="px-4 pb-2 text-center text-xs text-white/60">Likes and comments are off on your pictures. Switch them on in your <Link href="/profile/media" className="underline">Media studio</Link>.</p>}
      {note && !sheet && <p role="status" className="px-4 pb-2 text-center text-xs text-amber-300">{note}</p>}
      {sheet && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 sm:items-center" onClick={() => setSheet(false)}>
          <div role="dialog" aria-modal="true" aria-label={`Comments on ${ownerName}'s profile picture`} onClick={(e) => e.stopPropagation()}
            className="flex max-h-[78vh] w-full max-w-[520px] flex-col rounded-t-3xl bg-white text-ink shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-rule px-5 py-3">
              <p className="font-ui text-sm font-bold">{t.commentsCount ? `${compact(t.commentsCount)} comment${t.commentsCount === 1 ? "" : "s"}` : "Comments"}</p>
              <button type="button" onClick={() => setSheet(false)} aria-label="Close comments" className="h-8 w-8 rounded-full text-xl leading-none hover:bg-paper">×</button>
            </div>
            <ul className="flex-1 overflow-y-auto px-5 pb-3">
              {top.length === 0 && <li className="mt-6 text-center text-sm text-slate">No comments yet.{t.refusal ? "" : " Be the first."}</li>}
              {top.map((c) => <li key={c.id} className="list-none"><ul>{row(c)}{repliesOf(c.id).map((r) => row(r, true))}</ul></li>)}
              {t.next && <li className="mt-3 text-center"><button type="button" onClick={() => void more()} className="font-ui text-sm font-semibold text-crimson">Older comments</button></li>}
            </ul>
            <div className="border-t border-rule px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              {note && <p role="status" className="mb-2 text-xs text-crimson">{note}</p>}
              {t.refusal ? (
                <p className="text-center text-sm text-slate">{t.refusal === "Sign in to like or comment." ? <><Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname)}`} className="font-semibold text-crimson">Sign in</Link> to like or comment.</> : t.refusal}</p>
              ) : (
                <>
                  {replyTo && <p className="mb-1.5 flex items-center justify-between text-xs text-slate">Replying to {replyTo.name}<button type="button" onClick={() => { setReplyTo(null); setText(""); }} className="font-semibold">Cancel</button></p>}
                  <div className="flex items-end gap-2">
                    <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, PICTURE_COMMENT_MAX))} rows={1} placeholder="Add a comment…" aria-label="Your comment"
                      className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-rule px-3 py-2 text-sm focus:border-crimson focus:outline-none" />
                    <button type="button" disabled={busy || !text.trim()} onClick={() => void send()} className="rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white disabled:opacity-40">{busy ? "…" : "Post"}</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

