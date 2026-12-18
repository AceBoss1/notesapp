// A drawn NotesPhone, in the colour chosen (no product photos yet: the factory's pictures are theirs, and the colours aren't
// confirmed). Pure markup, so it works on the server and in the form.
export default function PhoneArt({ swatch, label, small = false }: { swatch: string; label: string; small?: boolean }) {
  const light = ["#F4EEDF", "#C9CBCF", "#C9A24B"].includes(swatch);
  return (
    <div role="img" aria-label={`NotesPhone in ${label}`} className={`relative mx-auto ${small ? "h-40 w-20" : "h-72 w-36 sm:h-80 sm:w-40"} rounded-[2rem] p-[5px] shadow-xl`} style={{ background: swatch, boxShadow: "0 24px 48px rgba(26,18,16,0.28)" }}>
      <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[1.7rem] bg-[#1A1210]" style={{ backgroundImage: "radial-gradient(18rem 14rem at 50% 0%, rgba(166,9,61,0.85), transparent 70%), linear-gradient(180deg,#340515,#1A1210)" }}>
        <span className="absolute top-2 h-2 w-2 rounded-full bg-black/70 ring-1 ring-white/10" />
        {/* The NotesPhone marks (lib/brands.ts): the silver "na" icon, and the name with Phone in silver. On this dark screen Notes is
            white, since the crimson it takes on light backgrounds wouldn't show. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/brand/notesphone-icon-512.png" alt="" aria-hidden width={64} height={64} className={`${small ? "h-7 w-7 rounded-md" : "h-14 w-14 rounded-xl"} shadow-lg`} />
        <span className={`mt-2 font-ui font-extrabold ${small ? "text-[10px]" : "text-sm"}`}><span className="text-white">Notes</span><span className="text-[#C9CBCF]">Phone</span></span>
      </div>
      <span className={`absolute -right-[3px] top-20 h-10 w-[3px] rounded-r ${light ? "bg-black/20" : "bg-white/25"}`} />
    </div>
  );
}
