// The Santa cap over a platform logo while lib/seasonal-caps.ts says it's Christmas (the page carries `data-xmas`; hidden otherwise, by
// `.xmas-on` in app/globals.css). Put it inside the logo's box, which must be `relative`: it sits on the top-left corner of a square
// icon, or on the hand of ClockIt-Na's mark (`hand`). The same numbers draw the baked pictures in scripts/xmas-caps.mjs.
const FIT = { square: { w: 98, l: -20, t: -36, r: -12 }, hand: { w: 74, l: 10, t: -20, r: -8 } } as const;

export default function SantaCap({ fit = "square" }: { fit?: keyof typeof FIT }) {
  const f = FIT[fit];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/images/seasonal/santa-cap.svg" alt="" aria-hidden draggable={false} data-santa-cap
      className="xmas-on pointer-events-none absolute max-w-none select-none"
      style={{ width: `${f.w}%`, left: `${f.l}%`, top: `${f.t}%`, transform: `rotate(${f.r}deg)` }} />
  );
}
