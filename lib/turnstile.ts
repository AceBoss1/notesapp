import { setting } from "@/lib/config";
import { ourRoot } from "@/lib/host";

// Cloudflare Turnstile, the "are you a person" check (docs/CLOUDFLARE_MOVE.md stage 2), shared by the browser (components/Turnstile.tsx)
// and the server (lib/turnstile-server.ts). It guards posting a comment and sending a job, careers, Ventures or Partner Network
// application. Sign-up and sign-in happen in the browser with Firebase and post nothing to our API first, so there is nothing of ours
// to check them on.
//
// Off unless both NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set (the browser can only see the first, so it shows
// the check when the site key is set; the server checks only when both are). Only on our own domains: the Turnstile widget lists
// notesapp.name.ng, naapp.tech and notesapp.ng (each covers its subdomains), so on a member's own domain, a preview or localhost the
// check couldn't run, and there is none.

export const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** The JSON body field each guarded form sends its token in. */
export const TURNSTILE_FIELD = "turnstileToken";
export const TURNSTILE_SITE_KEY = (setting("NEXT_PUBLIC_TURNSTILE_SITE_KEY") ?? "").trim();

/** True on our own domains (any subdomain of notesapp.name.ng, naapp.tech or notesapp.ng). */
export function turnstileHost(hostname: string | null | undefined): boolean {
  return !!hostname && !!ourRoot(hostname);
}

/** Turnstile actions: letters, digits, - and _, up to 32 characters (Cloudflare's rule). Shown in Cloudflare's analytics. */
export type TurnstileAction = "comment" | "job-apply" | "careers-apply" | "ventures-apply" | "partners-apply";
