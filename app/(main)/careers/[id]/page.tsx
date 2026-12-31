import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import RoleView from "@/components/careers/RoleView";
import { getAdminDb } from "@/lib/firebase-admin";
import { openRole, rolesIn } from "@/lib/careers-server";
import { fullTitle, rolePath, showsOn } from "@/lib/careers";

export const revalidate = 300; // 5 minutes (was a minute): what it lists changes often, so it stays fairly fresh (owner, 14 Dec 2026: fewer requests)

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const r = await openRole(getAdminDb(), params.id).catch(() => null);
  return r ? { title: `${fullTitle(r)} · Careers`, description: r.summary } : { title: "Careers" };
}

// A role on Careers. One that shows only on NotesJob opens there, so a link someone saved still works.
export default async function RolePage({ params }: { params: { id: string } }) {
  const r = await openRole(getAdminDb(), params.id).catch(() => null);
  if (!r) notFound();
  if (!showsOn(r, "careers")) redirect(rolePath(r, "jobs"));
  return <RoleView role={r} page="careers" roles={await rolesIn(getAdminDb(), r, "careers").catch(() => [])} />;
}
