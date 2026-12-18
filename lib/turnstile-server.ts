import { NextRequest, NextResponse } from "next/server";
import { setting } from "@/lib/config";
import { clientIp } from "@/lib/rate-limit";
import { TURNSTILE_FIELD, turnstileHost } from "@/lib/turnstile";

// The server side of the Turnstile check (lib/turnstile.ts has the why and where). One question to Cloudflare per guarded request:
// POST siteverify with our secret, the browser's token and, when we have it, the visitor's IP.
//   - Off (either key unset), or a request to a host that isn't ours: no check, exactly as before.
//   - No token: refused, with a plain-words message (the form shows the check; a script that skips it gets this).
//   - Cloudflare says the token failed (bad, expired or already used): refused, with a plain-words message.
//   - Cloudflare can't be reached, is slow (TURNSTILE_TIMEOUT_MS), answers with an error page, or reports a problem on its side or
//     with our secret: let through and logged (fail open), so an outage or a wrong setting never locks anyone out.
// A token works once: the forms ask for a new one after every send (components/Turnstile.tsx).

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_TIMEOUT_MS = 4_000;
export const TURNSTILE_MISSING_MESSAGE = "Please wait for the check that you're a person to finish, then send again. If you don't see it, reload the page.";
export const TURNSTILE_FAILED_MESSAGE = "We couldn't confirm you're a person. Please do the check again, then send again.";

// Error codes that mean the problem is ours or Cloudflare's, not the visitor's (developers.cloudflare.com/turnstile → server-side
// validation): don't turn people away for them.
const NOT_THE_VISITOR = new Set(["missing-input-secret", "invalid-input-secret", "internal-error"]);

export type TurnstileKeys = { siteKey?: string; secret?: string };
export type TurnstileResult =
  | { ok: true; checked: boolean; note?: "off" | "not-our-host" | "unreachable" }
  | { ok: false; reason: "missing" | "failed"; codes: string[] };

const keysFromSettings = (): TurnstileKeys => ({ siteKey: setting("NEXT_PUBLIC_TURNSTILE_SITE_KEY"), secret: setting("TURNSTILE_SECRET_KEY") });

export function turnstileOn(keys: TurnstileKeys = keysFromSettings()): boolean {
  return !!keys.siteKey?.trim() && !!keys.secret?.trim();
}

type Deps = { keys?: TurnstileKeys; fetch?: typeof fetch; timeoutMs?: number; log?: Pick<Console, "warn" | "error"> };

export async function verifyTurnstile(token: unknown, o: { remoteip?: string | null; host?: string | null } & Deps = {}): Promise<TurnstileResult> {
  const keys = o.keys ?? keysFromSettings();
  if (!turnstileOn(keys)) return { ok: true, checked: false, note: "off" };
  if (o.host && !turnstileHost(o.host)) return { ok: true, checked: false, note: "not-our-host" };
  const response = typeof token === "string" ? token.trim() : "";
  // Cloudflare's tokens are at most 2048 characters.
  if (!response || response.length > 2048) return { ok: false, reason: "missing", codes: [] };
  const log = o.log ?? console;
  const body = new URLSearchParams({ secret: keys.secret!.trim(), response });
  const ip = (o.remoteip ?? "").trim();
  if (ip && ip !== "unknown" && /^[0-9a-fA-F:.]{2,45}$/.test(ip)) body.set("remoteip", ip);
  let data: { success?: unknown; "error-codes"?: unknown };
  try {
    const res = await (o.fetch ?? fetch)(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(o.timeoutMs ?? TURNSTILE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      log.warn(`[turnstile] Cloudflare answered ${res.status}; letting the request through`);
      return { ok: true, checked: false, note: "unreachable" };
    }
    data = (await res.json()) as typeof data;
  } catch (e) {
    const why = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "no answer in time" : "couldn't reach Cloudflare";
    log.warn(`[turnstile] ${why}; letting the request through`);
    return { ok: true, checked: false, note: "unreachable" };
  }
  if (data?.success === true) return { ok: true, checked: true };
  const codes = Array.isArray(data?.["error-codes"]) ? data["error-codes"].filter((c): c is string => typeof c === "string") : [];
  if (data?.success !== false || codes.some((c) => NOT_THE_VISITOR.has(c))) {
    log.error(`[turnstile] Cloudflare couldn't check the token (${codes.join(", ") || "no answer"}); letting the request through. Check TURNSTILE_SECRET_KEY.`);
    return { ok: true, checked: false, note: "unreachable" };
  }
  return { ok: false, reason: "failed", codes };
}

/** The host the visitor used: the Host header, which decides where the request goes, so it can't be dressed up as another. */
export function requestHost(req: NextRequest): string | null {
  return (req.headers.get("host") ?? req.headers.get("x-forwarded-host") ?? "").split(",")[0].trim() || null;
}

/**
 * For an API route: null when the request may go on, or the 403 to send back. Pass the parsed JSON body; the token is read from its
 * turnstileToken field. Use withoutTurnstile() on the body before handing it on, so the token is never stored.
 */
export async function turnstileGate(req: NextRequest, body: unknown, deps: Deps = {}): Promise<NextResponse | null> {
  const token = body && typeof body === "object" ? (body as Record<string, unknown>)[TURNSTILE_FIELD] : undefined;
  const r = await verifyTurnstile(token, { remoteip: clientIp(req), host: requestHost(req), ...deps });
  if (r.ok) return null;
  return NextResponse.json({ error: r.reason === "missing" ? TURNSTILE_MISSING_MESSAGE : TURNSTILE_FAILED_MESSAGE, turnstile: r.reason }, { status: 403 });
}

/** The body without the token. */
export function withoutTurnstile<T>(body: T): T {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const rest = { ...(body as Record<string, unknown>) };
  delete rest[TURNSTILE_FIELD];
  return rest as T;
}
