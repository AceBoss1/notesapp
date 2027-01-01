import { expect, test } from "@playwright/test";
import { sharpEncodings } from "../../lib/picture-size";

// 720p in approved lives (docs/PICTURE_SIZE.md): the producer's side on the try-out studio, a reporter's phone, the election page's choice, and that a
// real browser agrees to send one camera in the sizes we ask for. Made-up people. Pictures are kept with the run ("screens").
test("a producer sees each camera's size, and puts a second report beside another or in a quarter", async ({ page }, info) => {
  test.setTimeout(90_000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/studio?pro=1", { waitUntil: "load" });
  const studio = page.locator('[role="region"][aria-label^="Media Live Studio PRO by NotesApp"]'), saver = page.getByRole("switch", { name: "Put all viewers on 480p" });
  await expect(async () => { if ((await saver.getAttribute("aria-checked")) !== "true") await saver.click({ timeout: 2_000 }); await expect(saver).toHaveAttribute("aria-checked", "true", { timeout: 1_000 }); }).toPass({ timeout: 30_000 });
  await expect(studio).toContainText("Switched on by a producer."); await saver.click();
  const kwame = page.getByRole("button", { name: "More for Kwame Asante" });
  await kwame.scrollIntoViewIfNeeded(); await kwame.click(); await expect(page.getByRole("menuitem", { name: "Side by side with Tunde Bakare" })).toBeVisible();
  const menu = page.getByRole("menu"), box = (await menu.boundingBox())!, size = page.viewportSize()!;
  expect(box.y >= 0 && box.x >= 0 && box.y + box.height <= size.height && box.x + box.width <= size.width, `the whole menu is on the screen (${JSON.stringify(box)})`).toBe(true);
  await page.screenshot({ path: info.outputPath(`screen-${info.project.name}-sizes.png`) });
  await page.getByRole("menuitem", { name: "Quarter inset on Tunde Bakare" }).click();
  await expect(studio.locator('[data-layout="quarter"]')).not.toHaveCount(0); await expect(menu).toHaveCount(0);
  const picture = studio.getByRole("img", { name: /The live programme/ }).first();
  await picture.scrollIntoViewIfNeeded(); await picture.screenshot({ path: info.outputPath(`screen-${info.project.name}-quarter.png`) });
  expect(errors, "no script errors").toEqual([]);
});

test("a reporter's phone says what it's sending", async ({ page }, info) => {
  await page.goto("/studio/callers", { waitUntil: "load" });
  const phone = page.locator('[data-try="sending"]'), size = phone.locator("[data-sending-size]");
  await expect(size).toContainText("You're sending 720p. That's about 1.2 GB an hour of your data.");
  await phone.screenshot({ path: info.outputPath(`screen-${info.project.name}-sending.png`) });
  await expect(async () => { await phone.getByRole("button", { name: "Try a weak signal" }).click({ timeout: 2_000 }); await expect(size).toContainText("It can still go on air", { timeout: 1_000 }); }).toPass({ timeout: 30_000 });
  await phone.screenshot({ path: info.outputPath(`screen-${info.project.name}-sending-weak.png`) });
});

test("one camera goes out in three sizes, and a size starts and stops without the camera going down", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "one browser is enough");
  await page.goto("/robots.txt");
  const sent = await page.evaluate(async ([off, on]) => {
    const c = document.createElement("canvas"); c.width = 1920; c.height = 1080; const g = c.getContext("2d")!, t = setInterval(() => { g.fillStyle = `hsl(${performance.now() / 20} 60% 50%)`; g.fillRect(0, 0, 1920, 1080); }, 40);
    const a = new RTCPeerConnection(), track = c.captureStream(25).getVideoTracks()[0], tx = a.addTransceiver(track, { direction: "sendonly", sendEncodings: off! });
    await a.setLocalDescription(await a.createOffer()); const sdp = a.localDescription!.sdp;
    const active = () => tx.sender.getParameters().encodings.map((e) => `${e.rid}${e.active ? "+" : "-"}`).join(" "), before = active();
    const p = tx.sender.getParameters(); p.encodings.forEach((e, i) => { e.active = on![i].active !== false; }); await tx.sender.setParameters(p);
    const after = active(); clearInterval(t); a.close(); return { rids: /a=simulcast:send (\S+)/.exec(sdp)?.[1], before, after, live: track.readyState };
  }, [sharpEncodings({ kbps: 600, fps: 24, height: 480 }, 1080, { big: true, full: false }), sharpEncodings({ kbps: 600, fps: 24, height: 480 }, 1080, { big: true, full: true })]);
  expect(sent).toEqual({ rids: "c;b;~a", before: "c+ b+ a-", after: "c+ b+ a+", live: "live" });
});
