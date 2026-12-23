// Spotting linked and fake accounts for prize contests such as the #1MillionNairaNotesAppChallenge (Adams, 23 Dec 2026: "Add all
// four", which took the proposal in docs/CHALLENGE.md, "Spotting linked accounts"). Pure: the server side is
// lib/account-signals-server.ts. Nothing here is kept in the clear: a browser's device id and a network range are only ever stored
// scrambled (an HMAC with a server secret), so they can be compared but not read back.

export const DEVICE_KEEP_DAYS = 90; // a device drops off 90 days after it was last seen
export const DEVICE_MAX = 10; // at most 10 devices per account (the most recent)
export const NETWORK_KEEP_DAYS = 30; // the sign-up network is kept 30 days
export const SIGNUP_FRESH_HOURS = 24; // only an account made in the last 24 hours records its sign-up network
export const SHARED_DEVICE_OVER = 3; // "same device as more than 3 accounts"
export const NETWORK_BURST_OVER = 5; // "more than 5 accounts from one network range" (the same day: the scrambling changes daily)

const DAY = 86_400_000;

// The id lib/device.ts makes (a random UUID kept in the browser).
export const validDeviceId = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9-]{16,64}$/.test(s);

// The network range an address belongs to: the first three parts of an IPv4 address (a /24) or the first three groups of an IPv6
// address (a /48). Nothing finer is ever kept. Returns null for anything that isn't a public-looking address.
export function networkRange(ip: string | null | undefined): string | null {
  let s = String(ip ?? "").trim().toLowerCase();
  if (!s || s === "unknown") return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) s = mapped[1];
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const p = v4.slice(1).map(Number);
    if (p.some((n) => n > 255)) return null;
    if (p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)) return null;
    return `4:${p[0]}.${p[1]}.${p[2]}`;
  }
  if (!s.includes(":") || !/^[0-9a-f:]+$/.test(s)) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  const first = parseInt(groups[0], 16);
  if (first < 0x2000 || first > 0x3fff) return null; // only public (global unicast) addresses: not loopback, link-local or private
  return `6:${groups.slice(0, 3).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}`;
}

// An account's devices after it was seen on `hash` at `now`: newest first, at most DEVICE_MAX, none older than DEVICE_KEEP_DAYS.
export function keepDevices(devices: Record<string, string> | undefined, hash: string, now: Date): Record<string, string> {
  const all = { ...(devices ?? {}), [hash]: now.toISOString() };
  return Object.fromEntries(
    Object.entries(all)
      .filter(([, at]) => now.getTime() - Date.parse(at) <= DEVICE_KEEP_DAYS * DAY)
      .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
      .slice(0, DEVICE_MAX),
  );
}
// The accounts seen on one device, without those last seen more than DEVICE_KEEP_DAYS ago.
export function freshUids(uids: Record<string, string> | undefined, now: Date): string[] {
  return Object.entries(uids ?? {}).filter(([, at]) => now.getTime() - Date.parse(at) <= DEVICE_KEEP_DAYS * DAY).map(([u]) => u);
}
export const isFreshSignup = (createdAt: string | undefined, now: Date) => {
  const t = Date.parse(String(createdAt ?? ""));
  return Number.isFinite(t) && now.getTime() - t >= -60_000 && now.getTime() - t <= SIGNUP_FRESH_HOURS * 3_600_000;
};
export const expireIn = (now: Date, days: number) => new Date(now.getTime() + days * DAY);
