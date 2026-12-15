// Short how-to videos shown at the top of a help article, and named to Nana so she can send people to watch them (owner, 14 Dec 2026:
// "cut out specific short videos ... attach it to those help files ... so nana could refer people to the video"). Each was recorded on
// the live site with a review account; the files are in public/help/videos (an .mp4 and a poster .jpg of its title screen). Keyed by
// help article slug, so a staff edit of the article's text keeps its video. Pure and client-safe.
export type HelpVideo = { file: string; title: string; seconds: number };

export const HELP_VIDEOS: Record<string, HelpVideo> = {
  "publishing-journals": { file: "publish-a-journal", title: "How to write and publish a journal", seconds: 43 },
  "your-site": { file: "set-up-your-site", title: "How to set up your own site", seconds: 23 },
  "organisation-accounts": { file: "make-an-organisation", title: "How to turn a personal account into an organisation", seconds: 23 },
  "selling-physical-goods": { file: "add-a-store-item", title: "How to add an item to your store", seconds: 19 },
  academy: { file: "publish-a-course", title: "How to publish a course on Notes Academy", seconds: 31 },
};

export const helpVideo = (slug: string): (HelpVideo & { src: string; poster: string }) | null => {
  const v = Object.prototype.hasOwnProperty.call(HELP_VIDEOS, slug) ? HELP_VIDEOS[slug] : null;
  return v ? { ...v, src: `/help/videos/${v.file}.mp4`, poster: `/help/videos/${v.file}.jpg` } : null;
};

export const videoLength = (s: number) => (s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min ${s % 60} s`);
