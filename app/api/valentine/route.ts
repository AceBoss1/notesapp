import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { ValentineError, askAbout, enter, judgeList, judgeMark, myValentine, publicValentine, recountMine, remindMe, withdraw } from "@/lib/valentine-server";
<<<<<<< HEAD
=======
import { notYet } from "@/lib/valentine";
>>>>>>> push/valentine-visible
import { ChallengeError, enrol } from "@/lib/challenge-server";

export const dynamic = "force-dynamic";

<<<<<<< HEAD
// The Valentine creator challenge (lib/valentine-server.ts). While its pages are switched off, GET says only { phase: "hidden" } and
// everything else answers 404.
=======
// The Valentine creator challenge (lib/valentine-server.ts). While its pages are switched off, or only say what's coming, GET says only
// { phase: "hidden" } or { phase: "teaser" } (never the prizes, dates or numbers), nobody can enter, and everything else answers 404.
>>>>>>> push/valentine-visible
// GET                     → the public state: phase, dates, contenders, champion, announced winners (cached a minute)
// GET ?me=1   (signed in) → my numbers, my entries and what I could enter
// GET ?judge=1            → the entries to mark (the challenge's judges only)
// POST { action: "enter", kind, ref, promises: { own, consent, rules }, million? } | { action: "withdraw", id } | { action: "recount" } |
//      { action: "remind" } | { action: "mark", id, marks: { story, honesty, use } }
// POST { action: "about-me", entry, name, contact, why }     anyone, signed in or not: "This story is about me"
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
async function me(req: NextRequest) {
  const u = await verifySignedInRequest(bearer(req)).catch(() => null);
  if (!u) throw new ValentineError(401, "Sign in first.");
  return u;
}
const fail = (e: unknown) => {
  if (e instanceof ValentineError || e instanceof ChallengeError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("valentine", e);
  return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 500 });
};
const own = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    if (q.get("me") === "1") return NextResponse.json(await myValentine(db, (await me(req)).uid), own);
    if (q.get("judge") === "1") return NextResponse.json({ entries: await judgeList(db, (await me(req)).uid) }, own);
    const p = await publicValentine(db);
<<<<<<< HEAD
    return NextResponse.json(p.phase === "hidden" ? { phase: "hidden" } : p, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
=======
    return NextResponse.json(notYet(p.phase) ? { phase: p.phase } : p, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
>>>>>>> push/valentine-visible
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getAdminDb();
    const body = await req.json().catch(() => ({}));
    if (body.action === "about-me") {
      const u = await verifySignedInRequest(bearer(req)).catch(() => null);
      const limited = await rateLimit(req, "valentine-about", u?.uid ?? clientIp(req), 5, 3600);
      if (limited) return limited;
      return NextResponse.json(await askAbout(db, body, u?.uid ?? null));
    }
    const u = await me(req);
    const limited = await rateLimit(req, "valentine", u.uid, 30, 600);
    if (limited) return limited;
    switch (body.action) {
      case "enter": {
        const entry = await enter(db, u, body);
        // The ₦1m challenge too, if they ticked it: new members count there only after they've joined it. It never stops the entry.
        const million = body.million === true ? await enrol(db, u).then(() => "joined").catch((e) => (e instanceof ChallengeError ? e.message : "Couldn't join the ₦1m challenge just now.")) : undefined;
        return NextResponse.json({ entry, ...(million ? { million } : {}) });
      }
      case "withdraw": await withdraw(db, u.uid, body.id); return NextResponse.json({ ok: true });
      case "recount": return NextResponse.json(await recountMine(db, u.uid));
      case "remind": await remindMe(db, u.uid); return NextResponse.json({ ok: true });
      case "mark": return NextResponse.json({ marks: await judgeMark(db, u.uid, body.id, body.marks) });
      default: return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return fail(e);
  }
}
