"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { canPublish } from "@/lib/users";
import { deleteNote } from "@/lib/firestore-notes";
import { api } from "@/lib/moments-client";
import type { MyEntry } from "@/lib/my-journal-server";
import { useSelfPublisher } from "@/lib/useSelfPublisher";
import { useMemberships } from "@/lib/useMemberships";
import BecomePublisher from "@/components/BecomePublisher";
import { toMillis } from "@/lib/dates";
import { scheduleLabel } from "@/lib/scheduled-posts";

// A member's own journal: their entries (drafts + published), anything they wrote for an organisation, and the drafts they
// co-author, with write / edit / boost / delete. The list comes from the server (GET /api/write/mine, lib/my-journal-server.ts),
// so it shows even when their publishing plan has ended: their drafts wait here until they publish again.
export default function MyJournalPage() {
  const { user, profile, setProfile } = useSelfPublisher();
  const { orgs } = useMemberships(user);
  const teamOrgs = (orgs || []).filter((o) => o.canPublish);
  const [notes, setNotes] = useState<MyEntry[] | null>(null);
  const [error, setError] = useState("");
  const mayWrite = !!profile && (canPublish(profile) || teamOrgs.length > 0);

  useEffect(() => {
    if (!user) return;
    api<{ entries: MyEntry[] }>("/api/write/mine")
      .then((r) => setNotes(r.entries || []))
      .catch((e) => { setError(e instanceof Error ? e.message : "Couldn't load your entries."); setNotes([]); });
  }, [user]);

  // Who may edit which: their own entries while they can publish; an organisation's while they're still on its team (the edit
  // page checks again); co-authored drafts open in the shared draft page.
  const canEdit = (n: MyEntry) => n.kind === "own" ? !!profile && canPublish(profile) : n.kind === "team" ? (orgs || []).some((o) => o.uid === n.authorUid && o.canPublish) : false;

  async function remove(n: MyEntry) {
    if (!confirm(`Delete “${n.title}”? This can't be undone.`)) return;
    try {
      await deleteNote(n.id);
      setNotes((all) => (all || []).filter((x) => x.id !== n.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete it.");
    }
  }

  const status = (n: MyEntry) => (n.status === "published" ? "Published" : n.publishAt ? `Scheduled for ${scheduleLabel(n.publishAt)}` : n.scheduleError ? "Draft (not published at its time)" : "Draft");
  const list = (rows: MyEntry[]) => (
    <ul className="mt-8 divide-y divide-rule border-y border-rule">
      {rows.map((n) => (
        <li key={n.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate font-ui text-sm font-bold text-ink">{n.title}</p>
            <p className="font-mono text-xs text-slate">
              {n.kind === "team" ? `For ${n.author} · ` : n.kind === "coauthor" ? `Co-author with ${n.author} · ` : ""}{status(n)} · {toMillis(n.date) ? new Date(toMillis(n.date)).toLocaleDateString() : "—"} · 👁 {n.viewCount || 0}
            </p>
          </div>
          <div className="flex shrink-0 gap-4 text-sm font-semibold">
            {n.status === "published" && n.slug && <Link href={`/journals/${n.slug}`} className="text-slate hover:text-ink">View</Link>}
            {n.kind === "coauthor"
              ? n.status !== "published" && <Link href={`/write/${n.id}/shared`} className="text-crimson hover:text-ink">Open the draft</Link>
              : canEdit(n) && <Link href={`/write/${n.id}/edit`} className="text-crimson hover:text-ink">Edit</Link>}
            {n.status === "published" && n.kind === "own" && canEdit(n) && <Link href={`/boost/${n.id}`} className="text-crimson hover:text-ink">Boost</Link>}
            {n.kind !== "coauthor" && canEdit(n) && <button onClick={() => remove(n)} className="text-red-700 hover:text-red-900">Delete</button>}
          </div>
        </li>
      ))}
    </ul>
  );

  if (profile === undefined || orgs === undefined) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  const becomePublisher = <BecomePublisher user={user} profile={profile ?? null} onApplied={() => setProfile((p) => (p ? { ...p, tierRequest: { status: "pending", message: "", requestedAt: new Date().toISOString() } } : p))} />;
  // Not publishing (any more): their entries still show, above the way back to publishing.
  if (!profile || !mayWrite) {
    if (profile && notes === null) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
    if (!profile || !notes || notes.length === 0) return becomePublisher;
    return (
      <>
        <section className="mx-auto max-w-3xl px-4 pt-14 sm:px-6">
          <p className="eyebrow">@{profile.username}</p>
          <h1 className="mt-3 font-display text-4xl text-ink">My journal</h1>
          <p className="mt-3 text-sm text-slate">Your entries are all here. Your account doesn&apos;t include publishing right now, so to edit or publish them, start publishing again below.</p>
          {error && <p className="mt-4 text-sm text-crimson">{error}</p>}
          {list(notes)}
        </section>
        {becomePublisher}
      </>
    );
  }

  return (
    <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">@{profile.username}</p>
          <h1 className="mt-3 font-display text-4xl text-ink">My journal</h1>
        </div>
        <Link href="/write/new" className="btn-primary !px-5 !py-2.5 text-sm">+ New entry</Link>
      </div>
      <p className="mt-3 text-sm text-slate">
        Your published entries appear on your public profile, <Link href={`/u/${profile.username}`} className="text-crimson underline">/u/{profile.username}</Link>.
        List pages refresh within a few minutes.
      </p>
      {error && <p className="mt-4 text-sm text-crimson">{error}</p>}
      {notes === null ? (
        <p className="mt-8 text-sm text-slate">Loading your entries…</p>
      ) : notes.length === 0 ? (
        <p className="mt-8 border border-rule px-4 py-6 text-sm text-slate">You haven't written anything yet — start with your first entry.</p>
      ) : (
        list(notes)
      )}
    </section>
  );
}
