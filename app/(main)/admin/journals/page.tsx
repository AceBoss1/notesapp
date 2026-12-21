"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { getAllNotes, deleteNote, getPublishedForLog, NoteWithComputed, PublishedFor } from "@/lib/firestore-notes";
import ProductOverview from "@/components/admin/ProductOverview";
import AdItems from "@/components/admin/AdItems";
import ProductSettings from "@/components/admin/ProductSettings";

export default function AdminJournalsPage() {
  const { user, access, loading } = useAdminAuth();
  const [notes, setNotes] = useState<NoteWithComputed[] | null>(null);
  const [error, setError] = useState("");
  // Which admin published a member's entry for them (the admin-only log; empty until the rules that allow it are deployed).
  const [publishedFor, setPublishedFor] = useState<Map<string, PublishedFor>>(new Map());

  async function load() {
    try {
      const all = await getAllNotes({ publishedOnly: false });
      setNotes(all);
      getPublishedForLog().then(setPublishedFor).catch(() => setPublishedFor(new Map()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load journals");
    }
  }

  useEffect(() => {
    if (user) load();
  }, [user]);

  async function handleDelete(id: string, title: string) {
    if (!confirm(`Delete "${title}"? This can't be undone.`)) return;
    await deleteNote(id);
    load();
  }

  if (loading || !user) {
    return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  }

  return (
    <section className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-14">
      <Link
        href="/admin"
        className="block font-ui text-xs font-semibold uppercase tracking-wideish text-crimson-bright"
      >
        ← Dashboard
      </Link>
      <div className="mt-6 flex items-center justify-between border-b-2 border-ink pb-4">
        <div>
          <p className="eyebrow">#NotesApp Admin</p>
          <h1 className="font-display text-4xl mt-2">Journals</h1>
        </div>
        <div className="flex gap-3">
          <Link
            href="/admin/journals/new"
            className="bg-crimson text-paper font-ui font-semibold px-5 py-2.5 hover:bg-crimson-deep hover:text-paper transition-colors"
          >
            + New Journal Entry
          </Link>
          <button
            onClick={() => signOut(auth)}
            className="border border-rule px-5 py-2.5 font-ui text-sm hover:border-crimson"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Admin → Content → Journals: the numbers and settings for journals (v0.236.0), then every entry below */}
      <ProductOverview user={user} product="journals" />
      <AdItems user={user} kind="post" />
      <ProductSettings user={user} access={access}
        none="Journals have no admin switches. Who reads a premium entry is set on the entry itself, when you write or edit it."
        elsewhere={[
          { href: "/admin/topics", label: "Topics", note: "subtopics members created from Nana's suggestions, to rename or remove" },
          { href: "/admin/content-checks", label: "Content checks", note: "AI checks on new journals, and the review queue (Trust & safety)" },
          { href: "/admin/digest", label: "Monthly digest", note: "the monthly email that sends members the month's journals (super admins)" },
        ]} />

      <h2 className="mt-12 font-display text-2xl">Every entry</h2>
      {error && <p className="mt-6 text-sm text-red-700">{error}</p>}

      {!notes ? (
        <p className="mt-8 text-slate">Loading notes…</p>
      ) : notes.length === 0 ? (
        <p className="mt-8 text-slate">
          No journal entries yet. Write the first one below — this list
          is the exact same content that shows up in Precheks' own
          Notes admin, since both apps share one Firestore database.
        </p>
      ) : (
        <div className="mt-8 divide-y divide-rule">
          {notes.map((n) => (
            <div
              key={n.id}
              className="flex items-center justify-between py-4"
            >
              <div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 ${
                      n.status === "published"
                        ? "bg-crimson/10 text-crimson-bright"
                        : "bg-slate/10 text-slate"
                    }`}
                  >
                    {n.status}
                  </span>
                  <p className="font-ui font-semibold text-ink">{n.title}</p>
                </div>
                <p className="text-xs text-slate mt-1 font-mono">
                  /{n.slug} · {n.author}{n.authorUsername ? ` (@${n.authorUsername})` : ""}
                </p>
                {publishedFor.get(n.id) && (
                  <p className="text-xs text-slate mt-0.5">
                    Published for them by {publishedFor.get(n.id)!.byName || "an admin"} on {new Date(publishedFor.get(n.id)!.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                )}
              </div>
              <div className="flex gap-4 flex-shrink-0">
                <Link
                  href={`/admin/journals/${n.id}/edit`}
                  className="font-ui text-sm font-semibold text-crimson-bright hover:text-ink"
                >
                  Edit
                </Link>
                <button
                  onClick={() => handleDelete(n.id, n.title)}
                  className="font-ui text-sm font-semibold text-red-700 hover:text-red-900"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
