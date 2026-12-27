"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import EnterForm from "@/components/valentine/EnterForm";
import { Note, PointsView, Tag, wide } from "@/components/valentine/Views";
import { useChallengeStatus } from "@/lib/challenge-client";
import { useMember } from "@/lib/member-client";
import { creatorLink, referralLink } from "@/lib/referrals";
import { valentineCall } from "@/lib/valentine-client";
import { MARKS, PRIZES, REQUEST_HOURS, naira, type Mark } from "@/lib/valentine";
import type { JudgeRow, MyValentine } from "@/lib/valentine-server";

// The signed-in parts of the Valentine challenge: entering, my points, the show's reminder, "This story is about me" and the judges' page.
const say = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
const field = "mt-1 w-full rounded-xl border border-rule bg-card px-3.5 py-2.5 text-[15px] text-ink";
function Page({ next, children }: { next: string; children: (user: User) => ReactNode }) {
  const { user } = useMember();
  return (
    <section className="mx-auto max-w-lg px-5 pb-16 pt-7">
      {user === null ? <div className="space-y-4"><h1 className="font-display text-3xl text-ink">Sign in first</h1><p className="text-slate">You need a free #NotesApp account for this.</p><Link href={`/login?next=${encodeURIComponent(next)}`} className={wide}>Sign in or join</Link></div>
        : !user ? <p className="text-sm text-slate">Loading…</p> : children(user)}
    </section>
  );
}
function useMine(user: User) {
  const [m, setM] = useState<MyValentine | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => valentineCall<MyValentine>(user, "/api/valentine?me=1").then(setM).catch((e) => setError(say(e))), [user]);
  useEffect(() => { void load(); }, [load]);
  return { m, error, setError, load };
}
const Wait = ({ error }: { error: string }) => <p className="text-sm text-slate" role={error ? "alert" : undefined}>{error || "Loading…"}</p>;

export function EnterPage() {
  const q = useSearchParams();
  const first = q.get("kind") && q.get("ref") ? `${q.get("kind")}_${q.get("ref")}` : undefined;
  return <Page next={`/valentine/enter${first ? `?${q.toString()}` : ""}`}>{(user) => <Enter user={user} first={first} />}</Page>;
}
function Enter({ user, first }: { user: User; first?: string }) {
  const { m, error } = useMine(user);
  const challengeOpen = useChallengeStatus()?.open === true;
  if (!m) return <Wait error={error} />;
  if (m.out) return <Note>{m.out}</Note>;
  if (m.phase !== "open") return <div className="space-y-4"><h1 className="font-display text-3xl text-ink">{m.phase === "soon" ? "Entries aren't open yet" : "Entries have closed"}</h1><Link href="/valentine" className="btn-ghost w-full">About the challenge</Link></div>;
  return <EnterForm m={m} first={first} millionOpen={m.settings.million && challengeOpen} send={async (e, promises, million) => {
    const r = await valentineCall<{ million?: string }>(user, "/api/valentine", { action: "enter", kind: e.kind, ref: e.ref, promises, million });
    return r.million === "joined" ? "You've joined the ₦1m challenge too." : r.million ? `Your story is in. The ₦1m challenge: ${r.million}` : "";
  }} />;
}

