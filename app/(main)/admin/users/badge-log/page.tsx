"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { useAdminCall } from "@/lib/useAdminCall";
import { logLine, type BadgeLogEntry, type LoggedBadge } from "@/lib/badge-log";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" });

// Admin → Badge log (lib/badge-log.ts): every gold and maroon ✔ given, removed, renewed or lapsed, every gold application decision and
// every Dojah identity check, newest first, with who did it. Anyone who opens Users (Customer care, Trust & safety, Finance, Legal).
// Badges given before the log started show on each member's panel, from older records.
export default function AdminBadgeLogPage() {
  const { user, loading } = useAdminAuth();
  const call = useAdminCall(user, "/api/admin/members");
  const [log, setLog] = useState<BadgeLogEntry[] | null>(null);
  const [members, setMembers] = useState<Record<string, { username: string; displayName: string }>>({});
  const [badge, setBadge] = useState<"" | LoggedBadge>("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    call(undefined, "?badgeLog=1").then((j) => { setLog(j.log); setMembers(j.members ?? {}); }).catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the log"));
  }, [user, call]);

  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  const shown = (log ?? []).filter((e) => !badge || e.badge === badge);
  return (
    <section className="mx-auto max-w-4xl px-4 py-14">
      <Link href="/admin/users" className="font-ui text-sm text-crimson">← Users</Link>
      <h1 className="mt-2 font-display text-4xl">Badge log</h1>
      <p className="mt-2 text-sm text-slate">Who gave or removed each gold and maroon ✔, who decided each gold application, and what Dojah&apos;s identity checks found. Badges given before this log started show on each member&apos;s panel in Users, from older records, or as &ldquo;admin not recorded&rdquo; where nothing says who.</p>
      <div className="mt-6 flex gap-2 font-ui text-xs">
        {(["", "gold", "maroon"] as const).map((b) => (
          <button key={b || "all"} type="button" onClick={() => setBadge(b)} className={`rounded-full border px-3 py-1 font-semibold ${badge === b ? "border-crimson bg-crimson text-paper" : "border-rule text-ink"}`}>{b === "" ? "All" : b === "gold" ? "Gold" : "Maroon"}</button>
        ))}
      </div>
      {error && <p className="mt-4 text-sm text-crimson" role="alert">{error}</p>}
      {!log ? <p className="mt-6 text-sm text-slate">Loading…</p> : shown.length === 0 ? <p className="mt-6 text-sm text-slate">Nothing logged yet.</p> : (
        <ul className="mt-6 divide-y divide-rule rounded border border-rule font-ui text-sm">
          {shown.map((e) => {
            const m = members[e.uid];
            return (
              <li key={e.id} className="p-3">
                <p className="text-ink">{m?.username ? <Link href={`/admin/users?member=${encodeURIComponent(e.uid)}`} className="font-semibold text-crimson">{m.displayName || `@${m.username}`}</Link> : <span className="font-mono text-xs">{e.uid}</span>}: {logLine(e)}</p>
                <p className="text-xs text-slate">{when(e.at)}{e.note ? ` · ${e.note}` : ""}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
