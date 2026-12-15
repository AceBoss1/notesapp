import { DRAMA_SAYINGS_MAX, type DramaGenre, type DramaLanguage, type DramaSaying } from "./drama";

// Admin → NotesDrama, "Seed dramas" (owner, 14 Dec 2026: "Make the seed happen from admin dashboard when I login @emmanuel"): long
// dramas Emmanuel wrote, each loaded as one show in seasons (lib/drama-seeds-server.ts). The words never live in this public
// repository: the admin picks the season files and covers (or one zip of them) on the page, and they go straight to the series.
// Each season has a fixed id (<key>-s<n>), so seeding again rewrites the same seasons; it never makes copies.
export type DramaSeedShow = {
  key: string; title: string; logline: string; genre: DramaGenre; language: DramaLanguage; seasons: number;
  ownerUsername: string; music?: { song: string; from: number; to: number };
  // How to say the show's names and words (Adams, 15 Dec 2026), on top of the common ones in lib/drama-voice.ts. A first list from the
  // scripts, for Adams to check: seeding again keeps any he changes in the editor.
  sayings?: DramaSaying[];
};
const say = (list: Record<string, string>): DramaSaying[] => Object.entries(list).map(([word, s]) => ({ word, say: s }));

export const DRAMA_SEED_SHOWS: DramaSeedShow[] = [
  {
    key: "beggars-would-ride", title: "Beggars Would Ride", logline: "If wishes were horses, even beggars would ride. A Nigerian supernatural drama series.",
    genre: "fantasy", language: "en", seasons: 5, ownerUsername: "emmanuel", music: { song: "highlife-beats-1", from: 0, to: 96 },
    sayings: say({
      "Arowa": "ah-roh-wah", "Idomi": "ee-doh-mee", "Halima": "hah-lee-mah", "Bamidele": "bah-mee-deh-leh", "Dapo": "dah-paw", "Nwosu": "nwaw-soo",
      "Ìrètí": "ee-reh-tee", "Àjọ": "ah-jaw", "Agungi": "ah-goon-gee", "Ileru": "ee-leh-roo", "Daramola": "dah-rah-maw-lah", "Oke-Ayo": "aw-keh ah-yaw",
      "Ago-Oko": "ah-gaw aw-kaw", "Oja-Oba": "aw-jah aw-bah", "Kachi": "kah-chee", "Ashiru": "ah-shee-roo", "Yinka": "yin-kah", "Kelechi": "keh-leh-chee",
      "Adeoti": "ah-deh-aw-tee", "Kuchigoro": "koo-chee-goh-roh", "Inuwa": "ee-noo-wah", "Ekundayo": "eh-koon-dah-yaw", "Sule": "soo-leh", "Onike": "aw-nee-keh",
      "Damilola": "dah-mee-law-lah", "Olumide": "aw-loo-mee-deh", "Nwafor": "nwah-for", "Adisa": "ah-dee-sah", "Ronke": "ron-keh", "Nnadi": "n-nah-dee",
      "Lateef": "lah-teef", "Ikate": "ee-kah-teh", "Bose": "boh-seh", "Ọlọ́run": "aw-law-roon", "alága": "ah-lah-gah", "Gbolahan": "gbaw-lah-han", "Gbenga": "gben-gah",
    }),
  },
  {
    key: "the-runaway-arrangement", title: "The Runaway Arrangement", logline: "They ran from the wedding. Straight into each other. A drama series set in Lagos and Abuja.",
    genre: "romance", language: "en", seasons: 7, ownerUsername: "emmanuel", music: { song: "highlife-beats-2", from: 0, to: 34 },
    sayings: say({
      "Mide": "mee-deh", "Kene": "keh-neh", "Tobe": "toh-beh", "Obiora": "oh-bee-aw-rah", "Bisoye": "bee-shaw-yeh", "Oyenuga": "aw-yeh-noo-gah",
      "Damola": "dah-maw-lah", "Rukayya": "roo-kai-yah", "Achike": "ah-chee-keh", "Ayomide": "ah-yaw-mee-deh", "Kenechukwu": "keh-neh-chook-woo",
      "Funmilayo": "foon-mee-lah-yaw", "Kofo": "kaw-faw", "Akanbi": "ah-kahn-bee", "Kayode": "kah-yaw-deh", "Iquo": "ee-kwaw", "Ogbe": "aw-gbeh",
      "Nnaemeka": "nah-eh-meh-kah", "Ude": "oo-deh", "àdìrẹ": "ah-dee-reh", "Àṣẹ": "ah-sheh", "Inna": "in-nah", "Lamidi": "lah-mee-dee", "Ige": "ee-geh",
      "Chukwudi": "chook-woo-dee", "Chika": "chee-kah", "Ganiyu": "gah-nee-yoo", "Tolu": "taw-loo", "Adebayo": "ah-deh-bah-yaw", "Ogunleye": "aw-goon-leh-yeh",
      "Oduya": "aw-doo-yah", "Otedola": "aw-teh-daw-lah", "Adebisi": "ah-deh-bee-see", "Adeyinka": "ah-deh-yin-kah", "Agba": "ah-gbah", "Gbenga": "gben-gah",
      "Akinwande": "ah-kin-wahn-deh", "Bode": "boh-deh", "Dele": "deh-leh",
    }),
  },
];

