import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { openSharedJobs } from "@/lib/jobs-server";
import { sharedRow } from "@/lib/shared-jobs";
import { jobsFail } from "@/lib/jobs-api";

export const dynamic = "force-dynamic"; // cached at the edge by the header below

// GET: every open job of the public notices we share, as short rows, for the search on Explore → Jobs (asked for only once someone types).
export async function GET() {
  try {
    return NextResponse.json({ rows: (await openSharedJobs(getAdminDb())).map(sharedRow) }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch (err) {
    return jobsFail(err, "Couldn't load these jobs");
  }
}
