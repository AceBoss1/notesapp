"use client";

import ObserversAdmin from "@/components/observers/ObserversAdmin";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Admin → Observers (docs/ELECTION_OBSERVERS.md): Editorial and super admins (lib/admin-access.ts OBSERVER_DEPTS); the API checks again.
export default function AdminObserversPage() {
  const { user } = useAdminAuth();
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-3xl text-ink">Observers</h1>
      <p className="mt-2 text-slate">Accredited observers who want to report the election. You choose people. This page only sorts them and shows what&apos;s missing.</p>
      {user && <ObserversAdmin user={user} />}
    </div>
  );
}
