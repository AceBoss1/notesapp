import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { ensurePricing } from "@/lib/pricing-server";
import { headObject, presignGet, presignUpload, privateFilesConfigured } from "@/lib/private-files";
import { BOOKS_IMPORTS_PER_DAY, booksAccess, can, largeRefusal, roleRefusal, type BooksAct } from "@/lib/books";
import { isImportKind, templateCsv } from "@/lib/books-import";
import { booksCaps } from "@/lib/pricing";
import { effectiveTier } from "@/lib/effective-tier";
import {
  BooksError, applyImport, attachPhoto, booksAccounts, catalog, context, entriesView, exportAll, homeView, importsView, owedView, photoLink,
  planImport, pnlView, recordExpense, recordPayment, recordPurchase, recordSale, remind, saveParty, saveSettings, shareReceipt, startPhoto, supplierPaid, undoImport, voidEntry,
  type Ctx,
} from "@/lib/books-server";
import { cashierHome, catalogFor, inviteStaff, keepers, removeStaff, revokeInvite, setStaffRole, staffView } from "@/lib/books-staff-server";
import { nanaEntries } from "@/lib/books-nana-server";
import { syncOutbox } from "@/lib/books-sync-server";
import { deliveriesView, deliveryStep, quoteDelivery, sendForDelivery, tellBuyerInChat } from "@/lib/books-delivery-server";
import { firstValue } from "@/lib/growth-server";
import { addCustomerNote, addMemberAsCustomer, customerDetail, customersView, deleteCustomerNote, setCustomerTags } from "@/lib/books-crm-server";
import { convertProforma, deleteInvoice, invoicesView, saveInvoice, sendInvoice, shareInvoice, voidInvoice } from "@/lib/books-invoices-server";

