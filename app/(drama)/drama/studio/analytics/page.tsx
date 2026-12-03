import { DramaAnalyticsOverview } from "@/components/drama/DramaAnalytics";

export const metadata = { title: "Analytics", robots: { index: false } };
export default function DramaAnalyticsPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold">Notes<span className="text-[#e2463f]">Drama</span> analytics</h1>
      <p className="mb-6 mt-1 text-sm text-white/60">How your series are watched, unlocked and paid for. Open one for the full picture.</p>
      <DramaAnalyticsOverview />
    </div>
  );
}
