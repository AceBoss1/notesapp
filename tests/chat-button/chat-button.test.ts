// The NotesChat button's rules (lib/chat-button.ts). Run: npm run test:chat-button → "ALL OK".
import assert from "node:assert/strict";
import { canHaveChatButton, chatLink, chatSettingsOf, cleanChatSettings, cleanPhone, defaultGreeting, embedCode, onProfilePage, waDigits } from "../../lib/chat-button";

const p = (accountTier: string, extra: Record<string, unknown> = {}) => ({ username: "reiluxe", role: "member", accountTier, ...extra }) as never;
assert.ok(!canHaveChatButton(p("standard")), "Free Standard has no site, so no button");
assert.ok(canHaveChatButton(p("basic")) && canHaveChatButton(p("pro")) && canHaveChatButton(p("business")));
assert.ok(canHaveChatButton(p("standard", { accountKind: "organisation" })), "every organisation page");
assert.ok(!canHaveChatButton(p("business", { suspended: true })));
assert.ok(!onProfilePage(p("pro")) && onProfilePage(p("business")) && onProfilePage(p("enterprise")) && onProfilePage(p("standard", { accountKind: "organisation" })));

assert.deepEqual(chatSettingsOf(undefined, "Rei Luxe"), { on: true, greeting: defaultGreeting("Rei Luxe"), colour: "crimson", side: "right" }, "on by default");
assert.equal(chatSettingsOf({ on: false }, "x").on, false);
assert.equal(chatSettingsOf({ greeting: "   " }, "Ada").greeting, defaultGreeting("Ada"));
assert.deepEqual(cleanChatSettings({ on: false, greeting: "  Hi   there ", colour: "pink", side: "left", evil: 1 }), { on: false, greeting: "Hi there", side: "left" });
assert.equal(cleanChatSettings({ greeting: "x".repeat(500) }).greeting?.length, 160);

assert.equal(cleanPhone("0803 123 4567"), "08031234567");
assert.equal(cleanPhone("+234 (803) 123-4567"), "+2348031234567");
assert.equal(cleanPhone("call me"), null);
assert.equal(cleanPhone("123"), null);
assert.equal(waDigits("08031234567"), "2348031234567");
assert.equal(waDigits("+447700900123"), "447700900123");

assert.equal(embedCode("https://www.notesapp.name.ng", "reiluxe"), '<script src="https://www.notesapp.name.ng/chat.js" data-user="reiluxe" async></script>');
assert.equal(chatLink("https://www.notesapp.name.ng", "reiluxe"), "https://www.notesapp.name.ng/chat/reiluxe");
console.log("ALL OK");
