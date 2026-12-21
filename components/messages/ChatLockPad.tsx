"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { User } from "firebase/auth";
import { CODE_MAX, CODE_MIN, codeProblem, mayReset } from "@/lib/chat-lock";
import { minutesSeconds, type ChatLock } from "@/lib/chat-lock-client";

const INPUT = "w-full rounded-xl border border-rule bg-card px-4 py-3 text-center font-mono text-xl tracking-[0.4em] text-ink outline-none focus:border-crimson focus:ring-2 focus:ring-crimson/20";
const digits = (v: string) => v.replace(/\D/g, "").slice(0, CODE_MAX);

// Typing the secret code to open the locked chats (lib/chat-lock.ts). "Forgot the code?" lets you set a new one just after signing in
// again; otherwise it says how.
export function CodeEntry({ lock, user, onOpen, autoFocus = true }: { lock: ChatLock; user: User; onOpen?: () => void; autoFocus?: boolean }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  if (forgot) {
    const canReset = !!lock.state && mayReset(lock.state, user.metadata.lastSignInTime, Date.now());
    return canReset
      ? <NewCode lock={lock} onDone={() => { setForgot(false); onOpen?.(); }} onCancel={() => setForgot(false)} intro="You signed in again just now, so you can set a new code. Your locked chats stay locked." />
      : (
        <div className="space-y-3 text-sm text-ink">
          <p>To set a new code, sign out of #NotesApp on this device and sign in again. Then, within 15 minutes, come back here and tap <strong>Forgot the code?</strong> again.</p>
          <p className="text-slate">Your locked chats stay locked meanwhile. They&apos;re still open as usual on your other devices.</p>
          <button type="button" onClick={() => setForgot(false)} className="font-ui text-sm font-semibold text-crimson underline">Back</button>
        </div>
      );
  }
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      if (busy || code.length < CODE_MIN) return;
      setBusy(true); setError("");
      const r = await lock.tryCode(code).catch(() => ({ ok: false, waitMs: 0 }));
      setBusy(false); setCode("");
      if (r.ok) onOpen?.();
      else setError(r.waitMs ? `Too many wrong codes. Try again in ${minutesSeconds(r.waitMs)}.` : "That isn't the code.");
    }}>
      <input autoFocus={autoFocus} type="password" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(digits(e.target.value))} aria-label="Secret code" placeholder="••••" className={INPUT} />
      {error && <p className="text-center text-sm text-red-700" role="alert">{error}</p>}
      <button disabled={busy || code.length < CODE_MIN} className="btn-primary w-full disabled:opacity-50">{busy ? "Checking…" : "Open"}</button>
      <button type="button" onClick={() => setForgot(true)} className="block w-full text-center font-ui text-xs font-semibold text-slate underline">Forgot the code?</button>
    </form>
  );
}

// Setting the secret code (the first time a chat is locked, or after Forgot the code).
export function NewCode({ lock, lockCid, onDone, onCancel, intro }: { lock: ChatLock; lockCid?: string; onDone: () => void; onCancel: () => void; intro?: string }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const p = codeProblem(a, b);
      if (p) { setError(p); return; }
      setBusy(true);
      try { await lock.setCode(a, lockCid); onDone(); } catch { setError("This browser couldn't set the code. Try another browser."); } finally { setBusy(false); }
    }}>
      <p className="text-sm text-ink">{intro ?? `Choose a secret code of ${CODE_MIN} to ${CODE_MAX} numbers. You'll type it to open your locked chats on this device. Don't use your phone's PIN or your bank PIN.`}</p>
      <input autoFocus type="password" inputMode="numeric" autoComplete="new-password" value={a} onChange={(e) => setA(digits(e.target.value))} aria-label="New secret code" placeholder="New code" className={INPUT} />
      <input type="password" inputMode="numeric" autoComplete="new-password" value={b} onChange={(e) => setB(digits(e.target.value))} aria-label="The same code again" placeholder="Same code again" className={INPUT} />
      {error && <p className="text-center text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-full border border-rule px-4 py-2.5 font-ui text-sm font-semibold text-ink hover:bg-paper">Cancel</button>
        <button disabled={busy || a.length < CODE_MIN || b.length < CODE_MIN} className="btn-primary flex-1 disabled:opacity-50">{busy ? "Saving…" : "Save code"}</button>
      </div>
    </form>
  );
}

export function LockSheet({ title, onClose, children, icon = "🔒" }: { title: string; onClose: () => void; children: React.ReactNode; icon?: string }) {
  return createPortal(
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-ink/30 sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-t-3xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-2xl text-ink"><span aria-hidden="true">{icon}</span>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-paper">×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// In place of a locked chat until the code is typed.
export function ChatLockGate({ lock, user }: { lock: ChatLock; user: User }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-xs space-y-4 text-center">
        <p className="text-4xl" aria-hidden="true">🔒</p>
        <h2 className="font-display text-2xl text-ink">This chat is locked</h2>
        <p className="text-sm text-slate">Type your secret code to open your locked chats on this device.</p>
        <CodeEntry lock={lock} user={user} />
      </div>
    </div>
  );
}
