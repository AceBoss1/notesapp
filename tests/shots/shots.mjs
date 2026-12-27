// Temporary: pictures of the real screens on the emulators, phone and computer, with made-up accounts.
import { chromium, devices } from "@playwright/test";
import fs from "node:fs";
const B = "http://localhost:3000", OUT = "shots"; fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => { console.log(...a); fs.appendFileSync(`${OUT}/log-${process.argv[2]}.txt`, a.map(String).join(" ") + "\n"); };
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const make = async (kind) => {
  const ctx = await browser.newContext(kind === "phone" ? { ...devices["Pixel 7"], permissions: ["microphone", "camera"] } : { viewport: { width: 1366, height: 860 }, permissions: ["microphone", "camera"] });
  ctx.setDefaultTimeout(30_000); ctx.setDefaultNavigationTimeout(240_000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log("pageerror", kind, e.message.slice(0, 300)));
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400) log("http", kind, r.status(), new URL(r.url()).pathname, (r.request().postData() ?? "").slice(0, 120)); });
  return page;
};
const signIn = async (page, email) => {
  await page.goto(`${B}/login`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(8000);
  await page.fill("input[type=email]", email); await page.fill("input[type=password]", "demo-password-1");
  await page.press("input[type=password]", "Enter");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 120_000 });
};
const step = async (name, page, f) => { try { await f(); await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/${name}.png` }); log("ok", name); } catch (e) { log("FAIL", name, String(e.message).slice(0, 500)); await page.screenshot({ path: `${OUT}/${name}-fail.png` }).catch(() => {}); } };
const live = `${B}/live/live_ada?via=clockit`, points = "[data-pop-corner=points]";
const go = (p, u) => p.goto(u, { waitUntil: "domcontentloaded" });
for (const kind of [process.argv[2]]) {
  const phone = kind === "phone", hostLive = phone ? "live_kola" : "live_ife";
  const g = await make(kind);
  await step(`${kind}-01-guest`, g, async () => { await go(g, live); await g.waitForSelector(points, { timeout: 240_000 }); });
  await g.context().close();
  const p = await make(kind);
  await step(`${kind}-00-signin`, p, () => signIn(p, phone ? "reader@demo.notesapp" : "tari@demo.notesapp"));
  await step(`${kind}-02-home`, p, async () => { await go(p, `${B}/`); await p.waitForSelector("[data-top-live]", { timeout: 90_000 }); });
  await step(`${kind}-03-live`, p, async () => { await go(p, live); await p.waitForSelector(points, { timeout: 90_000 }); await p.waitForTimeout(3000); });
  await step(`${kind}-04-board`, p, async () => { await p.click(points); await p.waitForSelector("[data-pop-mine]"); });
  await step(`${kind}-05-board-music`, p, () => p.click("[data-pop-sheet] button:has-text('Music')"));
  await step(`${kind}-06-closed`, p, async () => { await p.keyboard.press("Escape"); await p.waitForSelector("[data-pop-sheet]", { state: "detached" }); });
  await step(`${kind}-07-fans`, p, async () => { await p.click("[data-pop-corner=fans]"); await p.waitForSelector("[data-pop-sheet] :text('Kemi')"); await p.waitForTimeout(1500); });
  await step(`${kind}-08-fans-page`, p, async () => { await go(p, `${B}/u/adasings/fans`); await p.waitForSelector("text=Kemi", { timeout: 90_000 }); });
  await step(`${kind}-09-clockit`, p, async () => { await go(p, `${B}/clockit`); await p.waitForSelector("[data-clockit-live]", { timeout: 90_000 }); await p.waitForTimeout(6000); });
  await step(`${kind}-10-golive`, p, async () => { await go(p, `${B}/lives/start?from=clockit`); await p.waitForSelector("[data-live-category]", { timeout: 90_000 }); await p.click("[data-live-category] button:has-text('Music')"); await p.click("[data-live-state] input"); await p.selectOption("[data-live-state] select", "Lagos"); await p.evaluate(() => document.querySelector("[data-live-category]").scrollIntoView({ block: "center" })); });
  await step(`${kind}-11-golive-state`, p, () => p.evaluate(() => document.querySelector("[data-live-state]").scrollIntoView({ block: "center" })));
  await p.context().close();
  const h = await make(kind);
  await step(`${kind}-12-host-signin`, h, () => signIn(h, phone ? "kola@demo.notesapp" : "ife@demo.notesapp"));
  await step(`${kind}-13-host`, h, async () => { await go(h, `${B}/live/${hostLive}?back=${hostLive}`); await h.waitForSelector(points, { timeout: 90_000 }); await h.waitForTimeout(3000); });
  await step(`${kind}-14-host-points`, h, async () => { await h.click(points); await h.waitForSelector("text=You're #"); });
  await h.context().close();
}
await browser.close();
