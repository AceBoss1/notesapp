# Rules for working on this repository

## Every main also goes to AceBoss1/naapp (owner, 21 Dec 2026)

Owner: "every main should also be pushed to repo called naapp but naapp version excludes admin notes and information that we do
not want investors and grant reviewers to see."

After **every** change lands on `main` here (a merged pull request), publish the same code to `AceBoss1/naapp` (its `main`), as one
commit with the same title as the main commit (version included). naapp is the copy investors and grant reviewers read, so leave out:

- **Markdown files**: every `*.md` except the investor-facing `README.md` naapp keeps (do not overwrite naapp's README with ours;
  update its facts only when the owner asks). This covers `HANDOVER.md`, `docs/**`, `content/**/*.md` (the staff library) and
  every other note.
- **Internal docs and notes** of any kind: `docs/`, mockups, plans, funding, legal, briefs, SOPs.
- **Admin**: Admin pages and code (`app/**/admin/**`, `app/api/admin/**`, `components/admin/**`, `lib/admin*` and anything only
  Admin uses). Keep shared helpers other code needs (`lib/firebase-admin.ts`, `lib/useAdminAuth.ts`, `lib/useAdminCall.ts`).
- **Changelog Admin lines**: in `lib/changelog.ts`, drop entries for our team ("For our team: …", Admin-only changes).
- **Internal or working figures**: any file with our own revenue, costs, budgets, salaries, cap table, projections, member or
  payment counts, prices under negotiation or other working numbers (seeds, scripts, fixtures or notes that carry them).

**Authorship** (owner, 21 Dec 2026): naapp commits go under the owner's name, like notesapp's main: author = the same author
as the notesapp main commit being copied (`git log -1 --format='%an <%ae>'`), never "Claude", and the message ends with
`Co-authored-by: Claude <noreply@anthropic.com>` exactly as notesapp's main commits do (no model name, no "Copied from" line
needed beyond the PR reference in the title).

Never push secrets, `.env*` or keys to either repo. If a change can't be told apart (is this figure internal?), leave it out of
naapp and ask the owner. naapp is not deployed: pushing to it is GitHub only.
