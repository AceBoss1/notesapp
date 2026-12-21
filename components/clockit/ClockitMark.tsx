import Image from "next/image";
import { CLOCKIT_ICON } from "@/lib/clockit";

// ClockIt-Na's picture mark (Adams, 21 Dec 2026 brand sheet: the 👌 hand holding a clock, with the red swoosh), on a clear background so
// it sits on light, dark and crimson alike. Decorative: the name beside it says what it is. Size it with the className (h-6 w-6…).
export default function ClockitMark({ className = "h-6 w-6" }: { className?: string }) {
  return <Image src={CLOCKIT_ICON} alt="" aria-hidden width={192} height={192} className={`inline-block shrink-0 object-contain ${className}`} />;
}
