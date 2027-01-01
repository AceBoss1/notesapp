"use client";

// Admin → Where people are (lib/visit-places.ts): visitors, members, customers, engagers and viewers by country, state or region, and city.
import { useState } from "react";
import { useAdminAuth } from "@/lib/useAdminAuth";
import WherePanel from "@/components/analytics/WherePanel";
import PlaceSwitches from "@/components/admin/PlaceSwitches";

const RANGES = [7, 30, 90] as const;

export default function AdminPlacesPage() {
  const { user, loading } = useAdminAuth();
  const [days, setDays] = useState<number>(30);
  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  return (
    <section className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl text-ink">Where people are</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate">Where visits, members, customers, engagers and viewers come from. Visits are estimated from the internet address and counted from the day this started; members&apos; places are the ones they saved.</p>
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Period">
          {RANGES.map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
              className={`rounded-full border px-3 py-1.5 font-ui text-[13px] font-semibold ${days === d ? "border-ink bg-ink text-paper" : "border-rule bg-card text-ink"}`}>{d} days</button>
          ))}
        </div>
      </div>
      <div className="mt-6"><WherePanel mode="admin" user={user} days={days} /></div>
      <PlaceSwitches user={user} />
    </section>
  );
}
