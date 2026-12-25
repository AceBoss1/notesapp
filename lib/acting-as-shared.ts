// Shared by the browser (lib/acting-as.ts) and the server (lib/acting-as-server.ts): the cookie that says which organisation a
// member has switched to, and the shape of an organisation id it may hold.
export const ACTING_COOKIE = "na_as";
export const isActingUid = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{6,128}$/.test(v);
