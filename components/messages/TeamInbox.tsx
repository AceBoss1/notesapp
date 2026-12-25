"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { switchTo, useActing, type ActingAs } from "@/lib/acting-as";
import Inbox from "./Inbox";
import Thread from "./Thread";

// Messages as the organisation (owner, 24 Dec 2026): switched to an organisation as its admin (lib/acting-as.ts), Messages shows the
// organisation's inbox instead of your own: its chats (NotesChat button chats included) from the server, refreshed every few seconds,
// and replies sent as the organisation (the server keeps who wrote each one: lib/moments-api.ts authed). Your own chats come back when
// you switch back. Writers post for the organisation but don't get its inbox.
type Person = { uid: string; username: string; displayName: string; avatar: string; official?: boolean };
type Row = { id: string; kind: "direct" | "group"; lastText: string; lastAt: string; lastFromMe: boolean; unread: number; with?: Person; group?: { title: string } };
type Msg = { id: string; from: string; text: string; createdAt: string; sentBy?: string; attachments?: unknown[]; sticker?: string };

async function api(user: User, path: string, init?: RequestInit) {
  const r = await fetch(path, { ...init, headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${await user.getIdToken()}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}
function useUser() {
  const [u, setU] = useState<User | null>(null);
  useEffect(() => onAuthStateChanged(auth, setU), []);
  return u;
}
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

function Banner({ a }: { a: ActingAs }) {
  return (
    <div className="flex items-center gap-2 border-b border-rule bg-crimson/5 px-4 py-2 text-xs text-ink">
      <span className="min-w-0 flex-1">{a.name}&apos;s inbox. Replies go as {a.name}.</span>
      <button type="button" onClick={() => switchTo(null)} className="font-semibold text-crimson underline">Switch back</button>
    </div>
  );
}

export function TeamInbox({ a, as: Heading = "h2" }: { a: ActingAs; as?: "h1" | "h2" }) {
  const user = useUser();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!user) return;
    try { setRows((await api(user, "/api/messages")).conversations); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load messages."); }
  }, [user]);
  useEffect(() => { void load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pb-2 pt-4"><Heading className="font-display text-2xl text-ink">Messages</Heading></div>
      <Banner a={a} />
      {error && <p className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!rows && !error && <p className="p-6 text-center text-sm text-slate">Loading {a.name}&apos;s chats…</p>}
      {rows && !rows.length && <p className="p-6 text-center text-sm text-slate">No chats yet. Chats from {a.name}&apos;s NotesChat button land here.</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {rows?.map((r) => {
          const name = r.kind === "group" ? r.group?.title ?? "Group" : r.with?.displayName ?? "Member";
          return (
            <li key={r.id}>
              <Link href={`/messages/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {r.with?.avatar ? <img src={r.with.avatar} alt="" className="h-11 w-11 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-paper font-ui font-semibold text-slate">{name.slice(0, 1)}</span>}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2"><span className={`truncate font-ui text-sm ${r.unread ? "font-bold" : "font-semibold"} text-ink`}>{name}</span><span className="ml-auto flex-none text-[11px] text-slate">{when(r.lastAt)}</span></span>
                  <span className="flex items-center gap-2"><span className={`truncate text-xs ${r.unread ? "text-ink" : "text-slate"}`}>{r.lastFromMe ? "You: " : ""}{r.lastText}</span>{r.unread > 0 && <span className="ml-auto flex-none rounded-full bg-crimson px-1.5 text-[11px] font-bold text-paper">{r.unread}</span>}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function TeamThread({ a, id }: { a: ActingAs; id: string }) {
  const user = useUser();
  const [data, setData] = useState<{ kind: string; with?: Person; group?: { title: string }; messages: Msg[] } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = useRef(0);
  const load = useCallback(async () => {
    if (!user) return;
    try { const j = await api(user, `/api/messages/${encodeURIComponent(id)}`); setData(j); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load the chat."); }
  }, [user, id]);
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (data && data.messages.length !== count.current) { count.current = data.messages.length; end.current?.scrollIntoView({ block: "end" }); } }, [data]);

  async function send() {
    if (!user || !text.trim() || !data) return;
    setBusy(true); setError("");
    try {
      const body = data.kind === "group" ? { conversationId: id, text } : { toUid: data.with?.uid, text };
      await api(user, "/api/messages", { method: "POST", body: JSON.stringify(body) });
      setText(""); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't send."); }
    finally { setBusy(false); }
  }
  const name = data?.kind === "group" ? data.group?.title ?? "Group" : data?.with?.displayName ?? "";
  const official = !!data?.with?.official;
  return (
    <div className="card flex h-[calc(100dvh-7rem)] flex-col overflow-hidden lg:h-[calc(100dvh-10.5rem)]">
      <div className="flex items-center gap-3 border-b border-rule px-4 py-3">
        <Link href="/messages" className="text-xl text-slate lg:hidden" aria-label="Back">‹</Link>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {data?.with?.avatar ? <img src={data.with.avatar} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="h-10 w-10 rounded-full bg-paper" />}
        <div className="min-w-0 flex-1"><p className="truncate font-ui font-semibold text-ink">{name || "…"}</p>{data?.with?.username && <p className="text-xs text-slate">@{data.with.username}</p>}</div>
      </div>
      <Banner a={a} />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-paper/60 px-4 py-4">
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {data?.messages.map((m) => {
          const mine = m.from === a.uid;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-[15px] shadow-sm ${mine ? "rounded-tr-sm bg-crimson text-paper" : "rounded-tl-sm bg-card text-ink"}`}>
                <p className="whitespace-pre-wrap break-words">{m.text || (m.sticker ? "Sticker" : m.attachments?.length ? "📎 Attachment (open in the organisation's own account)" : "")}</p>
                <p className={`mt-0.5 text-right text-[10px] ${mine ? "text-paper/75" : "text-slate"}`}>{when(m.createdAt)}{mine && m.sentBy ? (m.sentBy === user?.uid ? " · by you" : " · by your team") : ""}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {official ? (
        <p className="border-t border-rule p-4 text-center text-xs text-slate">Messages from #NotesApp. To answer a website visitor, use the WhatsApp link or number in their message.</p>
      ) : (
        <form className="flex gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Reply as ${a.name}…`} aria-label="Message" maxLength={2000} className="min-w-0 flex-1 rounded-full border border-rule bg-card px-4 py-2.5 text-sm" />
          <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-crimson px-5 font-ui text-sm font-semibold text-paper disabled:opacity-50">Send</button>
        </form>
      )}
    </div>
  );
}

// The personal inbox and chat, or the organisation's when switched to it as an admin.
export function InboxOrTeam({ as }: { as?: "h1" | "h2" }) {
  const a = useActing();
  if (a?.role === "admin") return <TeamInbox a={a} as={as} />;
  return <Inbox as={as} />;
}
export function ThreadOrTeam({ id }: { id: string }) {
  const a = useActing();
  if (a?.role === "admin") return <TeamThread a={a} id={id} />;
  return <Thread id={id} />;
}
