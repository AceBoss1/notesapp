// Temporary: pictures of the real Valentine screens on the emulators, phone and computer, with made-up accounts.
import { chromium, devices } from "@playwright/test";
import fs from "node:fs";
const B = "http://localhost:3000", OUT = "shots"; fs.mkdirSync(OUT, { recursive: true });
const kind = process.argv[2], phase = process.argv[3], phone = kind === "phone";
const log = (...a) => { console.log(...a); fs.appendFileSync(`${OUT}/log-${kind}.txt`, a.map(String).join(" ") + "\n"); };
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const make = async () => {
  const ctx = await browser.newContext(phone ? { ...devices["Pixel 7"], permissions: ["microphone", "camera"] } : { viewport: { width: 1366, height: 860 }, permissions: ["microphone", "camera"] });
  ctx.setDefaultTimeout(30_000); ctx.setDefaultNavigationTimeout(240_000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log("pageerror", e.message.slice(0, 300)));
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400) log("http", r.status(), new URL(r.url()).pathname, (r.request().postData() ?? "").slice(0, 120)); });
  return page;
};
const signIn = async (page, email, at = "/login") => {
  await page.goto(`${B}${at}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(8000);
  await page.fill("input[type=email]", `${email}@demo.notesapp`); await page.fill("input[type=password]", "demo-password-1");
  await page.press("input[type=password]", "Enter"); await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120_000 });
};
const step = async (name, page, f, tall) => { const n = `${kind}-${name}`; try { await f(); await page.getByText("Don't ask again").first().click({ timeout: 1500 }).catch(() => {}); if (tall) { await page.setViewportSize({ width: phone ? 412 : 1366, height: tall }); await page.evaluate(() => scrollTo(0, 0)); } await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/${n}.png` }); if (tall) await page.setViewportSize(phone ? { width: 412, height: 839 } : { width: 1366, height: 860 }); log("ok", n); } catch (e) { log("FAIL", n, String(e.message).slice(0, 500)); await page.screenshot({ path: `${OUT}/${n}-FAIL.png` }).catch(() => {}); } };
const go = (p, u) => p.goto(`${B}${u}`, { waitUntil: "domcontentloaded" });
const see = (p, u, text) => async () => { await go(p, u); await p.getByText(text, { exact: false }).first().waitFor({ timeout: 120_000 }); await p.waitForTimeout(1500); };
const g = await make();
if (phase === "after") {
  await step("08-champion", g, see(g, "/valentine/show", "Adaeze wins the final"), phone ? 1000 : 860);
  await step("09-crown", g, see(g, "/u/adaeze", "champion, Valentine 2027"));
  await browser.close(); process.exit(0);
}
const h = await make(), room = `val_${kind}`;
await step("sign-host", h, () => signIn(h, phone ? "host1" : "host2"));
await step("06a-host", h, async () => { await go(h, `/live/${room}?back=${room}`); await h.locator("button:has-text('Start a round'), [data-live-wars]").first().waitFor({ timeout: 90_000 }); await h.waitForTimeout(3000); });
await step("06-present", h, async () => { await h.locator("button:has-text('Start a round'), [data-live-wars]").first().click(); await h.getByRole("radio", { name: /Tap wars/ }).click(); await h.getByRole("button", { name: "I'm presenting" }).click(); await h.getByRole("button", { name: "Taps and gifts" }).click(); });
await step("07a-started", h, async () => { await h.getByRole("button", { name: "Start Tap wars" }).click(); await h.locator("[data-battle]").first().waitFor({ timeout: 60_000 }); });
// What must not sit on what, as boxes on the screen.
const boxes = (p) => p.evaluate(() => {
  const all = (q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round));
  const out = { header: all("[data-live-player] > header"), corners: all("[data-pop-corner]"), bar: all("[data-battle]"), names: all("[data-battle-name] > span:first-child"), taps: all("[data-my-taps]"), faces: all("[data-battle-stage] img"), rail: all(".lp-rail button, .lp-rail a"), comment: all("[data-live-player] form"), lines: all(".lp-line") };
  const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], bad = [], ks = Object.keys(out);
  ks.forEach((x, i) => ks.slice(i + 1).forEach((y) => { if (x === "header" && y === "corners") return; for (const a of out[x]) for (const b of out[y]) if (hit(a, b)) bad.push(`${x}/${y} ${a} ${b}`); }));
  return { bad, out };
});
const look = async (p, name) => { const r = await boxes(p); log("boxes", name, JSON.stringify(r.out)); log(r.bad.length ? "OVERLAP" : "clear", name, r.bad.join(" ; ")); };
const k = await make();
await step("sign-fan", k, () => signIn(k, "fan"));
const tap = async (side, n) => { const b = await k.locator(`[data-battle-stage] img`).nth(side).boundingBox(); for (let i = 0; i < n; i++) { await k.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await k.waitForTimeout(110); } };
await step("07-battle-fan", k, async () => {
  await go(k, `/live/${room}?via=clockit`); await k.locator("[data-battle]").first().waitFor({ timeout: 120_000 }); await k.waitForTimeout(4000);
  await tap(0, 12); await tap(1, 5);
  for (const t of ["Bisi all the way!", "Tap, tap, tap"]) { await k.getByLabel("Add a comment").fill(t); await k.keyboard.press("Enter"); await k.waitForTimeout(1500); }
  await tap(0, 2); await k.waitForTimeout(3500); await look(k, "pixel");
});
await step("07-comments", k, async () => { await k.locator(".lp-line", { hasText: "Bisi all the way!" }).first().waitFor({ timeout: 15_000 }); });
for (const [n, w, hh] of [["small", 360, 640], ["se", 375, 667], ["iphone", 390, 844], ["computer", 1366, 860]]) await step(`07-battle-fan-${n}`, k, async () => { await k.setViewportSize({ width: w, height: hh }); await k.waitForTimeout(1500); await look(k, n); });
await browser.close();
