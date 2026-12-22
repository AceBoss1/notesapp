// Christmas caps (Adams, 22 Dec 2026: "red Christmas santa cap on top of [na] logo and every platform logo; arcade, drama, cube, clockit
// all of our platforms till January 5 ... including favicon"). Until the end of 5 January (Lagos time) the head script below marks the
// page `data-xmas`, which shows the Santa cap over each platform's logo (components/SantaCap.tsx), the capped "Our brands" emoji
// (components/NotesAppEmoji.tsx) and the capped favicons. From 6 January the logos are back to normal by themselves, with no new deploy:
// the check runs in the visitor's browser, so a page built before then still goes back. The Christmas stickers, the Christmas icons on
// the logo pages and the Christmas emoji pack stay all year, like the other seasonal icons. Pictures: scripts/xmas-caps.mjs.

export const XMAS_FROM = Date.UTC(2026, 11, 20); // 20 Dec 2026
export const XMAS_UNTIL = Date.UTC(2027, 0, 5, 23); // midnight in Lagos (UTC+1) at the end of 5 Jan 2027
export const xmasOn = (now = Date.now()) => now >= XMAS_FROM && now < XMAS_UNTIL;

const DIR = "/images/seasonal/xmas";
// Each platform's favicon and its capped copy.
export const XMAS_FAVICONS: Record<string, string> = {
  "/images/brand/notesapp-icon.webp": `${DIR}/favicon-notesapp-icon.png`,
  "/images/brand/notesapp-icon-green.png": `${DIR}/favicon-notesapp-icon-green.png`,
  "/images/brand/arcade-icon-192.png": `${DIR}/favicon-arcade-icon-192.png`,
  "/images/brand/notescube-favicon-32.png": `${DIR}/favicon-notescube-favicon-32.png`,
  "/images/brand/notescube-favicon-48.png": `${DIR}/favicon-notescube-favicon-48.png`,
  "/images/brand/notescube-icon-192.png": `${DIR}/favicon-notescube-icon-192.png`,
  "/images/brand/notescube-icon-512.png": `${DIR}/favicon-notescube-icon-192.png`,
  "/drama/icon-32.png": `${DIR}/favicon-icon-32-drama.png`,
  "/drama/icon-64.png": `${DIR}/favicon-icon-64-drama.png`,
  "/drama/icon-192.png": `${DIR}/favicon-icon-192-drama.png`,
  "/images/brand/clockit-favicon-48.png": `${DIR}/favicon-clockit-favicon-48.png`,
};

// The capped "Our brands" emoji, by the brand emoji's own picture.
export const XMAS_EMOJI: Record<string, string> = {
  "/images/emoji/na.png": `${DIR}/emoji-notesapp.png`,
  "/images/emoji/brands/notes-arcade.png": `${DIR}/emoji-notes-arcade.png`,
  "/images/emoji/brands/notesdrama.png": `${DIR}/emoji-notesdrama.png`,
  "/images/emoji/brands/notescube.png": `${DIR}/emoji-notescube.png`,
  "/images/emoji/brands/clockit-na.png": `${DIR}/emoji-clockit-na.png`,
};

// Runs in <head> before the first paint (app/layout.tsx): marks the page, then swaps each tab icon for its capped copy, again whenever
// a page changes its icons (moving between NotesCube, NotesDrama, Arcade, ClockIt-Na and the rest of #NotesApp).
export const XMAS_SCRIPT = `(function(){try{var n=Date.now();if(n<${XMAS_FROM}||n>=${XMAS_UNTIL})return;var d=document.documentElement;d.setAttribute("data-xmas","");var m=${JSON.stringify(XMAS_FAVICONS)};var s=function(){var l=document.querySelectorAll('link[rel~="icon"]');for(var i=0;i<l.length;i++){var h=l[i].getAttribute("href")||"";var p=h.split("?")[0].replace(/^https?:\\/\\/[^/]+/,"");if(m[p])l[i].setAttribute("href",m[p]);}};s();new MutationObserver(s).observe(document.head,{childList:true,subtree:true,attributes:true,attributeFilter:["href"]});document.addEventListener("DOMContentLoaded",s);}catch(e){}})();`;
