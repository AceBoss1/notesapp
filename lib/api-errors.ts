import { isUnexpected, reportError } from "./monitoring";
import { isContentCheckError } from "./content-checks";

// Turns raw backend errors into something a visitor can act on.
// Firestore's free tier stops reads/writes for the day once its quota is
// used up ("8 RESOURCE_EXHAUSTED: Quota exceeded"); show that as a
// temporary-capacity message instead of a stack-trace-looking string.
// Unexpected faults (runtime, SDK and network errors) are also recorded for /admin/errors.
export function friendlyMessage(err: unknown, fallback = "Something went wrong."): { message: string; status: number } {
  const raw = err instanceof Error ? err.message : String(err || "");
  // A content check stopped a post (lib/content-checks.ts): its own words and status.
  if (isContentCheckError(err)) return { message: err.message, status: err.status };
  // Only Firestore's own quota errors; a third party saying "quota" (Cloudflare Stream's storage, for one) is not our database at capacity.
  if (/RESOURCE_EXHAUSTED/.test(raw) || (/quota/i.test(raw) && !/^Cloudflare Stream:/.test(raw))) {
    return { message: "We're at capacity right now — please try again in a little while. You haven't been charged.", status: 503 };
  }
  // A Firestore query whose composite index isn't deployed yet ("9 FAILED_PRECONDITION: The query requires an index. You can create it
  // here: https://console.firebase.google.com/…"; Adams, 15 Dec 2026, on NotesCube): never show visitors the console link. Recorded for
  // /admin/errors, where the link is; the fix is `firebase deploy --only firestore:indexes` (firestore.indexes.json).
  if (isMissingIndex(err)) {
    void reportError(err, { source: "server", route: fallback });
    return { message: "This part of #NotesApp is still being set up. Please try again in a little while.", status: 503 };
  }
  // Staff access: not signed in as staff, or a role that doesn't include this area.
  if (/Not an admin account|Your role doesn't include this area/i.test(raw)) return { message: raw, status: 403 };
  if (/Missing auth token|id-token-revoked|ID token has been revoked|ID token has expired|Decoding Firebase ID token failed/i.test(raw)) return { message: "Sign in again to continue.", status: 401 };
  if (isUnexpected(err)) void reportError(err, { source: "server", route: fallback });
  return { message: raw || fallback, status: 500 };
}

// Firestore's "this query needs a composite index that isn't deployed" (gRPC code 9, FAILED_PRECONDITION, with "requires an index").
export function isMissingIndex(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const msg = String(e?.message ?? err ?? "");
  return /requires an index/i.test(msg) || ((e?.code === 9 || e?.code === "failed-precondition") && /index/i.test(msg));
}
