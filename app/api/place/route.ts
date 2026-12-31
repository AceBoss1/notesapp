import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { PlaceError } from "@/lib/member-place";
import { ageOf, getPlace, savePlace } from "@/lib/member-place-server";

export const dynamic = "force-dynamic";

// Your place (lib/member-place.ts). GET → { place, allowed } (yours, private, or null; allowed is false for children's profiles). POST { country, state, city, show } → { place }; an empty
// country removes it. Written here, not from the browser, so only the part you chose to show reaches your public profile.
async function me(req: NextRequest) {
  return verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof PlaceError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

export async function GET(req: NextRequest) {
  const user = await me(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const db = getAdminDb();
    const [place, age] = await Promise.all([getPlace(db, user.uid), ageOf(db, user.uid)]);
    return NextResponse.json({ place, allowed: !age.kid }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load your place");
  }
}

export async function POST(req: NextRequest) {
  const user = await me(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const limited = await rateLimit(req, "place", user.uid, 20, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    return NextResponse.json(await savePlace(getAdminDb(), user.uid, b && typeof b === "object" ? b : {}));
  } catch (err) {
    return fail(err, "Couldn't save your place");
  }
}
