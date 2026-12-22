import { LOOKS } from "@/lib/seasonal-looks";

// The seasonal accessory over a platform logo (lib/seasonal-looks.ts): the Santa cap, the Valentine hearts, the Easter ears or the
// green-white-green party hat. Every look is in the page and CSS shows only the one that's on (`html[data-season]`, app/globals.css),
// so a page built in one season is right in the next. Put it inside the logo's box, which must be `relative`: `hand` sits it on the hand
// of ClockIt-Na's mark. The same numbers draw the baked pictures in scripts/seasonal-looks.mjs.
export default function SeasonalHat({ fit = "square" }: { fit?: "square" | "hand" }) {
  return (
    <>
      {LOOKS.map((look) => {
        const f = look[fit];
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={look.id} src={look.accessory} alt="" aria-hidden draggable={false} loading="lazy" data-seasonal-hat={look.id}
            className={`season-${look.id} pointer-events-none absolute max-w-none select-none`}
            style={{ width: `${f.w}%`, left: `${f.l}%`, top: `${f.t}%`, transform: f.r ? `rotate(${f.r}deg)` : undefined }} />
        );
      })}
    </>
  );
}
