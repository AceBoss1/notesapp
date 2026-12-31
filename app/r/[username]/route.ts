import { NextRequest, NextResponse } from "next/server";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_DAYS, safeTarget } from "@/lib/referrals";
import { connectPreviewHtml, isLinkPreviewBot } from "@/lib/connect-card";
import { connectPerson } from "@/lib/connect-card-server";

// A member's referral or affiliate link: /r/<username>, or /r/<username>?to=/shop/<item>. Remembers who sent the visitor for
// REFERRAL_COOKIE_DAYS (the latest link wins), then goes on to the page: sign-up by default, or the product. Whether the member can
// earn is checked later, when there is something to earn (lib/referrals-server.ts).
export async function GET(req: NextRequest, { params }: { params: { username: string } }) {
  const u = String(params.username ?? "").toLowerCase();
  // The plain link goes on to /signup?by=<username>, so its preview is "Let's connect on #NotesApp" with their name and photo
  // (lib/connect-card.ts); a product link keeps the product's own.
  const asked = req.nextUrl.searchParams.get("to");
  const to = asked ? safeTarget(asked) : /^[a-z0-9_-]{2,30}$/.test(u) ? `/signup?by=${u}` : "/signup";
  // A preview app (WhatsApp, Facebook, X…) gets the card itself: many don't follow the redirect, and showed the site's plain preview.
  const person = !asked && to !== "/signup" && isLinkPreviewBot(req.headers.get("user-agent")) ? await connectPerson(u) : null;
  const res = person
    ? new NextResponse(connectPreviewHtml(person, req.nextUrl.origin, to), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", Vary: "User-Agent" } })
    : NextResponse.redirect(new URL(to, req.nextUrl.origin));
  if (!person && /^[a-z0-9_-]{2,30}$/.test(u)) {
    res.cookies.set(REFERRAL_COOKIE, u, { path: "/", maxAge: REFERRAL_COOKIE_DAYS * 86_400, sameSite: "lax", secure: req.nextUrl.protocol === "https:", httpOnly: true });
  }
  return res;
}
