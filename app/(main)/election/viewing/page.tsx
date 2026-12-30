import type { Metadata } from "next";
import CentrePage from "@/components/viewing/CentrePage";

// Not listed until sign-up opens: remove `robots` then (docs/VIEWING_CENTRES.md "Opening it").
export const metadata: Metadata = {
  title: "Host a viewing centre for #NigeriaDecides2027",
  description: "Show Nigeria's 2027 elections live on a big screen where you are, and let people there join in, with #NotesApp.",
  robots: { index: false },
};
export default function Page() {
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">#NigeriaDecides2027</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink">Host a viewing centre</h1>
      <p className="mt-3 text-slate">Bring people together to watch Nigeria&apos;s elections live on a big screen, and let those who want to join in. For halls, churches, restaurants and community groups. It&apos;s free.</p>
      <div className="mt-6"><CentrePage /></div>
    </div>
  );
}
