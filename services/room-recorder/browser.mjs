// How the recorder's browser is started (also by tests/smoke/recorder.spec.ts, so what CI checks is what runs). A live that goes out as it
// happens is filmed as the page shows it, graphics and all: the page asks to capture its own tab, and these switches say yes to that one
// request without a prompt. Playwright's small headless shell can't capture a tab, so the full Chromium runs, still without a window.
// Never --use-fake-ui-for-media-stream with it: that answers the request with a made-up screen instead of this tab. The recorder asks for no
// camera or microphone, so nothing else needs it.
export const FULL = "chromium"; // Playwright's channel name for it
export const VIEW = { width: 1280, height: 720 };
// The window's own bars take some of its height, and one more appears when the capture starts ("sharing this tab"): the picture then came out
// 1280×580 on some runs (30 Dec 2026). So the page that goes out has no made-up size (viewport: null), and the window is made bigger until
// the page inside it is exactly VIEW. The page asks for it ("fit") until its own picture has the right size, before it starts recording.
export async function fitWindow(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget");
    const now = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    if (now.w !== VIEW.width || now.h !== VIEW.height) await cdp.send("Browser.setWindowBounds", { windowId, bounds: { width: bounds.width + VIEW.width - now.w, height: bounds.height + VIEW.height - now.h } });
    return `${now.w}x${now.h} in ${bounds.width}x${bounds.height}`;
  } finally { await cdp.detach().catch(() => {}); }
}
export const ARGS = ["--autoplay-policy=no-user-gesture-required", "--disable-dev-shm-usage", "--auto-accept-this-tab-capture",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];
