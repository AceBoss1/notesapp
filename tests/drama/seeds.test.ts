// Admin → NotesDrama, "Seed dramas" in the browser (lib/drama-seeds.ts): which picked file is which season or cover, and reading a zip
// of them without a library. Run: npm run test:drama → "DRAMA SEED FILES OK".
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { DRAMA_SEED_SHOWS, mergeSayings, readZip, seedFileRole, seedSeasonId } from "../../lib/drama-seeds";
import { DRAMA_SAYINGS_MAX, cleanStory } from "../../lib/drama";

assert.deepEqual(seedFileRole("beggars-would-ride-season-01.txt"), { key: "beggars-would-ride", season: 1, kind: "text" });
assert.deepEqual(seedFileRole("The-Runaway-Arrangement-Cover-Season-7.JPG"), { key: "the-runaway-arrangement", season: 7, kind: "cover" });
assert.deepEqual(seedFileRole("notesdrama-series/beggars-would-ride/season-05.txt"), { key: "beggars-would-ride", season: 5, kind: "text" });
assert.deepEqual(seedFileRole("the-runaway-arrangement/cover-season-3.webp"), { key: "the-runaway-arrangement", season: 3, kind: "cover" });
assert.equal(seedFileRole("beggars-would-ride-season-06.txt"), null, "Beggars has five seasons");
assert.equal(seedFileRole("beggars-would-ride/episode-01.txt"), null);
assert.equal(seedFileRole("beggars-would-ride/cover.jpg"), null, "the cover without a season label isn't a season cover");
assert.equal(seedFileRole("__MACOSX/beggars-would-ride/._season-01.txt"), null);
assert.equal(seedSeasonId("beggars-would-ride", 2), "beggars-would-ride-s2");
assert.deepEqual(DRAMA_SEED_SHOWS.map((s) => s.seasons), [5, 7]);
// Each show's pronunciation list fits a series' list with room for the writer's own, and survives cleaning.
for (const show of DRAMA_SEED_SHOWS) {
  const list = show.sayings ?? [];
  assert.ok(list.length > 20 && list.length <= DRAMA_SAYINGS_MAX - 10, `${show.key}: ${list.length} words`);
  assert.equal(new Set(list.map((x) => x.word.toLowerCase())).size, list.length, `${show.key}: no word twice`);
  assert.deepEqual(cleanStory({ sayings: list }).sayings, list, `${show.key}: every entry is kept`);
}
// Seeding again keeps the writer's own way of saying a word, and adds the show's words they haven't set.
assert.deepEqual(mergeSayings([{ word: "mide", say: "MEE-day" }], [{ word: "Mide", say: "mee-deh" }, { word: "Kene", say: "keh-neh" }]),
  [{ word: "mide", say: "MEE-day" }, { word: "Kene", say: "keh-neh" }]);
assert.equal(mergeSayings([], Array.from({ length: 80 }, (_, i) => ({ word: `w${i}`, say: "x" }))).length, DRAMA_SAYINGS_MAX);

// A zip made the way most tools make one: one stored entry, one deflated, and a folder.
function zip(entries: { name: string; data: Buffer; deflate: boolean }[]) {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), body = e.deflate ? deflateRawSync(e.data) : e.data;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(e.deflate ? 8 : 0, 8); l.writeUInt32LE(body.length, 18); l.writeUInt32LE(e.data.length, 22); l.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(e.deflate ? 8 : 0, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(e.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, name, body); centrals.push(c, name); off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const all = Buffer.concat([...locals, cd, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

async function main() {
  const text = "Episode 1: The Sacrifice\n\n" + "Ada walked to the market. ".repeat(400);
  const files = await readZip(zip([
    { name: "notesdrama-series/", data: Buffer.alloc(0), deflate: false },
    { name: "notesdrama-series/beggars-would-ride-season-01.txt", data: Buffer.from(text), deflate: true },
    { name: "notesdrama-series/beggars-would-ride-cover-season-1.jpg", data: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), deflate: false },
  ]));
  assert.deepEqual(files.map((f) => f.name), ["notesdrama-series/beggars-would-ride-season-01.txt", "notesdrama-series/beggars-would-ride-cover-season-1.jpg"]);
  assert.equal(new TextDecoder().decode(files[0].data), text);
  assert.deepEqual([...files[1].data], [0xff, 0xd8, 0xff, 1, 2, 3]);
  await assert.rejects(readZip(new TextEncoder().encode("not a zip").buffer as ArrayBuffer), /isn't a zip/);
  console.log("DRAMA SEED FILES OK");
}
main().catch((e) => { console.error(e); process.exit(1); });
