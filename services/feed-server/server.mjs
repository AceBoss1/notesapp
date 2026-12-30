// The feed server (docs/DRONE_FEED_SERVER.md): DJI Fly and other apps that can only stream to an RTMP address send here, and the picture goes
// on to a Media Studio Pro live, backstage, untouched. It keeps nothing: no picture is stored, and a key is only ever passed to NotesApp.
//   APP_ORIGIN       https://www. + the site's main domain
//   RECORDER_SECRET  the secret already shared with the site: signs the "I'm on, at this address" call
//   PUBLIC_IP        its own address (on Google Cloud it asks the machine itself)
//   IDLE_MINUTES     with no picture for this long, and no show waiting for one, it exits 0 and the machine switches off (default 60)
import net from "node:net";
import { pathToFileURL } from "node:url";
import { serve } from "./rtmp.mjs";
import { openWhip } from "./whip.mjs";
import { SIGNATURE_HEADER, signBody } from "./sign.mjs";

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
export function startFeedServer({ origin, secret, ip, port = 1935, idleMinutes = 60, max = 12, beatMs = 20_000, fetcher = fetch, ice, log = console.log, onIdle = () => {} }) {
  const feeds = new Map(), each = new Map(); // key → its feed · address → how many connections it has open
  let last = Date.now(), closed = false;
  const url = `${origin}/api/studio/whip`;
  const server = net.createServer((socket) => {
    const from = socket.remoteAddress ?? "", n = (each.get(from) ?? 0) + 1;
    if (n > 6 || server.connections > max * 3) { socket.destroy(); return; }
    each.set(from, n); socket.once("close", () => { const k = (each.get(from) ?? 1) - 1; if (k > 0) each.set(from, k); else each.delete(from); });
    let f = null, sets = [];
    const link = serve(socket, {
      publish: async (key) => {
        if (!/^(?:[a-z2-9]{12}|[a-z2-9]{20})$/.test(key)) return "Copy the whole address again from the producer's code.";
        const old = feeds.get(key); if (old) { feeds.delete(key); old.link.end("started again"); await old.whip?.close(false); }
        if (feeds.size >= max) return "This server is full.";
        const mine = { key, link, whip: null, bytes: 0, since: Date.now(), gone: false }; f = mine; feeds.set(key, mine);
        const open = async () => openWhip({ url, key, fetcher, ice, onLost: () => void again() });
        // The way on to the site dropped while the app still sends: three more tries, then the app is told.
        const again = async () => {
          for (const ms of [500, 2000, 6000]) { await wait(ms); if (mine.gone) return; try { mine.whip = await open(); if (mine.gone) await mine.whip.close(false); return; } catch (e) { if (e.status === 404 || e.status === 410) break; } }
          if (!mine.gone) link.refuse("The show stopped taking this picture.");
        };
        try { mine.whip = await open(); } catch (e) { mine.gone = true; if (feeds.get(key) === mine) feeds.delete(key); return e.status ? e.message : "NotesApp didn't answer. Try again in a moment."; }
        if (mine.gone) { await mine.whip.close(); return "Stopped."; }
        log(`a picture started (${feeds.size} on)`);
        return true;
      },
      config: (s) => { sets = s; },
      frame: (x) => { if (f?.whip) { last = Date.now(); f.bytes += f.whip.send(x, sets); } },
      end: (why) => { if (!f || f.gone) return; f.gone = true; const mine = f; if (feeds.get(mine.key) === mine) { feeds.delete(mine.key); void mine.whip?.close(); } log(`a picture ended: ${why || "done"} (${feeds.size} on)`); },
    });
  });
  // Every 20 seconds: here I am, and what's coming in. The answer names keys whose show is over, and whether a show still wants this server.
  const beat = async () => {
    const now = Date.now();
    const body = JSON.stringify({ from: "feed-server", ip, port, feeds: [...feeds.values()].map((f) => { const kbps = Math.round((f.bytes * 8) / Math.max(1, now - f.since)); f.bytes = 0; f.since = now; return { key: f.key, kbps }; }) });
    try {
      const r = await fetcher(`${origin}/api/studio/feed-server`, { method: "POST", headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signBody(secret, body) }, body, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) { log(`the site answered ${r.status} to "I'm on"`); return; }
      const j = await r.json();
      for (const k of j.stop ?? []) feeds.get(k)?.link.refuse("The show has ended.");
      if (j.wanted) last = Date.now();
    } catch (e) { log(`couldn't reach the site: ${e.message}`); }
  };
  const t = setInterval(() => {
    void beat();
    if (!feeds.size && Date.now() - last > idleMinutes * 60_000 && !closed) { log("nothing to do: switching off"); void stop().then(onIdle); }
  }, beatMs);
  const stop = async () => { closed = true; clearInterval(t); server.close(); await Promise.all([...feeds.values()].map(async (f) => { f.gone = true; f.link.end("switching off"); await f.whip?.close(); })); feeds.clear(); };
  return new Promise((ok, no) => { server.once("error", no); server.listen(port, "0.0.0.0", () => { log(`listening on ${port}`); void beat(); ok({ stop, feeds, port: server.address().port }); }); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { APP_ORIGIN = "", RECORDER_SECRET = "", IDLE_MINUTES = "60" } = process.env;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(APP_ORIGIN) || RECORDER_SECRET.length < 32) { console.error("APP_ORIGIN and RECORDER_SECRET are needed"); process.exit(2); }
  const own = async () => (await fetch("http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip", { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5000) })).text();
  const ip = (process.env.PUBLIC_IP || (await own())).trim();
  process.on("unhandledRejection", (e) => console.error("unhandled", e?.message ?? e)); // one bad connection never ends the others
  const s = await startFeedServer({ origin: APP_ORIGIN, secret: RECORDER_SECRET, ip, idleMinutes: Number(IDLE_MINUTES) || 60, onIdle: () => process.exit(0) });
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => void s.stop().then(() => process.exit(0)));
}
