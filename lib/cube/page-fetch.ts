import { headers } from "next/headers";

// Server components' read of NotesCube's own public API (lib/cube/types.ts), for page titles and share cards only (owner, 2 Dec 2026:
// the watch page's title, description and picture are the video's). It asks app/api/cube/** on the same address over HTTP, as a guest,
// so the pages need nothing from the server's internals, and a slow or missing API only means the generic NotesCube card: it gives up
// after a few seconds and never throws. The pages' content itself loads in the browser (components/cube/*).
export async function cubePublicGet<T>(path: string, timeoutMs = 3500): Promise<T | null> {
  try {
    const h = headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    if (!host) return null;
    const proto = h.get("x-forwarded-proto") || (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https");
    const res = await fetch(`${proto}://${host}${path}`, { headers: { Accept: "application/json" }, next: { revalidate: 60 }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
