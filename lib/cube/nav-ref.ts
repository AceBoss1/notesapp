// The page a NotesCube viewer came from, for a view's traffic source (lib/cube/analytics-server.ts trafficSource). Moving between
// NotesCube pages doesn't change document.referrer (the app swaps pages itself), so CubeShell notes each address here as it changes.
// A child page's effects run before the shell's, so when the watch page asks, the noted address is still the page before it.
let noted = "";
export function noteCubePage(href: string) { noted = href; }
export function cubeReferrer(): string {
  if (typeof window === "undefined") return "";
  return noted && noted !== window.location.href ? noted : document.referrer;
}
