import NaQr from "@/components/NaQr";
import { ROOT_DOMAIN } from "@/lib/host";
import type { MerchCard } from "@/lib/merch";

// A drawing of an NFC contact card or a sticker pack (lib/merch.ts MERCH_CARDS), in the contact card's deep crimson and gold, until a
// product photo is supplied. With `name`/`role` it shows the buyer's own card (the item page, signed in); otherwise a sample.
const DEEP = "#2A000D", CRIMSON = "#7A0328", GOLD = "#E2B659";
const Waves = ({ size = 22, colour = GOLD }: { size?: number; colour?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M6 8.5a5 5 0 0 1 0 7" /><path d="M9.5 6a9 9 0 0 1 0 12" /><path d="M13 3.5a13 13 0 0 1 0 17" />
  </svg>
);

export default function NfcCardMockup({ card, name, role, photo }: { card: MerchCard; name?: string; role?: string; photo?: string }) {
  const face = { background: `linear-gradient(135deg, ${DEEP} 0%, ${CRIMSON} 62%, #A6093D 100%)` };
  if (card.id === "nfc-stickers") {
    return (
      <div className="relative flex aspect-square items-center justify-center rounded-2xl" style={{ background: "radial-gradient(ellipse at 50% 85%, #e9dcd4 0, #fff 75%)" }} role="img" aria-label={`${card.name}: ${card.pack} round NFC stickers`}>
        <div className="grid grid-cols-3 gap-[6%] p-[12%]">
          {Array.from({ length: card.pack }, (_, i) => (
            <span key={i} className={`flex aspect-square items-center justify-center rounded-full shadow-md ring-2 ring-[#E2B659]/70 ${i === 4 ? "col-start-2" : ""}`} style={face}>
              <span className="flex flex-col items-center leading-none text-white"><Waves size={18} /><b className="mt-0.5 font-ui text-[9px]">#NotesApp</b></span>
            </span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex aspect-square items-center justify-center rounded-2xl" style={{ background: "radial-gradient(ellipse at 50% 85%, #e9dcd4 0, #fff 75%)" }} role="img" aria-label={`${card.name}${name ? ` for ${name}` : ""}`}>
      {/* The back, behind: the QR side. */}
      <div className="absolute left-[22%] top-[20%] aspect-[85/55] w-[62%] rotate-[-8deg] rounded-xl bg-[#FBF6F2] shadow-md ring-1 ring-black/10">
        <div className="absolute right-[7%] top-[8%] w-[30%] overflow-hidden rounded-md ring-1 ring-[#2A000D]/20">
          <NaQr text={`https://www.${ROOT_DOMAIN}/merchstore`} size={120} alt="" className="w-full" />
        </div>
        <b className="absolute bottom-[12%] left-[8%] font-ui text-[10px] text-[#7A0328]">#NotesApp</b>
      </div>
      {/* The front: the member's card. */}
      <div className="absolute bottom-[20%] right-[14%] aspect-[85/55] w-[62%] rotate-[4deg] overflow-hidden rounded-xl text-white shadow-xl ring-1 ring-black/10" style={face}>
        <span className="absolute inset-x-0 top-0 h-[4%] bg-gradient-to-r from-[#E2B659] via-[#F4D88C] to-[#E2B659]" />
        <div className="flex h-full items-center gap-[6%] p-[7%]">
          {photo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={photo} alt="" className="aspect-[76/92] w-[28%] shrink-0 rounded-md object-cover ring-1 ring-[#E2B659]" />
            : <span className="aspect-[76/92] w-[28%] shrink-0 rounded-md bg-white/15 ring-1 ring-[#E2B659]" />}
          <div className="min-w-0">
            <p className="truncate font-display text-[13px] font-semibold leading-tight">{name || "Your name"}</p>
            <p className="mt-0.5 line-clamp-2 font-display text-[10px] italic leading-tight text-[#F4D88C]">{role || "Your role · Where you work"}</p>
          </div>
        </div>
        <span className="absolute bottom-[8%] right-[6%]"><Waves size={16} /></span>
      </div>
    </div>
  );
}
