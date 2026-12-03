import DramaAnalytics from "@/components/drama/DramaAnalytics";

export const metadata = { title: "Analytics", robots: { index: false } };
export default function DramaSeriesAnalytics({ params }: { params: { id: string } }) {
  return <div className="mx-auto max-w-4xl px-4 py-6"><DramaAnalytics id={params.id} /></div>;
}
