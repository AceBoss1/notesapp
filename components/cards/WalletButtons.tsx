"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import type { ContactCard } from "@/lib/contact-card";

// "Add to Apple Wallet" and "Add to Google Wallet" for a contact card (lib/wallet-pass.ts): shown to the card's owner only, and each only
// when its Wallet is set up on the server (/api/cards/wallet). Place it in the digital card's action row (components/messages/DigitalCard.tsx,
// at {/* more card actions */}).
let availability: Promise<{ apple: boolean; google: boolean }> | null = null;
const available = () =>
  (availability ??= fetch("/api/cards/wallet").then((r) => (r.ok ? r.json() : { apple: false, google: false })).catch(() => ({ apple: false, google: false })));

export default function WalletButtons({ card, preview }: { card: ContactCard; preview?: { apple: boolean; google: boolean } }) {
  const [user, setUser] = useState<User | null>(null);
  const [can, setCan] = useState<{ apple: boolean; google: boolean }>(preview ?? { apple: false, google: false });
  const [busy, setBusy] = useState<"" | "apple" | "google">("");
  const [error, setError] = useState("");
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (preview || !user || user.uid !== card.uid) return;
    let alive = true;
    available().then((a) => { if (alive) setCan(a); });
    return () => { alive = false; };
  }, [user, card.uid, preview]);
  if (!preview && (!user || user.uid !== card.uid)) return null;
  if (!can.apple && !can.google) return null;

  async function add(kind: "apple" | "google") {
    if (!user) return;
    setBusy(kind); setError("");
    try {
      const r = await fetch(`/api/cards/wallet/${kind}?u=${encodeURIComponent(card.username)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "Couldn't make the pass.");
      if (kind === "google") { window.location.href = ((await r.json()) as { url: string }).url; return; }
      // Safari opens a .pkpass straight into Wallet; other browsers download it.
      const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "application/vnd.apple.pkpass" }));
      const a = document.createElement("a");
      a.href = url; a.download = `${card.username}.pkpass`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the pass.");
    } finally { setBusy(""); }
  }

  const pill = "inline-flex items-center gap-2 rounded-full bg-black px-4 py-2 font-ui text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60";
  return (
    <div className="flex flex-col items-center gap-1" data-wallet-buttons="">
      <div className="flex flex-wrap justify-center gap-2">
        {can.apple && (
          <button type="button" className={pill} disabled={!!busy} onClick={() => add("apple")} aria-label="Add to Apple Wallet">
            <WalletGlyph colours={["#FF3B30", "#FF9500", "#34C759", "#007AFF"]} />
            {busy === "apple" ? "Making the pass…" : "Add to Apple Wallet"}
          </button>
        )}
        {can.google && (
          <button type="button" className={pill} disabled={!!busy} onClick={() => add("google")} aria-label="Add to Google Wallet">
            <WalletGlyph colours={["#4285F4", "#34A853", "#FBBC04", "#EA4335"]} />
            {busy === "google" ? "Opening Google Wallet…" : "Add to Google Wallet"}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-crimson">{error}</p>}
    </div>
  );
}

// A small stack of cards in each Wallet's colours (not either company's mark).
function WalletGlyph({ colours }: { colours: string[] }) {
  return (
    <svg aria-hidden width="18" height="16" viewBox="0 0 18 16">
      {colours.map((c, i) => <rect key={c} x="1" y={1 + i * 2.6} width="16" height="7" rx="2" fill={c} />)}
      <rect x="1" y="8.5" width="16" height="6.5" rx="2" fill="#fff" />
    </svg>
  );
}