// Business books (lib/books-server.ts). Only the seller, an organisation's admins and the staff the seller invited may read or write a
// seller's books: every call is checked here, first who they are (context → booksRoleOf) and then what their role allows for that view or
// action (lib/books.ts can: a Cashier records sales and payments received and sees their own sales today; a Manager everything except
// settings and staff). owner defaults to the signed-in account; admins and staff pass the books' owner uid.
export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const noStore = { headers: { "Cache-Control": "no-store" } };
const fail = (err: unknown, what: string) => {
  if (err instanceof BooksError) return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
  const f = friendlyMessage(err, what);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const period = (v: string | null) => (v === "week" || v === "month" ? v : "day");
const need = (c: Ctx, act: BooksAct) => { if (!can(c.role, act)) throw new BooksError(403, roleRefusal(c.role), "role"); };

// GET ?view=home | pnl&period=day|week|month&back=n | entries&kind=sale|expense|all&period=&back=[&by=uid] | owed | customers | catalog | imports
//     | export[&from&to] | staff | keepers | invoices | crm | customer&key=p:<partyId>|m:<uid>
//     | template&kind=stock|sales|expenses|customers ; ?photo=<entryId>&i=<n> → a short-lived link to one receipt photo.
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("view") === "template") {
      const kind = sp.get("kind");
      if (!isImportKind(kind)) return NextResponse.json({ error: "Unknown template." }, { status: 400 });
      return new NextResponse(templateCsv(kind), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="business-books-${kind}-template.csv"` } });
    }
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const db = getAdminDb();
    await ensurePricing();
    const owner = sp.get("owner") || me.uid;
    let c;
    try {
      c = await context(db, me.uid, owner);
    } catch (e) {
      // Not open to this account yet (a Free member who doesn't sell): say why, so the page can show the way in.
      if (e instanceof BooksError && e.status === 402 && owner === me.uid) {
        const p = (await db.doc(`users/${me.uid}`).get()).data() ?? {};
        return NextResponse.json({ access: booksAccess(effectiveTier({ username: p.username ?? "", role: p.role ?? "reader", accountTier: p.accountTier ?? "standard" }), booksCaps(), p.suspended === true), accounts: await booksAccounts(db, me.uid) }, noStore);
      }
      throw e;
    }
    const photo = sp.get("photo");
    if (photo) {
      need(c, "expenses");
      if (!privateFilesConfigured()) throw new BooksError(503, "File storage isn't set up yet.");
      return NextResponse.json(await photoLink(c, photo, Number(sp.get("i") ?? 0), (key, name, type) => presignGet(key, name, type, true)), noStore);
    }
    const view = sp.get("view") ?? "home";
    const back = Number(sp.get("back") ?? 0);
    if (view === "home") {
      // A cashier's home: only the sales and payments they recorded today. No profit, costs or expenses.
      if (c.role === "cashier") return NextResponse.json({ ...(await cashierHome(c)), accounts: await booksAccounts(db, me.uid), owner }, noStore);
      return NextResponse.json({ ...(await homeView(c)), role: c.role, accounts: await booksAccounts(db, me.uid), owner }, noStore);
    }
    if (view === "pnl") { need(c, "pnl"); return NextResponse.json(await pnlView(c, period(sp.get("period")), back), noStore); }
    if (view === "entries") {
      const k = sp.get("kind");
      need(c, k === "sale" ? "sales" : "expenses");
      if (c.role === "cashier") { const h = await cashierHome(c); return NextResponse.json({ period: { kind: "day", start: c.today, end: c.today, label: "Today" }, entries: h.entries.filter((e) => e.kind === "sale"), more: false, categories: [] }, noStore); }
      return NextResponse.json(await entriesView(c, k === "sale" || k === "expense" ? k : "all", period(sp.get("period")), back, sp.get("by") || undefined), noStore);
    }
    if (view === "owed") { need(c, "owed"); return NextResponse.json(await owedView(c), noStore); }
    // Customers to choose from when recording a sale on credit or a payment received: names and what each owes, nothing else.
    if (view === "customers") { need(c, "customers"); const o = await owedView(c); return NextResponse.json({ customers: o.customers }, noStore); }
    if (view === "catalog") { need(c, "catalog"); return NextResponse.json({ items: await catalogFor(c), inventory: c.inventory }, noStore); }
    if (view === "imports") { need(c, "imports"); return NextResponse.json({ imports: await importsView(c), access: c.access, inventory: c.inventory }, noStore); }
    if (view === "export") { need(c, "export"); return NextResponse.json({ files: await exportAll(c, sp.get("from") ?? undefined, sp.get("to") ?? undefined) }, noStore); }
    if (view === "staff") { need(c, "staff"); return NextResponse.json({ ...(await staffView(c)), keepers: await keepers(c) }, noStore); }
    if (view === "invoices") { need(c, "invoices"); return NextResponse.json(await invoicesView(c), noStore); }
    if (view === "crm") { need(c, "crm"); return NextResponse.json(await customersView(c), noStore); }
    if (view === "customer") { need(c, "crm"); return NextResponse.json(await customerDetail(c, sp.get("key")), noStore); }
    if (view === "deliveries") { need(c, "deliveries"); return NextResponse.json(await deliveriesView(c), noStore); }
    if (view === "keepers") { need(c, "sales"); return NextResponse.json({ keepers: await keepers(c) }, noStore); }
    return NextResponse.json({ error: "Unknown view." }, { status: 400 });
  } catch (err) {
    return fail(err, "Couldn't load your books");
  }
}

// POST { action, owner?, … }:
//   sale { clientId, lines: [{ ref } | { title, costKobo? }] + qty, unitKobo, method, owes?, paidKobo?, partyId? | party { name, phone?, username? }, dueOn?, note? }
//   expense { clientId, amountKobo, method, category, on?, note? }      photoStart { entryId, file { name, size } }   photoAttach { entryId, file { key, name } }
//   payment { clientId, partyId, amountKobo, method }                   void { id, reason }
//   party { id?, kind, name, phone?, username?, balanceKobo?, dueOn?, note? }   supplierPaid { partyId, amountKobo }
//   remind { partyId, channel: email|whatsapp, force? }                 receipt { entryId, channel: email|whatsapp, phone? }
//   settings { floatKobo?, categories? }
//   importPlan { kind, csv, mapping?, preset? }   importApply { … same, fileName }   importUndo { importId }
//   purchase { clientId, lines: [{ ref } | { title }] + qty, unitKobo, method, updateCost?, note? }   (a restock: stock up, an expense under Stock purchases)
//   nana { text } → { drafts }: Nana reads a sentence into draft entries; nothing is saved (lib/books-nana-server.ts)
//   sync { items: [{ clientId, action, at, body }] } → { results }: entries made offline (lib/books-sync-server.ts)
//   invoiceSave { id?, kind: invoice|proforma, partyId | party { name, phone?, username? }, lines: [{ ref?, title, qty, unitKobo }], dueOn | validUntil, note? }
//   invoiceDelete { id } (drafts) | invoiceSend { id } | invoiceShare { id, channel: email|whatsapp, phone? } | invoiceConvert { id } | invoiceVoid { id, reason }
//     (lib/books-invoices-server.ts: sending an invoice books it as a sale on credit)
//   crmTags { key, tags } | crmNote { key, text } | crmNoteDelete { key, noteId } | crmAdd { key }   (customers: lib/books-crm-server.ts; key p:<partyId> | m:<uid>)
//   deliveryQuote { city, state, weightKg? } | deliver { entryId | orderRef, delivery { via, pay?, payer, feeKobo?, receiverName, receiverPhone,
//     address, city, state, weightKg? }, method? } | deliveryStep { parcelId, step: picked_up|link|delivered|cancel, holderName?, holderPhone? }
//     | deliveryTell { parcelId }   (delivery from Books: lib/books-delivery-server.ts)
//   staffInvite { identifier, role } | staffRevoke { inviteId } | staffRole { uid, role } | staffRemove { uid }   (the owner and admins)
export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "books", me.uid, 600, 3600);
    if (limited) return limited;
    const db = getAdminDb();
    await ensurePricing();
    const b = await req.json().catch(() => ({}));
    const owner = typeof b.owner === "string" && b.owner ? b.owner : me.uid;
    const c = await context(db, me.uid, owner);
    const ACT: Record<string, BooksAct> = {
      sale: "sale", expense: "expense", purchase: "purchase", payment: "payment", void: "void", party: b.kind === "supplier" || b.id ? "supplier" : "party", supplierPaid: "supplier",
      remind: "remind", receipt: "receipt", settings: "settings", photoStart: "photo", photoAttach: "photo", importPlan: "import", importApply: "import", importUndo: "import",
      nana: "nana", sync: "sync", staffInvite: "staff", staffRevoke: "staff", staffRole: "staff", staffRemove: "staff",
      invoiceSave: "invoices", invoiceDelete: "invoices", invoiceSend: "invoices", invoiceShare: "invoices", invoiceConvert: "invoices", invoiceVoid: "invoices",
      crmTags: "crm", crmNote: "crm", crmNoteDelete: "crm", crmAdd: "crm",
      deliveryQuote: "deliver", deliver: "deliver", deliveryStep: "deliver", deliveryTell: "deliver",
    };
    if (ACT[b.action]) need(c, ACT[b.action]);
    const large = largeRefusal(b.action, b);
    if (large) throw new BooksError(400, large);
    switch (b.action) {
      case "sale": { const sale = await recordSale(c, b); await firstValue(db, me.uid, "sale"); return NextResponse.json(sale); } // growth: a business's first value
      case "expense": return NextResponse.json({ entry: await recordExpense(c, b) });
      case "purchase": return NextResponse.json({ entry: await recordPurchase(c, b) });
      case "payment": return NextResponse.json({ entry: await recordPayment(c, b) });
      case "void": return NextResponse.json({ entry: await voidEntry(c, String(b.id ?? ""), b.reason) });
      case "party": return NextResponse.json({ party: await saveParty(c, b) });
      case "supplierPaid": return NextResponse.json({ party: await supplierPaid(c, String(b.partyId ?? ""), b.amountKobo) });
      case "nana": {
        // Charged to the Nana allowance (lib/books-nana-server.ts); limited per person and per shop so a stuck page can't run it up.
        const l = (await rateLimit(req, "books-nana", me.uid, 40, 3600)) ?? (await rateLimit(req, "books-nana-shop", owner, 120, 3600));
        if (l) return NextResponse.json({ error: "That's a lot of Nana entries this hour. Type the rest, or try again in a little while.", code: "nana_rate" }, { status: 429 });
        return NextResponse.json(await nanaEntries(c, b.text));
      }
      case "sync": return NextResponse.json({ results: await syncOutbox(c, b.items) });
      case "staffInvite": {
        const l = await rateLimit(req, "books-staff-invite", owner, 20, 86_400);
        if (l) return NextResponse.json({ error: "Up to 20 invitations a day. Carry on tomorrow." }, { status: 429 });
        return NextResponse.json({ invite: await inviteStaff(c, b) });
      }
      case "staffRevoke": await revokeInvite(c, String(b.inviteId ?? "")); return NextResponse.json({ ok: true });
      case "staffRole": await setStaffRole(c, String(b.uid ?? ""), b.role); return NextResponse.json({ ok: true });
      case "staffRemove": await removeStaff(c, String(b.uid ?? "")); return NextResponse.json({ ok: true });
      case "remind": {
        const l = await rateLimit(req, "books-remind", me.uid, 60, 3600);
        if (l) return l;
        return NextResponse.json(await remind(c, String(b.partyId ?? ""), b.channel === "email" ? "email" : "whatsapp", b.force === true));
      }
      case "receipt": {
        const l = await rateLimit(req, "books-receipt", me.uid, 120, 3600);
        if (l) return l;
        return NextResponse.json(await shareReceipt(c, String(b.entryId ?? ""), b.channel === "email" ? "email" : "whatsapp", b.phone));
      }
      case "invoiceSave": return NextResponse.json({ invoice: await saveInvoice(c, b) });
      case "invoiceDelete": await deleteInvoice(c, String(b.id ?? "")); return NextResponse.json({ ok: true });
      case "invoiceSend": return NextResponse.json(await sendInvoice(c, String(b.id ?? "")));
      case "invoiceShare": {
        const l = await rateLimit(req, "books-receipt", me.uid, 120, 3600);
        if (l) return l;
        return NextResponse.json(await shareInvoice(c, String(b.id ?? ""), b.channel === "email" ? "email" : "whatsapp", b.phone));
      }
      case "invoiceConvert": return NextResponse.json({ invoice: await convertProforma(c, String(b.id ?? "")) });
      case "invoiceVoid": return NextResponse.json({ invoice: await voidInvoice(c, String(b.id ?? ""), b.reason) });
      case "crmTags": return NextResponse.json(await setCustomerTags(c, b.key, b.tags));
      case "crmNote": return NextResponse.json(await addCustomerNote(c, b.key, b.text));
      case "crmNoteDelete": return NextResponse.json(await deleteCustomerNote(c, b.key, b.noteId));
      case "crmAdd": return NextResponse.json(await addMemberAsCustomer(c, b.key));
      case "deliveryQuote": return NextResponse.json(await quoteDelivery(c, b));
      case "deliver": return NextResponse.json(await sendForDelivery(c, b));
      case "deliveryStep": return NextResponse.json(await deliveryStep(c, String(b.parcelId ?? ""), b));
      case "deliveryTell": return NextResponse.json(await tellBuyerInChat(c, String(b.parcelId ?? "")));
      case "settings": return NextResponse.json({ settings: await saveSettings(c, b) });
      case "photoStart":
        if (!privateFilesConfigured()) throw new BooksError(503, "Receipt photos need file storage, which isn't set up yet. The expense is saved without them.");
        return NextResponse.json(await startPhoto(c, String(b.entryId ?? ""), b.file ?? {}, presignUpload));
      case "photoAttach": await attachPhoto(c, String(b.entryId ?? ""), b.file ?? {}, headObject); return NextResponse.json({ ok: true });
      case "importPlan": {
        const l = await rateLimit(req, "books-import-plan", me.uid, 120, 3600);
        if (l) return l;
        return NextResponse.json((await planImport(c, b)).plan);
      }
      case "importApply": {
        const l = await rateLimit(req, "books-import", owner, BOOKS_IMPORTS_PER_DAY, 86_400);
        if (l) return NextResponse.json({ error: `Up to ${BOOKS_IMPORTS_PER_DAY} imports a day. Carry on tomorrow.` }, { status: 429 });
        return NextResponse.json(await applyImport(c, b));
      }
      case "importUndo": return NextResponse.json(await undoImport(c, String(b.importId ?? "")));
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
