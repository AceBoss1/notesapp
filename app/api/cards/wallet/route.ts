import { NextResponse } from "next/server";
import { walletAvailability } from "@/lib/wallet-pass-server";

export const dynamic = "force-dynamic";

// GET → { apple, google }: which Wallet passes can be made (their keys are set, lib/config.ts "Wallet passes"). The buttons
// (components/cards/WalletButtons.tsx) show only for those.
export async function GET() {
  return NextResponse.json(walletAvailability(), { headers: { "Cache-Control": "public, max-age=300" } });
}
