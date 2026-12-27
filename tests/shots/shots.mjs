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
const soon = (p, u) => see(p, u, "Entries aren't open yet");
const g = await make();
await step("teaser", g, soon(g, "/valentine"), phone ? 1150 : 860);
await step("home", g, async () => { await see(g, "/", "Love did what?")(); await g.locator("[data-valentine-strip]").first().scrollIntoViewIfNeeded(); });
log("html leaks", JSON.stringify(await g.evaluate(async () => { const t = await (await fetch("/valentine")).text(); return ["\u20A6", "50,000", "2027-", "February", "Business plan", "kit", "judges", "points"].filter((w) => t.toLowerCase().includes(w.toLowerCase())); })));
await g.context().close();
if (phone) {
  const a = await make();
  await step("sign-ada", a, () => signIn(a, "ada"));
  await step("teaser-member", a, soon(a, "/valentine"), 1150);
} else {
  const b = await make();
  await step("sign-boss", b, () => signIn(b, "boss", "/admin/login"));
  await step("admin", b, async () => { await see(b, "/admin/valentine", "The switches")(); await b.getByRole("button", { name: "Coming soon" }).click(); });
}
await browser.close();
