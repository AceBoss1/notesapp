"use client";
// The page a flying phone opens from the producer's QR code: get the screen-sharing app, set it up with one tap (or copy the two lines by
// hand), start it, then fly. It says when the picture is arriving and when it's on air. Nothing is sent by this page itself: a phone's
// browser can't share the screen, so the app does it (lib/studio-feeds-server.ts).
import { useCallback, useEffect, useState } from "react";
import type { FeedPage } from "@/lib/studio-feeds-server";
import { LARIX, larixLink } from "@/lib/whip";

const card = "rounded-2xl border border-line bg-card p-4";
const big = "block w-full rounded-full px-5 py-3 text-center font-ui text-sm font-bold";

// DJI Fly's own livestream (RTMP). The menu names are DJI's, as its app shows them in 2026.
function DjiSteps({ v, copied, copy }: { v: FeedPage; copied: string; copy: (what: string, text: string) => void }) {
  return (
    <ol className="space-y-3">
      <li className={card}>
        <p className="font-ui font-bold">1. Copy this address</p>
        {v.address ? <><p className="mt-2 break-all rounded-xl bg-ink/[0.05] px-3 py-2 font-mono text-sm" data-rtmp>{v.address}</p>
          <button type="button" onClick={() => copy("rtmp", v.address!)} className={`${big} mt-3 bg-crimson text-white`}>{copied === "rtmp" ? "Copied" : "Copy the address"}</button></>
          : <p className="mt-1 text-sm text-muted">Our server for DJI drones is off or starting. This page shows the address when it&apos;s on.</p>}
      </li>
      <li className={card}>
        <p className="font-ui font-bold">2. Paste it in DJI Fly</p>
        <p className="mt-1 text-sm text-muted">Open the camera view and tap the three dots at the top right. Choose <b>Transmission</b>, <b>Live Streaming Platforms</b>, then <b>RTMP</b>, and paste the address.</p>
        <p className="mt-2 text-sm text-muted">Pick <b>720p</b> and the <b>lower</b> speed: it holds up better on mobile data. Then tap <b>Start Livestream</b>.</p>
      </li>
      <li className={card}>
        <p className="font-ui font-bold">3. Check it, then fly</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Come back here before take-off: the line at the top says when your picture is arriving.</li>
          <li>The DJI RC, the first controller with a screen, can&apos;t livestream. The RC 2 and RC Pro need Wi-Fi, a microphone plugged in, and the address typed by hand.</li>
          <li>The drone still records to its own card.</li>
        </ul>
      </li>
    </ol>
  );
}

export function FeedPhoneView({ v, ios, err }: { v: FeedPage | null; ios: boolean; err: string }) {
  const [copied, setCopied] = useState("");
  const copy = (what: string, text: string) => void navigator.clipboard?.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(""), 2000); }).catch(() => {});
  if (err) return <div className={card} role="alert"><p className="font-ui text-lg font-bold">This link has ended</p><p className="mt-1 text-sm text-muted">{err}</p></div>;
  if (!v) return <p className="text-sm text-muted">Opening…</p>;
  const rows: [string, string, string][] = [["Address", v.url, "url"], ["Code", v.key, "key"]];
  return (
    <div className="space-y-3" data-feed-phone>
      <div>
        <p className="font-ui text-xs font-bold uppercase tracking-widest text-crimson">{v.label}</p>
        <h1 className="mt-1 text-2xl font-bold">{v.kind === "dji" ? "Send your drone's picture" : "Send this phone's screen"}</h1>
        <p className="mt-1 text-sm text-muted">To the producers of {v.title}. They trim it and choose when it goes on air.</p>
      </div>
      <p className={`rounded-xl px-4 py-3 font-ui text-sm font-bold ${v.onAir && v.state === "on" ? "bg-[#C70F27] text-white" : v.state === "on" ? "bg-green-100 text-green-900" : v.state === "lost" ? "bg-[#FFF4D6] text-ink" : "bg-ink/[0.06]"}`} role="status" data-feed-state={v.state}>
        {v.state === "on" ? (v.onAir ? "● ON AIR. Everyone watching sees this picture." : "✓ Your picture is arriving. Fly as usual.") : v.state === "lost" ? v.kind === "dji" ? "The picture stopped. Start the livestream in DJI Fly again; it comes back to the same place." : "The picture stopped. Press Start in the app again; it comes back to the same place." : "Waiting for your picture"}
      </p>
      {v.kind === "dji" ? <DjiSteps v={v} copied={copied} copy={copy} /> : <ol className="space-y-3">
        <li className={card}>
          <p className="font-ui font-bold">1. Get the free app on this phone</p>
          <p className="mt-1 text-sm text-muted">Larix Screencaster, from Softvelum. The free version sends {LARIX.freeMinutes} minutes at a time; its paid version has no limit.</p>
          <a href={ios ? LARIX.iphone : LARIX.android} target="_blank" rel="noreferrer" className={`${big} mt-3 bg-ink/10`}>{ios ? "Open the App Store" : "Open Google Play"}</a>
        </li>
        <li className={card}>
          <p className="font-ui font-bold">2. Set it up</p>
          <a href={larixLink({ url: v.url, key: v.key, name: v.label, kbps: v.kbps, fps: v.fps, height: v.height })} className={`${big} mt-3 bg-crimson text-white`} data-open-larix>Set up the app</a>
          <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Nothing happened, or using another app</summary>
            <p className="mt-2 text-muted">In the app, add a connection of the type WebRTC (WHIP), video only, H.264, and paste these:</p>
            {rows.map(([t, x, k]) => (
              <div key={k} className="mt-2 flex items-center gap-2 rounded-xl bg-ink/[0.05] px-3 py-2"><span className="min-w-0 flex-1"><b className="block text-xs">{t}</b><span className="block break-all font-mono text-xs">{x}</span></span>
                <button type="button" onClick={() => copy(k, x)} className="shrink-0 rounded-full bg-ink px-3 py-1.5 font-ui text-xs font-bold text-white dark:bg-white dark:text-ink">{copied === k ? "Copied" : "Copy"}</button></div>
            ))}
          </details>
        </li>
        <li className={card}>
          <p className="font-ui font-bold">3. Start it, then fly</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Switch on Do Not Disturb. Messages that pop up would be seen.</li>
            <li>Press Start in the app and allow it to share the whole screen.</li>
            <li>Open the drone&apos;s app, hide what it lets you hide, and hold the phone sideways.</li>
            <li>Keep mobile data on. A drone&apos;s own Wi-Fi has no internet, so if the phone asks, choose to stay on that Wi-Fi and use mobile data too.</li>
            <li>Before take-off, come back here: the line at the top says when your picture is arriving.</li>
          </ul>
        </li>
      </ol>}
      <p className="px-1 text-xs text-muted">Keep this link to yourself: whoever has it can send a picture to the producers. It stops when the live ends. No sound is used.</p>
    </div>
  );
}

export default function FeedPhone({ code }: { code: string }) {
  const [v, setV] = useState<FeedPage | null>(null), [err, setErr] = useState(""), [ios, setIos] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/studio/feed?key=${encodeURIComponent(code)}`, { cache: "no-store" }), j = await r.json();
      if (r.ok) { setV(j); setErr(""); } else if (r.status === 404 || r.status === 410) setErr(j.error);
    } catch { /* no signal for a moment: what's shown stays */ }
  }, [code]);
  useEffect(() => { setIos(/iPhone|iPad|iPod/.test(navigator.userAgent)); void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 6_000); return () => clearInterval(t); }, [load]);
  return <FeedPhoneView v={v} ios={ios} err={err} />;
}
