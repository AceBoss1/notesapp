import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { DEFAULT_STUDIO } from "../../lib/studio";
import type { ScreenUse } from "../../lib/screen-link";

// A live's picture on one screen (/rooms/screen/{key}, components/studio/ScreenPage.tsx) in a real browser: the live's answers are made up here, and
// a second tab stands in for the relay, sending drawn cameras over a real connection. So the page really receives, answers and plays them.
// Pictures are kept with the run ("screens"). The rules themselves: tests/limits/screen-link.test.ts, tests/studio/screen.emulator.ts.
const KEY = "abcdefghijkmnpqrstuvwxyz";
const PEOPLE = [{ uid: "desk", name: "Tunde Bakare", scene: 0 }, { uid: "vol", name: "Amina Yusuf", scene: 1 }, { uid: "vol2", name: "Chidi Eze", scene: 2 }];
type World = { ended: boolean; status: number; layout: string; stage: string[]; asked: { uid: string; size: string }[]; answered: number; down: boolean };

// The stand-in relay: one connection for each screen, as Cloudflare keeps it. Every pull is a new offer on it, with the tracks and their mids.
const CAMERA = `
  const scenes = [["#23395B","#0E1726","#C98F5E","#8E1230"],["#7FB2D9","#6B5A3A","#8A5A35","#1F6B45"],["#D9A35B","#3D2A1C","#6E4527","#224C7A"],["#4A2B6B","#150A22","#9A6238","#E0B03C"]];
  function camera(n, w) {
    const c = document.createElement("canvas"); c.width = w; c.height = w * 9 / 16; const g = c.getContext("2d"), h = c.height, [sky, ground, skin, shirt] = scenes[n];
    const draw = (t) => {
      const b = g.createLinearGradient(0, 0, 0, h); b.addColorStop(0, sky); b.addColorStop(1, ground); g.fillStyle = b; g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.14)"; for (let i = 0; i < 7; i++) g.fillRect(w * (i / 7 + .02), h * (.34 - (i % 3) * .07), w * .1, h * .5);
      g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, h * .72, w, h * .28);
      const x = w * .5 + Math.sin(t / 900) * w * .006;
      g.fillStyle = shirt; g.beginPath(); g.ellipse(x, h * 1.02, w * .17, h * .42, 0, 0, 7); g.fill();
      g.fillStyle = skin; g.fillRect(x - w * .028, h * .5, w * .056, h * .15); g.beginPath(); g.ellipse(x, h * .4, w * .062, h * .15, 0, 0, 7); g.fill();
      g.fillStyle = "#1a1210"; g.beginPath(); g.ellipse(x, h * .32, w * .066, h * .095, 0, Math.PI, 0); g.fill();
      g.fillStyle = "#222"; g.fillRect(x + w * .05, h * .62, w * .014, h * .2); g.beginPath(); g.arc(x + w * .057, h * .61, w * .017, 0, 7); g.fill();
    };
    draw(0); setInterval(() => draw(performance.now()), 125); return c.captureStream(8).getVideoTracks()[0];
  }
`;
const SENDER = `${CAMERA}
  const tone = () => { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream.getAudioTracks()[0]; };
  let pc;
  window.offer = async (uids, video, scenesOf, w, fresh) => {
    if (fresh || !pc) { pc?.close(); pc = new RTCPeerConnection(); }
    const added = uids.map((u) => pc.addTransceiver(video ? camera(scenesOf[u], w) : tone(), { direction: "sendonly" }));
    await pc.setLocalDescription(await pc.createOffer());
    if (pc.iceGatheringState !== "complete") await new Promise((r) => { pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && r(); setTimeout(r, 3000); });
    return { sdp: pc.localDescription.sdp, mids: added.map((t) => t.mid) };
  };
  window.answer = (sdp) => pc.setRemoteDescription({ type: "answer", sdp });
`;
async function open(context: BrowserContext, page: Page, use: ScreenUse, w: World) {
  const relay = await context.newPage(); await relay.goto("/robots.txt"); await relay.evaluate(SENDER);
  const studio = { ...DEFAULT_STUDIO, on: true, bug: { ...DEFAULT_STUDIO.bug, on: true, live: true, show: "Nigeria Decides", place: "Lagos" }, lower: { ...DEFAULT_STUDIO.lower, on: true, kicker: "From the polling units", head: "Voting is under way in Kano and Lagos" } };
  // Answered inside the page, not by Playwright's own routing: with that on, a window the page opens gets no pictures at all.
  await page.exposeFunction("screenApi", async (sent: string): Promise<{ status?: number; json?: unknown } | null> => {
    const b = JSON.parse(sent) as { action: string; op?: string; uids?: string[]; video?: boolean; sizes?: Record<string, string>; answer?: { sdp: string }; fresh?: boolean; tracks?: { mid: string; size: string }[] };
    if (w.down) return null;
    if (w.status !== 200) return { status: w.status, json: { error: "The approval for this 1080p screen has ended." } };
    if (b.action === "ice") return { json: { iceServers: [] } };
    if (b.action === "state") {
      const on = PEOPLE.filter((p) => w.stage.includes(p.uid)), pulls = w.ended ? [] : on.map((p) => ({ uid: p.uid, key: `${p.uid}:1` }));
      return { json: { use, live: !w.ended, ended: w.ended, mode: "relay", title: "Nigeria Decides, day and night", communityName: "", hostName: "Tunde Bakare", hostUid: "desk", poster: "", pro: true, stage: on.map((p) => ({ uid: p.uid, name: p.name, avatar: "", ...(p.uid === "desk" ? { sub: "Host" } : {}) })),
        studio: { ...studio, layout: w.layout, focus: w.layout === "quarter" ? "desk" : "" }, crops: {}, pulls, videoPulls: pulls, sharp: true, camSize: { desk: 1080, vol: 720, vol2: 480 }, gains: {} } };
    }
    if (b.op === "pull") {
      const uids = b.uids ?? [];
      if (b.video) uids.forEach((u) => w.asked.push({ uid: u, size: b.sizes?.[u] ?? "small" }));
      const o = await relay.evaluate(([u, v, s, size, fresh]) => (window as unknown as { offer: (...a: unknown[]) => Promise<{ sdp: string; mids: string[] }> }).offer(u, v, s, size, fresh), [uids, !!b.video, Object.fromEntries(PEOPLE.map((p) => [p.uid, p.scene])), 960, b.fresh === true] as const);
      return { json: { offer: { type: "offer", sdp: o.sdp }, renegotiate: true, tracks: uids.map((uid, i) => ({ uid, mid: o.mids[i], ...(b.video ? { kind: "video", two: true } : {}) })) } };
    }
    if (b.op === "answer") { await relay.evaluate((sdp) => (window as unknown as { answer: (s: string) => Promise<void> }).answer(sdp), b.answer!.sdp); w.answered++; }
    if (b.op === "size") b.tracks!.forEach((t) => w.asked.push({ uid: `mid ${t.mid}`, size: t.size }));
    return { json: { ok: true } };
  });
  await page.addInitScript(() => {
    const real = window.fetch, api = (window as unknown as { screenApi: (s: string) => Promise<{ status?: number; json?: unknown } | null> }).screenApi;
    window.fetch = async (url, init) => {
      if (!String(url).includes("/api/rooms/screen")) return real(url, init);
      const r = await api(String(init?.body)); if (!r) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
    };
  });
  await page.goto(`/rooms/screen/${KEY}`, { waitUntil: "load" });
}
const world = (o: Partial<World> = {}): World => ({ ended: false, status: 200, layout: "quarter", stage: ["desk", "vol"], asked: [], answered: 0, down: false, ...o });
// How many cameras are really moving on the page, and how wide the widest is.
const playing = (page: Page, within = "[data-screen]") => page.evaluate((sel) => { const v = [...document.querySelectorAll<HTMLVideoElement>(`${sel} video`)].filter((x) => x.srcObject && x.videoWidth > 0 && x.currentTime > 0); return { n: v.length, w: Math.max(0, ...v.map((x) => x.videoWidth)) }; }, within);

