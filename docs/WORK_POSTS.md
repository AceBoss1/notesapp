# New-job posts: a card to share when your work changes (v0.356.0)

Owner, 30 Dec 2026: "When users add/edit work update, give them the opportunity to make a post like this... with our cover background changing
between dark and light theme", with LinkedIn's "started a new position" picture as the idea. Samples were shown first; "Build it".

The card is ours: the profile cover's pattern (`.na-pattern-cover`), which follows Day and Night, the member's picture in a gold ring, the
workplace's mark, "started a new job", the role and the workplace.

## The rules

| Question | Answer |
|---|---|
| When it's offered | After a save on Edit profile or the "Where do you work?" prompt, when a current role or workplace truly changed. Not for a typo, a change of capital letters, a past job or anything else on the profile, and not during sign-up. |
| What it suggests | New place: New job. Same place, new title: Promotion. Work filled in for the first time: Where I work. The member can change it. |
| What is posted | Nothing until **Post it**. **Not now** posts nothing, and the same save isn't asked about twice. |
| Who can't | Teen mode, child profiles, hidden profiles and organisation accounts. The server refuses them too, not only the button. |
| How often | 3 a day, and the same news once in 7 days. Two quick taps make one post. |
| Whose logo | The workplace's, with a link, only when it's a Business or Enterprise organisation here **and** has the member on its team, so nobody can wear a company's logo by typing its name. Everyone else gets a briefcase. |
| Later changes | The role and workplace stay as posted; the name and picture are the member's current ones. |
| Words and comments | Through the content checks (`work_post`, `work_comment`). |

Posts show in the mixed feed (source `work`), at `/work/{id}` and under **Work news** on the profile. Signed-out visitors can read; liking and
commenting need an account. Reports go to Trust & safety as a report of the person, with the post's link and words.

## Where it lives

- `lib/work-posts.ts`: the rules (pure). `lib/work-posts-server.ts`: every read and write. `lib/work-posts-api.ts`, `/api/work-posts`, `/api/work-posts/{id}`.
- `components/work/`: the card, the offer, the post, its page and the profile's list.
- Firestore: `workPosts/{id}`, with `workLikes/{uid}` and `workComments/{id}` under it, all closed to browsers. The subcollection is
  **not** called `comments`: the rules open every collection of that name to anyone.
- An account's export includes its posts, and deleting the account removes them with its likes and comments elsewhere.

**To deploy:** `firebase deploy --only firestore:rules,firestore:indexes`. Until the indexes are built the feed carries on without these posts.

## Left out on purpose

- No bookmark on the post: Saved holds journals, store items and courses.
- No repost to LinkedIn yet; Share gives the link.

Tests: `npm run test:work-posts` (rules) and `npm run test:work-posts-server` (Firestore emulator).
