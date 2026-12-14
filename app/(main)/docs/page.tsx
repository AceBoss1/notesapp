import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import { ENDPOINTS, WEBHOOK_DOCS } from "@/lib/api-docs";
import PageHero from "@/components/PageHero";
import { headers } from "next/headers";
import { SITE_URL, MAIN_HOST, mcpOrigin, mcpServerUrl } from "@/lib/host";
import { TOOLS } from "@/lib/mcp/catalog";
import { AGENT_TOOLS, CONNECT_TOOL } from "@/lib/agents/catalog";
import { agentUrls, requestHost } from "@/lib/agents/urls";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "API Docs",
  description: "The #NotesApp API for Enterprise partners, as used by precheks.com.ng: authentication, posts, image uploads, bookings, orders, earnings and webhooks; the MCP server for AI assistants; and how Business and Enterprise accounts connect their own domain.",
};

const code = "overflow-x-auto rounded bg-ink px-4 py-3 font-mono text-xs leading-relaxed text-paper";
const METHOD: Record<string, string> = { GET: "bg-emerald-100 text-emerald-900", POST: "bg-sky-100 text-sky-900", PATCH: "bg-amber-100 text-amber-900" };

export default function DocsPage() {
  // The MCP address and the Connect pages for the domain being read (lib/host.ts), never a written-in one.
  const host = requestHost(headers());
  const mcp = mcpServerUrl(host), origin = mcpOrigin(host), urls = agentUrls(host);
  return (
    <>
      <PageHero eyebrow="Docs" title={<>#NotesApp API</>}>
        <p>Server-to-server access for Enterprise partners: publish posts (with images), and read your own bookings, orders and earnings. Get access by contacting us, then create keys in the <Link href="/console" className="text-crimson underline">Console</Link>.
        Changes are listed in the <Link href="/changelog" className="text-crimson underline">Changelog</Link> and announced on <a href={SITE.discord} target="_blank" rel="noopener noreferrer" className="text-crimson underline">our Discord</a>, where you can ask the team and other developers about the API and the MCP server.</p>
      </PageHero>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">

      <nav className="card mt-8 p-4 text-sm" aria-label="On this page">
        <ul className="grid gap-1 sm:grid-cols-2">
          {[["quickstart", "Quickstart"], ["auth", "Authentication"], ["errors", "Errors & limits"], ["endpoints", "Endpoints"], ["webhooks", "Webhooks"], ["mcp", "MCP server (AI assistants)"], ["domains", "Your own domain"]].map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="text-crimson underline">{label}</a></li>
          ))}
        </ul>
      </nav>

      <h2 id="quickstart" className="mt-12 font-display text-3xl text-ink">Quickstart</h2>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-slate">
        <li>Ask us to switch on API access for your account with the <Link href="/contact?topic=api" className="text-crimson underline">contact form</Link>.</li>
        <li>Open the Console and create a key with the permissions you need. Copy it — it&apos;s shown once.</li>
        <li>Call the API:</li>
      </ol>
      <pre className={`${code} mt-3`}>{`curl ${SITE_URL}/api/v1/me \\
  -H "Authorization: Bearer nak_your_key_here"`}</pre>

      <h2 id="auth" className="mt-12 font-display text-3xl text-ink">Authentication</h2>
      <p className="mt-3 text-slate">
        Send your key as a bearer token on every request. Keys look like <code className="font-mono text-xs">nak_&lt;id&gt;.&lt;secret&gt;</code>, belong to one account and carry <strong>scopes</strong>: <code className="font-mono text-xs">read:posts</code>, <code className="font-mono text-xs">write:posts</code>, <code className="font-mono text-xs">read:bookings</code>, <code className="font-mono text-xs">read:orders</code>, <code className="font-mono text-xs">read:earnings</code>.
        We store only a hash of the secret. Revoke a key in the Console and it stops working at once. Keep keys on your server — never in a browser or mobile app.
      </p>

      <h2 id="errors" className="mt-12 font-display text-3xl text-ink">Errors &amp; limits</h2>
      <p className="mt-3 text-slate">Errors share one shape and the usual HTTP status:</p>
      <pre className={`${code} mt-3`}>{`{ "error": { "code": "missing_scope", "message": "This key doesn't have the \`write:posts\` scope." } }`}</pre>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate">
        <li><code className="font-mono text-xs">401 invalid_key</code> · <code className="font-mono text-xs">403 api_not_enabled / missing_scope</code> · <code className="font-mono text-xs">404 not_found</code> · <code className="font-mono text-xs">400 invalid_request</code> · <code className="font-mono text-xs">429 rate_limited</code> (120 requests per minute per key; see <code className="font-mono text-xs">Retry-After</code>).</li>
        <li>Lists are paginated: pass <code className="font-mono text-xs">limit</code> (max 100) and the <code className="font-mono text-xs">next_cursor</code> you got back. Money is in kobo.</li>
        <li>For <code className="font-mono text-xs">POST /v1/posts</code>, send an <code className="font-mono text-xs">Idempotency-Key</code> header; a retry with the same key returns the original post instead of creating a duplicate.</li>
      </ul>

      <h2 id="endpoints" className="mt-12 font-display text-3xl text-ink">Endpoints</h2>
      <p className="mt-2 text-sm text-slate">Base URL: <code className="font-mono text-xs">{SITE_URL}/api</code></p>
      <div className="mt-6 space-y-8">
        {ENDPOINTS.map((e) => (
          <section key={e.id} id={e.id} className="card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${METHOD[e.method]}`}>{e.method}</span>
              <code className="font-mono text-sm text-ink">{e.path}</code>
              <span className="ml-auto text-xs text-slate">scope: <code className="font-mono">{e.scope}</code></span>
            </div>
            <p className="mt-3 text-sm text-slate">{e.summary}</p>
            {e.params && (
              <ul className="mt-3 space-y-1 text-sm">
                {e.params.map((p) => (
                  <li key={p.name} className="text-slate"><code className="font-mono text-xs text-ink">{p.name}</code> <span className="text-xs">({p.in}{p.required ? ", required" : ""})</span> — {p.text}</li>
                ))}
              </ul>
            )}
            <pre className={`${code} mt-4`}>{e.example}</pre>
          </section>
        ))}
      </div>

      <h2 id="webhooks" className="mt-12 font-display text-3xl text-ink">Webhooks</h2>
      <p className="mt-3 text-slate">Add an https endpoint in the Console and choose events. We POST JSON, wait up to 5 seconds for a 2xx, and log every delivery (resend any of them from the Console).</p>
      <ul className="mt-3 space-y-1 text-sm text-slate">
        {WEBHOOK_DOCS.map((w) => <li key={w.event}><code className="font-mono text-xs text-ink">{w.event}</code> — {w.text}</li>)}
      </ul>
      <pre className={`${code} mt-4`}>{`{ "id": "evt_9f2c…", "type": "order.paid", "created": 1791100800,
  "data": { "id": "ref_2", "item_title": "Tote bag", "quantity": 2, "amount_kobo": 1300000 } }`}</pre>
      <p className="mt-4 text-slate">
        <strong>Verify the signature.</strong> Each request carries <code className="font-mono text-xs">NotesApp-Signature: t=&lt;unix&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of <code className="font-mono text-xs">&quot;&lt;t&gt;.&lt;raw body&gt;&quot;</code> using your endpoint&apos;s signing secret. Reject anything that doesn&apos;t match or whose timestamp is more than five minutes old.
      </p>
      <pre className={`${code} mt-3`}>{`import { createHmac, timingSafeEqual } from "crypto";

function verify(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}`}</pre>

      <h2 id="mcp" className="mt-12 font-display text-3xl text-ink">MCP server for AI assistants</h2>
      <p className="mt-3 text-slate">
        AI assistants that speak the Model Context Protocol (Claude, ChatGPT and others) can use #NotesApp through our MCP server: find creators, journals, store items and
        courses, see a creator&apos;s open session times, and hand back booking links; and, for an assistant a member has connected, work on that member&apos;s account within their rules.
        Booking, buying and paying always happen on #NotesApp itself, and <strong>money never moves through an assistant</strong>.
        Add it to your assistant as a remote (Streamable HTTP) server at:
      </p>
      <pre className={`${code} mt-3`}>{mcp}</pre>
      <p className="mt-2 text-xs text-slate">It answers at <span className="font-mono">{`${SITE_URL}/api/mcp`}</span> too; use either. No sign-in is needed for the public tools; every domain we serve has its own mcp. address.</p>
      <p className="mt-3 text-slate">
        The <code className="font-mono text-xs">my_*</code> tools read your own account through the same API as above: send your API key as <code className="font-mono text-xs">Authorization: Bearer nak_…</code>
        (the key&apos;s scopes apply), or connect the assistant to your account (below). Every tool call is logged for 12 months (the tool, the arguments and the key&apos;s id, never the secret). Text members wrote, such as bios
        and titles, is marked as data so assistants don&apos;t take it as instructions. Up to 120 calls a minute.
      </p>
      <div className="mt-4 space-y-2">
        {TOOLS.map((t) => (
          <div key={t.name} className="card p-3">
            <p className="font-mono text-sm font-bold text-ink">{t.name}{t.needsKey && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 font-ui text-[10px] font-bold text-amber-900">API KEY OR CONNECTED</span>}</p>
            <p className="mt-1 text-sm text-slate">{t.description}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate">Try it with curl:</p>
      <pre className={`${code} mt-2`}>{`curl ${SITE_URL}/api/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"search_creators","arguments":{"query":"therapist","bookable":true}}}'`}</pre>
      <h3 id="mcp-connect" className="mt-8 font-display text-2xl text-ink">Connecting a member&apos;s account (Connect NotesApp)</h3>
      <p className="mt-3 text-slate">
        A member can let an assistant work on their account. Assistants that support OAuth get HTTP 401 with a <code className="font-mono text-xs">WWW-Authenticate</code> header when they first call an account
        tool, find the server&apos;s metadata at <span className="font-mono text-xs">{`${origin}/.well-known/oauth-authorization-server`}</span>, register themselves, and send the member to
        <span className="font-mono text-xs"> {urls.connect}</span> (OAuth 2.1, PKCE S256, public clients). Others call <code className="font-mono text-xs">connect_account</code>: it returns an
        8-character code for the member to type at <span className="font-mono text-xs">{urls.link}</span>; calling it again with the <code className="font-mono text-xs">device_id</code> returns the token
        once the member has connected (the device flow, also at <span className="font-mono text-xs">{`${origin}/api/agents/oauth/device`}</span>).
      </p>
      <p className="mt-3 text-slate">
        The token (<code className="font-mono text-xs">Authorization: Bearer naa_…</code>) carries what the member chose: which parts of their account it may read, what it may change and whether
        each change waits for their approval in Nana&apos;s inbox, how many actions a day (reading counts too; it resets at midnight Lagos time), the biggest discount it may mention, and how
        long access lasts. Publishing and price changes always wait for the member. A tool that would move money doesn&apos;t exist and is refused if asked for. A changing tool answers
        <code className="font-mono text-xs"> done</code> or <code className="font-mono text-xs">waiting_for_member</code> with a request id; asking twice for the same thing returns the same request.
        Every call is logged for the member in Console → Connected agents: what was asked, never the content.
      </p>
      <div className="mt-4 space-y-2">
        {[CONNECT_TOOL, ...AGENT_TOOLS].map((t) => (
          <div key={t.name} className="card p-3">
            <p className="font-mono text-sm font-bold text-ink">{t.name}{t.needsAgent && <span className="ml-2 rounded bg-crimson/10 px-1.5 py-0.5 font-ui text-[10px] font-bold text-crimson">CONNECTED</span>}</p>
            <p className="mt-1 text-sm text-slate">{t.description}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate">Building something, or stuck? Ask on <a href={SITE.discord} target="_blank" rel="noopener noreferrer" className="text-crimson underline">our Discord</a>.</p>

      <h2 id="domains" className="mt-12 font-display text-3xl text-ink">Your own domain</h2>
      <p className="mt-3 text-slate">
        Business and Enterprise accounts get their own branded site on their own domain — <span className="font-mono text-xs">notes.yourbrand.com</span> or the root <span className="font-mono text-xs">yourbrand.com</span>. Add it in the Console, create the DNS record it shows
        (a CNAME for a subdomain, an A record for a root domain), then press <em>Check status</em>. If your domain isn&apos;t hosted anywhere yet, or your provider won&apos;t accept the record, the easiest route is to set the domain&apos;s nameservers to <span className="font-mono text-xs">ns1.vercel-dns.com</span> and <span className="font-mono text-xs">ns2.vercel-dns.com</span> at your registrar, so Vercel manages the records (this moves all of the domain&apos;s DNS, including any email records). The site has your name in the header, three pages — Home (your profile and booking), Notes (<span className="font-mono text-xs">/notes</span>) and Shop (<span className="font-mono text-xs">/shop</span>) — and a small “powered by #NotesApp” footer. Your <span className="font-mono text-xs">/u/username</span> page keeps working; you choose whether the front page shows Home or your Shop.
        Visitors browse, sign in, book sessions and buy right on your domain. Signing in briefly passes through {MAIN_HOST} (where accounts live) and brings them straight back, already signed in; payments run on Paystack and return to your site.
      </p>
    </div>
    </>
  );
}
