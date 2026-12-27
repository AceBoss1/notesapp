"use client";

import type { ReactNode } from "react";
import Link from "@/components/IntentLink";
import { firstName } from "@/lib/fans";
import type { FanBoard, FanRow } from "@/lib/fans-server";
import { RankChip, TierChip } from "@/components/fans/FanBadges";
import Avatar from "@/components/Avatar";

// A creator's fans: the podium and places 4 to 99. Drawn once for the Top fans page (components/fans/TopFans.tsx) and for ClockIt-Na's own
// board floating over a live (components/lives/LivePopularity.tsx), so the two always look the same. links: the names open profiles (not
// over a live, which keeps playing). where: "ClockIt-Na" words the empty list for that board.
const POD_BG: Record<number, string> = { 1: "bg-[#FFF4D6]", 2: "bg-[#F1F2F5]", 3: "bg-[#F8E7DA]" };
export default function FanList({ b, links = false, where }: { b: FanBoard; links?: boolean; where?: string }) {
  const fn = firstName(b.creator.displayName);
  if (b.hidden) return <p className="p-6 text-sm text-slate">{fn} keeps their Top fans list private. Fan badges still show next to names in {fn}&apos;s space.</p>;
  if (!b.rows.length) return <p className="p-6 text-sm text-slate">{where ? `No fans on the ${where} list yet. Comments, reactions, shares and gifts on ${where} all count.` : "No fans on the list yet. Subscribing, gifts, comments, reactions and shares all count."}</p>;
  const pod = [2, 1, 3].map((p) => b.rows.find((r) => r.place === p));
  const Row = ({ r, className, children }: { r: FanRow; className: string; children: ReactNode }) => (links ? <Link href={`/u/${r.username}`} className={className}>{children}</Link> : <div className={className}>{children}</div>);
  return (
    <>
      <div className="grid grid-cols-3 items-end gap-2 p-3 sm:gap-3 sm:p-4">
        {pod.map((r, i) => r ? (
          <Row key={r.uid} r={r} className={`min-w-0 rounded-2xl px-1.5 py-3 text-center ${POD_BG[r.place]} ${i === 1 ? "pt-5" : ""}`}>
            <span className="mx-auto block w-fit"><Avatar src={r.avatar} alt={r.displayName} size={i === 1 ? 56 : 42} /></span>
            <b className="mt-1 block truncate font-ui text-sm text-ink">{r.displayName}</b>
            <span className="mt-1 flex flex-col items-center gap-1 [&>span]:whitespace-normal [&>span]:text-center"><RankChip rank={r.badge} />{r.tier && <TierChip tier={r.tier} />}</span>
          </Row>
        ) : <span key={i} />)}
      </div>
      {b.rows.filter((r) => r.place > 3).map((r) => (
        <Row key={r.uid} r={r} className={`flex items-center gap-3 border-t border-rule px-4 py-2.5 ${links ? "hover:bg-paper" : ""}`}>
          <span className="w-7 text-center font-ui font-extrabold text-slate">{r.place}</span>
          <Avatar src={r.avatar} alt={r.displayName} size={36} />
          <span className="min-w-0 flex-1"><b className="block truncate font-ui text-sm text-ink">{r.displayName}</b><span className="flex flex-wrap gap-1"><RankChip rank={r.badge} />{r.tier && <TierChip tier={r.tier} />}</span></span>
          <span className="font-ui font-extrabold text-crimson">{r.points.toLocaleString("en-NG")}</span>
        </Row>
      ))}
    </>
  );
}
