"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import { DEPT_LABEL, type Dept } from "@/lib/admin-access";
import { DOC_CATEGORIES } from "@/lib/staff-ops";
import { libraryPlace } from "@/lib/staff-hub";
import type { PageDoc } from "@/lib/staff-ops-server";

// "From the staff library" on the staff pages it matters to (lib/staff-hub.ts LIBRARY_PLACES; owner, 22 Dec 2026): up to four files that
// belong on this page and that this person may open, those still to confirm first. Nothing shows where no file fits. AdminShell puts it
// under each page; the dashboard and the board place it near the top themselves, with `here`.
const TOP = ["/admin", "/admin/team"];
const kind = (k: string) => DOC_CATEGORIES.find((c) => c.key === k)?.label.split(" (")[0] ?? "File";

export default function LibraryPanel({ here = false, className = "" }: { here?: boolean; className?: string }) {
  const pathname = usePathname();
  const { user, access } = useAdminAuth();
  const [docs, setDocs] = useState<{ path: string; list: PageDoc[] } | null>(null);
  const on = !!libraryPlace(pathname) && here === TOP.includes(pathname);
  useEffect(() => {
    if (!on || !user || !access) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/admin/staff-library?page=${encodeURIComponent(pathname)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        if (live && r.ok) setDocs({ path: pathname, list: (await r.json()).docs ?? [] });
      } catch { /* the page works without it */ }
    })();
    return () => { live = false; };
  }, [on, user, access, pathname]);
  if (!on || !docs?.list.length || docs.path !== pathname) return null;
  return (
    <section aria-labelledby="library-panel" className={`card p-4 ${className}`} data-library-panel="">
      <div className="flex items-center justify-between gap-3">
        <h2 id="library-panel" className="font-ui text-sm font-bold text-ink">From the staff library</h2>
        <Link href="/admin/team/library" className="text-xs text-crimson underline">All files</Link>
      </div>
      <ul className="mt-2 divide-y divide-rule">
        {docs.list.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block text-sm text-ink">{d.title}</span>
              <span className="block text-xs leading-4 text-slate">{kind(d.category)} · {d.scope === "all" ? "for everyone" : d.scope === "personal" ? "for you" : d.depts.map((x) => DEPT_LABEL[x as Dept] ?? x).join(", ")} · version {d.version}</span>
            </span>
            <Link href={`/admin/team/library?doc=${encodeURIComponent(d.id)}`} aria-label={`${d.toConfirm ? "Read and confirm" : "Open"} ${d.title}`}
              className={`shrink-0 rounded-full px-3 py-1 font-ui text-xs font-semibold ${d.toConfirm ? "bg-crimson text-paper hover:bg-crimson-bright" : "border border-rule text-ink hover:border-crimson"}`}>{d.toConfirm ? "Read and confirm" : "Open"}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