test("OBS's page: the finished picture and nothing else", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "a computer runs OBS"); test.setTimeout(90_000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { (window as unknown as { obsstudio: object }).obsstudio = {}; });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const w = world(); await open(context, page, "obs", w);
  await expect.poll(async () => (await playing(page)).n, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
  expect(w.asked.find((a) => a.uid === "desk")?.size, "720p, never 1080p").toBe("big");
  expect(await page.locator("[data-screen] button").count(), "nothing to press: OBS plays sound by itself").toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLAudioElement>("[data-screen] audio")].filter((a) => !a.paused && !a.muted).length), "both people heard").toBe(2);
  const box = await page.locator("[data-screen-picture] > div").boundingBox(); expect(Math.round(box!.width)).toBe(1920);
  await expect(page.locator("[data-screen]")).toContainText("Voting is under way in Kano and Lagos");
  await page.waitForTimeout(1_500); await page.screenshot({ path: info.outputPath("screen-desktop-obs.png") });
  w.ended = true; await expect.poll(async () => (await playing(page)).n, { timeout: 15_000 }).toBe(0);
  expect(errors, "no script errors").toEqual([]);
});

test("a viewing centre's page: a tap for sound, 1080p asked for, and what it says when it stops", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "a centre has a computer"); test.setTimeout(90_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const w = world({ layout: "auto" }); await open(context, page, "centre", w);
  await expect.poll(async () => (await playing(page)).n, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
  w.layout = "solo"; await expect.poll(() => w.asked.some((a) => a.size === "full"), { timeout: 15_000 }).toBe(true);
  const start = page.getByRole("button", { name: "Start full screen, with sound" }); if (await start.isVisible()) { await start.click(); await expect(start).toHaveCount(0); }
  await page.waitForTimeout(1_000); await page.screenshot({ path: info.outputPath("screen-desktop-centre.png") });
  w.down = true; await expect(page.getByText("The internet has dropped. The picture comes back by itself.")).toBeVisible({ timeout: 25_000 });
  w.down = false; await expect(page.getByText("The internet has dropped.")).toHaveCount(0, { timeout: 15_000 });
  w.status = 403; await expect(page.locator("[data-screen]")).toContainText("approval for this 1080p screen has ended", { timeout: 15_000 });
});

