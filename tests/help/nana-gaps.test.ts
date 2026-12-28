// Questions Nana couldn't answer (Admin → Help & Nana → Chats, "Nana couldn't answer"), checked 27 Dec 2026: each now brings up the article
// that answers it. The questions here are ours, reworded, never what a member or visitor typed. Run: npm run test:nana → "ALL OK".
import assert from "node:assert/strict";
import { builtInArticles } from "../../lib/kb-articles";
import { pageJobBlock, pickArticles } from "../../lib/nana-prompt";
import { knownPaths } from "../../lib/nana-prompt";

const all = builtInArticles();
const gaps: [question: string, slug: string][] = [
  ["Take me through adding my bank account", "add-your-bank-account"],
  ["How do I change the bank account I get paid into?", "add-your-bank-account"],
  ["How can I delete my account?", "delete-your-account"],
  ["I applied for a role and nobody has replied", "after-you-apply"],
  ["How will I know if I'm selected for the job?", "after-you-apply"],
  ["What happens if I miss a session I booked?", "paid-sessions"],
  ["How do I delete a group?", "delete-a-group-chat"],
  ["How do I delete a group I created?", "delete-a-group-chat"],
  ["Can I transfer group ownership to someone else?", "delete-a-group-chat"],
  ["I want to delete a WhatsApp style group chat", "delete-a-group-chat"],
  ["How can I delete a community?", "delete-a-community"],
  ["How do I delete my community page?", "delete-a-community"],
  ["Hand over my community to another admin", "delete-a-community"],
  ["Make someone else the owner of my community", "delete-a-community"],
  // Answered by articles written since they were asked: they must stay answered.
  ["Where do I resend my verification email?", "verify-your-email"],
  ["How do I change my profile picture?", "profile-pictures-and-links"],
  ["How do I remove a category Nana suggests when I add an item?", "nana-suggestions-on-forms"],
  ["What about MCP?", "mcp-ai-assistants"],
  ["How much is a dollar in naira today?", "currency-and-exchange-rates"],
  ["Who is Emmanuel Adams?", "who-is-emmanuel-adams"],
  // Checked 28 Dec 2026: the bank account, deleting and bookings questions again, in other words.
  ["Help me set up my bank account step by step", "add-your-bank-account"],
  ["Show me how to set up the account my money goes to", "add-your-bank-account"],
  ["I want to close my NotesApp account for good", "delete-your-account"],
  ["How do I deactivate my account?", "delete-your-account"],
  ["What happens with refunds when I cancel a booking?", "paid-sessions"],
];
for (const [q, slug] of gaps) {
  const got = pickArticles(all, [q]).map((a) => a.slug);
  assert.ok(got.includes(slug), `${q} → ${got.join(", ")}`);
}
// The follow-up after a question about getting paid brings up the bank account steps, and Getting paid carries the short version too.
assert.ok(pickArticles(all, ["How do I get paid?", "Now walk me through setting up my bank account"]).some((a) => a.slug === "add-your-bank-account"));
assert.match(all.find((a) => a.slug === "payouts")!.body, /Payout account.*Verify & save/);
// Every page the new articles link to is one Nana may link to (any other link is taken out of her answer).
const paths = knownPaths(all);
for (const slug of ["add-your-bank-account", "delete-your-account", "after-you-apply", "delete-a-group-chat", "delete-a-community"]) {
  const body = all.find((a) => a.slug === slug)!.body;
  for (const [, to] of body.matchAll(/\]\((\/[^)#\s]*)/g)) assert.ok(paths.has(to), `${slug} links to ${to}`);
}
// The job on the person's screen: she is told what the page says, and to say so when it doesn't give the amount.
const job = { opening: { title: "Stock keeper", org: "Example Stores", place: "On site, Ibadan", kind: "Full-time", pay: "", summary: "Count and shelve stock.", href: "/jobs/j1" }, requirements: ["Can count"] };
assert.match(pageJobBlock(job), /Pay: not given/); assert.match(pageJobBlock(job), /On site, Ibadan/); assert.match(pageJobBlock(job), /Never guess/);
console.log("ALL OK");
