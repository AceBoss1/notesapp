import { SITE_URL } from "@/lib/host";

// Server components' read of NotesCube's own public API (lib/cube/types.ts), for page titles and share cards only (owner, 2 Dec 2026:
// the watch page's title, description and picture are the video's). It asks app/api/cube/** on the same address over HTTP, as a guest,
// so the pages need nothing from the server's internals, and a slow or missing API only means the generic NotesCube card: it gives up
// after a few seconds and never throws. The pages' content itself loads in the browser (components/cube/*).
// It asks the main site's address (SITE_URL; /api/cube answers on every host, middleware.ts) and not the visitor's: reading the visitor's
// address made the watch and channel pages build again on every visit, and now they are served from cache (Adams, 15 Dec 2026).
export async function cubePublicGet<T>(path: string, timeoutMs = 3500): Promise<T | null> {
  try {
    const res = await fetch(`${SITE_URL}${path}`, { headers: { Accept: "application/json" }, next: { revalidate: 60 }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