export const PointsPage = () => <Page next="/valentine/points">{(user) => <Points user={user} />}</Page>;
function Points({ user }: { user: User }) {
  const { m, error, setError, load } = useMine(user);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!m) return <Wait error={error} />;
  if (!m.entrant) return <div className="space-y-4"><h1 className="font-display text-3xl text-ink">You haven&apos;t entered yet</h1><p className="text-slate">Your points start once you enter a story.</p>{m.phase === "open" && <Link href="/valentine/enter" className={wide}>Enter with a video or live</Link>}</div>;
  const origin = window.location.origin;
  const link = referralLink(origin, m.username, "/valentine");
  const run = async (f: () => Promise<string>) => { setBusy(true); setError(""); try { setNote(await f()); } catch (e) { setError(say(e)); } finally { setBusy(false); } };
  const share = async (url: string) => {
    try { if (navigator.share) await navigator.share({ title: "Love did what?", url }); else { await navigator.clipboard.writeText(url); setNote("Link copied."); } } catch { /* they closed the share sheet */ }
  };
  const up = m.entries.find((e) => e.status === "in");
  return (
    <>
      {m.out && <div className="mb-4"><Note>{m.out}</Note></div>}
      {m.prizes.map((p) => <div key={p.prize} className="mb-4"><Note rose><strong>You won: {PRIZES[p.prize].label}.</strong> {[PRIZES[p.prize].kit && `a ${PRIZES[p.prize].kit}`, PRIZES[p.prize].planMonths && `${PRIZES[p.prize].planMonths} ${PRIZES[p.prize].planMonths === 1 ? "month" : "months"} of Business`, `${naira(PRIZES[p.prize].creditKobo)} of ads credit`, PRIZES[p.prize].hailna && "a Hail-Na message"].filter(Boolean).join(", ")}. {p.status === "done" ? "All of it has been given." : `We'll message you to arrange it. Claim it by ${new Date(p.claimBy).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Lagos" })}.`}</Note></div>)}
      <PointsView m={m} link={link} now={new Date()}>
        <button type="button" onClick={() => void share(up ? creatorLink(`${origin}${up.href}`, m.username) : link)} className={wide}>Share my story</button>
        <button type="button" onClick={() => void share(link)} className="btn-ghost w-full">Share my link</button>
        <section aria-labelledby="mine" className="pt-2">
          <h2 id="mine" className="font-ui text-[15px] font-bold text-ink">My stories</h2>
          <ul className="mt-2 space-y-2">
            {m.entries.map((e) => (
              <li key={e.id} className="card flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0"><Link href={e.href} className="block truncate font-semibold text-ink hover:text-crimson">{e.title}</Link><span className="text-xs text-slate">{e.status === "in" ? e.tags.map((t) => `#${t}`).join(" ") : e.status === "hidden" ? "Hidden while we look at a request" : "Taken out of the challenge"}</span></span>
                {e.status === "in" && m.phase === "open" && <button type="button" disabled={busy} onClick={() => { if (window.confirm("Take this story out of the challenge? The post stays up, and its points go.")) void run(async () => { await valentineCall(user, "/api/valentine", { action: "withdraw", id: e.id }); await load(); return "Taken out."; }); }} className="shrink-0 text-xs font-semibold text-slate underline hover:text-crimson">Take out</button>}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-crimson">
            {m.phase === "open" && m.entries.length < m.settings.maxEntries && <Link href="/valentine/enter">Enter another story</Link>}
            {!m.entrant.final && <button type="button" disabled={busy} onClick={() => void run(async () => { const r = await valentineCall<{ note?: string }>(user, "/api/valentine", { action: "recount" }); await load(); return r.note ?? "Counted just now."; })}>{busy ? "Counting…" : "Count again"}</button>}
          </div>
          {(note || error) && <p className="mt-2 text-sm text-slate" role="status">{error || note}</p>}
          <p className="mt-2 text-xs text-slate">Points are counted every few hours. Fake, shared and linked accounts don&apos;t count, so this can be lower than the numbers on your post.</p>
        </section>
      </PointsView>
    </>
  );
}

export function RemindButton() {
  const { user } = useMember();
  const [state, setState] = useState<"" | "busy" | "on">("");
  const [error, setError] = useState("");
  if (user === null) return <Link href="/login?next=/valentine/show" className={wide}>Sign in to get a reminder</Link>;
  if (state === "on") return <p className="font-ui text-sm font-bold" role="status">Done. We&apos;ll tell you half an hour before it starts.</p>;
  return (
    <>
      <button type="button" disabled={!user || state === "busy"} className={wide} onClick={() => { setState("busy"); setError(""); void valentineCall(user, "/api/valentine", { action: "remind" }).then(() => setState("on")).catch((e) => { setError(say(e)); setState(""); }); }}>Remind me</button>
      {error && <p className="mt-2 text-sm" role="alert">{error}</p>}
    </>
  );
}

export function AboutMeForm() {
  const entry = useSearchParams().get("entry") ?? "";
  const { user } = useMember();
  const [f, setF] = useState({ name: "", contact: "", why: "" });
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [error, setError] = useState("");
  if (state === "sent") return <div role="status" className="space-y-3"><h1 className="font-display text-3xl text-ink">We have it</h1><p className="text-slate">A person will read this and answer you within {REQUEST_HOURS} hours. We may hide the story while we look. We won&apos;t tell the creator who asked.</p></div>;
  if (!entry) return <div className="space-y-3"><h1 className="font-display text-3xl text-ink">This story is about me</h1><p className="text-slate">Open the story first, then tap &quot;This story is about me&quot; under it. If you can&apos;t find it, <Link href="/contact" className="font-semibold text-crimson">write to us</Link>.</p></div>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setState("busy"); setError(""); void valentineCall(user, "/api/valentine", { action: "about-me", entry, ...f }).then(() => setState("sent")).catch((x) => { setError(say(x)); setState(""); }); }}>
      <h1 className="font-display text-3xl text-ink">This story is about me</h1>
      <p className="text-slate">If you&apos;re in a story and didn&apos;t agree to it, tell us. A person answers within {REQUEST_HOURS} hours. We won&apos;t tell the creator who asked.</p>
      <label className="block text-sm font-semibold text-ink">Your name<input required maxLength={80} autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} /></label>
      <label className="block text-sm font-semibold text-ink">Email or phone, so we can answer<input required maxLength={120} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} className={field} /></label>
      <label className="block text-sm font-semibold text-ink">Which part is about you?<textarea required minLength={10} maxLength={1000} rows={5} value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} className={field} /></label>
      {error && <p className="rounded-lg bg-crimson/10 px-3 py-2 text-sm text-crimson" role="alert">{error}</p>}
      <button type="submit" disabled={state === "busy"} className={wide}>{state === "busy" ? "Sending…" : "Send"}</button>
      <p className="text-xs text-slate">Only our review team sees this. If someone is in danger now, call 112.</p>
    </form>
  );
}

