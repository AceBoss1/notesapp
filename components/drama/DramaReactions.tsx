"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import LinkedText from "@/components/LinkedText";
import { auth } from "@/lib/firebase";
import { mediaApi } from "@/lib/media-client";
import { compact } from "@/lib/media-rules";
import ShareIcon from "@/components/share/ShareIcon";
import { dramaProfileHref } from "@/lib/drama-profile";
import { useDramaHref } from "./links";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import OwnLinkCard from "@/components/OwnLinkCard";
import {
  DRAMA_COMMENT_MAX, DRAMA_REACTIONS, barPosition, totalOf, type DramaComment, type DramaCommentThread, type DramaReaction, type DramaReactionSummary, type DramaTarget,
} from "@/lib/drama-reactions";

// Reactions and comments on a NotesDrama cover page and each episode (Adams, 14 Dec 2026: "there should be likes, reaction comments on
// this cover page as well as on each episode"). The player loads the counts once (useDramaReactions); each bar shows ❤️ (the like), the
// other reactions in a small picker, and 💬 that opens the comments over the player, newest first, replies one level deep. The server
// decides who may react (lib/drama-reactions.ts dramaRefusal).

const API = "/api/drama/reactions";
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
};

export type DramaRx = { summary: DramaReactionSummary | null; set: (t: DramaTarget) => void; failed?: string };
// Loads once the sign-in state is known, so "mine" is right; again when the viewer signs in or out. A failed load is tried twice more
// (after 2 and 6 seconds); after that `failed` says why, so the player's rail can say so instead of standing empty.
export function useDramaReactions(seriesId: string, user: User | null | undefined): DramaRx {
  const [summary, setSummary] = useState<DramaReactionSummary | null>(null);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (user === undefined) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (tries: number) => {
      mediaApi<{ summary: DramaReactionSummary }>(`${API}?series=${encodeURIComponent(seriesId)}`)
        .then((r) => { if (live) { setSummary(r.summary); setFailed(undefined); } })
        .catch((e) => {
          if (!live) return;
          if (tries < 2) timer = setTimeout(() => load(tries + 1), tries ? 6000 : 2000);
          else setFailed(e instanceof Error && e.message ? e.message : "Couldn't load the reactions.");
        });
    };
    load(0);
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [seriesId, user]);
  const set = useCallback((t: DramaTarget) => setSummary((s) => (s ? { ...s, targets: s.targets.map((x) => (x.ep === t.ep ? t : x)) } : s)), []);
  return { summary, set, failed };
}

// This page's own address (drama.<domain>/<id> or /drama/<id>), with ?ep=<n> for an episode: its link preview is the episode's.
const shareUrl = (ep: number) => {
  if (typeof window === "undefined") return "";
  const u = new URL(window.location.href);
  u.search = ""; u.hash = "";
  if (ep) u.searchParams.set("ep", String(ep));
  return u.toString();
};
const empty = (ep: number): DramaTarget => ({ ep, counts: {}, total: 0, commentsCount: 0, mine: null });

