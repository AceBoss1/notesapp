import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAdminDb } from "./firebase-admin";
<<<<<<< HEAD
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
=======
import { notYet } from "./valentine";
import { publicValentine, type PublicValentine } from "./valentine-server";

// Every public Valentine page starts here: while Admin → Growth → Valentine challenge has the pages switched off (or there is no database),
// the page doesn't exist. While it only says what's coming, /valentine is the one page there is (teaser: true).
export async function valentineOr404(teaser = false): Promise<PublicValentine> {
  const p = await publicValentine(getAdminDb()).catch(() => null);
  if (!p || p.phase === "hidden" || (notYet(p.phase) && !teaser)) notFound();
  return p;
}
export async function valentineMeta(title: string, description: string, index = true, teaser?: string): Promise<Metadata> {
  const p = await publicValentine(getAdminDb()).catch(() => null);
  if (p?.phase === "teaser" && teaser) return { title, description: teaser };
  return p && !notYet(p.phase) ? { title, description, ...(index ? {} : { robots: { index: false } }) } : { title: "Page not found", robots: { index: false } };
>>>>>>> push/valentine-visible
}
