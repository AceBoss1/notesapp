// How the recorder's browser is started (also by tests/smoke/recorder.spec.ts, so what CI checks is what runs). A live that goes out as it
// happens is filmed as the page shows it, graphics and all: the page asks to capture its own tab, and these switches say yes to that one
// request without a prompt. Playwright's small headless shell can't capture a tab, so the full Chromium runs, still without a window.
// Never --use-fake-ui-for-media-stream with it: that answers the request with a made-up screen instead of this tab. The recorder asks for no
// camera or microphone, so nothing else needs it.
export const FULL = "chromium"; // Playwright's channel name for it
export const VIEW = { width: 1280, height: 720 };
export const ARGS = ["--autoplay-policy=no-user-gesture-required", "--disable-dev-shm-usage", "--auto-accept-this-tab-capture",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];