// rail: the player's column under the sound button while an episode plays (Adams, 15 Dec 2026: "below the volume toggle, we can have comment
// icon, beside it reaction button. Below it; auto unlock toggle on and off and share button"). Comment and React on the first row, `extra`
// (the auto unlock toggle) and Share on the second. ❤️ is the first choice in React's picker there.
// draft: the creator watching their own unpublished drama. The rail still shows, so they see where the buttons sit, and each says to
// publish first (nobody else can see a draft, so there's nothing to react to or share yet).
export const DRAFT_RAIL_NOTE = "This drama is a draft, so only you can see it. Publish it in your studio and viewers can comment, react and share here.";
export default function DramaReactionBar({ rx, seriesId, ep, title, className = "", rail = false, extra, save, draft = false }: {
  rx: DramaRx; seriesId: string; ep: number; title: string; className?: string; rail?: boolean; extra?: ReactNode; save?: ReactNode; draft?: boolean;
}) {
  const [picker, setPicker] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [note, setNote] = useState("");
  const [sharing, setSharing] = useState(false);
  // The rail always shows (Share and auto unlock work without the counts); until the counts come, Comment and React say why not.
  const s = rx.summary ?? (rail ? { id: seriesId, targets: [], refusal: rx.failed ? `${rx.failed} Reopen the drama to try again.` : "Reactions are still loading. Try again in a moment.", owner: false } : null);
  if (!s) return <div className={`h-10 ${className}`} aria-hidden />;
  const t = s.targets.find((x) => x.ep === ep) ?? empty(ep);

  const react = async (emoji: DramaReaction) => {
    setPicker(false); setNote("");
    if (s.refusal) { setNote(s.refusal); return; }
    // Shown at once; put back if the server says no.
    const counts = { ...t.counts };
    if (t.mine) counts[t.mine] = Math.max(0, (counts[t.mine] ?? 0) - 1);
    const mine = t.mine === emoji ? null : emoji;
    if (mine) counts[mine] = (counts[mine] ?? 0) + 1;
    rx.set({ ...t, counts, total: totalOf(counts), mine });
    try { rx.set((await mediaApi<{ target: DramaTarget }>(API, { body: { action: "react", series: seriesId, ep, emoji }, signedIn: true })).target); }
    catch (e) { rx.set(t); setNote(e instanceof Error ? e.message : "Couldn't react."); }
  };
  const top = DRAMA_REACTIONS.filter((e) => e !== "❤️" && (t.counts[e] ?? 0) > 0).sort((a, b) => (t.counts[b] ?? 0) - (t.counts[a] ?? 0)).slice(0, 3);
  const pill = "flex items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur hover:bg-white/15";
  const reacted = t.total; // in the rail ❤️ counts with the other reactions
  const picker_ = picker && (
    <div role="menu" aria-label="Reactions" className={`absolute z-20 flex gap-1 rounded-full border border-white/15 bg-[#120808]/95 p-1.5 shadow-xl ${rail ? "right-0 top-full mt-2" : "bottom-full left-0 mb-2"}`}>
      {DRAMA_REACTIONS.map((e) => (
        <button key={e} type="button" role="menuitemradio" aria-checked={t.mine === e} onClick={() => void react(e)}
          className={`grid h-10 w-10 place-items-center rounded-full text-2xl transition hover:scale-110 ${t.mine === e ? "bg-[#d8b45a]/30" : ""}`}>{e}</button>
      ))}
    </div>
  );
  const notes = <>
    {note && !sheet && <p role="status" className={`mt-2 text-xs text-amber-300 ${rail ? "max-w-[9rem] text-right" : ""}`}>{note.startsWith("Sign in") ? <><Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/drama" : window.location.pathname)}`} className="underline">Sign in</Link> to react or comment.</> : note}</p>}
    {sharing && <ShareMenu shareRef={{ kind: "drama", id: ep ? `${seriesId}~${ep}` : seriesId }} url={shareUrl(ep)} title={title} onClose={() => setSharing(false)} />}
    {sheet && <CommentsSheet seriesId={seriesId} ep={ep} title={title} refusal={s.refusal} owner={s.owner} onCount={(n) => rx.set({ ...(rx.summary?.targets.find((x) => x.ep === ep) ?? t), commentsCount: n })} onClose={() => setSheet(false)} />}
  </>;

  if (rail) {
    const icon = "grid h-11 w-11 place-items-center rounded-full bg-black/55 text-xl text-white backdrop-blur hover:bg-white/15";
    const cap = "mt-0.5 text-[11px] font-semibold text-white drop-shadow";
    return (
      <div className={`flex flex-col items-end ${barPosition(className)}`} data-reactions={ep} data-rail="" onClick={(e) => e.stopPropagation()}>
        <div className="grid grid-cols-2 justify-items-center gap-x-2 gap-y-2" role="group" aria-label={`React to episode ${ep}`}>
          <button type="button" onClick={() => (draft ? setNote(DRAFT_RAIL_NOTE) : rx.summary ? setSheet(true) : setNote(s.refusal ?? ""))} aria-label="Comments" className="flex flex-col items-center" data-comments-button>
            <span className={icon} aria-hidden>💬</span><span className={cap}>{t.commentsCount ? compact(t.commentsCount) : "Comment"}</span>
          </button>
          <button type="button" onClick={() => (draft ? setNote(DRAFT_RAIL_NOTE) : setPicker((p) => !p))} aria-expanded={picker} aria-label="React" className="flex flex-col items-center" data-react="pick">
            <span className={`${icon} ${t.mine ? "ring-2 ring-[#d8b45a]/70" : ""}`} aria-hidden>{t.mine ?? (top[0] ?? "😊")}</span>
            <span className={cap}>{reacted ? compact(reacted) : "React"}</span>
          </button>
          {extra ?? <span aria-hidden />}
          <button type="button" onClick={() => (draft ? setNote(DRAFT_RAIL_NOTE) : setSharing(true))} aria-label={`Share episode ${ep}`} className="flex flex-col items-center" data-share-button>
            <span className={icon} aria-hidden><ShareIcon className="h-5 w-5" /></span><span className={cap}>Share</span>
          </button>
          {save /* the bookmark (Save to My list and Saved), under Auto unlock */}
        </div>
        {picker_}
        {notes}
      </div>
    );
  }

  return (
    <div className={barPosition(className)} data-reactions={ep} onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={ep ? `React to episode ${ep}` : "React to this drama"}>
        <button type="button" onClick={() => void react("❤️")} aria-pressed={t.mine === "❤️"} aria-label={t.mine === "❤️" ? "Take back your like" : "Like"} className={pill} data-react="like">
          <span aria-hidden className={t.mine === "❤️" ? "" : "opacity-80 grayscale"}>❤️</span>{t.counts["❤️"] ? compact(t.counts["❤️"]!) : "Like"}
        </button>
        <button type="button" onClick={() => setPicker((p) => !p)} aria-expanded={picker} aria-label="Pick a reaction" className={`${pill} ${t.mine && t.mine !== "❤️" ? "border-[#d8b45a]/70" : ""}`} data-react="pick">
          {t.mine && t.mine !== "❤️" ? <span aria-hidden>{t.mine}</span> : top.length ? <span aria-hidden>{top.join("")}</span> : <span aria-hidden>😊</span>}
          {(() => { const n = t.total - (t.counts["❤️"] ?? 0); return n ? compact(n) : "React"; })()}
        </button>
        <button type="button" onClick={() => setSheet(true)} aria-label="Comments" className={pill} data-comments-button>
          <span aria-hidden>💬</span>{t.commentsCount ? compact(t.commentsCount) : "Comment"}
        </button>
        {/* Share (Adams, 15 Dec 2026: "add a share button on each series, episode… share to moments and share to journals"). */}
        <button type="button" onClick={() => setSharing(true)} aria-label={ep ? `Share episode ${ep}` : "Share this drama"} className={pill} data-share-button>
          <ShareIcon className="h-4 w-4" />Share
        </button>
      </div>
      {picker_}
      {notes}
    </div>
  );
}

function CommentsSheet({ seriesId, ep, title, refusal, owner, onCount, onClose }: {
  seriesId: string; ep: number; title: string; refusal: string | null; owner: boolean; onCount: (n: number) => void; onClose: () => void;
}) {
  const href = useDramaHref();
  const [t, setT] = useState<DramaCommentThread | null>(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<DramaComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const path = `${API}?series=${encodeURIComponent(seriesId)}&ep=${ep}&comments=1`;
  useEffect(() => {
    let live = true;
    mediaApi<{ thread: DramaCommentThread }>(path).then((r) => { if (live) setT(r.thread); }).catch((e) => { if (live) setNote(e instanceof Error ? e.message : "Couldn't load the comments."); });
    return () => { live = false; };
  }, [path]);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true); setNote("");
    try {
      const r = await mediaApi<{ comment: DramaComment; commentsCount: number }>(API, { body: { action: "comment", series: seriesId, ep, text, parentId: replyTo?.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: [r.comment, ...x.comments], commentsCount: r.commentsCount } : x));
      onCount(r.commentsCount);
      setText(""); setReplyTo(null);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't post your comment."); }
    finally { setBusy(false); }
  };
  const remove = async (c: DramaComment) => {
    if (!confirm("Remove this comment?")) return;
    try {
      const r = await mediaApi<{ commentsCount: number }>(API, { body: { action: "remove", series: seriesId, ep, commentId: c.id }, signedIn: true });
      setT((x) => (x ? { ...x, comments: x.comments.filter((y) => y.id !== c.id), commentsCount: r.commentsCount } : x));
      onCount(r.commentsCount);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't remove it."); }
  };
  const more = async () => {
    if (!t?.next) return;
    try { const r = await mediaApi<{ thread: DramaCommentThread }>(`${path}&cursor=${encodeURIComponent(t.next)}`); setT((x) => (x ? { ...x, comments: [...x.comments, ...r.thread.comments], next: r.thread.next } : x)); }
    catch { /* the button stays; try again */ }
  };
  const why = t?.refusal ?? refusal;
  const isOwner = t?.owner ?? owner;
  const rows = t?.comments ?? [];
  const top = rows.filter((c) => !c.parentId || !rows.some((p) => p.id === c.parentId));
  const repliesOf = (id: string) => rows.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const row = (c: DramaComment, reply = false) => (
    <li key={c.id} className={`flex gap-2.5 ${reply ? "ml-10 mt-2" : "mt-3"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.avatar ? <img src={c.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <span className="h-8 w-8 shrink-0 rounded-full bg-white/15" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-white/50"><Link href={href(dramaProfileHref(c.username))} className="font-bold text-white">{c.name}</Link>{c.byOwner && <span className="ml-1 rounded bg-[#d8b45a]/20 px-1 text-[10px] font-bold text-[#e8cf8a]">Writer</span>} · {ago(c.createdAt)}</p>
        <p className="whitespace-pre-line break-words text-sm text-white/90"><LinkedText text={c.text} linkClass="font-semibold text-[#e8cf8a]" /></p>
        <OwnLinkCard text={c.text} />
        <p className="mt-0.5 flex gap-3 text-xs font-semibold text-white/50">
          {!why && <button type="button" onClick={() => { setReplyTo(c); setText(c.username ? `@${c.username} ` : ""); }} className="hover:text-white">Reply</button>}
          {(isOwner || c.uid === auth.currentUser?.uid) && <button type="button" onClick={() => void remove(c)} className="hover:text-red-300">Remove</button>}
        </p>
      </div>
    </li>
  );
  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose} data-comments-sheet>
      <div role="dialog" aria-modal="true" aria-label={`Comments on ${title}`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[78vh] w-full max-w-[520px] flex-col rounded-t-3xl border border-white/10 bg-[#120808] text-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-bold">{t?.commentsCount ? `${compact(t.commentsCount)} comment${t.commentsCount === 1 ? "" : "s"}` : "Comments"}</p>
            <p className="truncate text-xs text-white/50">{title}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close comments" className="h-8 w-8 rounded-full text-xl leading-none hover:bg-white/10">×</button>
        </div>
        <ul className="flex-1 overflow-y-auto px-5 pb-3">
          {!t && !note && <li className="mt-6 text-center text-sm text-white/50">Loading…</li>}
          {t && top.length === 0 && <li className="mt-6 text-center text-sm text-white/50">No comments yet.{why ? "" : " Be the first."}</li>}
          {top.map((c) => <li key={c.id} className="list-none"><ul>{row(c)}{repliesOf(c.id).map((r) => row(r, true))}</ul></li>)}
          {t?.next && <li className="mt-3 text-center"><button type="button" onClick={() => void more()} className="text-sm font-semibold text-[#e8cf8a]">Older comments</button></li>}
        </ul>
        <div className="border-t border-white/10 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          {note && <p role="status" className="mb-2 text-xs text-red-300">{note}</p>}
          {why ? (
            <p className="text-center text-sm text-white/60">{why.startsWith("Sign in") ? <><Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/drama" : window.location.pathname)}`} className="font-semibold text-[#e8cf8a]">Sign in</Link> to react or comment.</> : why}</p>
          ) : (
            <>
              {replyTo && <p className="mb-1.5 flex items-center justify-between text-xs text-white/50">Replying to {replyTo.name}<button type="button" onClick={() => { setReplyTo(null); setText(""); }} className="font-semibold">Cancel</button></p>}
              <div className="flex items-end gap-2">
                <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, DRAMA_COMMENT_MAX))} rows={1} placeholder="Add a comment…" aria-label="Your comment"
                  className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-white/20 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#d8b45a] focus:outline-none" />
                <button type="button" disabled={busy || !text.trim()} onClick={() => void send()} className="rounded-full bg-[#9b1b1b] px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{busy ? "…" : "Post"}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
