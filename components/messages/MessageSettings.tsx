"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/moments-client";
import VisibilitySettings from "@/components/VisibilitySettings";
import { currentSubscription, disablePush, enablePush, pushSupported, setPushChoice } from "@/lib/push-client";

// How you hear about new messages: a bell (always), an email (off until you switch it on; Business and Enterprise only, at most one an hour) and,
// if switched on for this device, a notification. None of them shows what was written.
export default function MessageSettings() {
  const [prefs, setPrefs] = useState<{ emailMessages: boolean; emailAllowed: boolean; pushAvailable: boolean; vapidKey: string | null; fcmVapidKey?: string | null } | null>(null);
  const [pushOn, setPushOn] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ emailMessages: boolean; emailAllowed: boolean; pushAvailable: boolean; vapidKey: string | null; fcmVapidKey?: string | null }>("/api/messages/prefs").then(setPrefs).catch(() => {});
    currentSubscription().then((s) => setPushOn(!!s)).catch(() => {});
  }, []);
  if (!prefs) return null;

  async function toggleEmail(on: boolean) {
    setError("");
    try { await api("/api/messages/prefs", { body: { emailMessages: on } }); setPrefs({ ...prefs!, emailMessages: on }); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't save that."); }
  }
  async function togglePush() {
    setError("");
    try { if (pushOn) { await disablePush(); setPushChoice("off"); setPushOn(false); } else { await enablePush(prefs!); setPushChoice(null); setPushOn(true); } }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't change that."); }
  }

  return (
    <div className="mt-6 space-y-2 border-y border-rule py-4 text-sm">
      <label className={`flex items-center gap-2 ${prefs.emailAllowed ? "text-ink" : "text-slate"}`}>
        <input type="checkbox" checked={prefs.emailMessages} disabled={!prefs.emailAllowed} onChange={(e) => toggleEmail(e.target.checked)} /> Email me when I get a new message
      </label>
      <p className="text-xs text-slate">
        {prefs.emailAllowed
          ? "Off until you switch it on. At most one email an hour, and it never shows what was written."
          : <>Email for new messages comes with the Business and Enterprise plans (<a href="/pricing" className="text-crimson underline">see plans</a>). You always get the bell, and notifications on this device if you turn them on.</>}
      </p>
      {prefs.pushAvailable && pushSupported() && (
        <p><button onClick={togglePush} className="rounded border border-rule px-3 py-1.5">{pushOn ? "🔕 Turn off notifications on this device" : "🔔 Turn on notifications on this device"}</button></p>
      )}
      {error && <p className="text-red-700" role="alert">{error}</p>}
      <div className="border-t border-rule pt-3"><VisibilitySettings /></div>
    </div>
  );
}
