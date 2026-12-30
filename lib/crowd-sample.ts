import { DEFAULT_PROMOS, promoCards } from "./crowd-promos";
import { ELECTION_TAG } from "./election-coverage";
import { CROWD_MAX, type CrowdNow } from "./crowd";

// Made-up words for /watch/sample (and /watch/sample?full=1): the crowd page to try and to photograph for the help. The buttons lead to
// each platform's front page, never to a made-up channel.
export const SAMPLE_ID = "sample";
export const sampleNow = (full = false, at = new Date().toISOString()): CrowdNow => ({
  v: 1, id: SAMPLE_ID, status: "live", title: "Nigeria Decides, day and night", tag: ELECTION_TAG, poster: "", host: { name: "NotesApp", username: "notesapp", avatar: "" },
  watching: full ? CROWD_MAX : 61_204, sample: 100, at, callIn: true, pinned: "",
  chat: [{ id: "1", name: "Amina", text: "Watching from Jos", src: "youtube" }, { id: "2", name: "Chidi", text: "The queue here is moving well", src: "notesapp" }, { id: "3", name: "Bola", text: "Well done to the reporters on the road", src: "facebook" }],
  invite: true, promos: promoCards(DEFAULT_PROMOS, { valentine: "soon" }),
  links: { youtube: "https://www.youtube.com/", facebook: "https://www.facebook.com/", linkedin: "https://www.linkedin.com/" },
});
