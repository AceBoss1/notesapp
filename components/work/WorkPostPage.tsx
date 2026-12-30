"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import LinkedText from "@/components/LinkedText";
import { ago } from "@/components/feed/FeedPost";
import { useMember } from "@/lib/member-client";
import { workApi } from "@/lib/work-posts-client";
import { WORK_COMMENT_MAX, workPostHref, type WorkComment, type WorkPostThread } from "@/lib/work-posts";
import WorkPost from "./WorkPost";

// A new-job post on its own page (/work/<id>), with everyone's comments, newest first, and replies one level deep.
export default function WorkPostPage({ id }: { id: string }) {
  const router = useRouter();
  const { user } = useMember();
  const [t, setT] = useState<WorkPostThread | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<WorkComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (user === undefined) return;
    let live = true;
    workApi<{ thread: WorkPostThread }>(`/${encodeURIComponent(id)}`).then((r) => { if (live) setT(r.thread); }).catch(() => { if (live) setT(null); });
    return () => { live = false; };
  }, [id, user]);
  const add = useCallback((c: WorkComment, commentsCount: number) => setT((x) => (x ? { ...x, commentsCount, comments: [c, ...x.comments] } : x)), []);
  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : "Something went wrong.");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setNote("");
    try { const r = await workApi<{ comment: WorkComment; commentsCount: number }>(`/${id}`, { action: "comment", text, parentId: replyTo?.id }); add(r.comment, r.commentsCount); setText(""); setReplyTo(null); }
    catch (err) { fail(err); } finally { setBusy(false); }
  }
  async function remove(c: WorkComment) {
    if (!window.confirm("Remove this comment?")) return;
    try { const r = await workApi<{ commentsCount: number }>(`/${id}`, { action: "remove", commentId: c.id }); setT((x) => (x ? { ...x, commentsCount: r.commentsCount, comments: x.comments.filter((y) => y.id !== c.id) } : x)); } catch (err) { fail(err); }
  }
  async function more() {
    if (!t?.next) return;
    try { const r = await workApi<{ thread: WorkPostThread }>(`/${id}?cursor=${encodeURIComponent(t.next)}`); setT((x) => (x ? { ...x, comments: [...x.comments, ...r.thread.comments], next: r.thread.next } : x)); } catch (err) { fail(err); }
  }

  if (t === undefined) return <p className="px-6 py-24 text-center text-slate">Loading…</p>;
  if (t === null) return <p className="px-6 py-24 text-center text-slate">That post isn&apos;t there any more. <Link href="/journals" className="text-crimson underline">Go to the feed</Link></p>;
  const top = t.comments.filter((c) => !c.parentId || !t.comments.some((p) => p.id === c.parentId));
  const replies = (cid: string) => t.comments.filter((c) => c.parentId === cid).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const row = (c: WorkComment, reply = false) => (
    <div className={`flex gap-3 ${reply ? "ml-11 mt-3" : ""}`}>
      <Link href={`/u/${c.username}`} className="shrink-0"><Avatar src={c.avatar} alt={c.name} size={reply ? 30 : 36} /></Link>
      <div className="min-w-0 flex-1">
        <p className="font-ui text-sm"><Link href={`/u/${c.username}`} className="font-bold text-ink hover:text-crimson">{c.name}</Link>{c.byOwner && <span className="ml-1.5 rounded-full bg-crimson/[0.07] px-2 py-0.5 text-[11px] font-semibold text-crimson">Author</span>} <span className="text-slate">{ago(c.createdAt)}</span></p>
        <p className="mt-0.5 whitespace-pre-line break-words text-[15px] leading-relaxed text-ink"><LinkedText text={c.text} /></p>
        <p className="mt-1 flex gap-4 font-ui text-xs font-semibold text-slate">
          {user && !t.commentRefusal && <button type="button" onClick={() => { setReplyTo(c); document.getElementById("work-comment")?.focus(); }} className="hover:text-crimson">Reply</button>}
          {user && (user.uid === c.uid || t.mine) && <button type="button" onClick={() => remove(c)} className="hover:text-crimson">Remove</button>}
        </p>
      </div>
    </div>
  );
  return (
    <div className="mx-auto max-w-2xl lg:py-8">
      <h1 className="sr-only">{t.post.owner.name}&apos;s work news</h1>
      <div className="overflow-hidden lg:rounded-2xl lg:border lg:border-rule"><WorkPost post={t.post} mine={t} page count={t.commentsCount} onComment={add} onDeleted={() => router.replace(`/u/${t.post.owner.username}`)} /></div>
      <section id="comments" className="scroll-mt-24 bg-card px-4 py-5 lg:mt-5 lg:rounded-2xl lg:border lg:border-rule lg:px-6" aria-labelledby="work-comments-h">
        <h2 id="work-comments-h" className="font-display text-xl text-ink">Comments</h2>
        {!user ? <p className="mt-3 text-sm text-slate"><Link href={`/login?next=${encodeURIComponent(workPostHref(id))}`} className="font-semibold text-crimson underline">Sign in</Link> to congratulate {t.post.owner.name}.</p>
          : t.commentRefusal ? <p className="mt-3 text-sm text-slate">{t.commentRefusal}</p> : (
            <form onSubmit={send} className="mt-3">
              {replyTo && <p className="mb-1 text-xs text-slate">Replying to {replyTo.name} <button type="button" onClick={() => setReplyTo(null)} className="font-semibold text-crimson">Cancel</button></p>}
              <div className="flex items-end gap-2">
                <textarea id="work-comment" value={text} onChange={(e) => setText(e.target.value)} maxLength={WORK_COMMENT_MAX} rows={text.length > 60 ? 3 : 1} aria-label="Write a comment" placeholder="Write a comment"
                  className="min-w-0 flex-1 resize-none rounded-2xl border border-rule bg-paper px-4 py-2.5 text-[15px] text-ink outline-none placeholder:text-slate focus:border-crimson" />
                <button type="submit" disabled={busy || !text.trim()} className="btn-primary !px-5 !py-2.5 disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
              </div>
            </form>
          )}
        {note && <p role="alert" className="mt-2 text-sm text-crimson">{note}</p>}
        {top.length ? <ul className="mt-5 space-y-5">{top.map((c) => <li key={c.id}>{row(c)}{replies(c.id).map((r) => <div key={r.id}>{row(r, true)}</div>)}</li>)}</ul> : <p className="mt-4 text-sm text-slate">No comments yet.</p>}
        {t.next && <button type="button" onClick={more} className="mt-5 font-ui text-sm font-semibold text-crimson">Older comments</button>}
      </section>
    </div>
  );
}
