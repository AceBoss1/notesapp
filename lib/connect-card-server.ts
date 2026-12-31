import { getUserByUsername } from "./users";
import type { ConnectPerson } from "./connect-card";

// Who a ?by= link is from, for its card: their name and photo as their public profile shows them. A suspended or unknown account
// gets no card (the page's usual preview), so a link never puts someone's name on a page that isn't theirs any more.
export async function connectPerson(username: string): Promise<ConnectPerson | null> {
  if (!username) return null;
  const p = await getUserByUsername(username).catch(() => null);
  if (!p || p.suspended === true) return null;
  return { username: p.username, name: (p.displayName || `@${p.username}`).slice(0, 60), avatar: p.avatar || undefined };
}
