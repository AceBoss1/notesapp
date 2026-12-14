"use client";

import { useAdminAuth } from "@/lib/useAdminAuth";
import DramaSeedsCard from "@/components/admin/DramaSeedsCard";

// Admin → NotesDrama seeds (components/admin/DramaSeedsCard.tsx, lib/drama-seeds.ts): long dramas loaded as one show in seasons.
// Super admins and the owner.
export default function AdminDramaPage() {
  const { user, loading } = useAdminAuth();
  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  return (
    <section className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="font-display text-4xl">NotesDrama</h1>
      <p className="mt-2 text-sm text-slate">Load a long drama as one show in seasons: every season&apos;s episodes word for word, a cover for each season, and the seasons linked so viewers move from one to the next.</p>
      <DramaSeedsCard user={user} />
    </section>
  );
}
