"use client";

import Avatar from "@/components/Avatar";
import BrandIcon from "@/components/brand/BrandIcon";
import GiftArt from "@/components/GiftArt";
import { MenuGlyph, type AnyIcon } from "@/components/shell/menuIcons";
import { brandIconForHref } from "@/lib/brand-icons";
import { isGiftMotif } from "@/lib/gift-catalogue";
import {
  SOURCE_LABEL, actionOf, afterName, boldPart, namesLine, peopleIn, pinAct, pinText, pinTitle, sourceLine, timeAgo,
  type NoticeRow, type NoticeSection,
} from "@/lib/notice-groups";
import type { AppNotification, NotificationType } from "@/lib/notifications";

// The rows of the bell and of /notifications: the same look as ClockIt-Na's own notifications (a face with a small mark, who and what, when).

// The small mark on a face.
const MARK: Partial<Record<NotificationType, [string, string]>> = {
  like: ["♥", "bg-[#e5122f]"], comment: ["💬", "bg-[#7A0328]"], reply: ["↩", "bg-[#7A0328]"], mention: ["@", "bg-[#A6093D]"], gift: ["🎁", "bg-[#2a2225]"],
  new_post: ["✎", "bg-[#7A0328]"], review: ["★", "bg-[#A6093D]"], recommendation: ["★", "bg-[#A6093D]"], community: ["+", "bg-[#7A0328]"], event: ["+", "bg-[#7A0328]"], subscribe: ["+", "bg-[#A6093D]"], follow: ["+", "bg-[#e5122f]"],
};
// When there's no face: a line icon for what it's about.
const GLYPH: Partial<Record<NotificationType, AnyIcon>> = {
  like: "interests", comment: "messages", reply: "messages", mention: "people", new_post: "journal", gift: "giving", coauthor: "people", message: "messages", moment: "messages",
  recommendation: "people", subscribe: "people", follow: "people", order: "orders", merch: "store", stock: "inventory", booking: "bookings", ad: "ads", plan: "plans", coupon: "coupon", books: "books",
  hotel: "hotel", referral: "referral", course: "academy", review: "store", suspended: "account", unsuspended: "check", appeal_rejected: "account", role_changed: "profile", badge: "badge",
  org: "org", team: "tasks", community: "community", ventures: "ventures", partners: "business", job: "jobs", event: "events", volunteer: "people", devices: "apps", challenge: "interests",
  reminder: "time", arcade: "arcade", content_check: "account", nana: "nana",
};
function glyphOf(n: AppNotification): AnyIcon {
  if (/\bpayout\b|couldn't pay|earnings/i.test(n.message)) return "payouts";
  if (/^\/(profile\/)?wallet\b/.test(String(n.linkHref ?? ""))) return "wallet";
  if (/^\/track\//.test(String(n.linkHref ?? ""))) return "shipments";
  return GLYPH[n.type] ?? "time";
}

function Face({ row }: { row: NoticeRow }) {
  const n = row.items[0];
  if (row.kind === "source") {
    const brand = brandIconForHref(row.source === "messages" ? "/messages" : `/${row.source}`);
    return brand ? <BrandIcon icon={brand} className="h-11 w-11" /> : null;
  }
  const people = peopleIn(row.items), mark = MARK[n.type];
  if (!people.length) {
    // eslint-disable-next-line @next/next/no-img-element
    if (n.type === "announcement") return <img src="/images/brand/notesapp-icon.webp" alt="" width={44} height={44} className="h-11 w-11 rounded-xl" />;
    return <span className="grid h-11 w-11 place-items-center rounded-full bg-field text-crimson"><MenuGlyph name={glyphOf(n)} className="h-5 w-5" /></span>;
  }
  return (
    <span className="relative block h-11 w-11">
      {people.length > 1
        ? <><Avatar src={people[1].avatar} alt="" size={30} className="absolute right-0 top-0 !border-0" /><Avatar src={people[0].avatar} alt="" size={32} className="absolute bottom-0 left-0 !border-2 !border-card" /></>
        : <Avatar src={people[0].avatar} alt="" size={44} className="!border-0" />}
      {mark && <span aria-hidden className={`absolute -bottom-0.5 -right-0.5 grid h-[19px] w-[19px] place-items-center rounded-full border-2 border-card text-[9px] font-bold leading-none ${mark[1]}`} style={{ color: "#fff" }}>{mark[0]}</span>}
    </span>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <b className="font-ui font-bold text-ink">{children}</b>;
function Words({ row }: { row: NoticeRow }) {
  const n = row.items[0], rest = afterName(n);
  if (row.kind === "source") return <><B>{SOURCE_LABEL[row.source!]}</B> {sourceLine(row.source!, row.items)}</>;
  if (rest) return <><B>{row.kind === "group" ? namesLine(peopleIn(row.items).map((p) => p.name)) : n.actorDisplayName}</B>{rest}</>;
  const [before, bold, after] = boldPart(n.message);
  return <>{before}{bold && <B>{bold}</B>}{after}</>;
}

function Row({ row, onOpen, now }: { row: NoticeRow; onOpen: (row: NoticeRow) => void; now: number }) {
  const n = row.items[0], act = row.kind === "source" ? "" : actionOf(n), fresh = row.items.filter((x) => !x.read).length;
  return (
    <li>
      <button type="button" onClick={() => onOpen(row)} data-notice={row.source ?? n.type} className={`relative flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-field/70 ${row.unread ? "bg-crimson/[0.07]" : ""}`}>
        {row.unread && <span className="absolute left-1.5 top-[2.1rem] h-1.5 w-1.5 rounded-full bg-crimson-bright"><span className="sr-only">New</span></span>}
        <span className="shrink-0"><Face row={row} /></span>
        <span className="block min-w-0 flex-1 pt-0.5">
          <span className="block break-words text-[14px] leading-snug text-ink/80"><Words row={row} /> <span className="whitespace-nowrap text-xs text-slate">{timeAgo(n.createdAt, now)}</span></span>
          {act && <span className="mt-2 inline-block rounded-full bg-field px-3.5 py-1.5 font-ui text-xs font-bold text-ink">{act}</span>}
        </span>
        {row.kind === "one" && isGiftMotif(n.giftAnim) && <span className="-my-1 shrink-0"><GiftArt id={n.giftAnim} size={44} /></span>}
        {row.kind === "source" && (
          <span className="mt-2.5 flex shrink-0 items-center gap-1.5 text-slate">
            {fresh > 0 && <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-crimson px-1.5 font-ui text-[11px] font-bold text-paper">{fresh > 9 ? "9+" : fresh}</span>}
            <span aria-hidden className="text-lg leading-none">›</span>
          </span>
        )}
      </button>
    </li>
  );
}

export function NoticeSections({ sections, onOpen, now }: { sections: NoticeSection[]; onOpen: (row: NoticeRow) => void; now: number }) {
  return (
    <>
      {sections.map((s) => (
        <section key={s.label}>
          <h2 className="px-4 pb-1.5 pt-4 font-ui text-[13px] font-extrabold text-slate">{s.label}</h2>
          <ul>{s.rows.map((r) => <Row key={r.key} row={r} onOpen={onOpen} now={now} />)}</ul>
        </section>
      ))}
    </>
  );
}

// The few a member must not miss, above every tab (lib/notice-groups.ts needsYou). They stay until they're opened.
export function NeedsYou({ list, onOpen }: { list: AppNotification[]; onOpen: (n: AppNotification) => void }) {
  if (!list.length) return null;
  return (
    <section aria-labelledby="needs-you" data-needs-you className="mx-3 mt-3 overflow-hidden rounded-2xl border border-crimson/40 bg-paper">
      <h2 id="needs-you" className="flex items-center gap-2 bg-crimson px-3.5 py-2 font-ui text-[13px] font-extrabold text-paper">
        Needs you <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px]" style={{ background: "#fff", color: "#7A0328" }}>{list.length}</span>
        <span className="ml-auto text-[11px] font-semibold opacity-80">On every tab</span>
      </h2>
      <ul className="divide-y divide-rule">
        {list.map((n) => (
          <li key={n.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <MenuGlyph name={glyphOf(n)} className="h-5 w-5 shrink-0 text-crimson" />
            <p className="min-w-0 flex-1 break-words text-[13px] leading-snug text-ink/80"><b className="block font-ui font-bold text-ink">{pinTitle(n)}</b><span className="line-clamp-3">{pinText(n)}</span></p>
            <button type="button" onClick={() => onOpen(n)} aria-label={`${pinAct(n)}: ${pinTitle(n)}`} className="shrink-0 rounded-full bg-crimson px-3.5 py-1.5 font-ui text-xs font-bold text-paper hover:bg-crimson-bright">{pinAct(n)}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