// The series' list after seeding: the writer's own entries, then the show's words they haven't set, up to a series' limit.
export function mergeSayings(mine: DramaSaying[], show: DramaSaying[]): DramaSaying[] {
  const have = new Set(mine.map((x) => x.word.toLowerCase()));
  return [...mine, ...show.filter((x) => !have.has(x.word.toLowerCase()))].slice(0, DRAMA_SAYINGS_MAX);
}
export const seedSeasonId = (key: string, n: number) => `${key}-s${n}`;
export const DRAMA_SEED_COVER_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

// Which season file or cover a picked file is, from its name: "beggars-would-ride-season-01.txt" and
// "beggars-would-ride-cover-season-1.jpg", or the same inside a folder named for the show ("beggars-would-ride/season-01.txt").
export type SeedFileRole = { key: string; season: number; kind: "text" | "cover" };
export function seedFileRole(path: string, shows: DramaSeedShow[] = DRAMA_SEED_SHOWS): SeedFileRole | null {
  const parts = path.replace(/\\/g, "/").toLowerCase().split("/").filter(Boolean);
  const base = parts.pop() ?? "";
  if (base.startsWith(".") || parts.includes("__macosx")) return null;
  const names = [base, ...(parts.length ? [`${parts[parts.length - 1]}-${base}`] : [])];
  for (const name of names) {
    for (const s of shows) {
      if (!name.startsWith(`${s.key}-`)) continue;
      const rest = name.slice(s.key.length + 1);
      const t = /^season-0*(\d{1,2})\.txt$/.exec(rest);
      const c = /^cover-season-0*(\d{1,2})\.(?:jpe?g|png|webp)$/.exec(rest);
      const m = t ?? c;
      if (!m) continue;
      const season = Number(m[1]);
      if (season >= 1 && season <= s.seasons) return { key: s.key, season, kind: t ? "text" : "cover" };
    }
  }
  return null;
}

// The files inside a .zip, read in the browser (no library): stored and deflated entries, as most zip tools write them.
export async function readZip(buf: ArrayBuffer): Promise<{ name: string; data: Uint8Array<ArrayBuffer> }[]> {
  const b = new Uint8Array(buf), v = new DataView(buf);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("That file isn't a zip, or it's damaged.");
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (p === 0xffffffff || count === 0xffff) throw new Error("That zip is too big to open here. Pick the files themselves instead.");
  const out: { name: string; data: Uint8Array<ArrayBuffer> }[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("That zip is damaged.");
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (v.getUint32(local, true) !== 0x04034b50) throw new Error("That zip is damaged.");
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = b.slice(start, start + size);
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out.push({ name, data: new Uint8Array(await new Response(stream).arrayBuffer()) });
    } else throw new Error(`${name} is packed in a way this page can't open. Pick the files themselves instead.`);
  }
  return out;
}
