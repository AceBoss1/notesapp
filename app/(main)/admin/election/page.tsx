"use client";

import ElectionCoveragePanel from "@/components/admin/ElectionCoveragePanel";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Admin → Election coverage (lib/election-coverage.ts): super admins only (lib/admin-access.ts), and the API refuses everyone else.
export default function AdminElectionPage() {
  const { user } = useAdminAuth();
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-3xl text-ink">Election coverage</h1>
      <p className="mt-2 text-slate">Lives, groups and hosts on this list skip the usual limits while it&apos;s on. Only super admins can change it, and every change is kept in a log.</p>
      {user && <ElectionCoveragePanel user={user} />}
    </div>
  );
}
