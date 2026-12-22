// The outage alert (README.md, "The outage alert"): emails the owner when the site stops answering the 5-minute check, and again when it
// is back. It runs here, on Cloudflare, because everything that watches the site from inside (lib/monitoring.ts, lib/status-incidents.ts)
// goes quiet when the whole site is down.
//
// One Durable Object (OutageWatch) remembers how the last checks went, so one outage is one email:
//   - down: DOWN_AFTER checks in a row failed (one slow or failed check alone says nothing);
//   - back: BACK_AFTER checks in a row answered (so a site that comes and goes doesn't send an email each time).
// An email that couldn't be sent is tried again on the next check. The first good check after an address is set sends one "alerts are on"
// email, which proves the address and the sending domain work before they are needed.
export const DOWN_AFTER = 2;
export const BACK_AFTER = 2;
/** Checks further apart than this aren't "in a row": the schedule itself stopped in between (checks run every 5 minutes). */
export const GAP_MS = 20 * 60_000;

/** The site answers but its database doesn't: pages that need it fail, and the site's own emails can't go, since they need it too. */
export const DATABASE_DOWN = "the database isn't answering";

/** Whether /api/status's answer says the database is down. Any other service being down is for /status's own emails. */
export function saysDatabaseDown(body: unknown): boolean {
  const services = (body as { services?: unknown } | null)?.services;
  return Array.isArray(services) && services.some((x: { id?: string; state?: string } | null) => x?.id === "database" && x.state === "down");
}

export type Check = {
  ok: boolean;
  /** When the check was due (ms since 1970), so the same check delivered twice counts once. */
  at: number;
  status?: number;
  note?: string;
};

export type Watch = {
  lastAt: number;
  /** Failed checks in a row, or since the outage began. */
  bad: number;
  /** The first of them. */
  since: number;
  /** What the latest failed check saw. */
  problem: { status?: number; note?: string };
  /** DOWN_AFTER was reached: an outage is on until BACK_AFTER good checks. */
  down: boolean;
  /** The "not answering" email has gone out for this outage. */
  told: boolean;
  /** Good checks in a row during an outage, and the first of them. */
  good: number;
  goodSince: number;
  /** The address the "alerts are on" email went to. */
  welcomed: string;
};
export const WATCH0: Watch = { lastAt: 0, bad: 0, since: 0, problem: {}, down: false, told: false, good: 0, goodSince: 0, welcomed: "" };

export type Mail = "down" | "back" | "on";

const calm = (w: Watch): Watch => ({ ...WATCH0, lastAt: w.lastAt, welcomed: w.welcomed });

/** The next state after a check, and the email that is due, if any. Pure. The caller applies sent() once that email has gone. */
export function step(prev: Watch, check: Check, to: string): { watch: Watch; mail: Mail | null } {
  if (check.at <= prev.lastAt) return { watch: prev, mail: null };
  const gap = prev.lastAt > 0 && check.at - prev.lastAt > GAP_MS;
  const w: Watch = { ...(gap && !prev.down ? calm(prev) : prev), lastAt: check.at };
  if (!check.ok) {
    if (!w.bad) w.since = check.at;
    w.bad += 1;
    w.problem = { status: check.status, note: check.note };
    w.good = 0;
    w.goodSince = 0;
    if (w.bad >= DOWN_AFTER) w.down = true;
    return { watch: w, mail: w.down && !w.told ? "down" : null };
  }
  if (w.down) {
    if (!w.good) w.goodSince = check.at;
    w.good += 1;
    return { watch: w, mail: w.good >= BACK_AFTER ? "back" : null };
  }
  return { watch: calm(w), mail: w.welcomed === to ? null : "on" };
}

/** The state once that email has gone. */
export function sent(w: Watch, mail: Mail, to: string): Watch {
  if (mail === "down") return { ...w, told: true };
  if (mail === "back") return calm(w);
  return { ...w, welcomed: to };
}

// ── The emails ──

