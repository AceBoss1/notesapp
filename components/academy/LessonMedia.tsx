"use client";

import Link from "@/components/IntentLink";
import { clipFor, clipPoster, clipSrc, recordingsOf, secondsText, shotFor } from "@/lib/course-media";
import { youtubeEmbed } from "@/lib/courses";

// Our reporting course's pictures above a lesson's words (lib/course-media.ts): Emmanuel Adams's own recording once there is one, then our
// short walk-through, which has no sound and plays only when it's tapped, so nobody's data goes on it by itself. Until a recording is added,
// only the course's tutors see the box that says where it goes.
export default function LessonMedia({ lessonId, recordings, mine }: { lessonId: string; recordings?: unknown; mine: boolean }) {
  const clip = clipFor(lessonId), shot = shotFor(lessonId), video = shot ? recordingsOf(recordings)[shot.id] : undefined;
  if (!clip && !video && !(shot && mine)) return null;
  return (
    <div className="mb-5 space-y-4" data-lesson-media>
      {video && shot && (
        <figure>
          <div className="aspect-video overflow-hidden rounded-2xl bg-ink"><iframe src={youtubeEmbed(video)} title={`Emmanuel Adams: ${shot.title}`} loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="h-full w-full border-0" /></div>
          <figcaption className="mt-2 text-sm text-slate">Emmanuel Adams: {shot.title}</figcaption>
        </figure>
      )}
      {clip && (
        <figure>
          {/* The words are in the picture, and listed below for anyone who can't see it. */}
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video src={clipSrc(clip)} poster={clipPoster(clip)} controls muted playsInline preload="none" width={960} height={540} aria-label={`${clip.title}: a video with words on the screen`} className="aspect-video w-full rounded-2xl bg-ink" />
          <figcaption className="mt-2 text-sm text-slate">{secondsText(clip.seconds)} · words on the screen, no sound</figcaption>
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer font-semibold text-crimson">Read the words instead</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink">{clip.steps.map((s) => <li key={s.at}>{s.say.replace(/^\d+\. /, "")}</li>)}</ol>
          </details>
        </figure>
      )}
      {shot && !video && mine && (
        <div className="rounded-2xl border-2 border-dashed border-crimson/50 p-4 text-sm">
          <p className="font-ui font-bold text-ink">Your recording goes here</p>
          <p className="mt-1 text-slate">Only you and your co-tutors see this box. Film &quot;{shot.title}&quot;, {secondsText(shot.seconds)}, and add its YouTube link in <Link href="/admin/field-reporting" className="font-semibold text-crimson underline">Admin → Live Field Reporting</Link>. Until then learners see the lesson without it.</p>
        </div>
      )}
    </div>
  );
}
