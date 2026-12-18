"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TURNSTILE_SCRIPT, TURNSTILE_SITE_KEY, turnstileHost, type TurnstileAction } from "@/lib/turnstile";

// The "are you a person" check on a form (lib/turnstile.ts). Cloudflare's script loads only when a guarded form is on the page, and
// only when the site key is set and the page is on one of our domains; otherwise there's nothing here and forms work as before.
//
//   const check = useTurnstile("comment");
//   …in the form: {check.box}
//   …on send: if (!check.ready) { setError(check.waitMessage); return; } then add { turnstileToken: check.token } to the JSON body,
//   and call check.reset() after the request, whatever the answer (a token works once).

type TurnstileApi = {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  remove(id: string): void;
};
declare global {
  interface Window { turnstile?: TurnstileApi }
}

let loading: Promise<TurnstileApi> | null = null;
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TURNSTILE_SCRIPT;
      s.async = true;
      s.defer = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile didn't load")));
      s.onerror = () => { loading = null; s.remove(); reject(new Error("Turnstile didn't load")); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

function TurnstileBox({ action, onToken }: { action: TurnstileAction; onToken: (t: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const tokenRef = useRef(onToken);
  tokenRef.current = onToken;
  useEffect(() => {
    let id: string | null = null;
    let gone = false;
    loadTurnstile()
      .then((ts) => {
        if (gone || !el.current) return;
        id = ts.render(el.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          size: "flexible",
          theme: "auto",
          callback: (t: string) => { setFailed(false); tokenRef.current(t); },
          "expired-callback": () => tokenRef.current(""),
          "timeout-callback": () => tokenRef.current(""),
          "error-callback": () => { tokenRef.current(""); setFailed(true); },
        });
      })
      .catch(() => { if (!gone) setFailed(true); });
    return () => {
      gone = true;
      if (id && window.turnstile) try { window.turnstile.remove(id); } catch { /* already gone */ }
    };
  }, [action]);
  return (
    <div className="grid gap-1">
      <div ref={el} />
      {failed && <p className="text-xs text-slate">The check that you&apos;re a person didn&apos;t load. Check your connection, or reload the page and try again.</p>}
    </div>
  );
}

export function useTurnstile(action: TurnstileAction) {
  // Decided after the first render (the host is only known in the browser), so server and browser render the same thing first.
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { setEnabled(!!TURNSTILE_SITE_KEY && turnstileHost(window.location.hostname)); }, []);
  const [token, setToken] = useState("");
  const [round, setRound] = useState(0);
  const reset = useCallback(() => { setToken(""); setRound((n) => n + 1); }, []);
  return {
    enabled,
    token,
    /** True when the form may send: no check here, or the check has passed. */
    ready: !enabled || !!token,
    waitMessage: "Please wait a moment for the check that you're a person to finish, then send again.",
    /** Fields to add to the JSON body. */
    field: enabled && token ? { turnstileToken: token } : {},
    reset,
    box: enabled ? <TurnstileBox key={round} action={action} onToken={setToken} /> : null,
  };
}
