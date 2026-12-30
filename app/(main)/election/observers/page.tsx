import type { Metadata } from "next";
import ObserverPortal from "@/components/observers/ObserverPortal";

// Not listed until enrolment opens: remove `robots` then (docs/ELECTION_OBSERVERS.md "Opening it").
export const metadata: Metadata = {
  title: "Report the election live with #NotesApp",
  description: "Accredited election observers: enrol to report #NigeriaDecides2027 live from your area on notesapp.name.ng.",
  robots: { index: false },
};
export default function Page() {
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">#NigeriaDecides2027</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink">Report the election live</h1>
      <p className="mt-3 text-slate">For accredited observers, aged 18 or over. We&apos;ll check your phone with you, train you and call you up on the day. #NotesApp isn&apos;t INEC, and this isn&apos;t INEC recruitment. Enrolling doesn&apos;t mean you&apos;ve been chosen.</p>
      <div className="mt-6"><ObserverPortal /></div>
    </div>
  );
}
