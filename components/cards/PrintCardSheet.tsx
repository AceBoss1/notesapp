"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { CC_PATH } from "@/lib/contact-card";

// The print page (app/(main)/cc/[username]/print): the two PDFs from /api/cards/print, shown in the page and downloadable, with how to
// print them. The server decides who may: the owner, and staff fulfilling an NFC card order.
type Layout = "card" | "sheet";
const LABEL: Record<Layout, string> = { card: "Business card, 85 × 55 mm (front and back)", sheet: "A4 sheet of 10, with crop marks" };

export default function PrintCardSheet({ username }: { username: string }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [layout, setLayout] = useState<Layout>("card");
  const [pdf, setPdf] = useState<{ layout: Layout; url: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (!user) return;
    let alive = true, made = "";
    setError(""); setPdf(null);
    (async () => {
      try {
        const r = await fetch(`/api/cards/print?username=${encodeURIComponent(username)}&layout=${layout}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "Couldn't make the PDF.");
        made = URL.createObjectURL(await r.blob());
        if (alive) setPdf({ layout, url: made }); else URL.revokeObjectURL(made);
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : "Couldn't make the PDF."); }
    })();
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [user, username, layout]);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
      <Link href={`${CC_PATH}/${username}`} className="text-sm text-crimson underline">← Your digital card</Link>
      <h1 className="mt-3 font-display text-3xl text-ink">Print your contact card</h1>
      <p className="mt-2 text-sm text-slate">Your photo, name and role on the front; on the back, a QR code that opens your digital card, and its address. It reads your profile as it is now, so update your profile first if anything has changed.</p>
      {user === null ? (
        <p className="mt-6 text-sm"><Link href={`/login?next=${CC_PATH}/${username}/print`} className="font-semibold text-crimson underline">Sign in</Link> to print your card.</p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="Which PDF">
            {(["card", "sheet"] as const).map((l) => (
              <button key={l} type="button" role="tab" aria-selected={layout === l} onClick={() => setLayout(l)} className={`rounded-full border px-4 py-1.5 text-xs font-semibold ${layout === l ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`}>{LABEL[l]}</button>
            ))}
          </div>
          {error ? <p className="mt-6 rounded-xl border border-rule bg-card px-4 py-3 text-sm text-crimson" role="alert">{error}</p>
            : !pdf ? <p className="mt-6 text-sm text-slate" role="status">Making your PDF…</p>
            : (
              <>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a href={pdf.url} download={`${username}-${pdf.layout === "sheet" ? "a4-sheet" : "card"}.pdf`} className="btn-primary">Download PDF</a>
                  <a href={pdf.url} target="_blank" rel="noopener noreferrer" className="btn-ghost">Open to print</a>
                </div>
                <iframe title={LABEL[pdf.layout]} src={pdf.url} className="mt-4 h-[560px] w-full rounded-xl border border-rule bg-card" />
              </>
            )}
          <section className="mt-6 rounded-2xl border border-rule bg-card p-4 text-sm text-ink">
            <h2 className="font-ui font-semibold">How to print it</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate">
              {layout === "card"
                ? <><li>Send the PDF to a print shop: it is exactly 85 × 55 mm, page 1 the front and page 2 the back.</li><li>Ask for 300–350 gsm card. Matte takes ink best for the QR code.</li></>
                : <><li>Print at 100% (&quot;Actual size&quot;, not &quot;Fit to page&quot;) on A4 card, both sides, flipping on the long edge.</li><li>Page 2 is mirrored so each back lands behind its front. Print one test sheet on paper and hold it to the light first.</li><li>Cut along the crop marks with a ruler and a craft knife.</li></>}
              <li>Want a tap as well as a scan? Write your card to an NFC sticker from your digital card, or order a #NotesApp <Link href="/merchstore/nfc-card" className="text-crimson underline">NFC contact card</Link>.</li>
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
