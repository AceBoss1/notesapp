import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Meta's data deletion callback (developers.facebook.com → the app → Settings → Data deletion requests). When someone removes #NotesApp
// in their Facebook settings, Meta POSTs signed_request=<signature>.<payload> to /api/meta/data-deletion; we check it with the app secret,
// take away what we hold from Facebook for them, and answer with a status address and a confirmation code (shown on /data-deletion).
// Their #NotesApp account itself stays: they may sign in another way, and deleting it is under Account → Your data.

const b64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

// The Facebook user id from a signed_request, or null when the signature doesn't match the app secret.
export function parseSignedRequest(signed: string, secret: string): { userId: string } | null {
  const [sig, payload] = String(signed || "").split(".");
  if (!sig || !payload || !secret) return null;
  const want = createHmac("sha256", secret).update(payload).digest();
  const got = b64url(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(b64url(payload).toString("utf8")) as { algorithm?: string; user_id?: string };
    if (String(data.algorithm).toUpperCase() !== "HMAC-SHA256" || !/^\d{1,32}$/.test(String(data.user_id ?? ""))) return null;
    return { userId: String(data.user_id) };
  } catch { return null; }
}

export const newConfirmationCode = () => randomBytes(6).toString("hex").toUpperCase();
export const isConfirmationCode = (v: unknown) => /^[0-9A-F]{12}$/.test(String(v ?? ""));

export type MetaDeletion = { at: string; status: "done" | "nothing" ; doneAt: string };
