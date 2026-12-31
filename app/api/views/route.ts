import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getAllNotes } from "@/lib/firestore-notes";
import { getAllUsers } from "@/lib/users";
import { countOwnerVisit, sourceFrom } from "@/lib/visits-server";
import { countVisitPlace } from "@/lib/visit-places-server";
import { placeFromHeaders } from "@/lib/visit-places";

// Records one visit into a per-day bucket (pageViews/{kind}_{id}_{yyyymmdd})
// so /api/trending can rank by a recent window instead of all-time.
// Best-effort de-duplication: one count per visitor IP per page per
// 30 minutes (in-memory, so per server instance), known bots ignored.
// It's a popularity signal, not audited analytics.
export async function POST(req: NextRequest) {
  try {
    if (/bot|crawl|spider|preview|facebookexternalhit|slurp|headless/i.test(req.headers.get("user-agent") || "")) {
      return NextResponse.json({ ok: true, counted: false });
    }
    const body = await req.json();
    const { kind, id } = body;
    if ((kind !== "note" && kind !== "profile" && kind !== "event" && kind !== "replay") || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
      return NextResponse.json({ error: "Invalid" }, { status: 400 });
    }
    if (await rateLimit(req, "view-ip", clientIp(req), 120, 600)) return NextResponse.json({ ok: true, counted: false });
    if (await rateLimit(req, "view-page", `${clientIp(req)}:${kind}:${id}`, 1, 1800)) {
      return NextResponse.json({ ok: true, counted: false });
    }

    const db = getAdminDb();
    // Only count pages that exist (and published notes), so junk ids can't create docs.
    // Checked against the shared 5-minute caches, so a visit costs one
    // write and no reads.
    // The owner, for their analytics (ownerViews): a journal's author (an organisation for its posts), or the profile's member.
    let ownerUid = "";
    if (kind === "note") {
      const note = (await getAllNotes({ publishedOnly: true })).find((n) => n.id === id);
      if (!note) return NextResponse.json({ ok: true, counted: false });
      ownerUid = note.authorUid || (note.authorUsername ? (await getAllUsers()).find((u) => u.username === note.authorUsername)?.uid ?? "" : "");
    } else if (kind === "event") {
      // Only a public event that isn't cancelled is counted (Trending → Events); the host gets it in their analytics.
      const e = (await db.doc(`events/${id}`).get()).data();
      if (!e || e.visibility !== "public" || e.cancelled) return NextResponse.json({ ok: true, counted: false });
      ownerUid = String(e.hostUid ?? "");
    } else if (kind === "replay") {
      // A listed replay (lib/live-recording.ts), for Trending → Replays; the host gets it in their analytics.
      const r = (await db.doc(`replays/${id}`).get()).data();
      if (!r || r.listed !== true) return NextResponse.json({ ok: true, counted: false });
      ownerUid = String(r.hostUid ?? "");
      await db.doc(`replays/${id}`).update({ views: FieldValue.increment(1) }).catch(() => {});
    } else {
      const user = (await getAllUsers()).find((u) => u.username === id);
      if (!user) return NextResponse.json({ ok: true, counted: false });
      ownerUid = user.uid;
    }

    const day = new Date().toISOString().slice(0, 10);
    await db
      .doc(`pageViews/${kind}_${id}_${day.replace(/-/g, "")}`)
      .set({ kind, id, day, count: FieldValue.increment(1) }, { merge: true });
    await countOwnerVisit(db, ownerUid, kind, id, sourceFrom(body, req.headers.get("host"))).catch(() => {});
    // Where it came from, estimated from the address (lib/visit-places.ts): the site's day, and the owner's Viewers.
    await countVisitPlace(db, placeFromHeaders((n) => req.headers.get(n)), { ownerUid, group: kind === "replay" ? "watch" : "visit" });
    return NextResponse.json({ ok: true, counted: true });
  } catch (err) {
    console.error("view tracking failed:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
