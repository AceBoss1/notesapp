"use client";

import { useEffect, useState } from "react";
import { useMember } from "@/lib/member-client";
import { workApi } from "@/lib/work-posts-client";
import type { WorkPostView } from "@/lib/work-posts";
import WorkPost from "./WorkPost";

// A member's new-job posts on the All tab of their profile, the newest first and the rest behind Show more. Nothing when there are none.
export default function ProfileWork({ username }: { username: string }) {
  const { user } = useMember();
  const [posts, setPosts] = useState<WorkPostView[]>([]);
  const [all, setAll] = useState(false);
  const ready = user !== undefined;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    workApi<{ posts: WorkPostView[] }>(`?u=${encodeURIComponent(username)}`).then((r) => { if (live) setPosts(r.posts ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [username, ready]);
  if (!posts.length) return null;
  return (
    <section className="mt-8" aria-label="Work news" data-all-section="work">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-ui text-[17px] font-bold text-ink">Work news</h2>
        {posts.length > 1 && <button type="button" onClick={() => setAll((x) => !x)} className="font-ui text-sm font-semibold text-crimson hover:underline underline-offset-2">{all ? "Show less" : `See all ${posts.length}`}</button>}
      </div>
      <div className="-mx-4 mt-3 overflow-hidden sm:mx-0 sm:rounded-2xl sm:border sm:border-rule">
        {(all ? posts : posts.slice(0, 1)).map((p) => <WorkPost key={p.id} post={p} onDeleted={() => setPosts((l) => l.filter((x) => x.id !== p.id))} />)}
      </div>
    </section>
  );
}
