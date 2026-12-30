import type { Metadata } from "next";
import WorkPostPage from "@/components/work/WorkPostPage";
import { getAdminDb } from "@/lib/firebase-admin";
import { WORK_LINE, roleText, workPostHref } from "@/lib/work-posts";
import { workPostThread } from "@/lib/work-posts-server";

// A new-job post on its own (lib/work-posts.ts): where Share, the bells and the feed's comment button lead. Its link preview names the
// member and the role, with their picture; a deleted or hidden post gets the plain title. Not for search engines: it's a member's news.
export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const robots = { index: false };
  try {
    const { post } = await workPostThread(getAdminDb(), null, params.id, null);
    const title = `${post.owner.name} ${WORK_LINE[post.card.kind]}`, description = roleText(post.card), url = workPostHref(post.id);
    const images = /^https:\/\//.test(post.owner.avatar) ? [post.owner.avatar] : undefined;
    return { title, description, robots, alternates: { canonical: url }, openGraph: { title, description, url, type: "article", ...(images ? { images } : {}) }, twitter: { card: "summary", title, description, ...(images ? { images } : {}) } };
  } catch {
    return { title: "Work news", robots };
  }
}

export default function Page({ params }: { params: { id: string } }) {
  return <WorkPostPage id={params.id} />;
}