// Two cameras plugged into the event's computer, drawn like the others.
const PLUGGED = `${CAMERA}
  const plugged = ["Stage camera (1b3f:2008)", "Hall camera (046d:085c)"].map((label, i) => ({ kind: "videoinput", deviceId: "cam" + i, label, groupId: "" }));
  navigator.mediaDevices.enumerateDevices = async () => plugged;
  navigator.mediaDevices.getUserMedia = async (c) => {
    const i = c.video.deviceId ? plugged.findIndex((d) => d.deviceId === c.video.deviceId.exact) : 0, t = camera(3 - i, 960), was = t.getSettings.bind(t);
    Object.defineProperty(t, "label", { value: plugged[i].label }); t.getSettings = () => ({ ...was(), width: 1920, height: 1080, deviceId: plugged[i].deviceId }); return new MediaStream([t]);
  };
`;
test("an event's LED screen: plugged-in cameras, the keys, the hall's window, and no internet", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop", "an event has a computer"); test.setTimeout(180_000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.addInitScript(PLUGGED);
  const w = world(); await open(context, page, "screen", w);
  await expect.poll(async () => (await playing(page)).n, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: "Add a plugged-in camera" }).click();
  await expect(page.locator("[data-screen-cam]")).toHaveCount(3, { timeout: 15_000 });
  await expect(page.locator("[data-screen-cam]").first()).toContainText("Stage camera"); await expect(page.getByRole("button", { name: "Add Hall camera", exact: true })).toBeVisible();
  expect(await page.locator("[data-screen-cam]").first().getAttribute("data-screen-cam"), "plugged-in cameras get the first keys").toMatch(/^local:/);
  const popup = page.waitForEvent("popup"); await page.getByRole("button", { name: "Open the hall's picture" }).click(); const hall = await popup;
  await expect.poll(async () => hall.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.videoWidth > 0).length), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await hall.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(1_000);
  const box = await hall.locator("[data-screen-picture] > div").boundingBox(); expect(Math.round(box!.width), "it fills the hall's screen").toBe(1920);
  expect(await hall.evaluate(() => Math.round(document.querySelector("[data-screen-picture] .nls-tile video")!.getBoundingClientRect().width)), "drawn with the studio's own styles").toBeLessThan(1900);
  await expect.poll(async () => hall.evaluate(() => [...document.images].every((i) => i.naturalWidth > 0)), { timeout: 10_000, message: "the logo is there too" }).toBe(true);
  await hall.screenshot({ path: info.outputPath("screen-desktop-hall.png") }); await page.screenshot({ path: info.outputPath("screen-desktop-led.png"), fullPage: true });
  // A number key shows one camera, in both windows; the live's one is then asked for at 1080p.
  await page.keyboard.press("2"); await expect(page.locator('[data-screen-cam="desk"]')).toContainText("2"); await expect.poll(() => w.asked.some((a) => a.size === "full"), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => hall.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.videoWidth > 0 && v.getBoundingClientRect().width > 1000).length), { timeout: 10_000 }).toBe(1);
  // The internet drops: the plugged-in camera takes its place, and gives it back.
  w.down = true; await expect(page.getByRole("alert").filter({ hasText: "One of them is standing in" })).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(500); await page.screenshot({ path: info.outputPath("screen-desktop-led-offline.png"), fullPage: true });
  w.down = false; await expect(page.getByText("The internet has dropped.")).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole("button", { name: "Test picture" }).click(); await expect(hall.locator("[data-test-picture]")).toContainText("1920 × 1080");
  await hall.screenshot({ path: info.outputPath("screen-desktop-led-test.png") });
  expect(errors, "no script errors").toEqual([]);
});
