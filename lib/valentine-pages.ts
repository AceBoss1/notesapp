import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAdminDb } from "./firebase-admin";
import { publicValentine, type PublicValentine } from "./valentine-server";

// Every public Valentine page starts here: while Admin → Growth → Valentine challenge has the pages switched off (or there is no database),
// the page doesn't exist.
export async function valentineOr404(): Promise<PublicValentine> {
  const p = await publicValentine(getAdminDb()).catch(() => null);
  if (!p || p.phase === "hidden") notFound();
  return p;
}
export async function valentineMeta(title: string, description: string, index = true): Promise<Metadata> {
  const p = await publicValentine(getAdminDb()).catch(() => null);
  return p && p.phase !== "hidden" ? { title, description, ...(index ? {} : { robots: { index: false } }) } : { title: "Page not found", robots: { index: false } };
}
