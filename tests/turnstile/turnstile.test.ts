// The Turnstile check on the server (lib/turnstile-server.ts), with Cloudflare's answer faked. Run: npm run test:turnstile → "ALL OK".
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { TURNSTILE_FIELD, turnstileHost } from "../../lib/turnstile";
import {
  TURNSTILE_FAILED_MESSAGE, TURNSTILE_MISSING_MESSAGE, TURNSTILE_VERIFY_URL, turnstileGate, turnstileOn, verifyTurnstile, withoutTurnstile,
} from "../../lib/turnstile-server";

const KEYS = { siteKey: "0x4AAAAAAA-site", secret: "0x4AAAAAAA-secret" };
type Call = { url: string; body: URLSearchParams; method?: string; signal?: AbortSignal | null };
const calls: Call[] = [];
let reply: (c: Call) => Promise<Response> = async () => Response.json({ success: true });
const fakeFetch = (async (url: string, init?: RequestInit) => {
  const c = { url, body: new URLSearchParams(String(init?.body ?? "")), method: init?.method, signal: init?.signal };
  calls.push(c);
  return reply(c);
}) as unknown as typeof fetch;
const lines: string[] = [];
const log = { warn: (t: string) => lines.push(t), error: (t: string) => lines.push(t) };
const deps = { keys: KEYS, fetch: fakeFetch, log };
const reset = () => { calls.length = 0; lines.length = 0; reply = async () => Response.json({ success: true }); };

