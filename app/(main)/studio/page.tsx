import type { Metadata } from "next";
import Link from "@/components/IntentLink";
import StudioDemo from "@/components/studio/StudioDemo";

export const metadata: Metadata = {
  title: "Media Live Studio PRO by NotesApp (MLS PRO)",
  description: "Media Live Studio PRO by NotesApp (MLS PRO): a broadcast studio for your live on #NotesApp, with a stage, layouts, backstage guests, your logo, a lower third, a scrolling ticker, subtitles, viewers' comments on air, intro and outro clips, and roles for your team.",
};

// /studio: what Media Live Studio PRO (formerly Notes Live Studio) is, with the real studio to try: the programme picture, the layouts,
// backstage, the controls and the sidebar (nothing here is sent anywhere). docs/NOTES_LIVE_STUDIO.md.
export default function Page({ searchParams }: { searchParams?: { pro?: string } }) {
  const pro = searchParams?.pro === "1";
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-10 sm:px-6">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">MLS PRO by NotesApp</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink sm:text-5xl">Your live, with a professional finish</h1>
      <p className="mt-3 max-w-2xl text-slate"><b className="text-ink">Media Live Studio PRO by NotesApp</b> (MLS PRO) is a studio like the big broadcast tools, inside your live: the stage in the middle, layouts under it, your guests backstage, and banners, brand and comments in the sidebar. Go live with the studio and everyone watching sees your logo, a lower third with the headline and the speaker&apos;s name, a scrolling ticker, subtitles and viewers&apos; comments on air. Play an intro, an outro or a clip in between. Give your team roles: an editor runs the graphics, moderators choose the comments.</p>
      <p className="mt-2 max-w-2xl text-sm text-slate">It&apos;s open to every host: start a live, then tap <b>🎬 MLS PRO</b>. Your live&apos;s cameras and sound can also go out to Facebook, YouTube or another stream address with your own stream key; the studio&apos;s graphics aren&apos;t sent there yet, and LinkedIn Live isn&apos;t connected. <Link href="/lives/start" className="font-semibold text-crimson underline">Go live</Link> · <Link href="/help" className="font-semibold text-crimson underline">Help</Link></p>
      <p className="mt-2 max-w-2xl text-sm text-slate">Try it below: press <b>Go live</b>, pick a layout, bring Kwame on stage, show a comment, or turn your camera on (it stays on this screen).</p>
      <p className="mt-2 max-w-2xl text-sm text-slate">{pro
        ? <>MLS PRO multi-camera mode: up to 9 cameras on air and 12 backstage, phones joining as cameras by QR code, and Preview then <b>TAKE</b> to change who is on air. <Link href="/studio" className="font-semibold text-crimson underline">Back to the studio</Link></>
        : <>Running a wedding, a service or a match with several cameras? <Link href="/studio?pro=1" className="font-semibold text-crimson underline">Try MLS PRO multi-camera mode</Link>: 9 on air, 12 backstage, phone cameras by QR and Preview/Take.</>}</p>
      <div className="mt-6"><StudioDemo key={pro ? "pro" : "studio"} pro={pro} /></div>
      <div className="mx-auto mt-10 grid max-w-6xl gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Host", "Starts the live, switches the studio on, names the editors and moderators, and can do everything they can."],
          ["Editor", "Runs the picture: layout, logo, lower third, ticker, subtitles, clips and the sponsor spot."],
          ["Moderator", "Looks after the chat and puts viewers' comments on air, or lines them up in the queue."],
          ["Guest", "On stage with the host, with a microphone and, when the host allows it, a camera or a shared screen."],
          ["Viewer", "Watches, comments, likes, shares and sends gifts. A comment may be chosen for the air."],
        ].map(([t, b]) => <div key={t}><h2 className="font-ui text-sm font-bold text-ink">{t}</h2><p className="mt-1 text-sm text-slate">{b}</p></div>)}
      </div>
    </div>
  );
}
