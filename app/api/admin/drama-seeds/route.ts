import { NextRequest, NextResponse } from "next/server";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { isSuper } from "@/lib/admin-access";
import { DramaError } from "@/lib/drama-server";
import { DramaSeedError, deleteOldCopies, planDramaSeeds, seedCoverDone, seedCoverStart, seedDramaSeason } from "@/lib/drama-seeds-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin → NotesDrama, "Seed dramas" (lib/drama-seeds.ts, lib/drama-seeds-server.ts). Super admins and the owner only: it writes series
// on a member's behalf. GET → { plans }: each show, its seasons (seeded already or not), and the author's older copies of it.
// POST, each with confirm: true:
//   { action: "season", key, season, text, publish } → one season laid out from its text and saved (Season 1 first)
//   { action: "cover-start", key, season, type, size, hash } → { uploadId, uploadUrl } or { skip: true } when that cover is already there
//   { action: "cover-done", key, season, uploadId, hash } → { id, cover }
//   { action: "delete-old", key } → { deleted }: the author's older copies of the show, only when the admin ticked it
async function staff(req: NextRequest) {
  const a = await verifyAdminAccess(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
  if (!isSuper(a.access) && !a.owner) throw new DramaSeedError("Only super admins can seed dramas.", 403);
  return a;
}
const fail = (e: unknown) => {
  if (e instanceof DramaSeedError || e instanceof DramaError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof AccessError || String((e as { code?: unknown })?.code ?? "").startsWith("auth/")) return NextResponse.json({ error: "Staff only." }, { status: 403 });
  console.error("[drama seeds]", e);
  return NextResponse.json({ error: "Couldn't seed that just now; nothing was changed. Try again." }, { status: 500 });
};

export async function GET(req: NextRequest) {
  try {
    await staff(req);
    return NextResponse.json({ plans: await planDramaSeeds(getAdminDb()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e); }
}

export async function POST(req: NextRequest) {
  try {
    await staff(req);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.confirm !== true) return NextResponse.json({ error: "Check what will change first, then confirm." }, { status: 400 });
    const db = getAdminDb();
    switch (b.action) {
      case "season": return NextResponse.json(await seedDramaSeason(db, b));
      case "cover-start": return NextResponse.json(await seedCoverStart(db, b));
      case "cover-done": return NextResponse.json(await seedCoverDone(db, b));
      case "delete-old": return NextResponse.json(await deleteOldCopies(db, b));
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) { return fail(e); }
}
