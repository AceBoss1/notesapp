import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { clockitFeed, setNotInterested, setSaved } from "@/lib/clockit-server";
import { cleanDays, isClockitFeed } from "@/lib/clockit";
import { mediaDeps, mediaFail, mediaViewer } from "@/lib/media-api";

export const dynamic = "force-dynamic";

// 👌 ClockIt-Na (lib/clockit.ts, docs/CLOCKIT.md).
// GET ?feed=foryou|following|trending&cursor=&v=<post to open on>&days=1|7|30, ?u=<username> for one creator's videos, or
// ?remixes=<post>&sort=top|new for every remix of one video
// → { items: [{ post, owner, why, following }], next, feed, owner? }. Signed out: For you, Trending and creators' public videos.
export async function GET(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    const limited = await rateLimit(req, "clockit-feed", viewer?.uid ?? clientIp(req), 240, 600);
    if (limited) return limited;
    const p = req.nextUrl.searchParams;
    const username = p.get("u");
    const remixesOf = p.get("remixes");
    const feedParam = p.get("feed");
    const feed = username ? "creator" : remixesOf ? "remixes" : isClockitFeed(feedParam) && feedParam !== "creator" && feedParam !== "remixes" ? feedParam : "foryou";
    return NextResponse.json(await clockitFeed(getAdminDb(), viewer, { feed, cursor: p.get("cursor"), start: p.get("v"), username, days: cleanDays(p.get("days")), level: p.get("level"), remixesOf, sort: p.get("sort") === "new" ? "new" : "top" }, mediaDeps()));
  } catch (err) {
    return mediaFail(err, "Couldn't load ClockIt-Na");
  }
}

// POST { action: "not-interested", id, on? } → { hidden } (signed in): the video leaves your feeds; on: false brings it back.
// POST { action: "save", id, on } → { saved } (signed in): the bookmark; saved videos show in Saved (/saved, GET /api/clockit/saved).
export async function POST(req: NextRequest) {
  try {
    const viewer = await mediaViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "clockit-prefs", viewer.uid, 120, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    if (body.action === "save") return NextResponse.json(await setSaved(getAdminDb(), viewer, body.id, body.on !== false), { headers: { "Cache-Control": "no-store" } });
    if (body.action !== "not-interested") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    return NextResponse.json(await setNotInterested(getAdminDb(), viewer, body.id, body.on !== false));
  } catch (err) {
    return mediaFail(err, "Couldn't save that");
  }
}
