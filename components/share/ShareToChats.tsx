"use client";

import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { useMember } from "@/lib/member-client";
import { api } from "@/lib/moments-client";
import { MESSAGES_LIVE } from "@/lib/moments-rules";
import { isKidUid } from "@/lib/kids";
import Avatar from "@/components/Avatar";
import { chatContacts, type ChatContact, type ShareChat } from "@/lib/share-chats";

// The first row of every #NotesApp share sheet (Adams, 19 Dec 2026: "This share should first list NotesApp contacts you're in chats with
// before any other app"): the people you have chats with, most recent first, like the contacts row of a phone's share sheet. One tap
// sends the link into that chat as a message from you (the chat shows its preview card); the picture then says Sent. Signed-in members
// only; a child profile never shares out.

let cache: { at: number; p: Promise<ChatContact[]> } | null = null;
function loadContacts(): Promise<ChatContact[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.p;
  const p = api<{ conversations: ShareChat[] }>("/api/messages").then((r) => chatContacts(r.conversations));
  p.catch(() => { cache = null; });
  cache = { at: Date.now(), p };
  return p;
}

export default function ShareToChats({ url, onSent, dark = false }: { url: string; onSent?: () => void; dark?: boolean }) {
  const { user } = useMember();
  const who = user === undefined ? auth.currentUser : user;
  const [people, setPeople] = useState<ChatContact[] | null>(null);
  const [sent, setSent] = useState<Record<string, "sending" | "sent">>({});
  const [err, setErr] = useState("");
  const allowed = MESSAGES_LIVE && !!who && !isKidUid(who.uid);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    loadContacts().then((p) => { if (live) setPeople(p); }).catch(() => { if (live) setPeople([]); });
    return () => { live = false; };
  }, [allowed]);
  if (!allowed || (people && !people.length)) return null;

  async function send(c: ChatContact) {
    if (sent[c.uid]) return;
    setErr("");
    setSent((s) => ({ ...s, [c.uid]: "sending" }));
    try {
      await api("/api/messages", { body: { toUid: c.uid, text: url } });
      setSent((s) => ({ ...s, [c.uid]: "sent" }));
      onSent?.();
    } catch (e) {
      setSent((s) => { const n = { ...s }; delete n[c.uid]; return n; });
      setErr(`${c.name.split(" ")[0]}: ${e instanceof Error ? e.message : "Couldn't send it."}`);
    }
  }

  const muted = dark ? "text-white/60" : "text-slate";
  return (
    <div className={`border-b ${dark ? "border-white/10" : "border-rule"} py-3`} data-share-chats="">
      <p className={`px-4 font-ui text-xs font-semibold ${muted}`}>Send in a NotesApp chat</p>
      <ul className="mt-2 flex gap-3 overflow-x-auto px-4 pb-1 pt-1.5" aria-label="Your chats">
        {people === null && [0, 1, 2, 3].map((i) => <li key={i} aria-hidden className={`h-[52px] w-[52px] shrink-0 animate-pulse rounded-full ${dark ? "bg-white/10" : "bg-paper"}`} />)}
        {people?.map((c) => {
          const state = sent[c.uid];
          return (
            <li key={c.uid} className="w-16 shrink-0">
              <button type="button" onClick={() => send(c)} disabled={!!state} aria-label={state === "sent" ? `Sent to ${c.name}` : `Send to ${c.name}`}
                className="flex w-full flex-col items-center gap-1 disabled:cursor-default">
                <span className="relative">
                  <Avatar src={c.avatar} alt="" size={52} square={!!c.isOrg} className={state === "sending" ? "opacity-50" : ""} />
                  {state === "sent" && <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-emerald-600 text-[11px] font-bold text-white">✓</span>}
                </span>
                <span className={`w-full truncate text-center text-[11px] leading-tight ${dark ? "text-white" : "text-ink"}`}>{state === "sent" ? "Sent" : state === "sending" ? "Sending…" : c.name.split(" ")[0]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="px-4 pt-1 text-xs text-crimson">{err}</p>}
    </div>
  );
}
