import type { Metadata } from "next";
import StateDesk from "@/components/studio/StateDesk";

// /studio/state/{live}: a state lead's desk during a live (components/studio/StateDesk.tsx). Only that state's lead can load it.
export const metadata: Metadata = { title: "Your state's desk", description: "For a state's lead during a live on #NotesApp.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { id: string } }) {
  return <div className="mx-auto max-w-xl px-4 py-6 sm:py-10"><StateDesk id={params.id} /></div>;
}
