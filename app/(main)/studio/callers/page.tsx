import type { Metadata } from "next";
import Link from "@/components/IntentLink";
import CallersTry from "@/components/studio/CallersTry";

export const metadata: Metadata = {
  title: "Callers and reporters in Media Studio Pro",
  description: "Take callers on your live on #NotesApp: a waiting line, reporters you can call up, private links for volunteers, WhatsApp calls, a phone line and a drone's picture, all into one studio.",
};
// /studio/callers: the screens a caller, a volunteer and the call phone see, to try with sample people (components/studio/CallersTry.tsx).
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">Media Studio Pro</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink sm:text-5xl">Bring anyone into your live</h1>
      <p className="mt-3 max-w-2xl text-slate">Viewers call in and wait their turn. Your own reporters send updates, and a producer rings them when it&apos;s their moment. Each can come in with video, sound, or both. Try the screens below with sample people, or <Link href="/studio?pro=1" className="font-semibold text-crimson underline">open the studio</Link> and tap <b>Callers</b>.</p>
      <div className="mt-10"><CallersTry /></div>
    </div>
  );
}
