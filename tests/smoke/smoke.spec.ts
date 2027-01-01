import { expect, test } from "@playwright/test";

// The pages members land on most, and the safety rails that must never break. Kept short on purpose: it runs on every pull
// request (CI) and against staging before a release (docs/STAGING.md).
const PAGES = [
  { path: "/", text: /NotesApp/i },
  { path: "/pricing", text: /Pro|Business/ },
  { path: "/journals", text: /journal/i },
  { path: "/explore", text: /Explore/ },
  { path: "/trending", text: /Most visited/ },
  { path: "/help", text: /help/i },
  { path: "/life", text: /Notes Life/i },
  { path: "/status", text: /status/i },
];

for (const p of PAGES) {
  test(`opens ${p.path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const res = await page.goto(p.path, { waitUntil: "domcontentloaded" });
    expect(res?.status(), `${p.path} answers`).toBeLessThan(400);
    await expect(page.locator("body")).toContainText(p.text);
    expect(errors, `no script errors on ${p.path}`).toEqual([]);
  });
}

test("domains: life. shows Notes Life under its own name; other domains name the primary address", async ({ request }) => {
  const life = await request.get("/", { headers: { host: "life.notesapp.name.ng" }, maxRedirects: 0 });
  expect(life.status()).toBe(200);
  expect(await life.text()).toContain("Notes Life");
  const play = await request.get("/play", { headers: { host: "life.naapp.tech" }, maxRedirects: 0 });
  expect([307, 308]).toContain(play.status());
  expect(play.headers().location).toMatch(/^https:\/\/www\.naapp\.tech\/life\/play/);
});

test("server-only writes refuse people who aren't signed in", async ({ request }) => {
  expect((await request.post("/api/comments", { data: { noteId: "x", content: "hi" } })).status()).toBe(401);
  expect((await request.post("/api/notify/like", { data: { noteId: "x" } })).status()).toBe(401);
  expect((await request.post("/api/admin/notify", { data: { uid: "x", kind: "suspended" } })).status()).toBe(403);
  expect((await request.get("/api/admin/digest")).status()).toBe(403);
  expect((await request.get("/api/admin/throwaway-emails")).status()).toBe(403);
  expect((await request.post("/api/journals/save", { data: { noteId: "x" } })).status()).toBe(401);
});

test("a forged unsubscribe link does nothing", async ({ request }) => {
  const r = await request.post("/api/digest/unsubscribe?u=someone&t=forged");
  expect(r.status()).toBe(400);
});

// Media Studio Pro's callers (/studio/callers, /studio?pro=1): the real screens with made-up people, no sign-in needed. Each picture is kept
// with the run ("screens"), for looking over a change and for the help articles.
test("callers: the try-out screens open and work", async ({ page }, info) => {
  test.setTimeout(120_000); // two pages and a picture of every screen
  await page.emulateMedia({ reducedMotion: "reduce" }); // pages that glide while scrolling move a button from under the tap
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string, sel: string) => page.locator(sel).first().screenshot({ path: info.outputPath(`screen-${info.project.name}-${name}.png`) });
  // The site keeps a connection open (Firestore), so the network is never idle: the first tap is tried until the page answers it.
  await page.goto("/studio/callers", { waitUntil: "load" });
  await shot("join", '[data-try="join"]');
  const ready = page.locator('[data-try="join"]').getByRole("button", { name: /ready to report/ });
  await expect(async () => {
    if (await ready.isVisible()) return;
    await page.locator('[data-try="join"] input').first().fill("Unit 019, Mushin", { timeout: 2_000 });
    await page.locator('[data-try="join"]').getByRole("button", { name: "Ask to join" }).click({ timeout: 2_000 });
    await expect(ready).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await ready.click();
  await expect(page.locator('[data-try="join"]')).toContainText("You're ready to report");
  await shot("ready", '[data-try="join"]');
  await shot("callin", '[data-try="callin"]');
  await page.locator('[data-try="callin"]').getByRole("button", { name: "Join the waiting line" }).click();
  await expect(page.locator('[data-try="callin"]')).toContainText("2 people are ahead of you");
  await shot("waiting", '[data-try="callin"]');
  await shot("backstage", '[data-try="seat"]');
  await shot("frame", '[data-try="crop"]');
  await shot("callphone", '[data-try="callphone"]');
  await shot("team", '[data-try="crew"]');
  const desk = page.locator('[data-try="statedesk"]');
  await desk.getByRole("button", { name: "Put forward" }).first().click();
  await desk.getByLabel("Why now?").fill("Counting has started");
  await desk.locator("[data-words]").getByRole("button", { name: "Put forward" }).click();
  await expect(desk.locator("[data-picked]")).toHaveCount(2);
  await shot("desk", '[data-try="statedesk"]');
  // A drone with no laptop: the flying phone's page, and what the producer sees of it.
  const fly = page.locator('[data-try="nolaptop"]');
  await expect(fly.locator("[data-app-feeds]")).toContainText("picture arriving");
  await fly.getByRole("button", { name: "On air", exact: true }).click();
  await expect(fly.locator('[data-feed-state="on"]')).toContainText("ON AIR");
  await expect(fly.locator("[data-open-larix]")).toHaveAttribute("href", /^larix:\/\/set\/v1\?/);
  await fly.getByRole("button", { name: "A DJI drone" }).click();
  await expect(fly.locator("[data-rtmp]")).toContainText("rtmp://");
  await shot("nolaptop", '[data-try="nolaptop"]');
  await shot("safety", '[data-try="safety"]');
  await page.locator('[data-try="safety"]').getByRole("button", { name: "I'm in danger" }).click();
  await expect(page.locator('[data-try="safety"]')).toContainText("The producers know");
  await shot("danger", '[data-try="safety"]');
  await shot("hidden", '[data-try="hidden"]');
  await expect(page.locator('[data-try="badge"]')).toContainText(/2027 Volunteer Election Reporter/i);
  await shot("badge", '[data-try="badge"]');
  await page.goto("/studio?pro=1", { waitUntil: "load" });
  const panel = page.locator("[data-callers]");
  await expect(async () => {
    await page.getByRole("tab", { name: "Callers" }).click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(panel).toContainText("Amina Yusuf");
  // Nothing may stick out past a phone's edge: the page would slide sideways and taps would land beside the buttons.
  expect.soft(await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= w) return [];
    return [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > w + 0.5).slice(0, 12).map((e) => `${e.tagName} ${e.getAttribute("class") ?? ""} ${(e.textContent ?? "").slice(0, 30)}`);
  }), "wider than the screen").toEqual([]);
  const studio = '[role="region"][aria-label^="Media Live Studio PRO by NotesApp"]';
  await shot("line", info.project.name === "desktop" ? studio : "[data-callers]");
  await expect(panel).toContainText("Where it's heavy");
  await expect(panel).toContainText("Musa Bello says they're in danger");
  await panel.getByRole("button", { name: "Seen" }).click();
  await expect(panel).not.toContainText("Musa Bello says they're in danger");
  await panel.getByRole("button", { name: "Sound only" }).first().click();
  await expect(panel).toContainText("Callers in the studio");
  await panel.getByRole("tab", { name: /Updates/ }).click();
  await panel.getByRole("button", { name: "Show on screen" }).first().click();
  await expect(page.locator(studio)).toContainText(/PROVISIONAL/i);
  await shot("updates", info.project.name === "desktop" ? studio : "[data-callers]");
  await panel.getByRole("tab", { name: "Reporters" }).click();
  await shot("reporters", info.project.name === "desktop" ? studio : "[data-callers]");
  await expect(page.locator("[data-pro-mark]").first()).toContainText("powered by MLS PRO");
  await page.getByRole("tab", { name: "Standby" }).click();
  await expect(page.locator("[data-standby]")).toContainText("Only 4 min today, 8 min less than others");
  await shot("standby", info.project.name === "desktop" ? studio : "[data-standby]");
  await page.getByRole("tab", { name: "Moments" }).click();
  const moments = page.locator("[data-moments]");
  await shot("mark", info.project.name === "desktop" ? studio : "[data-moments]");
  await moments.getByRole("button", { name: "Save this moment" }).click();
  await moments.getByRole("tab", { name: /Saved/ }).click();
  await moments.getByRole("button", { name: "Add to quiet hours" }).first().click();
  await shot("saved", "[data-moments]");
  await moments.getByRole("tab", { name: /Quiet hours/ }).click();
  await moments.getByRole("button", { name: /Play them now/ }).click();
  await expect(moments).toContainText("Playing 1 of 3");
  await shot("quiet", "[data-moments]");
  expect(errors, "no script errors").toEqual([]);
});

// The election observers' portal (/election/observers): closed on the real page, and every step on the sample page with made-up people. Pictures as above.
test("observers: closed until it's opened, and the sample steps work", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string, sel: string) => page.locator(sel).first().screenshot({ path: info.outputPath(`screen-${info.project.name}-observers-${name}.png`) });
  await page.goto("/election/observers", { waitUntil: "load" });
  await expect(page.locator("[data-closed]")).toContainText("Enrolment isn't open yet");
  await page.goto("/election/observers/sample", { waitUntil: "load" });
  const enrol = page.locator('[data-try="enrol"]');
  // The page is drawn before it's awake, so the first typing is tried until the list answers.
  await expect(async () => {
    await enrol.getByLabel(/Your observer group/).fill("");
    await enrol.getByLabel(/Your observer group/).fill("yiaga");
    await expect(enrol.getByRole("button", { name: "YIAGA AFRICA" })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await enrol.getByRole("button", { name: "YIAGA AFRICA" }).click();
  await expect(enrol.locator("[data-group]")).toHaveText("YIAGA AFRICA");
  await shot("enrol", '[data-try="enrol"]');
  const phone = page.locator('[data-try="test"]');
  await phone.getByRole("button", { name: "Start the test" }).click();
  await expect(phone).toContainText("You can send: live video");
  await shot("phone", '[data-try="test"]');
  await expect(page.locator('[data-try="id"]')).toContainText(/2027 Volunteer Election Reporter/i);
  await shot("id", '[data-try="id"]');
  const train = page.locator('[data-try="train"]');
  await train.getByRole("button", { name: /Holding the phone/ }).click();
  await shot("training", '[data-try="train"]');
  await train.getByRole("button", { name: "I've read this" }).click();
  await expect(train.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "4");
  await page.locator('[data-try="practice"]').getByRole("button", { name: /1 place left/ }).click();
  await expect(page.locator('[data-try="practice"]')).toContainText("Practice call with a producer");
  await shot("practice", '[data-try="practice"]');
  await expect(page.locator('[data-try="kit"]')).toContainText("LA-014-B");
  await shot("kit", '[data-try="kit"]');
  await expect(page.locator('[data-try="course"]').getByRole("link", { name: "Open the course" })).toHaveAttribute("href", /\/academy\//);
  await shot("course", '[data-try="course"]');
  // On the day: late for the next stop, and one press settles it. The team's list puts whoever is longest overdue first.
  const day = page.locator('[data-try="day"]');
  await expect(day).toContainText("You're 20 minutes late");
  await shot("day", '[data-try="day"]');
  await day.getByRole("button", { name: "I've reached my next stop" }).click();
  await expect(day.locator("[data-checkin]")).toHaveAttribute("data-checkin", "fine");
  const checks = page.locator('[data-try="checks"]');
  await expect(checks.locator("[data-check]").first()).toContainText("Zainab Musa");
  await expect(checks.locator("[data-check]").first()).toContainText("Made-up Relative");
  await shot("checks", '[data-try="checks"]');
  await checks.locator("[data-check]").first().getByRole("button", { name: "I've spoken to them" }).click();
  await expect(checks.locator('[data-check="urgent"]')).toHaveCount(0);
  const team = page.locator('[data-try="team"]');
  await team.getByRole("button", { name: "Choose Bisi" }).click();
  await expect(team).toContainText("Bisi is chosen");
  await shot("team", '[data-try="team"]');
  await team.getByRole("tab", { name: "Where you have people" }).click();
  await expect(team).toContainText("Nobody yet. Ask a partner group.");
  await shot("cover", '[data-try="team"]');
  await team.getByRole("tab", { name: "Settings" }).click();
  await shot("settings", '[data-try="team"]');
  expect(errors, "no script errors").toEqual([]);
});

// Viewing centres (/election/viewing): closed on the real page, and every step on the sample page with made-up people. Pictures as above.
test("viewing centres: closed until it's opened, and the sample steps work", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string, sel: string) => page.locator(sel).first().screenshot({ path: info.outputPath(`screen-${info.project.name}-viewing-${name}.png`) });
  await page.goto("/election/viewing", { waitUntil: "load" });
  await expect(page.locator("[data-closed]")).toContainText("isn't open yet");
  await page.goto("/election/viewing/screen", { waitUntil: "load" });
  await expect(page.locator("main")).toContainText("Sign in on this computer");
  await page.goto("/election/viewing/sample", { waitUntil: "load" });
  await expect(page.locator("[data-strip]")).toContainText("Sound is off while our volunteer is on air");
  await shot("screen", '[data-try="screen"]');
  const signup = page.locator('[data-try="signup"]');
  await expect(signup.locator("option", { hasText: "Nigeria" })).toHaveCount(0);
  // The page is drawn before it's awake, so the first typing is tried until it holds.
  await expect(async () => { await signup.getByRole("combobox").selectOption({ label: "Ghana" }); await expect(signup.locator("[data-country-note]")).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 20_000 });
  await signup.getByLabel("Name of the centre").fill("Peckham Community Hall");
  await signup.getByRole("combobox").selectOption({ label: "United Kingdom" });
  await expect(signup).toContainText("TV Licence");
  await shot("signup", '[data-try="signup"]');
  await shot("approved", '[data-try="approved"]');
  await shot("volunteer", '[data-try="volunteer"]');
  const consent = page.locator('[data-try="consent"]');
  await expect(consent.getByRole("button", { name: "I agree" })).toBeDisabled();
  await consent.getByRole("radio", { name: "My voice only" }).click();
  await consent.getByLabel("Name to show").fill("Chidinma");
  await expect(consent.getByRole("button", { name: "I agree" })).toBeDisabled();
  await consent.getByRole("checkbox").check();
  await expect(consent.getByRole("button", { name: "I agree" })).toBeEnabled();
  await shot("consent", '[data-try="consent"]');
  await shot("out", '[data-try="out"]');
  const team = page.locator('[data-try="team"]');
  await expect(team.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await team.getByLabel(/Saw the venue's yes/).check();
  await team.getByRole("button", { name: "No", exact: true }).click();
  await expect(team.getByRole("button", { name: "Approve", exact: true })).toBeEnabled();
  await shot("team", '[data-try="team"]');
  await team.getByRole("button", { name: /^Approved/ }).click();
  await expect(team).toContainText("Bissonnet Hall");
  await team.getByRole("button", { name: /Bissonnet Hall/ }).click();
  await shot("team-approved", '[data-try="team"]');
  await team.getByRole("tab", { name: "Settings" }).click();
  await expect(team.getByRole("switch", { name: /Allow centres in Nigeria/ })).not.toBeChecked();
  await shot("settings", '[data-try="team"]');
  expect(errors, "no script errors").toEqual([]);
});

// The page for a big crowd (/watch/sample): made-up words, no sign-in. Pictures are kept with the run, as above.
test("a crowd live: the sample page, the full page and the invitation", async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`screen-${info.project.name}-${name}.png`), fullPage: true });
  await page.goto("/watch/sample", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nigeria Decides, day and night");
  await expect(page.locator("main")).toContainText("61,204 watching here");
  await expect(page.locator("[data-crowd-invite]")).toContainText("Join free and be part of it");
  await expect(page.locator("[data-crowd-invite]").getByRole("link", { name: "Join free" })).toHaveAttribute("href", "/signup?next=%2Fwatch%2Fsample");
  await shot("crowd");
  await expect(page.locator("[data-crowd-promo]")).toContainText("#1MillionNaira");
  await expect(async () => { // until the page answers its first tap
    if (!(await page.locator("[data-crowd-promo]").innerText()).includes("Coming soon")) await page.locator("[data-crowd-promo]").getByRole("button", { name: "Next" }).click({ timeout: 2_000 });
    await expect(page.locator("[data-crowd-promo]")).toContainText("Coming soon", { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("button", { name: "Close the invitation" }).click();
  await expect(page.locator("[data-crowd-invite]")).toHaveCount(0);
  await page.goto("/watch/sample?full=1", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("NotesApp is full right now");
  await expect(page.getByRole("link", { name: /Watch on YouTube/ })).toBeVisible();
  await page.getByRole("button", { name: "Try NotesApp again" }).click();
  await expect(page.locator("main")).toContainText("Still full");
  await shot("crowd-full");
  for (const [when, words] of [["before", "Our live opens here on Friday 15 January"], ["break", "We're back in a moment"], ["between", "Our live is back here on Friday 5 February"], ["after", "Thank you for watching with us"]]) {
    await page.goto(`/watch/sample?page=${when}`, { waitUntil: "load" });
    await expect(page.locator("[data-election-page]")).toContainText(words);
    await expect(page.locator("[data-crowd-promo]"), "each programme in its own box").toHaveCount(2);
    await expect(page.locator("[data-crowd-promo]").nth(0)).toContainText("#1MillionNaira");
    await expect(page.locator("[data-crowd-promo]").nth(1)).toContainText("Valentine challenge");
    await shot(`election-${when}`);
  }
  // While the crowd watches YouTube's player: nothing of ours in front of it, both counts beside each other. The sample asks YouTube for nothing.
  await page.goto("/watch/sample?page=youtube", { waitUntil: "load" });
  await expect(page.locator("[data-tube-player]")).toBeVisible();
  await expect(page.locator("[data-crowd-player]")).toHaveCount(0);
  await expect(page.locator("[data-tube-counts]")).toContainText("82,540 watching on NotesApp");
  await expect(page.locator("[data-tube-counts]")).toContainText("84,510 on YouTube");
  await expect(page.getByRole("navigation", { name: "Where else to watch" })).not.toContainText("YouTube");
  await shot("crowd-youtube");
  await page.getByLabel("Your comment").fill("Good evening from Kano");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("region", { name: "Comments" })).toContainText("Good evening from Kano");
  for (const [place, says] of [["cube", "8,310 on NotesCube"], ["clockit", "12,940 on ClockIt-Na"]]) {
    await page.goto(`/watch/sample?page=${place}`, { waitUntil: "load" });
    await expect(page.locator("[data-tube-counts]")).toContainText(says);
    await expect(page.locator("[data-tube-actions]")).toHaveCount(place === "clockit" ? 1 : 0);
    await shot(`crowd-${place}`);
  }
  await page.goto("/nigeriadecides2027", { waitUntil: "load" });
  await expect(page).toHaveURL(/\/NigeriaDecides2027$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nigeria Decides 2027");
  await page.goto("/watch/not-a-live-1", { waitUntil: "load" });
  await expect(page.locator("main")).toContainText("This live isn't on");
  expect(errors, "no script errors").toEqual([]);
});
