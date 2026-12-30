"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import LinkedText from "@/components/LinkedText";
import { NameBadgeIcons } from "@/components/PersonName";
import ReportDialog from "@/components/moments/ReportDialog";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { ago, compact } from "@/components/feed/FeedPost";
import { useMember } from "@/lib/member-client";
import { workApi } from "@/lib/work-posts-client";
import { QUICK_WORDS, WORK_LABEL, WORK_LINE, workPostHref, type WorkComment, type WorkPostMine, type WorkPostView } from "@/lib/work-posts";
import WorkCard from "./WorkCard";

const Icon = ({ d, fill = "none" }: { d: string; fill?: string }) => (
  <svg viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true"><path d={d} /></svg>
);
const HEART = "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z";
const BUBBLE = "M4 5.5h16v10H9l-5 4v-14Z";
const RESHARE = "M13.5 4.5 21 11.6l-7.5 7.1v-4.1c-5.2-.1-8.6 1.5-10.5 5.4.6-6 3.9-10.1 10.5-10.8V4.5Z";

// One new-job post (lib/work-posts.ts), in the feed, on a profile and on its own page: who, when, their words, the card, then like,
// comments and share, and one-tap congratulations that go in as comments. ⋯ has Delete for its owner and Report for everyone else.
// `page`: on its own page, the comments are below, so the bubble doesn't link and `onComment` puts a sent congratulation in the list.
export default function WorkPost({ post, mine: given, follow, page = false, count, onComment, onDeleted }: {
  post: WorkPostView; mine?: WorkPostMine; follow?: React.ReactNode; page?: boolean; count?: number; onComment?: (c: WorkComment, count: number) => void; onDeleted?: () => void;
}) {
  const { user } = useMember();
  const [mine, setMine] = useState<WorkPostMine | null>(given ?? null);
  const [likes, setLikes] = useState(given?.likes ?? post.likes);
  const [comments, setComments] = useState(given?.commentsCount ?? post.commentsCount);
  const [sent, setSent] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [report, setReport] = useState(false);
  const [gone, setGone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const href = workPostHref(post.id);
  const o = post.owner;

  // Whether I like it already, and whether I may: asked once for a signed-in member.
  useEffect(() => {
    if (given || !user) return;
    let live = true;
    workApi<{ mine: WorkPostMine }>(`/${post.id}?mine=1`).then((r) => { if (live) { setMine(r.mine); setLikes(r.mine.likes); setComments(r.mine.commentsCount); } }).catch(() => {});
    return () => { live = false; };
  }, [given, user, post.id]);
  useEffect(() => { if (count !== undefined) setComments(count); }, [count]);
  useEffect(() => {
    if (!menu) return;
    const out = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", out);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", out); };
  }, [menu]);
  if (gone) return null;

  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : "Something went wrong.");
  async function like() {
    setNote("");
    if (!user) return setNote("Sign in to like or comment.");
    if (mine?.refusal && !mine.liked) return setNote(mine.refusal);
    const was = { liked: mine?.liked ?? false, likes };
    const show = (liked: boolean, n: number) => { setLikes(n); setMine((m) => ({ ...(m ?? { likes: n, commentsCount: comments, refusal: null, commentRefusal: null, mine: false }), liked, likes: n })); };
    show(!was.liked, Math.max(0, was.likes + (was.liked ? -1 : 1))); // shown at once, put back if the server says no
    try { const r = await workApi<{ liked: boolean; likes: number }>(`/${post.id}`, { action: "like" }); show(r.liked, r.likes); }
    catch (e) { show(was.liked, was.likes); fail(e); }
  }
  async function congratulate(text: string) {
    setNote("");
    if (!user) return setNote("Sign in to like or comment.");
    if (mine?.commentRefusal) return setNote(mine.commentRefusal);
    setBusy(true);
    try {
      const r = await workApi<{ comment: WorkComment; commentsCount: number }>(`/${post.id}`, { action: "comment", text });
      setSent(text); setComments(r.commentsCount); onComment?.(r.comment, r.commentsCount);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function remove() {
    setMenu(false);
    if (!window.confirm("Delete this post? Its likes and comments go too.")) return;
    try { await workApi(`/${post.id}`, { action: "delete" }); setGone(true); onDeleted?.(); } catch (e) { fail(e); }
  }
  const own = mine?.mine || (!!user && user.uid === o.uid);
  const btn = "flex items-center gap-1.5 text-[15px] text-slate hover:text-crimson";
  const item = "block w-full px-4 py-2.5 text-left font-ui text-sm text-ink hover:bg-field";
  return (
    <article data-work-post={post.id} className="border-b-[10px] border-field bg-card px-4 py-5 lg:border-b lg:border-rule lg:px-6 lg:py-6">
      <header className="flex items-start gap-3">
        <Link href={`/u/${o.username}`} className="shrink-0"><Avatar src={o.avatar} alt={o.name} size={44} /></Link>
        <div className="min-w-0 flex-1">
          <p className="flex items-center font-ui text-[15px] font-bold leading-tight text-ink"><Link href={`/u/${o.username}`} className="truncate hover:text-crimson">{o.name}</Link><NameBadgeIcons username={o.username} /></p>
          <p className="mt-0.5 truncate text-sm text-slate">@{o.username} · <Link href={href} className="hover:text-crimson">{ago(post.at)}</Link></p>
        </div>
        <span className="shrink-0 rounded-full bg-crimson/[0.07] px-2.5 py-1 font-mono text-[10px] uppercase tracking-eyebrow text-crimson">{WORK_LABEL[post.card.kind]}</span>
        {follow && <div className="hidden shrink-0 lg:block">{follow}</div>}
        <div ref={box} className="relative shrink-0">
          <button type="button" onClick={() => setMenu((x) => !x)} aria-label="More" aria-expanded={menu} className="-mr-1 px-1 text-xl leading-none text-slate hover:text-crimson">⋯</button>
          {menu && (
            <div className="absolute right-0 top-7 z-20 w-44 overflow-hidden rounded-xl border border-rule bg-card shadow-lg">
              <button type="button" className={item} onClick={() => { setMenu(false); setSharing(true); }}>Share</button>
              {own ? <button type="button" className={`${item} text-crimson`} onClick={remove}>Delete post</button>
                : <button type="button" className={item} onClick={() => { setMenu(false); if (user) setReport(true); else setNote("Sign in to report a post."); }}>Report</button>}
            </div>
          )}
        </div>
      </header>
      {post.words && <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-relaxed text-ink"><LinkedText text={post.words} /></p>}
      <div className="mt-3 max-w-xl"><WorkCard card={post.card} /></div>
      <div className="mt-4 flex items-center gap-7">
        <button type="button" onClick={like} aria-pressed={!!mine?.liked} aria-label={mine?.liked ? "Unlike" : "Like"} className={`${btn} ${mine?.liked ? "text-crimson" : ""}`}><Icon d={HEART} fill={mine?.liked ? "currentColor" : "none"} />{compact(likes)}</button>
        {page ? <span className={`${btn} hover:text-slate`} aria-label={`${comments} comments`}><Icon d={BUBBLE} />{compact(comments)}</span>
          : <Link href={`${href}#comments`} aria-label="Comments" className={btn}><Icon d={BUBBLE} />{compact(comments)}</Link>}
        <button type="button" onClick={() => setSharing(true)} aria-label="Share" className={btn}><Icon d={RESHARE} /></button>
      </div>
      {!own && (sent
        ? <p role="status" className="mt-4 font-ui text-sm font-semibold text-slate">You said “{sent}”</p>
        : (
          <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0" role="group" aria-label="Congratulate">
            {QUICK_WORDS.map((q) => (
              <button key={q.text} type="button" disabled={busy} onClick={() => congratulate(`${q.text} ${q.emoji}`)}
                className="shrink-0 whitespace-nowrap rounded-full border border-rule bg-card px-4 py-2 font-ui text-sm font-semibold text-ink hover:border-crimson disabled:opacity-60">{q.text} <span className="na-emoji na-emoji-glyph" aria-hidden="true">{q.emoji}</span></button>
            ))}
          </div>
        ))}
      {note && <p role="status" className="mt-2 text-xs text-crimson">{note} {!user && <Link href={`/login?next=${encodeURIComponent(href)}`} className="underline">Sign in</Link>}</p>}
      {sharing && <ShareMenu shareRef={null} url={new URL(href, window.location.href).toString()} title={`${o.name} ${WORK_LINE[post.card.kind]}`} onClose={() => setSharing(false)} />}
      {report && createPortal(<ReportDialog kind="person" targetId={o.uid} extra={{ where: "a new-job post", href, text: [`${WORK_LINE[post.card.kind]}: ${post.card.title} ${post.card.org}`, post.words].filter(Boolean).join("\n") }} onClose={() => setReport(false)} />, document.body)}
    </article>
  );
}
