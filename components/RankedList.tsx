import Link from "@/components/IntentLink";
import type { ReactNode } from "react";

// The numbered list on Trending (Moda redesign): a big serif position, a preview picture, the title, a line under it, and the count.
// note: a line shown above the row, where a trending list by place moves on to a wider place (lib/place-boards.ts nearTrending).
export type RankedRow = { key: string; href: string; title: string; sub?: ReactNode; count: number; unit?: string; image?: string; note?: string };
export default function RankedList({ rows, start = 1 }: { rows: RankedRow[]; start?: number }) {
  return (
    <ol className="overflow-hidden rounded-2xl border border-rule bg-card px-4 sm:px-6">
      {rows.map((r, i) => (
        <li key={r.key} className="border-b border-rule last:border-b-0">
          {r.note && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[15px] text-ink sm:text-[13px]">{r.note} ↓</p>}
          <Link href={r.href} className="group flex items-center gap-4 py-5 sm:gap-6 sm:py-4">
            <span className="w-7 shrink-0 text-center font-display text-[2rem] leading-none text-crimson-bright sm:text-2xl">{start + i}</span>
            {r.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={r.image} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl object-cover sm:h-14 sm:w-20" />
              : <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-crimson/[0.07] font-display text-2xl text-crimson sm:h-14 sm:w-20">{r.title.trim()[0] ?? "·"}</span>}
            <span className="min-w-0 flex-1">
              <span className="block font-ui text-[17px] font-semibold leading-snug text-ink group-hover:text-crimson sm:text-[15px]">{r.title}</span>
              {r.sub && <span className="mt-1.5 block truncate text-[15px] text-slate sm:mt-0.5 sm:text-xs">{r.sub}</span>}
            </span>
            <span className="shrink-0 font-mono text-[15px] text-ink/80 sm:text-xs sm:text-slate">{r.count.toLocaleString("en-GB")}<span className="hidden sm:inline"> {r.unit ?? "views"}</span></span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
