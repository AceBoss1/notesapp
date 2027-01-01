import { NextRequest, NextResponse } from "next/server";
import { trendByPlace, trendPlaceQuery } from "@/lib/place-boards-server";
import { checkReply } from "@/lib/content-checks-reply";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { firstValue } from "@/lib/growth-server";
import {
  CommunityError, addComment, communitiesIHost, communitiesIRun, createCircle, createCommunity, createPost, decide, directory, trendingCommunities, insights, join, leave, like, listCircles,
  listComments, listMembers, listPosts, pinPost, removeComment, removeMember, removePost, rotateInvite, setCircleMembers, setRole, unban,
  updateSettings, viewCommunity,
} from "@/lib/community-server";
import { answerCommunityOffer, cancelCommunityOffer, deleteCommunity, deletePreview, offerCommunity, ownerCard } from "@/lib/community-owner-server";
import { deleteObject, privateFilesConfigured } from "@/lib/private-files";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // deleting a big community clears its posts and files; the cron finishes one that needs longer
const viewer = async (req: NextRequest) => (await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null))?.uid ?? null;
const fail = (err: unknown, what: string) => {
  const cc = checkReply(err);
  if (cc) return cc;
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, what);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const ok = (body: unknown) => NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

// Communities (lib/community-server.ts). Signed out is fine for what non-members may see; `as` is an admin's "View as".
//   GET                       → { communities }: the directory (invite-only ones only for their members), with my status in each
//   GET ?trending=1|7|30      → { communities }: the discoverable ones with the most activity in that window
//       …&level=&country=&state=&city= → by the community's own place, with nearNote where it carries on wider (Places part 5)
//   GET ?id=                  → the community as this person (or `as`) sees it: details, role, tabs, channels
//   GET ?id=&posts=<channel>  → { posts }
//   GET ?comments=<postId>    → { comments }
//   GET ?id=&members=active|pending|banned → { members }
//   GET ?id=&owner=1 → { offer } · ?id=&deleting=1 → { preview } what deleting it would take (the owner only)
//   GET ?id=&insights=1 · ?id=&circles=1 · ?run=1 → { communities } I own or help run (for linking one to my site)
export async function GET(req: NextRequest) {
  try {
    const uid = await viewer(req);
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    const id = q.get("id") ?? "", as = q.get("as") ?? undefined;
    if (q.get("run")) return ok({ communities: uid ? await communitiesIRun(db, uid) : [] });
    if (q.get("host")) return ok({ communities: uid ? await communitiesIHost(db, uid) : [] });
    if (q.get("comments")) return ok({ comments: await listComments(db, uid, q.get("comments")!, as) });
    // The same for everyone, so the CDN keeps it 5 minutes (it reads a week of posts, comments and joins).
    // Trending by place (Places part 5): ?level=&country=&state=&city= narrows to communities set in that place (their own place).
    if (q.get("trending") && q.get("level")) {
      const all = await trendingCommunities(db, Number(q.get("trending")), new Date(), 300);
      const r = await trendByPlace(db, all, (c) => c.place ?? null, trendPlaceQuery(q), 30);
      return NextResponse.json({ communities: r.list, placeLevels: r.placeLevels, ...(r.place ? { place: r.place } : {}) }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" } });
    }
    if (q.get("trending")) return NextResponse.json({ communities: await trendingCommunities(db, Number(q.get("trending"))) }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
    if (!id) return ok({ communities: await directory(db, uid) });
    if (q.get("posts")) return ok(await listPosts(db, uid, id, q.get("posts")!, as));
    if (q.get("members")) return ok({ members: await listMembers(db, uid, id, as, q.get("members") as "active" | "pending" | "banned") });
    if (q.get("insights")) { if (!uid) return ok({ error: "Sign in first." }); return ok({ insights: await insights(db, uid, id) }); }
    if (q.get("owner") || q.get("deleting")) { if (!uid) return ok({ error: "Sign in first." }); return ok(q.get("owner") ? await ownerCard(db, uid, id) : { preview: await deletePreview(db, uid, id) }); }
    if (q.get("circles")) { if (!uid) return ok({ circles: [] }); return ok({ circles: await listCircles(db, uid, id) }); }
    return ok(await viewCommunity(db, id, uid, as));
  } catch (err) {
    return fail(err, "Couldn't load the community");
  }
}

// POST { action, … } (signed in): create · settings · invite_rotate · join · leave · decide · role · remove · ban · unban · post ·
// remove_post · pin · like · comment · remove_comment · circle · circle_members · handover { to } · handover_cancel · handover_answer
// { accept } · delete { name } (the owner: lib/community-owner-server.ts)
export async function POST(req: NextRequest) {
  try {
    const uid = await viewer(req);
    if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "community", uid, 600, 3600);
    if (limited) return limited;
    const db = getAdminDb();
    const b = await req.json().catch(() => ({}));
    const id = String(b.id ?? "");
    switch (b.action) {
      case "create": return ok({ community: await createCommunity(db, uid, b) });
      case "settings": return ok({ community: await updateSettings(db, uid, id, b.settings) });
      case "invite_rotate": return ok({ inviteCode: await rotateInvite(db, uid, id) });
      case "join": return ok({ member: await join(db, uid, id, b) });
      case "leave": await leave(db, uid, id); return ok({ ok: true });
      case "decide": await decide(db, uid, id, String(b.uid), b.approve === true); return ok({ ok: true });
      case "role": await setRole(db, uid, id, String(b.uid), b.role); return ok({ ok: true });
      case "remove": await removeMember(db, uid, id, String(b.uid), false); return ok({ ok: true });
      case "ban": await removeMember(db, uid, id, String(b.uid), true); return ok({ ok: true });
      case "unban": await unban(db, uid, id, String(b.uid)); return ok({ ok: true });
      case "post": { const post = await createPost(db, uid, id, String(b.channel ?? ""), b); await firstValue(db, uid, "community"); return ok({ post }); }
      case "remove_post": await removePost(db, uid, String(b.postId)); return ok({ ok: true });
      case "pin": await pinPost(db, uid, String(b.postId), b.pinned === true); return ok({ ok: true });
      case "like": await like(db, uid, String(b.postId), b.on === true); return ok({ ok: true });
      case "comment": { const comment = await addComment(db, uid, String(b.postId), b.text); await firstValue(db, uid, "community"); return ok({ comment }); }
      case "remove_comment": await removeComment(db, uid, String(b.commentId)); return ok({ ok: true });
      case "circle": return ok({ circle: await createCircle(db, uid, id, b) });
      case "circle_members": await setCircleMembers(db, uid, id, String(b.circleId), b.memberUids); return ok({ ok: true });
      case "handover": await offerCommunity(db, uid, id, b.to); return ok({ ok: true });
      case "handover_cancel": await cancelCommunityOffer(db, uid, id); return ok({ ok: true });
      case "handover_answer": return ok(await answerCommunityOffer(db, uid, id, b.accept));
      case "delete": await deleteCommunity(db, uid, id, b.name, privateFilesConfigured() ? deleteObject : undefined); return ok({ ok: true });
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
