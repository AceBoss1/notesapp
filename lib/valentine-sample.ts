import type { MyValentine, PublicValentine } from "./valentine-server";
import { DEFAULT_VALENTINE, type ValentineSettings } from "./valentine";

// Made-up people and numbers for the previews in Admin → Growth → Valentine challenge. Never on a public page.
const who = (n: string) => ({ uid: n, username: n.toLowerCase(), name: n, avatar: "" });
export const samplePublic = (settings: ValentineSettings): PublicValentine => ({
  phase: "open", settings: { ...settings, show: { singer: settings.show.singer, roomId: "", contenders: [], champion: "" } }, creators: 62,
  contenders: [{ ...who("Adaeze"), group: "top" }, { ...who("Tunde"), group: "top" }, { ...who("Bisi"), group: "rising" }, { ...who("Musa"), group: "rising" }], champion: null, winners: [],
});
export const SAMPLE_MINE: MyValentine = {
  phase: "open", settings: DEFAULT_VALENTINE, username: "adaeze",
  entrant: { watched: 148, liked: 51, commented: 21, members: 6, waiting: 3, points: 391, rising: true }, out: null, rank: { group: "rising", place: 4, of: 62 },
  entries: [{ id: "clockit_sample", kind: "clockit", title: "I moved to Abuja for him. He forgot to tell his wife.", tags: ["NaLoveDoAm"], status: "in", href: "/clockit" }],
  enterable: [{ kind: "clockit", ref: "sample", title: "I moved to Abuja for him. He forgot to tell his wife.", tags: ["NaLoveDoAm"], at: "2027-02-12T10:00:00.000Z" }],
  reminded: false, judge: false, prizes: [],
};
