"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { TEAM_ROLES, TEAM_ROLE_LABEL, type OrgInvite, type OrgMember, type TeamRole } from "@/lib/org";
import { formatNaira } from "@/lib/booking-time";
import { startCheckout } from "@/lib/checkout";
import DiscountCodeField from "@/components/DiscountCodeField";

type Pack = { id: "small" | "medium" | "large"; name: string; seats: number; monthlyKobo: number; yearlyKobo: number };
type Team = {
  role: "owner" | "admin"; accountTier: string; teamEnabled: boolean; seatLimit: number | null; seatsUsed: number; members: OrgMember[]; invites: OrgInvite[];
  seatPack?: { pack: string; seats: number; until: string } | null; packs?: Pack[];
};
const lowTier = (t: string) => t === "basic" || t === "pro"; // a seat pack on Free Basic and Pro brings staff and admins; writers need Business
const field = "mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

export default function TeamPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [orgUid, setOrgUid] = useState<string | null>(null); // null = my own organisation
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<TeamRole>("writer");
  const [busy, setBusy] = useState(false);
  const [orgs, setOrgs] = useState<{ uid: string; displayName: string; role: string }[]>([]);

  const load = useCallback(async (u: User, org: string | null) => {
    const res = await fetch(`/api/org/team${org ? `?org=${org}` : ""}`, { headers: { Authorization: `Bearer ${await u.getIdToken()}` } });
    const j = await res.json();
    if (!res.ok) {
      setTeam(null);
      setError(j.error || "Couldn't load the team.");
      return;
    }
    setError("");
    setTeam(j);
  }, []);

  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        if (!u) return router.replace("/login");
        setUser(u);
        // Orgs I'm an admin of (besides my own account, if it is one).
        const m = await fetch("/api/org/team?mine=1", { headers: { Authorization: `Bearer ${await u.getIdToken()}` } }).then((r) => r.json()).catch(() => ({ orgs: [] }));
        const admin = (m.orgs || []).filter((o: { role: string }) => o.role === "admin");
        setOrgs(admin);
        await load(u, null);
      }),
    [router, load]
  );

  async function act(body: Record<string, unknown>, ok: string) {
    if (!user) return;
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/org/team", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ ...body, orgUid: orgUid ?? undefined }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed");
      setMsg(ok);
      setIdentifier("");
      await load(user, orgUid);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
      <span className="eyebrow">Organisation</span>
      <h1 className="mt-3 font-display text-3xl text-ink">Team</h1>
      <p className="mt-2 text-sm text-slate">
        Writers publish under the organisation&apos;s name (shown as &ldquo;by @person for #YourOrg&rdquo;) and everything their posts earn goes to the
        organisation&apos;s payout account — set by the owner under <Link href="/profile/publishing" className="text-crimson underline">Rates &amp; payouts</Link>.
        Admins can also edit and delete the organisation&apos;s posts and invite writers; only the owner adds admins.
        Staff are on the team without publishing: someone you hire who doesn&apos;t write for your channel. Give each person only what their job
        needs with the switches beside their name. People you mark Hired on <Link href="/profile/jobs" className="text-crimson underline">Your jobs</Link> are invited here as staff.
        Duties, SOPs and policies, attendance, reviews and compliance are in the <Link href="/organisation/hub" className="text-crimson underline">Team hub</Link>.
      </p>
      {orgs.length > 0 && (
        <label className="mt-4 block text-xs text-slate">Organisation
          <select className={field} value={orgUid ?? ""} onChange={(e) => { const v = e.target.value || null; setOrgUid(v); if (user) load(user, v); }}>
            <option value="">My own organisation</option>
            {orgs.map((o) => <option key={o.uid} value={o.uid}>{o.displayName} (admin)</option>)}
          </select>
        </label>
      )}
      {error && <p className="mt-4 text-sm text-crimson">{error}</p>}
      {msg && <p className="mt-4 text-sm text-ink">{msg}</p>}

      {team && (
        <>
          <p className="mt-6 text-sm text-ink">
            Seats: {team.seatsUsed} of {team.seatLimit ?? "as agreed"} used (the owner counts as one, and so do pending invitations).
          </p>
          {!team.teamEnabled && (
            <p className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-ink">
              Team members need Business or Enterprise, or a seat pack on Free Basic and Pro (below). <Link href="/organisation" className="text-crimson underline">Start the free trial</Link> or <Link href="/pricing" className="text-crimson underline">upgrade</Link>.
              If the plan ends, team members can&apos;t publish until it returns.
            </p>
          )}
          <SeatPacks team={team} user={user} canBuy={orgUid === null && team.role === "owner"} />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              act({ action: "invite", identifier, role: role === "writer" && lowTier(team.accountTier) ? "staff" : role }, "Invitation sent.");
            }}
            className="card mt-6 grid gap-3 p-5 sm:grid-cols-[1fr_auto_auto]"
          >
            <label className="text-xs text-slate">@username or email of their #NotesApp account
              <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={field} placeholder="@ada or ada@example.com" />
            </label>
            <label className="text-xs text-slate">Role
              <select value={role === "writer" && lowTier(team.accountTier) ? "staff" : role} onChange={(e) => setRole(e.target.value as TeamRole)} className={field}>
                {TEAM_ROLES.filter((r) => (r !== "admin" || team.role === "owner") && (r !== "writer" || !lowTier(team.accountTier))).map((r) => <option key={r} value={r}>{TEAM_ROLE_LABEL[r]}</option>)}
              </select>
            </label>
            <button disabled={busy || !identifier.trim() || !team.teamEnabled} className="btn-primary self-end !px-4 !py-2 text-xs">Invite</button>
          </form>

          <h2 className="mt-8 font-ui text-sm font-bold text-ink">Members</h2>
          {team.members.length === 0 ? <p className="mt-2 text-sm text-slate">No team members yet.</p> : (
            <ul className="mt-2 divide-y divide-rule border-y border-rule text-sm">
              {team.members.map((m) => (
                <li key={m.memberUid} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="text-ink">{m.memberName} <span className="font-mono text-xs text-slate">@{m.memberUsername} · {m.role}</span></span>
                  <span className="flex gap-4 text-xs font-semibold">
                    {team.role === "owner" && <label className="flex items-center gap-1 font-normal text-slate"><input type="checkbox" checked={m.store === true} onChange={(e) => act({ action: "set_store_access", memberUid: m.memberUid, enabled: e.target.checked }, e.target.checked ? "They can now run the store and orders." : "Store access removed.")} /> runs orders &amp; money too</label>}
                    {team.role === "owner" && <label className="flex items-center gap-1 font-normal text-slate"><input type="checkbox" checked={m.hr === true} onChange={(e) => act({ action: "set_hr_access", memberUid: m.memberUid, enabled: e.target.checked }, e.target.checked ? "They can now post jobs and handle applications, with Nana-HR." : "HR access removed.")} /> HR: jobs &amp; applicants</label>}
                    {team.role === "owner" && <select aria-label={`Role for @${m.memberUsername}`} value={m.role} onChange={(e) => act({ action: "set_role", memberUid: m.memberUid, role: e.target.value }, "Role updated.")} className="border border-rule bg-card px-1 py-0.5 font-normal text-ink">{TEAM_ROLES.map((r) => <option key={r} value={r}>{TEAM_ROLE_LABEL[r]}</option>)}</select>}
                    {(team.role === "owner" || m.role !== "admin") && <button onClick={() => confirm(`Remove @${m.memberUsername}? Their posts stay with the organisation.`) && act({ action: "remove", memberUid: m.memberUid }, "Removed.")} className="text-slate hover:text-crimson">Remove</button>}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {team.invites.length > 0 && (
            <>
              <h2 className="mt-8 font-ui text-sm font-bold text-ink">Pending invitations</h2>
              <ul className="mt-2 divide-y divide-rule border-y border-rule text-sm">
                {team.invites.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 py-3">
                    <span className="text-ink">@{i.inviteeUsername} <span className="font-mono text-xs text-slate">· {i.role}</span></span>
                    {(team.role === "owner" || i.role !== "admin") && <button onClick={() => act({ action: "revoke", inviteId: i.id }, "Invitation withdrawn.")} className="text-xs font-semibold text-slate hover:text-crimson">Withdraw</button>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

// Extra seats as packs (lib/seat-packs.ts), never per person. Only the organisation's own account buys them; an admin is told to ask.
function SeatPacks({ team, user, canBuy }: { team: Team; user: User | null; canBuy: boolean }) {
  const [pick, setPick] = useState<string>("");
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [disc, setDisc] = useState<{ code: string; discountKobo: number } | null>(null);
  const packs = team.packs ?? [];
  const held = team.seatPack;
  if (!packs.length && !held) return null;
  const chosen = packs.find((p) => p.id === pick);
  const price = chosen ? (period === "yearly" ? chosen.yearlyKobo : chosen.monthlyKobo) : 0;
  const cantPick = (p: Pack) => !!held && p.seats < held.seats; // a smaller pack waits until the current one ends
  return (
    <section className="card mt-6 p-5">
      <h2 className="font-ui text-sm font-bold text-ink">Extra seats</h2>
      {held ? (
        <p className="mt-1 text-sm text-ink">Your seat pack adds {held.seats} seats until {new Date(held.until).toDateString()}. When it ends nobody is removed, but new invitations wait until the team fits your seats.</p>
      ) : (
        <p className="mt-1 text-sm text-slate">Add seats as a pack: one price for the pack, not a charge per person. A pack also adds the same number of staff seats to your Business books.</p>
      )}
      {packs.length > 0 && (
        canBuy ? (
          <>
            <ul className="mt-3 space-y-2 text-sm">
              {packs.map((p) => (
                <li key={p.id}>
                  <label className={`flex items-center justify-between gap-3 ${cantPick(p) ? "opacity-50" : "cursor-pointer"}`}>
                    <span><input type="radio" name="seat-pack" disabled={cantPick(p)} checked={pick === p.id} onChange={() => { setPick(p.id); setDisc(null); }} className="mr-2" />{p.name}: {p.seats} more seats ({formatNaira(Math.round(p.monthlyKobo / p.seats))} a seat)</span>
                    <b className="text-ink">{formatNaira(p.monthlyKobo)} a month</b>
                  </label>
                </li>
              ))}
            </ul>
            {chosen && (
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex gap-4">
                  <label className="flex items-center gap-1"><input type="radio" name="seat-period" checked={period === "monthly"} onChange={() => { setPeriod("monthly"); setDisc(null); }} /> A month, {formatNaira(chosen.monthlyKobo)}</label>
                  <label className="flex items-center gap-1"><input type="radio" name="seat-period" checked={period === "yearly"} onChange={() => { setPeriod("yearly"); setDisc(null); }} /> A year, {formatNaira(chosen.yearlyKobo)}</label>
                </div>
                <DiscountCodeField key={`${pick}-${period}`} target="seat_pack" subtotalKobo={price} onChange={setDisc} />
                <button className="btn-primary !px-3 !py-1.5 text-xs" disabled={!user} onClick={() => user && startCheckout(user, { kind: "seat_pack", pack: chosen.id, period, ...(disc ? { code: disc.code } : {}) }, { payWith: "card" }).catch((e) => alert(e.message))}>
                  Pay {formatNaira(Math.max(0, price - (disc?.discountKobo ?? 0)))}
                </button>
                {held && held.pack === chosen.id && <p className="text-xs text-slate">This adds to the time left on your pack.</p>}
                {held && held.pack !== chosen.id && <p className="text-xs text-slate">The bigger pack starts now, and the days left on your current pack carry over at their value.</p>}
              </div>
            )}
            {lowTier(team.accountTier) && <p className="mt-3 text-xs text-slate">Free Basic and Pro can add the small pack. Business can add 3, 5 or 9 seats. <Link href="/pricing" className="text-crimson underline">See plans</Link></p>}
          </>
        ) : (
          <p className="mt-2 text-xs text-slate">Only the organisation&apos;s own account can add a seat pack. Ask the owner.</p>
        )
      )}
    </section>
  );
}
