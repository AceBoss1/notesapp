"use client";

import CentresAdmin from "@/components/viewing/CentresAdmin";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Admin → Viewing centres (docs/VIEWING_CENTRES.md): Editorial and super admins (lib/admin-access.ts OBSERVER_DEPTS); the API checks again.
export default function AdminViewingPage() {
  const { user } = useAdminAuth();
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-3xl text-ink">Viewing centres</h1>
      <p className="mt-2 text-slate">Places that show the election live on a big screen. Approve a centre once you&apos;ve seen its room and the venue&apos;s yes.</p>
      {user && <CentresAdmin user={user} />}
    </div>
  );
}
