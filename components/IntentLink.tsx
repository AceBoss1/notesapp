"use client";

import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { forwardRef, useCallback, useRef, type ComponentProps } from "react";

// Every internal link on the site (owner, 14 Dec 2026: "reduce requests"). Next.js preloads the page behind every link that
// comes on screen, so a feed of 20 cards fetched 40 or more pages nobody opened: Vercel requests, cache reads and refreshes, and
// mobile data. This link preloads only when the visitor shows they mean it: a pointer resting on it, a finger touching it, or
// keyboard focus. The tap itself still opens the page as before. prefetch={true} keeps the old on-screen preloading for a link
// that really needs it.
type Props = ComponentProps<typeof NextLink>;

const IntentLink = forwardRef<HTMLAnchorElement, Props>(function IntentLink({ prefetch, onMouseEnter, onTouchStart, onFocus, href, ...rest }, ref) {
  const router = useRouter();
  const done = useRef(false);
  const warm = useCallback(() => {
    if (done.current) return;
    done.current = true;
    const to = typeof href === "string" ? href : href.pathname ? `${href.pathname}${href.search ?? ""}` : "";
    // Only our own pages: a full address or a mail/phone link has nothing to preload.
    if (to.startsWith("/") && !to.startsWith("//")) {
      try { router.prefetch(to); } catch { /* preloading is a nicety */ }
    }
  }, [href, router]);
  if (prefetch === true) return <NextLink ref={ref} href={href} prefetch onMouseEnter={onMouseEnter} onTouchStart={onTouchStart} onFocus={onFocus} {...rest} />;
  return (
    <NextLink
      ref={ref}
      href={href}
      prefetch={false}
      onMouseEnter={(e) => { onMouseEnter?.(e); if (prefetch !== false) warm(); }}
      onTouchStart={(e) => { onTouchStart?.(e); if (prefetch !== false) warm(); }}
      onFocus={(e) => { onFocus?.(e); if (prefetch !== false) warm(); }}
      {...rest}
    />
  );
});

export default IntentLink;
