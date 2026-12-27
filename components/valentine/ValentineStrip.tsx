import Link from "@/components/IntentLink";
import { getAdminDb } from "@/lib/firebase-admin";
import { publicValentine } from "@/lib/valentine-server";
import { dayOf } from "@/lib/valentine";

// One line about the Valentine challenge for the home page, About and the roadmap. Drawn with the page, so it costs the visitor no extra
// request, and it draws nothing at all until the pages are switched on in Admin → Growth → Valentine challenge.
export default async function ValentineStrip({ className = "" }: { className?: string }) {
  const p = await publicValentine(getAdminDb()).catch(() => null);
  if (!p || p.phase === "hidden") return null;
<<<<<<< HEAD
  const s = p.settings;
  const when = p.phase === "soon" ? `Entries open on ${dayOf(s.opensAt)}.` : p.phase === "open" ? `Enter by ${dayOf(s.closesAt)}.` : p.phase === "done" ? "See who won." : `Winners on ${dayOf(s.winnersAt)}.`;
  return (
    <Link href="/valentine" className={`flex flex-wrap items-center justify-center gap-x-2 rounded-xl2 bg-[#2a0a14] px-5 py-3 text-center text-sm text-[#FBF6F2] ${className}`} data-valentine-strip>
      <span>💌 <strong>Love did what?</strong> Tell your love story, good or bad, and win a creator kit.</span><span className="text-[#e8859f]">{when}</span>
=======
  const s = p.settings, soon = p.phase === "teaser";
  const when = soon ? "Coming soon." : p.phase === "soon" ? `Entries open on ${dayOf(s.opensAt)}.` : p.phase === "open" ? `Enter by ${dayOf(s.closesAt)}.` : p.phase === "done" ? "See who won." : `Winners on ${dayOf(s.winnersAt)}.`;
  return (
    <Link href="/valentine" className={`flex flex-wrap items-center justify-center gap-x-2 rounded-xl2 bg-[#2a0a14] px-5 py-3 text-center text-sm text-[#FBF6F2] ${className}`} data-valentine-strip>
      <span>💌 <strong>Love did what?</strong> Tell your love story, good or bad{soon ? "." : ", and win a creator kit."}</span><span className="text-[#e8859f]">{when}</span>
>>>>>>> push/valentine-visible
    </Link>
  );
}
