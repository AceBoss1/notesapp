"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import type { ChatButtonView } from "@/lib/chat-button";

// /chat/<username>: where the NotesChat button (on a #NotesApp page or any website, public/chat.js) and the link in a bio lead.
// Signed in: the message goes to the account in NotesChat and the chat opens. Not signed in: sign in (Google or email), or leave a
// name and number with the message, which reaches the account's NotesChat inbox from #NotesApp (lib/chat-button-server.ts).
export default function ChatPage({ username, button }: { username: string; button: ChatButtonView | null }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [page, setPage] = useState("");
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setText(q.get("m")?.slice(0, 1000) ?? "");
    setPage(q.get("from") ?? document.referrer ?? "");
  }, []);

  if (!button) {
    return <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center"><p className="font-display text-2xl">This chat isn&apos;t available</p><p className="mt-2 text-slate">@{username} doesn&apos;t have a NotesChat button on right now.</p><a href={`/u/${username}`} className="mt-6 rounded-full bg-crimson px-5 py-2.5 font-ui text-sm font-semibold text-paper">See their page</a></main>;
  }
  const colour = button.colourHex;
  const next = `/chat/${button.username}${text.trim() ? `?m=${encodeURIComponent(text.trim())}` : ""}`;

  async function sendSignedIn() {
    if (!user || !text.trim()) { setError("Write your message first."); return; }
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/messages", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ toUsername: button!.username, text: text.trim() }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't send your message.");
      window.location.href = j.conversationId ? `/messages/${j.conversationId}` : "/messages";
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't send your message."); setBusy(false); }
  }
  async function sendGuest() {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/chat-button/${button!.username}/guest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone, text, page }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't send your message.");
      setSent(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't send your message."); }
    finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-[#f6f1ea]">
      <div className="mx-auto flex min-h-screen max-w-md flex-col bg-white shadow-sm">
        <header className="flex items-center gap-3 px-5 py-4 text-white" style={{ background: colour }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {button.avatar ? <img src={button.avatar} alt="" className="h-12 w-12 rounded-full bg-white object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-lg font-semibold">{button.name.slice(0, 2).toUpperCase()}</span>}
          <div className="min-w-0 flex-1"><h1 className="truncate text-lg font-semibold">{button.name}</h1><p className="text-sm text-white/85">@{button.username} · on NotesChat</p></div>
        </header>
        <div className="flex-1 bg-[#f6f1ea] px-4 py-5">
          <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-2.5 text-[15px] shadow-sm">{button.greeting}</p>
          {sent && (
            <>
              <p className="ml-auto mt-3 max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm px-4 py-2.5 text-[15px] text-white shadow-sm" style={{ background: colour }}>{text}</p>
              <p className="mt-4 rounded-xl bg-white px-4 py-3 text-sm">Sent ✓ {button.name} has your message and will reply on WhatsApp or call {phone}. To chat here next time, <a className="font-semibold underline" href={`/login?next=${encodeURIComponent(`/chat/${button.username}`)}`}>sign in to #NotesApp</a>.</p>
            </>
          )}
        </div>
        {!sent && (
          <div className="space-y-3 border-t border-black/10 p-4">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} placeholder="Type a message…" aria-label="Your message" className="w-full resize-none rounded-2xl border border-black/15 px-4 py-3 text-[15px] outline-none focus:border-black/40" />
            {user === undefined ? null : user ? (
              <>
                <button type="button" disabled={busy} onClick={sendSignedIn} className="w-full rounded-full py-3 font-semibold text-white disabled:opacity-60" style={{ background: colour }}>{busy ? "Sending…" : "Send in NotesChat"}</button>
                <p className="text-center text-xs text-black/55">From your #NotesApp account. The chat opens in your NotesChat.</p>
              </>
            ) : (
              <>
                <a href={`/login?next=${encodeURIComponent(next)}`} className="block w-full rounded-full py-3 text-center font-semibold text-white" style={{ background: colour }}>Sign in to chat in NotesChat</a>
                <p className="text-center text-xs text-black/55">Google, or your email. New here? It takes a minute.</p>
                <div className="flex items-center gap-3 py-1 text-xs text-black/45"><span className="h-px flex-1 bg-black/10" />or leave your number<span className="h-px flex-1 bg-black/10" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" maxLength={60} className="rounded-full border border-black/15 px-4 py-2.5 text-sm" />
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (WhatsApp)" aria-label="Phone number" inputMode="tel" className="rounded-full border border-black/15 px-4 py-2.5 text-sm" />
                </div>
                <button type="button" disabled={busy} onClick={sendGuest} className="w-full rounded-full border-2 py-2.5 font-semibold disabled:opacity-60" style={{ borderColor: colour, color: colour }}>{busy ? "Sending…" : "Send without signing in"}</button>
              </>
            )}
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          </div>
        )}
        <footer className="py-3 text-center text-xs text-black/45">Chat by <a href="/" className="font-semibold">#NotesApp</a></footer>
      </div>
    </main>
  );
}
