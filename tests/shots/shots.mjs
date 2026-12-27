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
await step("00-home", g, see(g, "/", "Love did what?"));
await step("01-page", g, see(g, "/valentine", "Three ways to win"), phone ? 2120 : 1560);
await step("05-show", g, see(g, "/valentine/show", "The four contenders"), phone ? 1420 : 1240);
await step("04-about-me", g, async () => { await see(g, "/valentine/about-me?entry=clockit_s1", "This story is about me")(); await g.locator("input[autocomplete=name]").fill("Example person"); });
await g.context().close();
const a = await make();
await step("sign-ada", a, () => signIn(a, "ada"));
await step("02-enter", a, async () => { await see(a, `/valentine/enter?kind=clockit&ref=${phone ? "p1" : "p2"}`, "Enter this story?")(); for (const c of await a.locator("form input[type=checkbox]").all()) { const t = await c.locator("xpath=..").innerText(); if (!t.includes("₦1m")) await c.check(); } }, phone ? 1500 : 1240);
await step("02b-entered", a, async () => { await a.getByRole("button", { name: "Enter the challenge" }).click(); await a.getByText("You're in").waitFor(); });
await step("03-points", a, see(a, "/valentine/points", "Your love story points"), phone ? 1720 : 1500);
await a.context().close();
const j = await make();
await step("sign-judge", j, () => signIn(j, "judge"));
await step("11-judge", j, see(j, "/valentine/judge", "still to mark"));
await j.context().close();
const h = await make(), room = `val_${kind}`;
await step("sign-host", h, () => signIn(h, phone ? "host1" : "host2"));
await step("06a-host", h, async () => { await go(h, `/live/${room}?back=${room}`); await h.locator("button:has-text('Start a round'), [data-live-wars]").first().waitFor({ timeout: 90_000 }); await h.waitForTimeout(3000); });
await step("06-present", h, async () => { await h.locator("button:has-text('Start a round'), [data-live-wars]").first().click(); await h.getByRole("radio", { name: /Tap wars/ }).click(); await h.getByRole("button", { name: "I'm presenting" }).click(); await h.getByRole("button", { name: "Taps and gifts" }).click(); });
await step("07a-started", h, async () => { await h.getByRole("dialog").getByRole("button", { name: /^Start/ }).click(); await h.locator("[data-battle]").first().waitFor({ timeout: 60_000 }); await h.waitForTimeout(3000); });
const f = await make();
await step("07b-battle-guest", f, async () => { await go(f, `/live/${room}?via=clockit`); await f.locator("[data-battle]").first().waitFor({ timeout: 120_000 }); await f.waitForTimeout(4000); });
if (phone) {
  const k = await make();
  await step("sign-fan", k, () => signIn(k, "fan"));
  await step("07-battle-fan", k, async () => { await go(k, `/live/${room}?via=clockit`); await k.locator("[data-battle]").first().waitFor({ timeout: 120_000 }); await k.waitForTimeout(4000); for (let i = 0; i < 12; i++) { await k.mouse.click(90, 430); await k.waitForTimeout(120); } await k.waitForTimeout(3000); });
} else {
  const b = await make();
  await step("sign-boss", b, () => signIn(b, "boss", "/admin/login"));
  await step("12-admin", b, async () => { await see(b, "/admin/valentine", "The switches")(); await b.getByText("Dates, numbers and judges").click(); }, 2060);
  await step("13-admin-preview", b, async () => { await b.getByRole("button", { name: "Points", exact: true }).click(); await b.locator("[data-preview]").scrollIntoViewIfNeeded(); });
}
await browser.close();
