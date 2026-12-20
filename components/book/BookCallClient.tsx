"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import SocialSignIn from "@/components/SocialSignIn";
import { useMember } from "@/lib/member-client";
import { api } from "@/lib/moments-client";
import { quickProfile } from "@/lib/quick-profile";
import { getUserByUid } from "@/lib/users";
import { BOOK_NOTE_MAX, BOOK_PATH, CONSENT_KEY, CONSENT_TTL_MS, kindWords } from "@/lib/book-call";
import type { PublicLink } from "@/lib/book-call-server";

// The open times on a "Book a call with me" page, and booking one (lib/book-call.ts). Someone who isn't signed in is offered
// Continue with Google or LinkedIn (LinkedIn only once it's set up) instead of a sign-up form. Both wait for a box, unticked to start,
// that says #NotesApp makes an account for them if they don't have one; then a first-time visitor's account is made on the spot
// (lib/quick-profile.ts) and they book. People with a password account sign in as usual and come back.
// The time chosen and the tick survive the trip to LinkedIn or Google (sessionStorage, for 15 minutes).

const PENDING_KEY = "na_book_pending";
type Pending = { username: string; startsAt: string; note: string; at: number };
const store = () => { try { return window.sessionStorage; } catch { return null; } };
const readJson = <T,>(k: string): T | null => { try { return JSON.parse(store()?.getItem(k) || "null") as T | null; } catch { return null; } };

function dayLabel(date: string) {
  try { return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" }).format(new Date(`${date}T12:00:00+01:00`)); }
  catch { return date; }
}
function timeLabel(iso: string) {
  try { return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(iso)); } catch { return iso; }
}
function fullWhen(iso: string, minutes: number) {
  try {
    const s = new Date(iso), e = new Date(s.getTime() + minutes * 60_000);
    const day = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(s);
    const t = (d: Date, z: boolean) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", ...(z ? { timeZoneName: "short" } : {}) }).format(d);
    return `${day}, ${t(s, false)} – ${t(e, true)}`;
  } catch { return iso; }
}
const zoneName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };

