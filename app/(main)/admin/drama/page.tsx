"use client";

import { useAdminAuth } from "@/lib/useAdminAuth";
import DramaSeedsCard from "@/components/admin/DramaSeedsCard";

// Admin → NotesDrama (owner, 14 Dec 2026: "So it can host general analytics as well as settings... same with other content products").
// One page per content product under Content. Its first section is Seeds (components/admin/DramaSeedsCard.tsx, lib/drama-seeds.ts):
// long dramas loaded as one show in seasons. Super admins and the owner.
export default function AdminDramaPage() {
  const { user, loading } = useAdminAuth();
  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  return (
    <section className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="font-display text-4xl">NotesDrama</h1>
      <p className="mt-2 text-sm text-slate">Running NotesDrama on #NotesApp.</p>
      <DramaSeedsCard user={user} />
    </section>
  );
}
