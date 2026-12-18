import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { visibleVideo } from "@/lib/cube/watch-server";
import { advanceAi, cubeAiDeps } from "@/lib/cube/ai-server";
import { cubeViewer, NO_STORE } from "@/lib/cube/api";
import { isBotAgent } from "@/lib/cube/rules";

export const dynamic = "force-dynamic";
// A long video's summary is a few Workers AI requests (lib/cube/ai-server.ts writeSummary): well inside two minutes.
export const maxDuration = 120;

// POST /api/cube/videos/[id]/ai (Bearer optional) → { pending, summary?, chapters? }. Moves the video's captions, summary and chapters one
// step (lib/cube/ai-server.ts advanceAi); the watch page and the studio call it while the video says aiPending. Only someone who may watch
// the video can nudge it, at most one step at a time per video (a lease), so calling it more often does no more work. Never breaks a page:
// any failure answers { pending: false }.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (isBotAgent(req.headers.get("user-agent") || "")) return NextResponse.json({ pending: false });
  const limited = await rateLimit(req, "cube-ai", clientIp(req), 30, 60);
  if (limited) return limited;
  try {
    const db = getAdminDb(), viewer = await cubeViewer(req);
    await visibleVideo(db, viewer, params.id);
    const ai = await advanceAi(db, params.id, cubeAiDeps());
    const pending = !!ai && (ai.stage === "captions" || ai.stage === "write");
    if (pending) return NextResponse.json({ pending: true }, { headers: NO_STORE });
    const { v } = await visibleVideo(db, viewer, params.id);
    const show = !v.aiOff;
    return NextResponse.json({ pending: false, ...(show && v.summary ? { summary: v.summary } : {}), ...(show && v.chapters?.length ? { chapters: v.chapters } : {}) }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ pending: false });
  }
}