/** "22 Dec, 9:25 PM" in Lagos. */
export const lagos = (ms: number) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month}, ${p.hour}:${p.minute} ${(p.dayPeriod ?? "").toUpperCase()}`;
};

export const lasted = (ms: number) => {
  const min = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(min / 60), m = min % 60;
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  return [h ? say(h, "hour") : "", m ? say(m, "minute") : ""].filter(Boolean).join(" ");
};

/** Our own check was turned away (by a firewall or a limit), which doesn't show whether members can get in. */
const turnedAway = (status?: number) => status === 401 || status === 403 || status === 429;

export function letter(mail: Mail, w: Watch, site: string): { subject: string; text: string } {
  const host = (() => { try { return new URL(site).host; } catch { return site; } })();
  const saw = w.problem.status ? `It answered with an error (${w.problem.status}).` : `${(w.problem.note ?? "It didn't answer").replace(/^./, (c) => c.toUpperCase())}.`;
  if (mail === "down" && w.problem.note === DATABASE_DOWN) {
    return {
      subject: "NotesApp's database isn't answering",
      text: `${host} opens, but its database has failed our last ${w.bad} checks, since ${lagos(w.since)} Lagos time. Most pages, sign-in and payments need it.\n\nWhat to do:\n\n1. Check status.firebase.google.com, in case Google has a problem.\n2. Open the project in the Firebase console, then Firestore, and look for a warning about billing or limits.\n\nYou'll get one more email when it's back, and none in between.`,
    };
  }
  if (mail === "down") {
    const away = turnedAway(w.problem.status);
    return {
      subject: away ? "NotesApp is turning our checks away" : "NotesApp isn't answering",
      text: [
        away
          ? `${host} has refused our last ${w.bad} checks (${w.problem.status}), since ${lagos(w.since)} Lagos time. It may still be fine for members: the refusal can come from Vercel's firewall.`
          : `${host} has failed our last ${w.bad} checks, since ${lagos(w.since)} Lagos time. ${saw}`,
        "What to do:",
        [
          `1. Open ${host} on your phone, with Wi-Fi off, to see it for yourself.`,
          away
            ? "2. In Vercel, open the project, then Firewall, and allow the user agent NotesApp-Cron-Worker."
            : "2. If it's down, open the project in Vercel, then Deployments. If it stopped right after an update, use Instant Rollback on the one before.",
          "3. Check www.vercel-status.com, in case Vercel itself has a problem.",
        ].join("\n"),
        "You'll get one more email when it's back, and none in between.",
      ].join("\n\n"),
    };
  }
  if (mail === "back") {
    return {
      subject: "NotesApp is answering again",
      text: `${host} is working again, since ${lagos(w.goodSince)} Lagos time.\n\nIt had failed our checks since ${lagos(w.since)}, about ${lasted(w.goodSince - w.since)}. ${saw.replace(/^It answered/, "The last failed check answered")}`,
    };
  }
  return {
    subject: "NotesApp outage alerts are on",
    text: `This address gets an email when ${host} fails ${DOWN_AFTER} checks in a row (they run every 5 minutes), and another when it's back.\n\nThis is a one-time message to show that the alerts work. There's nothing to do.`,
  };
}

// ── The Durable Object ──

/** The parts of Cloudflare's types used here (this folder type-checks without @cloudflare/workers-types). */
export type SendEmail = { send(m: { to: string[]; from: { email: string; name: string }; subject: string; text: string }): Promise<unknown> };
type Stub = { fetch(url: string, init: { method: string; body: string }): Promise<Response> };
export type WatchNamespace = { idFromName(name: string): unknown; get(id: unknown): Stub };
type State = { storage: { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> } };

export interface AlertEnv {
  SITE_URL: string;
  /** Who gets the alert: one address, or several with commas. A Worker secret, because this repository is public. Unset: no alerts. */
  ALERT_EMAIL_TO?: string;
  /** The sender, on a domain set up in Cloudflare Email Service (wrangler.toml). */
  ALERT_EMAIL_FROM?: string;
  ALERT_EMAIL?: SendEmail;
  OUTAGE_WATCH?: WatchNamespace;
}

export const recipients = (to?: string) => [...new Set((to ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))];

/** Why an email didn't go, for the log: Cloudflare's code and words, with any address taken out. */
const why = (e: unknown) => {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  return `${code ? `${code}: ` : ""}${message ?? "unknown error"}`.replace(/[^\s@<>"']+@[^\s@<>"']+/g, "[address]").slice(0, 300);
};

export type Outcome = { mail: Mail | null; sent: boolean; down: boolean; error?: string };

export class OutageWatch {
  constructor(private state: State, private env: AlertEnv) {}

  async fetch(req: Request): Promise<Response> {
    return Response.json(await this.record((await req.json()) as Check));
  }

  async record(check: Check): Promise<Outcome> {
    const to = recipients(this.env.ALERT_EMAIL_TO);
    const key = to.join(",");
    const { watch, mail } = step({ ...WATCH0, ...((await this.state.storage.get<Watch>("watch")) ?? {}) }, check, key);
    // Saved before sending, so a failed send never loses count; saved again after, so a sent email is never sent twice.
    await this.state.storage.put("watch", watch);
    if (!mail) return { mail, sent: false, down: watch.down };
    try {
      if (!this.env.ALERT_EMAIL) throw new Error("the ALERT_EMAIL binding is missing");
      await this.env.ALERT_EMAIL.send({ to, from: { email: (this.env.ALERT_EMAIL_FROM ?? "").trim(), name: "NotesApp alerts" }, ...letter(mail, watch, this.env.SITE_URL) });
    } catch (e) {
      return { mail, sent: false, down: watch.down, error: why(e) };
    }
    const after = sent(watch, mail, key);
    await this.state.storage.put("watch", after);
    return { mail, sent: true, down: after.down };
  }
}

/** Hands a check to the watch and logs what came of it. Never throws; false when an email was due and didn't go. */
export async function reportCheck(env: AlertEnv, check: Check, log: Pick<Console, "log" | "warn" | "error"> = console): Promise<boolean> {
  if (!env.OUTAGE_WATCH || !recipients(env.ALERT_EMAIL_TO).length) {
    log.warn("[alert] off: ALERT_EMAIL_TO is not set on the worker (README.md, \"The outage alert\")");
    return true;
  }
  try {
    const res = await env.OUTAGE_WATCH.get(env.OUTAGE_WATCH.idFromName("site")).fetch("https://outage-watch/check", { method: "POST", body: JSON.stringify(check) });
    if (!res.ok) throw new Error(`the watch answered ${res.status}`);
    const out = (await res.json()) as Outcome;
    if (out.error) log.error(`[alert] "${out.mail}" email not sent, trying again at the next check (${out.error})`);
    else if (out.mail) log.log(`[alert] "${out.mail}" email sent`);
    return !out.error;
  } catch (e) {
    log.error(`[alert] couldn't record the check (${why(e)})`);
    return false;
  }
}
