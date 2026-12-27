import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { MessageError } from "@/lib/messages-server";
import { addGroupMembers, banGroupMember, removeGroupMember, removeGroupMessage, renameGroup, setGroupAdmin, setGroupAvatar, setSendLocked } from "@/lib/groups-server";
import { deleteGroup, makeGroupOwner } from "@/lib/group-owner-server";
import { authed, fail } from "@/lib/moments-api";
import { deleteObject, privateFilesConfigured } from "@/lib/private-files";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // deleting a long group clears its messages and files; the cron finishes one that needs longer

// POST { action: "rename", title } | { action: "add", usernames } | { action: "remove", uid } (an admin removes someone) | { action: "leave" } |
// { action: "admin", uid, admin: boolean } | { action: "avatar", url } | { action: "lock", locked } (only admins can write) | { action: "ban", uid, ban } |
// { action: "remove_message", messageId } (an admin takes a message out) | { action: "owner", uid } (the owner hands the group over) |
// { action: "delete", name } (the owner deletes it for everyone; name is the group's name, typed)
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await authed(req, "messages", true);
    const limited = await rateLimit(req, "group-edit", me.uid, 30, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    const files = privateFilesConfigured() ? deleteObject : undefined;
    switch (body.action) {
      case "rename": await renameGroup(db, me.uid, params.id, body.title); break;
      case "add": {
        const names: string[] = (Array.isArray(body.usernames) ? body.usernames : []).map((n: unknown) => String(n).trim().replace(/^@/, "").toLowerCase()).filter(Boolean).slice(0, 60);
        const docs = names.length ? await db.getAll(...names.map((n) => db.doc(`usernames/${n}`))) : [];
        if (docs.some((d) => !d.exists)) throw new MessageError(404, "One of those usernames wasn't found.");
        await addGroupMembers(db, me.uid, params.id, docs.map((d) => String(d.data()?.uid)));
        break;
      }
      case "remove": await removeGroupMember(db, me.uid, params.id, String(body.uid ?? "")); break;
      case "leave": await removeGroupMember(db, me.uid, params.id, me.uid, files); break;
      case "owner": await makeGroupOwner(db, me.uid, params.id, String(body.uid ?? "")); break;
      case "delete": await deleteGroup(db, me.uid, params.id, body.name, files); break;
      case "admin": await setGroupAdmin(db, me.uid, params.id, String(body.uid ?? ""), body.admin === true); break;
      case "avatar": await setGroupAvatar(db, me.uid, params.id, body.url); break;
      case "lock": await setSendLocked(db, me.uid, params.id, body.locked === true); break;
      case "ban": await banGroupMember(db, me.uid, params.id, String(body.uid ?? ""), body.ban !== false); break;
      case "remove_message": await removeGroupMessage(db, me.uid, params.id, String(body.messageId ?? ""), files); break;
      default: throw new MessageError(400, "Unknown action.");
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err, "Couldn't update the group");
  }
}
