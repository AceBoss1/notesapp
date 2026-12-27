// Comments from YouTube and Facebook (lib/platform-comments.ts; Media Studio Pro Phase 2). Run: npm run test:platform-comments.
import assert from "node:assert/strict";
import { facebookComments, facebookVideoId, youtubeComments, youtubeVideoId } from "../../lib/platform-comments";
import { chatSourceOf, showsSources } from "../../lib/live-destinations";
import { cleanComment } from "../../lib/studio";

for (const l of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "youtu.be/dQw4w9WgXcQ", "https://youtube.com/live/dQw4w9WgXcQ?si=x", "m.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"])
  assert.equal(youtubeVideoId(l), "dQw4w9WgXcQ", l);
for (const l of ["https://evil.com/watch?v=dQw4w9WgXcQ", "youtube.com/watch?v=short", "", "not a link"]) assert.equal(youtubeVideoId(l), null, l);
for (const l of ["https://www.facebook.com/eko.weddings/videos/1234567890123/", "facebook.com/watch/?v=1234567890123", "https://m.facebook.com/videos/1234567890123", "1234567890123"])
  assert.equal(facebookVideoId(l), "1234567890123", l);
assert.equal(facebookVideoId("https://notfacebook.com/x/videos/1234567890123"), null);

const yt = youtubeComments({
  nextPageToken: "P2", pollingIntervalMillis: 12000,
  items: [
    { id: "b", snippet: { type: "superChatEvent", publishedAt: "2026-12-27T18:00:05Z", superChatDetails: { amountDisplayString: "₦5,000", userComment: "Congratulations!" } }, authorDetails: { displayName: "Ngozi", profileImageUrl: "https://yt3.ggpht.com/a" } },
    { id: "a", snippet: { type: "textMessageEvent", publishedAt: "2026-12-27T18:00:01Z", textMessageDetails: { messageText: "Hello from Abuja" } }, authorDetails: { displayName: "Emeka", profileImageUrl: "javascript:alert(1)" } },
    { id: "c", snippet: { type: "memberMilestoneChatEvent", publishedAt: "2026-12-27T18:00:09Z" }, authorDetails: { displayName: "x" } },
  ],
});
assert.deepEqual(yt.comments.map((c) => c.id), ["a", "b"]); // oldest first; other events dropped
assert.equal(yt.comments[0].avatar, ""); assert.equal(yt.comments[1].avatar, "https://yt3.ggpht.com/a");
assert.equal(yt.comments[1].text, "₦5,000 Super Chat: Congratulations!");
assert.deepEqual([yt.page, yt.waitMs], ["P2", 12000]);
assert.deepEqual(youtubeComments(null), { comments: [], page: "", waitMs: 0 });

const fb = facebookComments({ data: [
  { id: "2", message: "Beautiful bride!", created_time: "2026-12-27T18:01:00+0000", from: { name: "Aisha Bello" } },
  { id: "1", message: "Hi", created_time: "2026-12-27T18:00:00+0000" },
  { id: "3", message: "  ", created_time: "2026-12-27T18:02:00+0000" },
] });
assert.deepEqual(fb.map((c) => [c.id, c.author]), [["1", "Someone on Facebook"], ["2", "Aisha Bello"]]);

// The marks: YouTube and Facebook lines are marked, and a live with either connected shows marks.
assert.equal(chatSourceOf({ src: "youtube" }), "youtube"); assert.equal(chatSourceOf({ src: "facebook" }), "facebook"); assert.equal(chatSourceOf({ src: "evil" }), "notesapp");
assert.equal(showsSources({ youtube: { videoId: "v", chatId: "c" } }), true);
// A comment on air remembers where it was written, so the card says "on YouTube".
assert.equal(cleanComment({ id: "m", from: "youtube:a", name: "Emeka", text: "Hi", src: "youtube" }, "mod")?.src, "youtube");
assert.equal(cleanComment({ id: "m", from: "u", name: "A", text: "Hi", src: "bogus" }, "mod")?.src, undefined);

console.log("PLATFORM COMMENTS OK");
