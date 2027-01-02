import { expect, test, type Page } from "@playwright/test";

// Block Industry (/arcade/blockindustry) in a real browser, on a phone and a computer: it opens, both kinds of level draw and play, and on
// a phone the game comes before the rules. Pictures are kept with the run ("screens").
const painted = (page: Page) => page.locator(".bi-board canvas").evaluate((el) => {
  const c = el as HTMLCanvasElement, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  const seen = new Set<number>();
  for (let i = 0; i < d.length; i += 4 * 997) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  return { colours: seen.size, w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height };
});

test("Block Industry: all three levels open and play", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`screen-${info.project.name}-blockindustry-${name}.png`) });
  const stat = (label: string) => page.locator(".bi-console .arc-stat", { hasText: label }).locator("strong");

  await page.goto("/arcade/blockindustry", { waitUntil: "load" });
  const start = page.locator(".bi-start");
  await expect(start).toHaveText("START SIMPLE", { timeout: 20_000 });
  if (info.project.name === "phone") {
    const game = (await page.locator(".bi-console").boundingBox())!, rules = (await page.locator(".arc-howto").boundingBox())!;
    expect(game.y, "the game comes before the rules on a phone").toBeLessThan(rules.y);
  }
  await shot("levels");

  // Simple: blocks fall by themselves, drop when told, and wait while it's paused.
  await expect(async () => { if (await start.isVisible()) await start.click(); await expect(stat("SCORE")).toHaveText("0", { timeout: 1_000 }); }).toPass({ timeout: 20_000 });
  const wall = await painted(page);
  expect(wall.colours).toBeGreaterThan(8);
  expect(wall.h).toBeGreaterThan(wall.w);
  const pad = page.locator(".bi-pad");
  for (let i = 0; i < 4; i++) { for (let k = 0; k < 3; k++) await pad.getByRole("button", { name: i % 2 ? "Right" : "Left" }).click(); await pad.getByRole("button", { name: "TURN" }).click(); await pad.getByRole("button", { name: "DROP" }).click(); }
  await shot("simple");
  await page.getByRole("button", { name: "PAUSE" }).click();
  await expect(page.locator(".bi-board")).toContainText("Paused.");
  await page.getByRole("button", { name: "Ask Nana for a hint" }).click();
  await expect(page.locator(".arc-nana-text")).toContainText("My pick");
  await page.getByRole("button", { name: /Pick another level/ }).click();

  // Hard: drag a block in, then let Nana finish the first puzzle.
  await page.locator(".bi-card", { hasText: "Hard" }).click();
  await start.click();
  await expect(stat("BLOCKS")).toHaveText("0/7");
  await expect(page.locator(".bi-tray"), "every block is on the screen, so it can be dragged").toBeInViewport({ ratio: 1 });
  const board = (await page.locator(".bi-board canvas").boundingBox())!;
  let inPlace = false;
  for (let y = 0.3; y < 0.95 && !inPlace; y += 0.12) for (let x = 0.15; x < 0.9 && !inPlace; x += 0.1) {
    const from = (await page.locator(".bi-tray button").first().boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(board.x + board.width * x, board.y + board.height * y, { steps: 3 });
    await page.mouse.up();
    inPlace = (await stat("BLOCKS").textContent()) === "1/7";
  }
  expect(inPlace, "a block dragged onto the shape goes in").toBe(true);
  await shot("hard");
  await page.getByRole("button", { name: "START OVER" }).click();
  for (let i = 0; i < 7; i++) await page.getByRole("button", { name: "Ask Nana for a hint" }).click();
  await expect(page.locator(".bi-board")).toContainText("The bucket, done.");
  await page.getByRole("button", { name: "NEXT PUZZLE" }).click();
  await expect(stat("PUZZLE")).toHaveText("2");
  await page.getByRole("button", { name: /Pick another level/ }).click();

  // Wizard: the clock runs.
  await page.locator(".bi-card", { hasText: "Wizard" }).click();
  await start.click();
  const first = await stat("TIME").textContent();
  await expect(stat("TIME")).not.toHaveText(first!, { timeout: 5_000 });
  expect((await painted(page)).colours).toBeGreaterThan(8);
  await shot("wizard");
  expect(errors, "no script errors").toEqual([]);
});

// Calabash (/arcade/calabash): all three levels open, draw and play, by finger on a phone and by mouse and keys on a computer.
test("Calabash: all three levels open and play", async ({ page }, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const phone = info.project.name === "phone";
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`screen-${info.project.name}-calabash-${name}.png`) });
  const stat = (label: string) => page.locator(".cb-console .arc-stat", { hasText: label }).locator("strong");
  const number = async (label: string) => Number((await stat(label).textContent())!.replace(/,/g, ""));
  const board = page.locator(".cb-board canvas"), start = page.locator(".cb-start");

  await page.goto("/arcade/calabash", { waitUntil: "load" });
  await expect(start).toHaveText("START SIMPLE", { timeout: 20_000 });
  if (phone) {
    const game = (await page.locator(".cb-console").boundingBox())!, rules = (await page.locator(".arc-howto").boundingBox())!;
    expect(game.y, "the game comes before the rules on a phone").toBeLessThan(rules.y);
  }
  await shot("levels");

  for (const [level, bricks] of [["Simple", 81], ["Hard", 216], ["Wizard", 1_736]] as const) {
    await page.locator(".cb-card", { hasText: level }).click();
    await expect(start).toHaveText(`START ${level.toUpperCase()}`);
    await start.click();
    await expect(stat("SCORE")).toHaveText("0");
    expect(await number("BRICKS")).toBe(bricks);
    await expect(board, "the whole board is on the screen").toBeInViewport({ ratio: 0.99 });
    const box = (await board.boundingBox())!;
    expect(box.height).toBeGreaterThan(box.width);
    const colours = await board.evaluate((el) => {
      const c = el as HTMLCanvasElement, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data, seen = new Set<number>();
      for (let i = 0; i < d.length; i += 4 * 397) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      return seen.size;
    });
    expect(colours).toBeGreaterThan(5);
    await expect(page.locator(".cb-say")).toContainText("Tap");
    // Let the ball go. In Simple and Hard it must break something (or the next one does); in Wizard it only has to fly.
    const go = async () => { if (phone) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.7); else await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.7); };
    await expect(async () => { await go(); await expect(page.locator(".cb-say")).not.toContainText("Tap", { timeout: 700 }); }).toPass({ timeout: 15_000 });
    if (level === "Wizard") await page.waitForTimeout(900);
    else await expect(async () => { if ((await page.locator(".cb-say").textContent())!.includes("Tap")) await go(); expect(await number("BRICKS")).toBeLessThan(bricks); }).toPass({ timeout: 30_000 });
    await shot(level.toLowerCase());
    await page.getByRole("button", { name: "PAUSE" }).click();
    await expect(page.locator(".cb-board")).toContainText("Paused.");
    const held = await stat("SCORE").textContent();
    await page.waitForTimeout(600);
    expect(await stat("SCORE").textContent(), "nothing moves while it's paused").toBe(held);
    await page.getByRole("button", { name: "Ask Nana for a hint" }).click();
    await expect(page.locator(".arc-nana-text")).toContainText("My pick");
    await page.getByRole("button", { name: "PICK ANOTHER LEVEL" }).click();
  }
  expect(errors, "no script errors").toEqual([]);
});
