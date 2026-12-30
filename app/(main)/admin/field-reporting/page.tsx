"use client";

import FieldReportingAdmin from "@/components/academy/FieldReportingAdmin";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Admin → Live Field Reporting (docs/FIELD_REPORTING.md): super admins only (lib/admin-access.ts), and the API refuses everyone else.
export default function AdminFieldReportingPage() {
  const { user } = useAdminAuth();
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-display text-3xl text-ink">Live Field Reporting</h1>
      <p className="mt-2 text-slate">The free course by Emmanuel Adams: his recordings, and the thank-you for volunteers who report.</p>
      {user && <FieldReportingAdmin user={user} />}
    </div>
  );
}
