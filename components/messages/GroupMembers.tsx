"use client";

import { useState } from "react";
import { api } from "@/lib/moments-client";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { GROUP_MEMBERS_MAX, type GroupInfo } from "@/lib/messages-rules";
import { uploadToR2 } from "@/lib/upload";
import { ConfirmDelete, OwnerDialog, dangerButton } from "@/components/ConfirmDelete";
import GroupAvatar from "./GroupAvatar";

export type GroupMember = { uid: string; username: string; displayName: string; avatar: string; admin: boolean };

// Who is in a group, and the controls the viewer is allowed: an admin renames the group, adds people (usernames), removes people and makes
// others admins; anyone can leave. The owner (who made it, or was handed it) also makes someone else the owner or deletes the group, and
// chooses who takes over before leaving (lib/group-owner-server.ts). Team rooms follow the team automatically, so they only list who is in.
export default function GroupMembers({ cid, group, members, banned = [], meUid, onChanged, onLeft, onClose }: { cid: string; group: GroupInfo; members: GroupMember[]; banned?: GroupMember[]; meUid: string; onChanged: () => void; onLeft: () => void; onClose?: () => void }) {
  const isAdmin = group.adminUids.includes(meUid);
  const team = group.scope === "team";
  const isOwner = !!group.ownerUid && group.ownerUid === meUid;
  const [heir, setHeir] = useState<GroupMember | null>(null); // the member I'm about to make the owner
  const [ask, setAsk] = useState<"" | "delete" | "leave">("");
  const [title, setTitle] = useState(group.title);
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setError("");
    try { await api(`/api/messages/groups/${cid}`, { body }); (after ?? onChanged)(); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }
  const others = members.filter((m) => m.uid !== meUid);
  const first = (m: GroupMember) => m.displayName.split(/\s+/)[0] || m.displayName;
  const small = "rounded border border-rule px-2 py-0.5 text-[11px] font-semibold hover:border-crimson hover:text-crimson disabled:opacity-50";

  return (
    <section className="mb-4 min-h-0 overflow-y-auto overscroll-contain rounded-lg border border-rule bg-card p-4 text-sm" aria-label="Group members">
      {/* It scrolls inside itself, so the buttons at the end are in reach however many members there are. */}
      {onClose && <button type="button" onClick={onClose} className="float-right -mr-1 -mt-1 rounded-full px-3 py-1.5 font-ui text-xs font-bold text-crimson hover:bg-paper">Done</button>}
      <p className="font-ui font-bold text-ink">{members.length} member{members.length === 1 ? "" : "s"}{team ? " · the team" : ` (up to ${group.membersMax ?? GROUP_MEMBERS_MAX})`}</p>
      <ul className="mt-2 divide-y divide-rule">
        {members.map((m) => (
          <li key={m.uid} className="flex flex-wrap items-center gap-2 py-2">
            <Avatar src={m.avatar} alt={m.displayName} size={28} />
            <span className="min-w-0 flex-1"><span className="font-bold text-ink">{m.displayName}{m.uid === meUid ? " (you)" : ""}</span><NameBadgeIcons username={m.username} size={13} /> <span className="text-slate">@{m.username}</span>{m.uid === group.ownerUid ? <span className="ml-2 rounded bg-crimson-deep px-1.5 py-0.5 text-[10px] font-bold text-white">owner</span> : m.admin && <span className="ml-2 rounded bg-crimson/10 px-1.5 py-0.5 text-[10px] font-bold text-crimson">{team ? "team" : "admin"}</span>}</span>
            {(isAdmin || isOwner) && !team && m.uid !== meUid && m.uid !== group.ownerUid && (
              <span className="flex basis-full flex-wrap gap-1 pl-9 sm:basis-auto sm:shrink-0 sm:pl-0">
                {isOwner && <button disabled={busy} onClick={() => { setError(""); setHeir(m); }} className={small}>Make owner</button>}
                {isAdmin && <>
                <button disabled={busy} onClick={() => act({ action: "admin", uid: m.uid, admin: !m.admin })} className={small}>{m.admin ? "Remove admin" : "Make admin"}</button>
                <button disabled={busy} onClick={() => { if (confirm(`Remove ${m.displayName} from the group?`)) void act({ action: "remove", uid: m.uid }); }} className={small}>Remove</button>
                {!m.admin && <button disabled={busy} onClick={() => { if (confirm(`Ban ${m.displayName}? They are removed and can't be added back until you unban them.`)) void act({ action: "ban", uid: m.uid, ban: true }); }} className={`${small} text-red-700`}>Ban</button>}
                </>}
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
      {!isAdmin && !team && (
        <p className="mt-3 border-t border-rule pt-3 text-[11px] text-slate">
          Only the group&apos;s admin{group.adminUids.length === 1 ? "" : "s"} ({members.filter((m) => m.admin).map((m) => m.displayName).join(", ") || "none yet"}) can add or remove people, ban members, remove messages, change the picture or switch member messages off. To flag a message to #NotesApp, use Report on it.
        </p>
      )}
      {isAdmin && !team && (
        <div className="mt-3 grid gap-3 border-t border-rule pt-3 sm:grid-cols-2">
          <div className="flex items-center gap-3">
            <GroupAvatar title={group.title} size={48} src={group.avatar} />
            <div className="text-[11px] text-slate">
              <label className="block cursor-pointer font-semibold text-crimson underline">Change group picture
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={busy} onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = "";
                  if (!f) return;
                  setBusy(true); setError("");
                  try { const url = await uploadToR2(f, "avatar"); await api(`/api/messages/groups/${cid}`, { body: { action: "avatar", url } }); onChanged(); }
                  catch (err) { setError(err instanceof Error ? err.message : "Couldn't use that picture."); }
                  finally { setBusy(false); }
                }} />
              </label>
              {group.avatar && <button type="button" disabled={busy} onClick={() => void act({ action: "avatar", url: "" })} className="mt-1 underline">Remove picture</button>}
            </div>
          </div>
          <label className="flex items-start gap-2 text-xs text-ink">
            <input type="checkbox" className="mt-0.5" checked={group.sendLocked === true} disabled={busy} onChange={(e) => void act({ action: "lock", locked: e.target.checked })} />
            <span>Only admins can send messages<span className="block text-[11px] text-slate">Everyone can still read. Switch it off to let all members write again.</span></span>
          </label>
        </div>
      )}
      {isAdmin && !team && banned.length > 0 && (
        <div className="mt-3 border-t border-rule pt-3 text-xs">
          <p className="font-semibold text-ink">Banned ({banned.length})</p>
          <ul className="mt-1 divide-y divide-rule">{banned.map((b) => <li key={b.uid} className="flex items-center gap-2 py-1.5"><span className="flex-1 text-slate">{b.displayName} @{b.username}</span><button disabled={busy} onClick={() => void act({ action: "ban", uid: b.uid, ban: false })} className={small}>Unban</button></li>)}</ul>
        </div>
      )}
      {isAdmin && !team && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) void act({ action: "rename", title }); }} className="flex items-end gap-2">
            <label className="flex-1 text-[11px] text-slate">Group name<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} className="mt-1 block w-full border border-rule bg-paper px-2 py-1.5 text-sm" /></label>
            <button disabled={busy || !title.trim() || title === group.title} className={small}>Rename</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); const u = names.split(/[\s,]+/).filter(Boolean); if (u.length) void act({ action: "add", usernames: u }, () => { setNames(""); onChanged(); }); }} className="flex items-end gap-2">
            <label className="flex-1 text-[11px] text-slate">Add people (usernames)<input value={names} onChange={(e) => setNames(e.target.value)} placeholder="@amaka, @tunde" className="mt-1 block w-full border border-rule bg-paper px-2 py-1.5 text-sm" /></label>
            <button disabled={busy || !names.trim()} className={small}>Add</button>
          </form>
          <p className="text-[11px] text-slate sm:col-span-2">You can add people you follow or who follow you.</p>
        </div>
      )}
      {!team && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-rule pt-4">
          <button type="button" disabled={busy} onClick={() => { setError(""); if (isOwner && others.length) setAsk("leave"); else if (confirm(others.length ? "Leave this group? You won't see its messages any more." : "Leave this group? You're the only one in it, so it will be deleted.")) void act({ action: "leave" }, onLeft); }} className="btn-ghost !px-5 !py-2.5">Leave group</button>
          {isOwner && <button type="button" disabled={busy} onClick={() => { setError(""); setAsk("delete"); }} className={dangerButton}>Delete group</button>}
        </div>
      )}
      {heir && (
        <OwnerDialog title={`Make ${first(heir)} the owner?`} busy={busy} onClose={() => setHeir(null)}>
          <p className="mt-2 text-sm text-slate">{heir.displayName} will own {group.title} and can delete it. {ask === "leave" ? "You can then leave. You won't be able to take it back." : "You stay an admin, but you won't be able to delete it or take it back."}</p>
          {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void act({ action: "owner", uid: heir.uid }, () => { setHeir(null); setAsk(""); onChanged(); })} className="btn-primary !px-5 !py-2.5">Make {first(heir)} the owner</button>
            <button type="button" disabled={busy} onClick={() => setHeir(null)} className="btn-ghost !px-5 !py-2.5">Cancel</button>
          </div>
        </OwnerDialog>
      )}
      {ask === "leave" && !heir && (
        <OwnerDialog title="Leaving a group you own" onClose={() => setAsk("")}>
          <p className="mt-2 text-sm text-slate">You own {group.title}. Choose who takes over before you leave, or delete it.</p>
          <ul className="mt-2 divide-y divide-rule">
            {others.map((m) => (
              <li key={m.uid} className="flex items-center gap-3 py-2.5"><Avatar src={m.avatar} alt="" size={32} /><span className="min-w-0 flex-1 truncate font-ui text-sm font-bold text-ink">{m.displayName}</span><button type="button" onClick={() => setHeir(m)} className={small}>Make owner</button></li>
            ))}
          </ul>
          <button type="button" onClick={() => setAsk("delete")} className={`${dangerButton} mt-3`}>Delete group</button>
        </OwnerDialog>
      )}
      {ask === "delete" && (
        <ConfirmDelete
          name={group.title} lead="This can't be undone." goesTitle={members.length > 1 ? `Deleted for all ${members.length} members` : "Deleted"}
          goes={["Every message, photo, video and file in the group", "Copies members kept from it", "Its scheduled calls"]}
          kept={["Anything reported to #NotesApp, so our team can finish checking it"]}
          onDelete={async (name) => { await api(`/api/messages/groups/${cid}`, { body: { action: "delete", name } }); onLeft(); }}
          onClose={() => setAsk("")}
        />
      )}
    </section>
  );
}