export default function BookCallClient({ link, host }: { link: PublicLink; host: string }) {
  const { user, profile } = useMember();
  const first = link.dates[0] ?? "";
  const [date, setDate] = useState(first);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slot, setSlot] = useState("");
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [madeName, setMadeName] = useState(""); // the @username we just made
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ cid: string; startsAt: string } | null>(null);
  const [tick, setTick] = useState(0); // a new value loads the day's times again

  // Back from LinkedIn or Google: the time they chose.
  useEffect(() => {
    const p = readJson<Pending>(PENDING_KEY);
    if (p && p.username === link.username && Date.now() - p.at < CONSENT_TTL_MS && Date.parse(p.startsAt) > Date.now()) {
      setSlot(p.startsAt); setNote(p.note);
      const d = new Date(Date.parse(p.startsAt) + 3_600_000).toISOString().slice(0, 10);
      if (link.dates.includes(d)) setDate(d);
    }
  }, [link.username, link.dates]);

  useEffect(() => {
    if (user === undefined) return;
    if (!user) { setHasProfile(null); return; }
    if (profile) { setHasProfile(true); return; }
    getUserByUid(user.uid).then((p) => setHasProfile(!!p)).catch(() => setHasProfile(false));
  }, [user, profile]);

  useEffect(() => {
    if (!date) return;
    let live = true;
    setSlots(null);
    fetch(`/api/book-call?username=${encodeURIComponent(link.username)}&date=${date}`, { cache: "no-store" })
      .then((r) => r.json()).then((j) => { if (live) setSlots(Array.isArray(j.slots) ? j.slots : []); })
      .catch(() => { if (live) setSlots([]); });
    return () => { live = false; };
  }, [date, link.username, tick]);

  const remember = useCallback(() => {
    store()?.setItem(PENDING_KEY, JSON.stringify({ username: link.username, startsAt: slot, note, at: Date.now() } satisfies Pending));
  }, [link.username, slot, note]);

  // First Google or LinkedIn sign-in: make the account if they ticked the box (now, or before going to LinkedIn or Google).
  async function finishAccount(u: User) {
    const ticked = agreed || Date.now() - Number(store()?.getItem(CONSENT_KEY) || 0) < CONSENT_TTL_MS;
    if (!ticked) { setHasProfile(false); return; }
    setBusy("account"); setError("");
    try { setMadeName(await quickProfile(u)); setHasProfile(true); store()?.removeItem(CONSENT_KEY); }
    catch (e) { setError(e instanceof Error ? e.message : "We couldn't make your account. Try again."); setHasProfile(false); }
    finally { setBusy(""); }
  }

  async function onSignedIn(u: User, needsProfile: boolean) {
    if (needsProfile) await finishAccount(u);
    else setHasProfile(true);
  }

  async function book() {
    if (!slot) return;
    setBusy("book"); setError("");
    try {
      const r = await api<{ conversationId: string; startsAt: string }>("/api/book-call", { body: { action: "book", username: link.username, startsAt: slot, note } });
      store()?.removeItem(PENDING_KEY);
      setDone({ cid: r.conversationId, startsAt: r.startsAt });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't book the call. Try again.");
      if (/isn't open|just booked/i.test(e instanceof Error ? e.message : "")) { setSlot(""); setTick((t) => t + 1); }
    } finally { setBusy(""); }
  }

  const zone = useMemo(zoneName, []);
  const name = link.displayName.split(" ")[0];

  if (done) {
    return (
      <div className="card p-6 text-center">
        <p className="text-4xl" aria-hidden>✅</p>
        <h2 className="mt-2 font-ui text-xl font-bold text-ink">You&apos;re booked with {link.displayName}</h2>
        <p className="mt-1 text-sm text-ink">{fullWhen(done.startsAt, link.minutes)}</p>
        <p className="mt-3 text-sm text-slate">It&apos;s in your #NotesApp Messages with {name}: add it to your calendar there, and tap Join when it&apos;s time. We&apos;ll remind you both shortly before.{madeName ? ` Your new account is @${madeName}; you can change the username in Account settings.` : ""}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={`/messages/${done.cid}`} className="btn-primary !py-2 text-sm">Open the chat</Link>
          <Link href={`/u/${link.username}`} className="btn-ghost !py-2 text-sm">See {name}&apos;s profile</Link>
        </div>
      </div>
    );
  }

  if (!link.dates.length) {
    return <div className="card p-6 text-center text-sm text-slate">{name} has no open times right now. Check back soon, or <Link href={`/u/${link.username}`} className="text-crimson underline">follow {name}</Link> on #NotesApp.</div>;
  }

  const signedIn = !!user;
  const needsAccount = signedIn && hasProfile === false;
  const pill = (on: boolean) => `rounded-full border px-3.5 py-2 font-ui text-sm transition-colors ${on ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`;

  return (
    // min-w-0 all the way down: the row of days scrolls sideways inside its card, so the page itself never gets wider than the phone.
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div id="times" className="card min-w-0 scroll-mt-20 overflow-hidden p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-ui text-lg font-bold text-ink">Pick a day</h2>
          <p className="text-xs text-slate">{link.minutes} minutes · {kindWords(link.kind)} on #NotesApp</p>
        </div>
        <div className="-mx-1 mt-3 flex w-full min-w-0 max-w-full gap-2 overflow-x-auto px-1 pb-1">
          {link.dates.map((d) => (
            <button key={d} type="button" onClick={() => { setDate(d); setSlot(""); }} className={`shrink-0 ${pill(d === date)}`}>{dayLabel(d)}</button>
          ))}
        </div>
        <h3 className="mt-5 font-ui text-sm font-semibold text-ink">Times{zone ? <span className="font-normal text-slate"> · your time ({zone})</span> : null}</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {slots === null ? <p className="text-sm text-slate">Loading times…</p>
            : slots.length === 0 ? <p className="text-sm text-slate">No times left on this day. Try another.</p>
            : slots.map((s) => <button key={s} type="button" onClick={() => setSlot(s)} className={pill(s === slot)} aria-pressed={s === slot}>{timeLabel(s)}</button>)}
        </div>
      </div>

      {slot && (
        <div className="card min-w-0 p-5">
          <h2 className="font-ui text-lg font-bold text-ink">{fullWhen(slot, link.minutes)}</h2>
          <p className="mt-1 text-sm text-slate">{kindWords(link.kind)} with {link.displayName}: {link.title}</p>
          <label className="mt-4 block">
            <span className="eyebrow">Anything {name} should know? (optional)</span>
            <textarea value={note} maxLength={BOOK_NOTE_MAX} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What you'd like to talk about"
              className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body text-sm outline-none focus:border-crimson" />
          </label>

          {signedIn && hasProfile ? (
            <button type="button" onClick={book} disabled={!!busy} className="btn-primary mt-4 w-full justify-center !py-3">{busy === "book" ? "Booking…" : "Book this call"}</button>
          ) : (
            <div className="mt-5 rounded-2xl border border-rule bg-paper p-4">
              <p className="font-ui text-sm font-semibold text-ink">{needsAccount ? "One step to finish your account" : "Continue to book"}</p>
              <label className="mt-3 flex items-start gap-3 text-sm text-ink">
                <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); if (e.target.checked) store()?.setItem(CONSENT_KEY, String(Date.now())); else store()?.removeItem(CONSENT_KEY); }} className="mt-1" />
                <span>
                  I agree that #NotesApp will create an account for me if I don&apos;t have one. I&apos;m 18 or older and accept the{" "}
                  <a href="/terms" target="_blank" className="text-crimson underline">Terms of Service</a> and{" "}
                  <a href="/privacy" target="_blank" className="text-crimson underline">Privacy Policy</a>.
                </span>
              </label>
              {needsAccount ? (
                <button type="button" disabled={!agreed || !!busy} onClick={() => user && finishAccount(user)} className="btn-primary mt-4 w-full justify-center !py-3 disabled:opacity-50">{busy === "account" ? "Making your account…" : "Finish and continue"}</button>
              ) : (
                <>
                  <SocialSignIn className="mt-4" locked={!agreed || !!busy} onTry={remember} onSignedIn={onSignedIn} />
                  {!agreed && <p className="mt-2 text-xs text-slate">Tick the box above to continue with Google or LinkedIn.</p>}
                  {busy === "account" && <p className="mt-2 text-sm text-slate">Making your account…</p>}
                  <p className="mt-4 text-xs text-slate">
                    Have a #NotesApp password?{" "}
                    <Link href={`/login?next=${encodeURIComponent(`${BOOK_PATH}/${link.username}`)}`} onClick={remember} className="font-semibold text-crimson">Sign in</Link> and you&apos;ll come back here.
                  </p>
                </>
              )}
            </div>
          )}
          {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
        </div>
      )}
      <p className="text-left text-xs text-slate">Free to book on <a href={`https://${host}`} className="text-crimson">#NotesApp</a>. Want your own booking link? <Link href="/profile/book-a-call" className="text-crimson underline">Make one</Link>.</p>
    </div>
  );
}
