import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { DEFAULT_STUDIO } from "../../lib/studio";
import { ARGS, FULL, fitWindow } from "../../services/room-recorder/browser.mjs";

// What goes out to YouTube, Facebook and the crowd page (app/rooms/record, services/room-recorder): the recorder page is opened in the very
// browser the service starts, with the room's answers made up here, and what it records is read back with ffmpeg: the studio's own picture
// with its graphics, 1280×720, moving smoothly. A frame is kept with the run ("screens").
// No made-up screen: the window itself is sized (fitWindow). An option is only taken away, not put back to the project's, when it's given this way.
const none = async ({}: object, use: (v: never) => Promise<void>) => { await use(undefined as never); };
test.use({ channel: FULL, viewport: null, deviceScaleFactor: none, isMobile: none, hasTouch: none, launchOptions: { channel: FULL, args: ARGS } });

test("the recorder films the studio's picture, smoothly", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "one browser is enough");
  test.skip(spawnSync("ffmpeg", ["-version"]).status !== 0, "needs ffmpeg");
  let live = true, done = false;
  const said: string[] = [], chunks: Buffer[] = [];
  const studio = { ...DEFAULT_STUDIO, on: true, bug: { ...DEFAULT_STUDIO.bug, on: true, live: true, show: "Nigeria Decides", place: "Lagos" }, lower: { ...DEFAULT_STUDIO.lower, on: true, style: "breaking", kicker: "Results", head: "Counting has started in Mushin", name: "Amina Yusuf", role: "Reporter" }, ticker: { ...DEFAULT_STUDIO.ticker, on: true, tag: "LIVE", lines: ["Sample words for a test", "The ticker has to move smoothly"] } };
  await page.route("**/api/rooms/recorder", async (route) => {
    const b = route.request().postDataJSON() as { action: string };
    await route.fulfill({ json: b.action === "state" ? { live, mode: "relay", title: "Results night", communityName: "", hostName: "Host", hostUid: "h", poster: "", stage: [{ uid: "h", name: "Host", avatar: "", sub: "Host" }, { uid: "a", name: "Amina Yusuf", avatar: "" }], pulls: [], videoPulls: [], studio } : { ok: true } });
  });
  await page.exposeFunction("recorderChunk", async (file: string, _n: number, b64: string) => { if (file === "stage") chunks.push(Buffer.from(b64, "base64")); });
  await page.exposeFunction("recorderEvent", async (type: string, detail: string) => { said.push(`${type} ${detail}`.trim()); if (type === "tap") await page.mouse.click(2, 2); if (type === "fit") said.push(await fitWindow(page).catch((e) => String(e))); });
  await page.exposeFunction("recorderDone", async () => { done = true; });
  await page.goto("/rooms/record/test?token=x&ms=1000");
  await expect.poll(() => said.some((s) => s.startsWith("recording")), { timeout: 20_000 }).toBe(true);
  expect(said.join(" | "), "it films the whole picture").toContain("recording the whole picture");
  await page.waitForTimeout(8_000);
  expect(chunks.length, "a second at a time").toBeGreaterThan(5);
  live = false;
  await expect.poll(() => done, { timeout: 15_000 }).toBe(true);
  const file = info.outputPath("out.webm");
  writeFileSync(file, Buffer.concat(chunks));
  const read = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames", "-of", "json", file]).toString()) as { streams: { codec_type: string; width?: number; height?: number; nb_read_frames: string }[] };
  const video = read.streams.find((s) => s.codec_type === "video")!;
  info.annotations.push({ type: "frames", description: `${video.nb_read_frames} in about 8 seconds, ${video.width}x${video.height}` });
  console.log(`recorder: ${video.nb_read_frames} frames in about 8 seconds, ${video.width}x${video.height}; ${said.join(" | ")}`);
  expect([video.width, video.height]).toEqual([1280, 720]);
  expect(read.streams.some((s) => s.codec_type === "audio")).toBe(true);
  const sizes = new Set(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "frame=width,height", "-of", "csv=p=0", file]).toString().split("\n").map((l) => l.replace(/,+$/, "")).filter(Boolean));
  expect([...sizes], "the same size from the first picture to the last").toEqual(["1280,720"]);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "4", "-i", file, "-frames:v", "1", info.outputPath("screen-recorder-frame.png")]);
  expect(Number(video.nb_read_frames), "at least 12 pictures a second on a shared machine").toBeGreaterThan(96);
});