(async () => {
  // ── Off unless both keys are set ──
  assert.equal(turnstileOn({}), false);
  assert.equal(turnstileOn({ siteKey: KEYS.siteKey }), false, "site key alone: off");
  assert.equal(turnstileOn({ secret: KEYS.secret }), false, "secret alone: off");
  assert.equal(turnstileOn({ siteKey: " ", secret: KEYS.secret }), false, "blank counts as unset");
  assert.equal(turnstileOn(KEYS), true);
  assert.equal(turnstileOn(), false, "this test runs with neither setting");
  reset();
  for (const keys of [{}, { siteKey: KEYS.siteKey }, { secret: KEYS.secret }]) {
    assert.deepEqual(await verifyTurnstile(undefined, { ...deps, keys }), { ok: true, checked: false, note: "off" }, "off: nothing is checked, even with no token");
  }
  assert.equal(calls.length, 0, "off: Cloudflare is never asked");

  // ── Only on our own domains ──
  for (const h of ["www.notesapp.name.ng", "notesapp.name.ng", "app.notesapp.name.ng", "life.naapp.tech", "www.naapp.tech", "notesapp.ng", "WWW.NOTESAPP.NAME.NG:443"]) assert.ok(turnstileHost(h), h);
  for (const h of ["janes-bakery.com", "notesapp.name.ng.evil.com", "localhost", "localhost:3000", "x.vercel.app", "", null, undefined]) assert.ok(!turnstileHost(h), String(h));
  reset();
  assert.deepEqual(await verifyTurnstile("", { ...deps, host: "janes-bakery.com" }), { ok: true, checked: false, note: "not-our-host" }, "a member's own domain: no check (the widget can't run there)");
  assert.deepEqual(await verifyTurnstile("", { ...deps, host: "localhost:3000" }), { ok: true, checked: false, note: "not-our-host" });
  assert.equal(calls.length, 0);

  // ── No token ──
  for (const t of [undefined, null, "", "   ", 42, { a: 1 }, "x".repeat(2049)]) {
    assert.deepEqual(await verifyTurnstile(t, { ...deps, host: "www.notesapp.name.ng" }), { ok: false, reason: "missing", codes: [] }, `no usable token: ${typeof t}`);
  }
  assert.deepEqual(await verifyTurnstile(undefined, deps), { ok: false, reason: "missing", codes: [] }, "no host given: still checked");
  assert.equal(calls.length, 0, "no token: Cloudflare isn't asked");

  // ── Passed ──
  reset();
  let r = await verifyTurnstile(" tok-123 ", { ...deps, remoteip: "102.89.1.2", host: "www.naapp.tech" });
  assert.deepEqual(r, { ok: true, checked: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, TURNSTILE_VERIFY_URL);
  assert.equal(calls[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body.get("secret"), KEYS.secret);
  assert.equal(calls[0].body.get("response"), "tok-123", "the token, trimmed");
  assert.equal(calls[0].body.get("remoteip"), "102.89.1.2");
  assert.ok(calls[0].signal, "the call has a time limit");
  reset();
  await verifyTurnstile("tok", { ...deps, remoteip: "unknown" });
  assert.equal(calls[0].body.has("remoteip"), false, "no IP when we don't know it");
  reset();
  await verifyTurnstile("tok", { ...deps, remoteip: "2c0f:2a80::1" });
  assert.equal(calls[0].body.get("remoteip"), "2c0f:2a80::1", "IPv6 too");
  reset();
  await verifyTurnstile("tok", { ...deps, remoteip: "not an ip<script>" });
  assert.equal(calls[0].body.has("remoteip"), false, "anything that isn't an IP is left out");

  // ── Failed: a clear no from Cloudflare ──
  for (const codes of [["invalid-input-response"], ["timeout-or-duplicate"], ["missing-input-response"], ["bad-request"], []]) {
    reset();
    reply = async () => Response.json({ success: false, "error-codes": codes });
    assert.deepEqual(await verifyTurnstile("tok", deps), { ok: false, reason: "failed", codes }, `refused: ${codes.join(",") || "no codes"}`);
  }

  // ── Fail open: Cloudflare can't answer, or the problem is ours ──
  const open = async (why: string) => {
    const res = await verifyTurnstile("tok-SECRETISH-9f8e", deps);
    assert.deepEqual(res, { ok: true, checked: false, note: "unreachable" }, why);
    assert.equal(lines.length, 1, `${why}: logged`);
    assert.ok(!lines[0].includes(KEYS.secret) && !lines[0].includes("tok-SECRETISH-9f8e"), `${why}: the log has neither the secret nor the token`);
  };
  reset(); reply = async () => { throw new TypeError("fetch failed"); }; await open("network error");
  reset(); reply = async () => { const e = new Error("timed out"); e.name = "TimeoutError"; throw e; }; await open("timeout");
  reset(); reply = async () => new Response("<html>bad gateway</html>", { status: 502 }); await open("502 from Cloudflare");
  reset(); reply = async () => new Response("not json", { status: 200 }); await open("an answer that isn't JSON");
  reset(); reply = async () => Response.json({ hello: "world" }); await open("an answer without success");
  reset(); reply = async () => Response.json({ success: false, "error-codes": ["internal-error"] }); await open("Cloudflare's own error");
  reset(); reply = async () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }); await open("a wrong secret never locks people out");
  reset(); reply = async () => Response.json({ success: false, "error-codes": ["missing-input-secret"] }); await open("a missing secret never locks people out");
  // A real slow answer is cut off by the time limit.
  reset();
  reply = (c) => new Promise((_, reject) => c.signal?.addEventListener("abort", () => reject(c.signal?.reason)));
  const t0 = Date.now();
  const keepAlive = setTimeout(() => {}, 5_000); // AbortSignal.timeout's timer doesn't keep Node running by itself
  r = await verifyTurnstile("tok", { ...deps, timeoutMs: 50 });
  clearTimeout(keepAlive);
  assert.deepEqual(r, { ok: true, checked: false, note: "unreachable" }, "slow: let through");
  assert.ok(Date.now() - t0 < 2_000, "and quickly");

  // ── In an API route ──
  const req = (host: string, ip = "102.89.1.2") => new NextRequest(`https://${host}/api/comments`, { method: "POST", headers: { host, "x-forwarded-for": `${ip}, 10.0.0.1` } });
  reset();
  assert.equal(await turnstileGate(req("www.notesapp.name.ng"), { [TURNSTILE_FIELD]: "tok" }, deps), null, "passed: the route goes on");
  assert.equal(calls[0].body.get("remoteip"), "102.89.1.2", "the visitor's IP from x-forwarded-for");
  reset();
  let res = await turnstileGate(req("www.notesapp.name.ng"), { noteId: "n1", content: "hi" }, deps);
  assert.equal(res?.status, 403, "no token: refused");
  assert.deepEqual(await res?.json(), { error: TURNSTILE_MISSING_MESSAGE, turnstile: "missing" });
  reset();
  reply = async () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
  res = await turnstileGate(req("app.naapp.tech"), { [TURNSTILE_FIELD]: "used-before" }, deps);
  assert.equal(res?.status, 403, "failed: refused");
  assert.deepEqual(await res?.json(), { error: TURNSTILE_FAILED_MESSAGE, turnstile: "failed" });
  reset();
  assert.equal(await turnstileGate(req("janes-bakery.com"), {}, deps), null, "a member's own domain: no check");
  assert.equal(await turnstileGate(req("www.notesapp.name.ng"), null, { ...deps, keys: {} }), null, "off: no check");
  assert.equal(await turnstileGate(req("www.notesapp.name.ng"), {}), null, "with the real (unset) settings: no check");
  assert.equal(calls.length, 0);
  for (const m of [TURNSTILE_MISSING_MESSAGE, TURNSTILE_FAILED_MESSAGE]) assert.match(m, /^[A-Z][^{}]*\.$/, "plain words");

  // ── The token is never handed on ──
  assert.deepEqual(withoutTurnstile({ a: 1, [TURNSTILE_FIELD]: "tok" }), { a: 1 });
  const body = { a: 1, [TURNSTILE_FIELD]: "tok" };
  withoutTurnstile(body);
  assert.equal(body[TURNSTILE_FIELD], "tok", "the original is left as it was");
  assert.equal(withoutTurnstile(null), null);
  assert.deepEqual(withoutTurnstile([1, 2]), [1, 2]);

  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
