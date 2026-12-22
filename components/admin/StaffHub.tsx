"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { STAFF_ORG_NAME, staffTabs } from "@/lib/staff-hub";

// The staff Team hub's row of tabs (lib/staff-hub.ts STAFF_TABS), the same on the board, the library, Time, Payroll and the newer pages.
export function StaffHubTabs() {
  const pathname = usePathname();
  const { access } = useAdminAuth();
  return (
    <nav aria-label="Team hub" className="mt-6 flex flex-wrap gap-2 border-b border-rule pb-2">
      {staffTabs(access).map((t) => (
        <Link key={t.href} href={t.href} aria-current={pathname === t.href ? "page" : undefined} className={`px-3 py-1.5 text-xs ${pathname === t.href ? "bg-ink text-paper" : "text-ink hover:text-crimson"}`}>{t.label}</Link>
      ))}
    </nav>
  );
}

// "Team hub", the company's name and the tabs, over every page of the hub but the board (which has its own buttons there).
export function StaffHubHead() {
  return (
    <>
      <h1 className="font-display text-4xl text-ink">Team hub</h1>
      <p className="mt-1 text-sm text-slate">{STAFF_ORG_NAME} · our own team</p>
      <StaffHubTabs />
    </>
  );
}

// One view of /api/admin/staff-hub, loaded and saved: the data, a message for each, and `act`, which the shared parts call to save.
export function useStaffHub<T>(view: string) {
  const { user, loading } = useAdminAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(async (u: User) => {
    const r = await fetch(`/api/admin/staff-hub?view=${view}`, { headers: { Authorization: `Bearer ${await u.getIdToken()}` } }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setError(j?.error || "Couldn't load this page. Try again in a moment."); return; }
    setData(j);
  }, [view]);
  useEffect(() => { if (user) void load(user); }, [user, load]);
  const act = useCallback(async (body: Record<string, unknown>, ok: string) => {
    if (!user) return false;
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await fetch("/api/admin/staff-hub", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't save that."); return false; }
      setMsg(ok);
      await load(user);
      return true;
    } catch { setError("Couldn't save that. Check your connection and try again."); return false; } finally { setBusy(false); }
  }, [user, load]);
  return { user, loading, data, error, msg, busy, act };
}

// The frame of a hub page: the head, what went wrong or right, then the page.
export function StaffHubPage({ hub, children }: { hub: { loading: boolean; user: User | null | undefined; data: unknown; error: string; msg: string }; children: React.ReactNode }) {
  if (hub.loading || !hub.user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  return (
    <section className="mx-auto max-w-5xl px-4 pb-14 pt-6 sm:px-6">
      <StaffHubHead />
      {hub.error && <p className="mt-4 text-sm text-crimson" role="alert">{hub.error}</p>}
      {hub.msg && <p className="mt-4 text-sm text-ink" role="status">{hub.msg}</p>}
      {hub.data ? children : !hub.error && <p className="mt-6 text-sm text-slate">Loading…</p>}
    </section>
  );
}
