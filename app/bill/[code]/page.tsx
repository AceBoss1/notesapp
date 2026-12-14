import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/IntentLink";
import { getAdminDb } from "@/lib/firebase-admin";
import { invoiceUrl, publicInvoice } from "@/lib/books-invoices-server";
import { STATE_LABEL } from "@/lib/books-invoices";
import { longDate, naira } from "@/lib/books";
import { ROOT_DOMAIN } from "@/lib/host";
import { qrSvg } from "@/lib/certificate-qr";
import PrintNow from "@/components/academy/PrintNow";
import { PrintButton } from "@/components/books/PublicBits";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false } };

// A Business books invoice or proforma (lib/books-invoices-server.ts publicInvoice): an unguessable link on the main site, /bill/<code>
// (/invoice/<id> is the Team hub's client invoice). The shop, who it's for, the items, the total and, for an invoice, what's been paid
// and what's still to pay, with the customer's statement to pay online. Never a phone number or an email. ?print=1 opens Save as PDF.
export default async function BillPage({ params, searchParams }: { params: { code: string }; searchParams: { print?: string } }) {
  const code = decodeURIComponent(params.code).toUpperCase();
  const r = await publicInvoice(getAdminDb(), code);
  if (!r) notFound();
  const qr = await qrSvg(invoiceUrl(code));
  const title = r.kind === "invoice" ? "Invoice" : "Proforma invoice";
  const tone = r.state === "paid" ? "bg-[#E8F0EA] text-[#3D5A45]" : r.state === "overdue" || r.state === "void" || r.state === "expired" ? "bg-red-50 text-red-700" : "bg-[#F5EDE8] text-[#7A0328]";
  return (
    <main data-theme-off className="min-h-screen bg-[#FBF6F2] px-4 py-8 print:bg-white print:p-0">
      <style>{"@page { size: A4; margin: 14mm } @media print { html, body { background: #fff } }"}</style>
      <article className="mx-auto max-w-2xl rounded-3xl border border-[#E7DAD3] bg-white p-6 text-[#1A1210] shadow-sm print:border-0 print:shadow-none sm:p-9">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {r.shopLogo ? <img src={r.shopLogo} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#7A0328] font-ui text-lg font-bold text-white">{r.shopName.trim()[0]?.toUpperCase()}</span>}
            <div><p className="font-ui text-lg font-bold leading-tight">{r.shopName}</p>{r.shopUsername && <p className="text-sm text-[#5C534E]">@{r.shopUsername}</p>}</div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A6093D]">{title}</p>
            <p className="font-ui text-xl font-bold">{r.number}</p>
            <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{STATE_LABEL[r.state]}</span>
          </div>
        </header>
        <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-[#5C534E]">For</dt><dd className="font-semibold">{r.customer}</dd></div>
          {r.issuedOn && <div><dt className="text-[#5C534E]">Date</dt><dd className="font-semibold">{longDate(r.issuedOn)}</dd></div>}
          {r.dueOn && <div><dt className="text-[#5C534E]">Due</dt><dd className="font-semibold">{longDate(r.dueOn)}</dd></div>}
          {r.validUntil && <div><dt className="text-[#5C534E]">Prices hold until</dt><dd className="font-semibold">{longDate(r.validUntil)}</dd></div>}
        </dl>
        {r.state === "void" && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">The shop cancelled this {r.kind === "invoice" ? "invoice" : "proforma"}.</p>}
        <table className="mt-6 w-full text-sm">
          <thead><tr className="border-b border-[#E7DAD3] text-left text-xs uppercase tracking-wide text-[#5C534E]"><th className="py-2 pr-2 font-medium">Item</th><th className="py-2 pr-2 text-right font-medium">Qty</th><th className="py-2 pr-2 text-right font-medium">Price</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody className="divide-y divide-[#E7DAD3]">
            {r.lines.map((l, i) => <tr key={i}><td className="py-2.5 pr-2">{l.title}</td><td className="py-2.5 pr-2 text-right tabular-nums">{l.qty}</td><td className="py-2.5 pr-2 text-right tabular-nums">{naira(l.unitKobo)}</td><td className="py-2.5 text-right tabular-nums">{naira(l.qty * l.unitKobo)}</td></tr>)}
          </tbody>
        </table>
        <dl className="ml-auto mt-3 max-w-xs space-y-1.5 border-t-2 border-[#1A1210] pt-3 text-[15px]">
          <div className="flex justify-between font-bold"><dt>Total</dt><dd className="tabular-nums">{naira(r.totalKobo)}</dd></div>
          {r.kind === "invoice" && r.state !== "void" && <>
            <div className="flex justify-between text-[#5C534E]"><dt>Paid so far</dt><dd className="tabular-nums">{naira(r.paidKobo)}</dd></div>
            {r.owesKobo > 0 ? <div className="flex justify-between font-semibold text-[#B45309]"><dt>Still to pay</dt><dd className="tabular-nums">{naira(r.owesKobo)}</dd></div>
              : <div className="flex justify-between font-semibold text-[#3D5A45]"><dt>Paid in full</dt><dd>✓</dd></div>}
          </>}
        </dl>
        {r.note && <p className="mt-6 whitespace-pre-line rounded-2xl bg-[#FBF6F2] px-4 py-3 text-sm leading-relaxed print:bg-white print:px-0">{r.note}</p>}
        {r.payUrl && <p className="mt-5 print:hidden"><a href={r.payUrl} className="inline-block rounded-full bg-[#7A0328] px-5 py-2.5 text-sm font-semibold text-white">See what you owe and pay</a></p>}
        {r.kind === "proforma" && <p className="mt-5 text-xs text-[#5C534E]">This is a quote, not a bill. Nothing is owed until the shop sends an invoice.</p>}
        <div className="mt-8 flex items-end justify-between gap-4">
          <p className="text-xs leading-relaxed text-[#5C534E]">Kept with #NotesApp Business books.<br />Keep your own books free: <Link href="/books" className="font-semibold text-[#7A0328]">{ROOT_DOMAIN}/books</Link></p>
          <div className="h-20 w-20 shrink-0" aria-label={`QR code for this ${r.kind === "invoice" ? "invoice" : "proforma"}`} dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
      </article>
      <div className="mx-auto mt-4 flex max-w-2xl justify-center print:hidden"><PrintButton /></div>
      {searchParams.print === "1" && <PrintNow />}
    </main>
  );
}
