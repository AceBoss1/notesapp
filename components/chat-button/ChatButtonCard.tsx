"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { GREETING_MAX, chatLink, embedCode, type ChatButtonSettings } from "@/lib/chat-button";

// Your NotesChat button's settings (lib/chat-button.ts), in Your site and at /profile/chat-button: on or off, the greeting, the colour
// and side, the line to paste on another website and the link for a bio. Switched to an organisation as its admin: its button.
const ORIGIN = typeof window === "undefined" ? "https://www.notesapp.name.ng" : window.location.origin;

export default function ChatButtonCard({ user, title = "NotesChat button" }: { user: User; title?: string }) {
  const [s, setS] = useState<ChatButtonSettings | null>(null);
  const [username, setUsername] = useState("");
  const [allowed, setAllowed] = useState(true);
  const [greeting, setGreeting] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    (async () => {
      const r = await fetch("/api/chat-button", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json();
      if (!r.ok) { setMsg(j.error || "Couldn't load your NotesChat button."); return; }
      setS(j.settings); setGreeting(j.settings.greeting); setUsername(j.username); setAllowed(j.allowed);
    })().catch(() => setMsg("Couldn't load your NotesChat button."));
  }, [user]);

  async function save(change: Partial<ChatButtonSettings>) {
    setMsg("");
    const r = await fetch("/api/chat-button", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(change) });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error || "Couldn't save."); return; }
    setS(j.settings); setGreeting(j.settings.greeting); setMsg("Saved.");
  }
  async function copy(what: string, label: string) {
    await navigator.clipboard?.writeText(what).catch(() => {});
    setCopied(label); setTimeout(() => setCopied(""), 2000);
  }

  if (!allowed) return null;
  const opt = (on: boolean) => `rounded-full border px-4 py-1.5 font-ui text-sm font-semibold ${on ? "border-crimson bg-crimson text-paper" : "border-rule text-ink"}`;
  return (
    <section className="card mt-10 p-6" aria-labelledby="chat-button-h">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="chat-button-h" className="font-display text-xl text-ink">{title}</h2>
          <p className="mt-1 text-sm text-slate">A chat button on your site{username ? " and pages" : ""}. Visitors message you in NotesChat, or leave their name and number if they aren&apos;t on #NotesApp. On for everyone until you turn it off.</p>
        </div>
        {s && (
          <button type="button" role="switch" aria-checked={s.on} onClick={() => save({ on: !s.on })} className={`relative h-7 w-12 flex-none rounded-full transition ${s.on ? "bg-crimson" : "bg-rule"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${s.on ? "left-6" : "left-1"}`} />
            <span className="sr-only">{s.on ? "On" : "Off"}</span>
          </button>
        )}
      </div>
      {s && s.on && (
        <div className="mt-5 space-y-5">
          <div>
            <label htmlFor="chat-greeting" className="font-ui text-sm font-bold text-ink">Greeting</label>
            <div className="mt-2 flex flex-wrap gap-2">
              <input id="chat-greeting" value={greeting} onChange={(e) => setGreeting(e.target.value)} maxLength={GREETING_MAX} className="min-w-0 flex-1 rounded-xl border border-rule bg-card px-3 py-2 text-sm text-ink" />
              <button type="button" className="btn-primary !px-4 !py-2 text-xs" disabled={greeting.trim() === s.greeting} onClick={() => save({ greeting })}>Save</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-6">
            <div>
              <p className="font-ui text-sm font-bold text-ink">Colour</p>
              <div className="mt-2 flex gap-2"><button type="button" className={opt(s.colour === "crimson")} onClick={() => save({ colour: "crimson" })}>Crimson</button><button type="button" className={opt(s.colour === "brand")} onClick={() => save({ colour: "brand" })}>Your site&apos;s colour</button></div>
            </div>
            <div>
              <p className="font-ui text-sm font-bold text-ink">Side</p>
              <div className="mt-2 flex gap-2"><button type="button" className={opt(s.side === "right")} onClick={() => save({ side: "right" })}>Right</button><button type="button" className={opt(s.side === "left")} onClick={() => save({ side: "left" })}>Left</button></div>
            </div>
          </div>
          {username && (
            <>
              <div>
                <p className="font-ui text-sm font-bold text-ink">On another website</p>
                <p className="mt-0.5 text-xs text-slate">Paste this just before &lt;/body&gt;. It works on Bumpa, Shopify, Wix, WordPress and plain sites.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-paper px-3 py-2 font-mono text-xs text-ink">{embedCode(ORIGIN, username)}</code>
                  <button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => copy(embedCode(ORIGIN, username), "code")}>{copied === "code" ? "Copied ✓" : "Copy"}</button>
                </div>
              </div>
              <div>
                <p className="font-ui text-sm font-bold text-ink">A link for your bio and flyers</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-paper px-3 py-2 font-mono text-xs text-ink">{chatLink(ORIGIN, username)}</code>
                  <button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => copy(chatLink(ORIGIN, username), "link")}>{copied === "link" ? "Copied ✓" : "Copy"}</button>
                  <a href={`/chat/${username}`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-crimson underline">Try it</a>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {msg && <p className="mt-3 text-sm text-ink" role="status">{msg}</p>}
    </section>
  );
}
