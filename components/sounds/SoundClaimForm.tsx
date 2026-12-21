"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { auth } from "@/lib/firebase";
import { useMember } from "@/lib/member-client";
import { soundPath, songLabel, type Song } from "@/lib/songs";
import { CLAIM_ASK_LABEL, CLAIM_LINKS_MAX, CLAIM_NOTE_MAX, CLAIM_ROLE_LABEL, ClaimError, cleanClaim, type ClaimAsk, type ClaimRole } from "@/lib/original-sounds";

// The claim form for an Original sound (/sounds/<id>/claim): who you are, whether you own the audio or act for the owner, what you'd like
// (the credit, or the sound taken down), links that show it's yours, and a box you tick to say it's true. The team decides on Admin →
// Sounds and answers by email. Signed in, the credit can move to your NotesApp account.
export default function SoundClaimForm({ id }: { id: string }) {
  const { user } = useMember();
  const [song, setSong] = useState<Song | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ClaimRole | "">("");
  const [ask, setAsk] = useState<ClaimAsk | "">("");
  const [links, setLinks] = useState<string[]>([""]);
  const [note, setNote] = useState("");
  const [truthful, setTruthful] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    fetch(`/api/sounds/${encodeURIComponent(id)}?head=1`).then((r) => (r.ok ? r.json() : null)).then((j: { song?: Song } | null) => setSong(j?.song ?? null), () => setSong(null));
  }, [id]);
  useEffect(() => { if (user?.email && !email) setEmail(user.email); }, [user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const raw = { name, email, role, ask, links, note, truthful };
    try { cleanClaim(raw); } catch (x) { setError(x instanceof ClaimError ? x.message : "Check the form."); return; }
    setBusy(true);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      const r = await fetch(`/api/sounds/${encodeURIComponent(id)}/claim`, {
        method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(raw),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't send the claim. Try again.");
      setSent(true);
    } catch (x) {
      setError(x instanceof Error ? x.message : "Couldn't send the claim. Try again.");
    } finally { setBusy(false); }
  };

  if (song === undefined) return <p className="py-16 text-center text-sm text-slate">Loading the sound…</p>;
  if (song === null || !song.original) return <div className="py-16 text-center"><p className="font-display text-2xl text-ink">Sound not found</p><p className="mt-1 text-sm text-slate">Only Original sounds from ClockIt-Na can be claimed here. For anything else, <Link href="/contact" className="font-semibold text-crimson">contact us</Link>.</p></div>;

  if (sent) return (
    <div className="rounded-3xl border border-rule bg-card p-6">
      <h1 className="font-display text-3xl text-ink">Claim sent</h1>
      <p className="mt-2 text-sm text-ink">Thank you. Our team will look at your claim on <b>{songLabel(song)}</b> and answer you at <b>{email}</b>.</p>
      <Link href={soundPath(song.id)} className="mt-4 inline-block font-semibold text-crimson">Back to the sound →</Link>
    </div>
  );

  const field = "mt-1 w-full rounded-2xl border border-rule bg-card px-3.5 py-2.5 text-sm text-ink outline-none focus:border-crimson";
  const choice = (on: boolean) => `flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm ${on ? "border-crimson bg-crimson/5" : "border-rule"}`;
  return (
    <form onSubmit={send} className="space-y-5">
      <div>
        <p className="font-ui text-xs font-bold uppercase tracking-[0.18em] text-crimson">NotesApp Sounds</p>
        <h1 className="mt-1 font-display text-3xl text-ink">Claim a sound</h1>
        <p className="mt-2 text-sm text-slate">
          <Link href={soundPath(song.id)} className="font-semibold text-ink hover:text-crimson">{songLabel(song)}</Link> is an Original sound: the audio of a ClockIt-Na video, credited to the creator who posted it first. If you own this audio, or act for whoever does, tell us and we&apos;ll look into it.
        </p>
        {!user && <p className="mt-2 text-sm text-slate">To have the credit moved to you, <Link href={`/login?next=${encodeURIComponent(`/sounds/${id}/claim`)}`} className="font-semibold text-crimson">sign in</Link> first (or make a free account). You can ask for it to be taken down without one.</p>}
      </div>

      <label className="block text-sm font-semibold text-ink">Your name, or your company&apos;s<input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="name" required /></label>
      <label className="block text-sm font-semibold text-ink">Email we can answer you at<input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" required /></label>

      <fieldset><legend className="text-sm font-semibold text-ink">Who are you?</legend>
        <div className="mt-1.5 grid gap-1.5">{(Object.keys(CLAIM_ROLE_LABEL) as ClaimRole[]).map((k) => (
          <label key={k} className={choice(role === k)}><input type="radio" name="role" checked={role === k} onChange={() => setRole(k)} className="mt-0.5 accent-crimson" />{CLAIM_ROLE_LABEL[k]}</label>
        ))}</div>
      </fieldset>

      <fieldset><legend className="text-sm font-semibold text-ink">What would you like us to do?</legend>
        <div className="mt-1.5 grid gap-1.5">{(Object.keys(CLAIM_ASK_LABEL) as ClaimAsk[]).map((k) => (
          <label key={k} className={choice(ask === k)}><input type="radio" name="ask" checked={ask === k} onChange={() => setAsk(k)} className="mt-0.5 accent-crimson" />
            <span>{CLAIM_ASK_LABEL[k]}<span className="block text-xs text-slate">{k === "credit" ? "It stays in NotesApp Sounds with your name, and its page links to you." : "It stops playing and leaves NotesApp Sounds. Posts keep its name."}</span></span>
          </label>
        ))}</div>
      </fieldset>

      <div>
        <p className="text-sm font-semibold text-ink">Links that show it&apos;s yours</p>
        <p className="text-xs text-slate">Where the audio was first published: Audiomack, Boomplay, Spotify, YouTube, Apple Music, your website…</p>
        {links.map((l, i) => (
          <input key={i} className={field} value={l} placeholder="https://" inputMode="url" maxLength={500} aria-label={`Link ${i + 1}`}
            onChange={(e) => setLinks(links.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
        {links.length < CLAIM_LINKS_MAX && <button type="button" onClick={() => setLinks([...links, ""])} className="mt-1.5 text-sm font-semibold text-crimson">+ Add another link</button>}
      </div>

      <label className="block text-sm font-semibold text-ink">Anything else we should know<textarea className={`${field} min-h-[110px]`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={CLAIM_NOTE_MAX} /></label>

      <label className="flex items-start gap-2.5 text-sm text-ink">
        <input type="checkbox" checked={truthful} onChange={(e) => setTruthful(e.target.checked)} className="mt-0.5 accent-crimson" />
        <span>What I&apos;ve written is true, and I own this audio or act for whoever does.</span>
      </label>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="rounded-full bg-crimson px-6 py-2.5 font-ui text-sm font-bold text-white disabled:opacity-60">{busy ? "Sending…" : "Send the claim"}</button>
    </form>
  );
}