export const JudgePage = () => <Page next="/valentine/judge">{(user) => <Judge user={user} />}</Page>;
function Judge({ user }: { user: User }) {
  const [rows, setRows] = useState<JudgeRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void valentineCall<{ entries: JudgeRow[] }>(user, "/api/valentine?judge=1").then((r) => setRows(r.entries)).catch((e) => setError(say(e))); }, [user]);
  if (!rows) return <Wait error={error} />;
  const left = rows.filter((r) => !r.mine).length;
  return (
    <div className="space-y-4">
      <h1 className="font-display text-3xl text-ink">Judging</h1>
      <p className="text-slate">{rows.length ? `${left} of ${rows.length} still to mark.` : "No stories yet."} Mark the story, not the ending: a sad or bad one can win. You can change a mark until the winners are announced.</p>
      {rows.map((r) => <JudgeCard key={r.id} r={r} save={async (marks) => { const x = await valentineCall<{ marks: Mark }>(user, "/api/valentine", { action: "mark", id: r.id, marks }); setRows((l) => l!.map((e) => (e.id === r.id ? { ...e, mine: x.marks } : e))); }} />)}
    </div>
  );
}
const LABEL: Record<keyof Mark, string> = { story: "The story", honesty: "Honesty", use: "Good use of what they had" };
export function JudgeCard({ r, save }: { r: JudgeRow; save: (m: Record<string, string>) => Promise<void> }) {
  const [v, setV] = useState<Record<string, string>>(r.mine ? { story: String(r.mine.story), honesty: String(r.mine.honesty), use: String(r.mine.use) } : { story: "", honesty: "", use: "" });
  const [note, setNote] = useState("");
  return (
    <form className="card p-4" onSubmit={(e) => { e.preventDefault(); setNote("Saving…"); void save(v).then(() => setNote("Saved.")).catch((x) => setNote(say(x))); }}>
      <p className="font-semibold text-ink"><Link href={r.href} target="_blank" className="hover:text-crimson">{r.title}</Link> <span className="font-normal text-slate">@{r.username}</span></p>
      <p className="mt-2 flex flex-wrap gap-1.5">{r.tags.map((t) => <Tag key={t} tag={t} />)}</p>
      <div className="mt-3 grid grid-cols-3 items-end gap-2">
        {(Object.keys(MARKS) as (keyof Mark)[]).map((k) => <label key={k} className="text-xs text-slate">{LABEL[k]}, out of {MARKS[k]}<input required type="number" min={0} max={MARKS[k]} inputMode="numeric" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={field} /></label>)}
      </div>
      <div className="mt-3 flex items-center gap-3"><button type="submit" className="rounded-full bg-crimson px-5 py-2 font-ui text-sm font-bold text-white">Save marks</button><span className="text-sm text-slate" role="status">{note || (r.mine ? "Marked." : "")}</span></div>
    </form>
  );
}
