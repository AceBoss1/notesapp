import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { listJobs, sharedNotices } from "@/lib/jobs-server";
import { openRoles } from "@/lib/careers-server";
import { ARRANGEMENT_LABEL, isVolunteer, rolePath } from "@/lib/careers";
import { DEPT_LABEL } from "@/lib/admin-access";
import { jobsFail, optionalUid } from "@/lib/jobs-api";

export const dynamic = "force-dynamic";

// GET: every open job on Notes Jobs, newest first (Explore → Jobs); signed in, also "Jobs for you" (Business and Enterprise jobs that fit).
// notices: the public job notices we share, one card each (lib/shared-jobs.ts); their jobs are at /api/jobs/shared and /jobs/at/{slug}.
// careers: #NotesApp's own open roles that show on NotesJob (lib/careers.ts showsOn), featured at the top of the tab (owner, 6 Nov 2026).
export async function GET(req: NextRequest) {
  try {
    const uid = await optionalUid(req);
    const db = getAdminDb();
    const [jobs, roles, notices] = await Promise.all([listJobs(db, uid), openRoles(db, "jobs").catch(() => []), sharedNotices(db, "open").catch(() => [])]);
    const careers = roles.map((r) => ({ id: r.id, href: rolePath(r, "jobs"), title: r.title, dept: DEPT_LABEL[r.dept] ?? "", summary: r.summary, location: r.location, hours: r.hours, arrangement: ARRANGEMENT_LABEL[r.arrangement], ...(isVolunteer(r) ? { volunteer: true } : {}), ...(r.partOf ? { partOf: r.partOf, group: r.group, seedKey: r.seedKey } : {}) }));
    return NextResponse.json({ ...jobs, careers, notices });
  } catch (err) {
    return jobsFail(err, "Couldn't load jobs");
  }
}
