"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import type { ContactCard } from "@/lib/contact-card";
import { NFC_SUPPORT_TEXT, ndefMessageFor, nfcCardUrl, nfcErrorText, nfcSupport, smallestTag, type NfcSupport } from "@/lib/nfc-card";
import { useMainSiteUrl } from "@/lib/use-family-url";
import { useIsCardOwner } from "./useIsCardOwner";

// "Write my card to an NFC tag" on the digital card (owner, 21 Dec 2026), for the card's owner only. On Chrome for Android it writes the
// card's address (https://<the visitor's main site>/cc/<username>?s=nfc) to a blank NFC tag, sticker or card with Web NFC; a tap of
// that tag on any NFC phone then opens the card. Elsewhere (iPhone, a computer, another browser) it says so plainly and offers the same
// address to copy into the NFC Tools app, or a #NotesApp NFC card. "Written" shows only after the browser says the write finished.
type NdefWriter = { write: (m: unknown, o?: { overwrite?: boolean; signal?: AbortSignal }) => Promise<void> };
type State = { s: "idle" } | { s: "waiting" } | { s: "written" } | { s: "failed"; why: string };

export default function NfcWrite({ card }: { card: ContactCard }) {
  const mine = useIsCardOwner(card.uid);
  const base = useMainSiteUrl();
  const url = nfcCardUrl(base, card.username);
  const [support, setSupport] = useState<NfcSupport | null>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ s: "idle" });
  const [copied, setCopied] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    setSupport(nfcSupport({ hasNDEFReader: "NDEFReader" in window, userAgent: navigator.userAgent, secure: window.isSecureContext, touchPoints: navigator.maxTouchPoints }));
    return () => stop.current?.abort();
  }, []);
  if (!mine) return null;

  async function write() {
    const Reader = (window as unknown as { NDEFReader?: new () => NdefWriter }).NDEFReader;
    if (!Reader) return setState({ s: "failed", why: NFC_SUPPORT_TEXT["android-browser"] });
    stop.current?.abort();
    const ac = new AbortController();
    stop.current = ac;
    setState({ s: "waiting" });
    try {
      // Resolves only once the tag has been written; rejects if it moves away, is locked, or NFC is off.
      await new Reader().write(ndefMessageFor(url), { overwrite: true, signal: ac.signal });
      if (!ac.signal.aborted) setState({ s: "written" });
    } catch (e) {
      if (!ac.signal.aborted) setState({ s: "failed", why: nfcErrorText(e) }); // Cancel already put it back
    } finally {
      if (stop.current === ac) stop.current = null;
    }
  }
  const cancel = () => { stop.current?.abort(); stop.current = null; setState({ s: "idle" }); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-ghost inline-flex items-center gap-1.5" aria-expanded={false}>
        <NfcIcon /> Write to an NFC tag
      </button>
    );
  }
  const ready = support === "ready";
  const close = () => { cancel(); setOpen(false); };
  // A sheet over the page (from the bottom on a phone, centred on a computer), so it fits whatever row the button sits in.
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="nfc-write-h" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-rule bg-card p-4 text-left shadow-xl sm:rounded-2xl sm:p-5" data-nfc-write={support ?? ""}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="nfc-write-h" className="flex items-center gap-2 font-ui text-sm font-semibold text-ink"><NfcIcon /> Write my card to an NFC tag</h2>
        <button type="button" onClick={close} className="text-xs text-slate hover:text-crimson" autoFocus>Close</button>
      </div>
      <p className="mt-1 text-sm text-slate">Put your card on a blank NFC sticker, key fob or card. Anyone who taps it with their phone opens your digital card, no app needed.</p>

      {support === null ? null : ready ? (
        <div className="mt-3" aria-live="polite">
          {state.s === "idle" && <button type="button" onClick={write} className="btn-primary">Write my card</button>}
          {state.s === "waiting" && (
            <div className="rounded-xl border border-[#E2B659] bg-[#fff8e8] p-3 text-sm text-ink" role="status">
              <p className="font-semibold"><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-crimson align-middle" />Hold the tag to the back of your phone</p>
              <p className="mt-1 text-slate">Keep it still, near the camera, until this says it&apos;s written. Anything already on the tag is replaced.</p>
              <button type="button" onClick={cancel} className="mt-2 text-xs font-semibold text-crimson underline">Cancel</button>
            </div>
          )}
          {state.s === "written" && (
            <div className="rounded-xl border border-[#b9e2d1] bg-[#e9f7f1] p-3 text-sm text-[#17694a]" role="status">
              <p className="font-semibold">✓ Written. Tap the tag with a phone to try it.</p>
              <button type="button" onClick={() => setState({ s: "idle" })} className="mt-2 text-xs font-semibold underline">Write another tag</button>
            </div>
          )}
          {state.s === "failed" && (
            <div className="rounded-xl border border-crimson/30 bg-crimson/5 p-3 text-sm text-crimson" role="alert">
              <p className="font-semibold">Not written.</p>
              <p className="mt-1">{state.why}</p>
              <button type="button" onClick={write} className="mt-2 text-xs font-semibold underline">Try again</button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-rule bg-paper p-3 text-sm text-ink" role="status">
          <p className="font-semibold">{NFC_SUPPORT_TEXT[support]}</p>
          <p className="mt-1 text-slate">
            {support === "android-browser" ? "Or " : support === "ios" ? "Use " : "On a phone, use "}
            the free <b>NFC Tools</b> app: choose Write, add a record, choose URL, paste the address below, then hold the tag to your phone.
            {" "}Or order a ready-made <Link href="/merchstore/nfc-card" className="text-crimson underline">#NotesApp NFC card</Link>.
          </p>
        </div>
      )}

      <div className="mt-3">
        <p className="text-xs font-semibold text-slate">Your card&apos;s address for a tag</p>
        <div className="mt-1 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-rule bg-paper px-2 py-1.5 font-mono text-xs text-ink">{url}</code>
          <button type="button" onClick={copy} className="shrink-0 rounded-full border border-rule px-3 py-1.5 text-xs font-semibold hover:border-crimson hover:text-crimson">{copied ? "Copied" : "Copy"}</button>
        </div>
        <p className="mt-1 text-[11px] text-slate">Fits any {smallestTag(url) ?? "NTAG215"} tag or bigger. Change your job or links any time: the tag opens your card as it is then.</p>
      </div>
    </section>
    </div>
  );
}

function NfcIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M6 8.5a5 5 0 0 1 0 7" /><path d="M9.5 6a9 9 0 0 1 0 12" /><path d="M13 3.5a13 13 0 0 1 0 17" /><path d="M17 1.5a16 16 0 0 1 0 21" />
    </svg>
  );
}
