import type { Metadata } from "next";
import VolunteerPage from "@/components/viewing/VolunteerPage";

export const metadata: Metadata = { title: "Viewing centre volunteer", robots: { index: false, follow: false } };
export default function Page({ params }: { params: { code: string } }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">Viewing centre volunteer</p>
      <div className="mt-3"><VolunteerPage code={params.code} /></div>
    </div>
  );
}
