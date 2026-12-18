"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { capi } from "@/components/community/api";

// Whether this viewer sees the 🔴 Go live button: every member while Go live is open (Admin → Limits → Audio rooms → Go live, on by
// default since v0.253.0), except teen-mode, child, suspended or blocked accounts (lib/profile-lives-server.ts goLiveCheck). Asked once
// per signed-in account per page load and shared by every button on the page. `why` is the server's reason when they can't.
type GoLiveState = { show: boolean; why?: string };
let asked: { uid: string; state: Promise<GoLiveState> } | null = null;
function useGoLiveState(): GoLiveState | null {
  const [state, setState] = useState<GoLiveState | null>(null);
  useEffect(() => onAuthStateChanged(auth, (u) => {
    if (!u) { setState({ show: false }); return; }
    if (!asked || asked.uid !== u.uid) {
      asked = { uid: u.uid, state: capi<{ show: boolean; why?: string }>("/api/lives?golive=1").then((r) => ({ show: r.show === true, ...(typeof r.why === "string" && r.why ? { why: r.why } : {}) })).catch(() => ({ show: false })) };
    }
    asked.state.then(setState);
  }), []);
  return state;
}
// null while it is being asked.
export function useGoLive(): boolean | null {
  const s = useGoLiveState();
  return s === null ? null : s.show;
}
// Why this member can't go live (empty while asking, or when they can).
export function useGoLiveWhy(): string {
  return useGoLiveState()?.why ?? "";
}
