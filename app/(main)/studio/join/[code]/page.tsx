import type { Metadata } from "next";
import CrewJoin from "@/components/studio/CrewJoin";

// A private link: never listed, and its preview in WhatsApp says nothing about who sent it.
export const metadata: Metadata = { title: "Join a reporting team", description: "A private link to join a show's team on #NotesApp.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { code: string } }) {
  return <div className="mx-auto max-w-lg px-4 py-10"><CrewJoin code={params.code} /></div>;
}
