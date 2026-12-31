"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { accessFromClaims, canReviewHiring } from "@/lib/admin-access";
import type { RolePage } from "@/lib/careers";
import { HowItsRead } from "@/components/jobs/HowItsRead";
import { APPLICATION_NOTE, NO_NANA_TEXT } from "@/lib/shortlist";
import { useTurnstile } from "@/components/Turnstile";

// Applying for a role with your NotesApp account (lib/careers-server.ts apply): a short note, links, optional phone and city, and consent.
// The same form on Careers and on NotesJob (page: where to come back to after signing in). Someone who reviews hiring sends a test application instead, said here before they send it.
export default function ApplyForm({ roleId, roleTitle, consentText, futureText, page = "careers", question = "Why this role, and what would you bring to it?" }: { roleId: string; roleTitle: string; consentText: string; futureText: string; page?: RolePage; question?: string }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [coverNote, setCoverNote] = useState("");
  const [links, setLinks] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [consent, setConsent] = useState(false);
  const [futureRoles, setFutureRoles] = useState(false);
  const [noNana, setNoNana] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [reviewer, setReviewer] = useState(false);
  const check = useTurnstile("careers-apply");
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (!user) { setReviewer(false); return; }
    user.getIdTokenResult().then((t) => setReviewer(canReviewHiring(accessFromClaims(t.claims)))).catch(() => setReviewer(false));
  }, [user]);
  const field = "mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

  if (user === undefined) return <p className="mt-4 text-sm text-slate">Loading…</p>;
  if (!user) {
    const next = encodeURIComponent(`/${page}/${roleId}`);
    return (
      <div className="mt-4 text-sm text-ink">
        <p>You apply with your NotesApp account, so we can reply to you here and see your public profile if you choose to share it.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/login?next=${next}`} className="rounded-full bg-crimson px-5 py-2 font-ui text-sm font-semibold text-paper">Sign in to apply</Link>
          <Link href={`/signup?next=${next}`} className="rounded-full border border-rule px-5 py-2 font-ui text-sm font-semibold">Create an account</Link>
        </div>
      </div>
    );
  }
  if (done) return reviewer
    ? <p className="mt-4 text-sm text-green-700" role="status">Your test application for {roleTitle} is in. Review it in <Link href="/admin/team/hr" className="underline">Team hub → Nana-HR &amp; hiring</Link>, follow it as the applicant in <Link href="/profile/applications" className="underline">Your job search</Link>, and clear it in the team hub when you&apos;re done.</p>
    : <p className="mt-4 text-sm text-green-700" role="status">Thank you. Your application for {roleTitle} is in. A person reads every application, and we&apos;ll tell you either way in your NotesApp notifications.</p>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!check.ready) { setError(check.waitMessage); return; }
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/careers/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` },
        body: JSON.stringify({ roleId, coverNote, links: links.split("\n"), phone, city, consent, futureRoles, noNana, ...check.field }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't send your application");
      setDone(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn't send your application"); }
    finally { setBusy(false); check.reset(); }
  }
  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 text-sm">
      {reviewer && <p className="rounded-xl border border-rule bg-paper p-3 text-xs text-ink">You review hiring for #NotesApp, so this goes in as a <strong>test application</strong>. It&apos;s marked Test in the team hub, isn&apos;t counted with real applicants, its bells come only to you, and you can clear it when you&apos;re done.</p>}
      <label>{question}<textarea required rows={7} minLength={40} maxLength={4000} value={coverNote} onChange={(e) => setCoverNote(e.target.value)} className={field} /></label>
      <label>Links to your work (one per line, https)<textarea rows={3} value={links} onChange={(e) => setLinks(e.target.value)} className={field} placeholder="https://www.linkedin.com/in/…" /></label>
      <label>Phone (optional)<input value={phone} onChange={(e) => setPhone(e.target.value)} className={field} /></label>
      <label>City (optional)<input value={city} onChange={(e) => setCity(e.target.value)} className={field} /></label>
      <HowItsRead lines={APPLICATION_NOTE("#NotesApp")} />
      <label className="flex items-start gap-2 text-xs text-slate"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" required /> <span>{consentText}</span></label>
      <label className="flex items-start gap-2 text-xs text-slate"><input type="checkbox" checked={futureRoles} onChange={(e) => setFutureRoles(e.target.checked)} className="mt-0.5" /> <span>{futureText}</span></label>
      <label className="flex items-start gap-2 text-xs text-slate"><input type="checkbox" checked={noNana} onChange={(e) => setNoNana(e.target.checked)} className="mt-0.5" /> <span>{NO_NANA_TEXT}</span></label>
      {check.box}
      {error && <p className="text-red-700" role="alert">{error}</p>}
      <button disabled={busy || !consent} className="rounded-full bg-crimson px-5 py-2 font-ui text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Sending…" : reviewer ? "Send a test application" : "Send my application"}</button>
    </form>
  );
}
