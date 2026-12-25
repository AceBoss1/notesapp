"use client";

import { useEffect, useState } from "react";
import type { ChatButtonView } from "@/lib/chat-button";

// The NotesChat button on a #NotesApp page (member sites, Business and organisation pages): a round button in the account's colour
// with a greeting bubble; "Continue in NotesChat" opens /chat/<username> with what they typed (components/chat-button/ChatPage.tsx).
// public/chat.js draws the same button on other websites. `base` is the main site's address on a member's own domain, "" on ours.
// `place`: "site" on a member site (nothing else floats there); "app" on #NotesApp pages, above the phone tabs and clear of Ask Nana.
export default function ChatWidget({ username, base = "", place = "site", profileOnly = false }: { username: string; base?: string; place?: "site" | "app"; profileOnly?: boolean }) {
  const [b, setB] = useState<ChatButtonView | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    fetch(`${base}/api/chat-button/${encodeURIComponent(username)}`).then((r) => r.json()).then((j) => { if (live) setB(j.button ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [username, base]);
  if (!b || (profileOnly && !b.onProfile)) return null;
  const go = () => {
    const url = `${base}/chat/${encodeURIComponent(b.username)}${text.trim() ? `?m=${encodeURIComponent(text.trim())}` : ""}`;
    if (base) window.open(url, "_blank", "noopener"); else window.location.href = url;
  };
  const side = b.side === "left" ? "left-4" : "right-4";
  const height = place === "site" ? "bottom-5" : b.side === "left" ? "bottom-[9.5rem] lg:bottom-28" : "bottom-[5.25rem] lg:bottom-28";
  return (
    <div className={`fixed ${height} z-[60] ${side} flex flex-col ${b.side === "left" ? "items-start" : "items-end"} gap-3`} data-chat-button>
      {open && (
        <div className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-2xl bg-white text-[#1a1a1a] shadow-2xl ring-1 ring-black/5" role="dialog" aria-label={`Chat with ${b.name}`}>
          <div className="flex items-center gap-3 px-4 py-3 text-white" style={{ background: b.colourHex }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {b.avatar ? <img src={/^https?:\/\//.test(b.avatar) ? b.avatar : `${base}${b.avatar}`} alt="" className="h-10 w-10 rounded-full bg-white object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20"><NotesChatMark className="h-[26px] w-[26px]" text={b.colourHex} /></span>}
            <div className="min-w-0 flex-1"><p className="truncate font-semibold">{b.name}</p><p className="text-xs text-white/85">Replies in NotesChat</p></div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-xl leading-none text-white/90">×</button>
          </div>
          <div className="bg-[#f6f1ea] px-4 py-4"><p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-sm shadow-sm">{b.greeting}</p></div>
          <form className="space-y-2 p-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message…" aria-label="Your message" maxLength={1000} className="w-full rounded-full border border-black/15 px-4 py-2.5 text-sm outline-none focus:border-black/40" />
            <button type="submit" className="w-full rounded-full py-2.5 text-sm font-semibold text-white" style={{ background: b.colourHex }}>Continue in NotesChat</button>
            <p className="text-center text-[11px] text-black/55">Chat on #NotesApp, or leave your name and number</p>
          </form>
        </div>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close chat" : `Chat with ${b.name}`} aria-expanded={open}
        className="flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl ring-4 ring-white/70 transition hover:scale-105" style={{ background: b.colourHex }}>
        <NotesChatMark className="h-9 w-9" text={b.colourHex} />
      </button>
    </div>
  );
}

// The NotesChat mark on a coloured background (white front bubble, pale pink back), as on Moda's "NotesChat mark in use".
function NotesChatMark({ className, text }: { className: string; text: string }) {
  return <svg viewBox="-6 -6 196 192" className={className} aria-hidden data-noteschat-mark><rect x="72" y="0" width="112" height="100" rx="26" fill="#F3D9E1" stroke="#F3D9E1" strokeWidth="12" /><path d="M8 144H40L12 180Z" fill="#FFFFFF" /><rect x="0" y="48" width="124" height="108" rx="26" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="12" /><text x="62" y="102" dy="0.35em" textAnchor="middle" fontSize="60" letterSpacing="-1.6" fontWeight="800" fontFamily="Inter, Arial, sans-serif" fill={text}>na</text></svg>;
}
