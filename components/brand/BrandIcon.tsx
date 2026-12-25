// A product's logo in the frame (lib/brand-icons.ts): the full logo in colour, or its line version in the text colour.
// Line: the line picture is a CSS mask over currentColor, so it greys out, goes crimson or white with the text around it.
import type { BrandIcon as Icon } from "@/lib/brand-icons";

export default function BrandIcon({ icon, active = true, className = "h-6 w-6" }: { icon: Icon; active?: boolean; className?: string }) {
  if (active) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={icon.full} alt="" aria-hidden="true" width={48} height={48} loading="lazy" decoding="async" className={`${className} shrink-0 rounded-[22%] object-contain`} />;
  }
  const mask = `url(${icon.line}) center / contain no-repeat`;
  return <span aria-hidden="true" data-brand-line={icon.slug} className={`${className} inline-block shrink-0 bg-current`} style={{ WebkitMask: mask, mask }} />;
}
