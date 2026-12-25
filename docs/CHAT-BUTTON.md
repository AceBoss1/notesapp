# NotesChat button (v0.307.0)

Owner, 24 Dec 2026: "NotesChat button in addition to external usage should be on by default on any ../s/username and business or
organisation page". Sample: docs/mockups/owner-asks-24dec section 2.

- **Rules:** `lib/chat-button.ts`. Who: a site (Free Basic and above) or an organisation; on the /u/ page for Business, Enterprise and
  organisations. Settings `chatButtons/{uid}` {on, greeting, colour crimson|brand, side}; on by default.
- **Server:** `lib/chat-button-server.ts`: `chatButtonView` (public), `get/setChatSettings`, `sendGuestMessage` (name, phone, text:
  a system message from @na-notesapp into the account's NotesChat with a wa.me link; kept in `chatLeads`).
- **API:** `GET/POST /api/chat-button` (own, or the organisation's when switched as admin); `GET /api/chat-button/[username]` (public,
  CORS *); `POST /api/chat-button/[username]/guest` (5 an hour per IP).
- **On our pages:** `components/chat-button/ChatWidget.tsx` in the site layout (main site's address on a member's own domain) and on
  `/u/[username]` (`profileOnly`).
- **Any website:** `public/chat.js` (`<script src=".../chat.js" data-user="name" async>`): no cookies, reads the public view, opens
  `/chat/<name>?m=&from=` in a new tab.
- **Chat page:** `app/chat/[username]` + `components/chat-button/ChatPage.tsx`: signed in → POST /api/messages and open the chat;
  otherwise sign in or leave name and number.
- **Settings UI:** `components/chat-button/ChatButtonCard.tsx` in Your site (section 6).
- **Team inbox:** see docs/ACTING-AS.md. `authed()` returns the organisation for messages routes when an admin has switched;
  `components/messages/TeamInbox.tsx`; messages keep `sentBy`. Attachments, stickers and calls aren't in the team view yet.
- **Tests:** `npm run test:chat-button`, `npm run test:chat-button-server` (both in CI).
