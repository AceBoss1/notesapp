"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/moments-client";
import { chatContacts, type ChatContact, type ShareChat } from "@/lib/share-chats";

// The paperclip's menu in a chat (Adams, 21 Dec 2026): Photos, videos & files (the file picker, as before), Share a profile (sends a link to
// someone's profile, shown as the profile card with View profile: what sharing a contact used to be) and Share a contact card (a card like
// a printed complimentary card: lib/contact-card.ts, ContactCardMessage).
export type ShareKind = "profile" | "contact";
export type Pick = { uid?: string; username: string; name: string };
export type Me = { uid: string; username: string; name: string; avatar: string; isOrg?: boolean };

const ClipIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-5 w-5"><path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" /></svg>;

export function AttachMenu({ disabled, className, onFiles, onShare }: { disabled?: boolean; className: string; onFiles: () => void; onShare: (kind: ShareKind) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("touchstart", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const row = "flex w-full items-center gap-3 px-4 py-3 text-left font-ui text-sm font-semibold text-ink hover:bg-paper";
  const go = (f: () => void) => () => { setOpen(false); f(); };
  return (
    <div ref={wrap} className="relative shrink-0 self-end">
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={disabled} aria-label="Attach" aria-haspopup="menu" aria-expanded={open} title="Attach files, share a profile or a contact card" className={className}><ClipIcon /></button>
      {open && (
        <div role="menu" aria-label="Attach" data-attach-menu="" className="absolute bottom-full left-0 z-30 mb-2 w-64 overflow-hidden rounded-2xl border border-rule bg-card py-1 shadow-xl">
          <button type="button" role="menuitem" onClick={go(onFiles)} className={row}><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-crimson/10 text-crimson"><ClipIcon /></span><span>Photos, videos &amp; files<span className="block text-xs font-normal text-slate">Pictures, voice notes, documents</span></span></button>
          <button type="button" role="menuitem" onClick={go(() => onShare("profile"))} className={row}><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-crimson/10 text-lg">👤</span><span>Share a profile<span className="block text-xs font-normal text-slate">A link to a profile, with View profile</span></span></button>
          <button type="button" role="menuitem" onClick={go(() => onShare("contact"))} className={row}><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-crimson/10 text-lg">🪪</span><span>Share a contact card<span className="block text-xs font-normal text-slate">Photo, role, links and a QR code</span></span></button>
        </div>
      )}
    </div>
  );
}

let cache: Promise<ChatContact[]> | null = null;
const loadContacts = () => {
  cache ??= api<{ conversations: ShareChat[] }>("/api/messages").then((r) => chatContacts(r.conversations));
  cache.catch(() => { cache = null; });
  return cache;
};

// Whose profile or card to send: yours first ("My contact card"), then the people you chat with, or any @username.
export function SharePersonSheet({ kind, me, busy, onPick, onClose }: { kind: ShareKind; me: Me | null; busy: boolean; onPick: (p: Pick) => void; onClose: () => void }) {
  const [people, setPeople] = useState<ChatContact[] | null>(null);
  const [typed, setTyped] = useState("");
  useEffect(() => { loadContacts().then(setPeople).catch(() => setPeople([])); }, []);
  const card = kind === "contact";
  const title = card ? "Share a contact card" : "Share a profile";
  const others = (people ?? []).filter((p) => p.uid !== me?.uid);
  const handle = typed.trim().replace(/^@/, "").toLowerCase();
  const item = "flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-paper disabled:opacity-50";
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="flex max-h-[88dvh] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-card text-ink shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-rule px-4 py-3">
          <div><h2 className="font-ui text-base font-bold">{title}</h2><p className="text-xs text-slate">{card ? "A card with the photo, role, links and a QR code to the profile." : "Sends a link that shows as their profile card."}</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="pl-3 text-2xl leading-none text-slate">×</button>
        </div>
        <div className="overflow-y-auto py-1">
          {me?.username && (
            <button type="button" disabled={busy} onClick={() => onPick({ uid: me.uid, username: me.username, name: me.name })} className={item}>
              <Avatar src={me.avatar} alt="" size={44} square={card || !!me.isOrg} />
              <span className="min-w-0 flex-1"><span className="block font-ui text-sm font-bold">{card ? "My contact card" : "My profile"}</span><span className="block truncate text-xs text-slate">{me.name} · @{me.username}</span></span>
            </button>
          )}
          <p className="px-4 pb-1 pt-3 font-ui text-xs font-semibold text-slate">From your chats</p>
          {people === null && <p className="px-4 py-2 text-sm text-slate">Loading…</p>}
          {people && !others.length && <p className="px-4 py-2 text-sm text-slate">No chats yet. Type a username below.</p>}
          {others.map((p) => (
            <button key={p.uid} type="button" disabled={busy} onClick={() => onPick({ uid: p.uid, username: p.username, name: p.name })} className={item}>
              <Avatar src={p.avatar} alt="" size={40} square={card || !!p.isOrg} />
              <span className="min-w-0 flex-1"><span className="block truncate font-ui text-sm font-semibold">{p.name}</span><span className="block truncate text-xs text-slate">@{p.username}</span></span>
            </button>
          ))}
        </div>
        <form className="flex gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); if (handle) onPick({ username: handle, name: `@${handle}` }); }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type a @username" aria-label="Username" autoCapitalize="none" className="min-w-0 flex-1 rounded-full border border-rule bg-paper px-4 py-2 text-sm outline-none focus:border-crimson" />
          <button disabled={busy || !handle} className="rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
