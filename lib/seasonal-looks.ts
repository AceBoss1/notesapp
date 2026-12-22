// Seasonal looks (Adams, 22 Dec 2026): "red Christmas santa cap on top of [na] logo and every platform logo ... including favicon",
// then "can it run automatically every year December 20 to January 5. Create valentine & Easter versions running at least 5 days before
// and after the event", and Independence Day with #NotesApp's launch anniversary (both 1 October).
//
// While a look is on, the head script below marks the page `data-season="<id>"`. That shows the look's accessory over each platform's
// logo (components/SeasonalHat.tsx), the "Our brands" emoji in it (components/NotesAppEmoji.tsx) and its favicons. Every look comes back
// each year by itself and goes away by itself: the dates are worked out in the visitor's browser, in Lagos time, so nothing is deployed
// for it. The stickers, the logo-page icons and the emoji packs of every look stay all year. Pictures: scripts/seasonal-looks.mjs.

export type LookId = "xmas" | "valentine" | "easter" | "naija";
// Where the accessory sits on a logo, in % of the logo's size: on the top-left of a square icon, or on the hand of ClockIt-Na's mark.
export type Fit = { w: number; l: number; t: number; r: number };
export type Look = { id: LookId; name: string; accessory: string; label: string; square: Fit; hand: Fit; when: string };

export const LOOKS: Look[] = [
  { id: "xmas", name: "Christmas", label: "Christmas", accessory: "/images/seasonal/santa-cap.svg", when: "20 December to 5 January",
    square: { w: 98, l: -20, t: -36, r: -12 }, hand: { w: 74, l: 10, t: -20, r: -8 } },
  { id: "valentine", name: "Valentine", label: "Valentine", accessory: "/images/seasonal/valentine-hearts.svg", when: "9 to 19 February",
    square: { w: 85, l: -22, t: -34, r: 0 }, hand: { w: 70, l: 2, t: -18, r: 0 } },
  { id: "easter", name: "Easter", label: "Easter", accessory: "/images/seasonal/easter-ears.svg", when: "5 days before Good Friday to 5 days after Easter Monday",
    square: { w: 68, l: 16, t: -47, r: 0 }, hand: { w: 50, l: 18, t: -32, r: -14 } },
  { id: "naija", name: "Independence Day and our launch anniversary", label: "Independence & anniversary", accessory: "/images/seasonal/naija-hat.svg", when: "26 September to 6 October",
    square: { w: 72, l: -12, t: -44, r: -14 }, hand: { w: 56, l: 10, t: -30, r: -10 } },
];
export const lookById = (id: string) => LOOKS.find((l) => l.id === id);

// Easter Sunday (Gregorian, the "anonymous" algorithm), as [month 0-11, day].
export function easterSunday(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month - 1, day];
}

// The look on at this moment (Lagos is UTC+1 all year), or null. The head script has the same rules written out in plain JavaScript
// (SEASON_JS: a function's own source can't be used, since build tools add helpers to it); tests/emoji/seasonal-looks.test.ts checks
// that both pick the same look.
export function seasonAt(now: number = Date.now()): LookId | null {
  const t = new Date(now + 3600e3); // Lagos wall clock, read with the UTC getters
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  const day = Date.UTC(y, m, d);
  const on = (m1: number, d1: number, m2: number, d2: number) => day >= Date.UTC(y, m1, d1) && day <= Date.UTC(y, m2, d2);
  if ((m === 11 && d >= 20) || (m === 0 && d <= 5)) return "xmas";
  if (on(1, 9, 1, 19)) return "valentine";
  if (on(8, 26, 9, 6)) return "naija";
  // Easter: Good Friday is 2 days before Easter Sunday and Easter Monday the day after; 5 days either side of those.
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const sunday = Date.UTC(y, Math.floor((h + l - 7 * mm + 114) / 31) - 1, ((h + l - 7 * mm + 114) % 31) + 1);
  if (day >= sunday - 7 * 864e5 && day <= sunday + 6 * 864e5) return "easter";
  return null;
}

const dir = (id: LookId) => `/images/seasonal/${id}`;
// Each platform's favicon. A look's capped copy is /images/seasonal/<look>/favicon-<name>.png.
export const FAVICONS: Record<string, string> = {
  "/images/brand/notesapp-icon.webp": "notesapp-icon", "/images/brand/notesapp-icon-green.png": "notesapp-icon-green",
  "/images/brand/arcade-icon-192.png": "arcade-icon-192", "/images/brand/notescube-favicon-32.png": "notescube-favicon-32",
  "/images/brand/notescube-favicon-48.png": "notescube-favicon-48", "/images/brand/notescube-icon-192.png": "notescube-icon-192",
  "/images/brand/notescube-icon-512.png": "notescube-icon-192", "/drama/icon-32.png": "icon-32-drama", "/drama/icon-64.png": "icon-64-drama",
  "/drama/icon-192.png": "icon-192-drama", "/images/brand/clockit-favicon-48.png": "clockit-favicon-48",
};
export const faviconFor = (id: LookId, original: string) => (FAVICONS[original] ? `${dir(id)}/favicon-${FAVICONS[original]}.png` : undefined);

// The "Our brands" emoji pictures, by brand: the look's copy is /images/seasonal/<look>/emoji-<brand>.png.
export const BRAND_EMOJI: Record<string, string> = {
  "/images/emoji/na.png": "notesapp", "/images/emoji/brands/notes-arcade.png": "notes-arcade", "/images/emoji/brands/notesdrama.png": "notesdrama",
  "/images/emoji/brands/notescube.png": "notescube", "/images/emoji/brands/clockit-na.png": "clockit-na",
};
export const emojiFor = (id: LookId, src: string) => (BRAND_EMOJI[src] ? `${dir(id)}/emoji-${BRAND_EMOJI[src]}.png` : undefined);
export const SEASONAL_BRANDS = ["notesapp", "notes-arcade", "notesdrama", "notescube", "clockit-na"] as const;
export const stickerFile = (id: LookId, brand: string) => `${dir(id)}/${brand}.webp`;

// Runs in <head> before the first paint (app/layout.tsx): marks the page with the look that's on, then swaps each tab icon for that
// look's copy, again whenever a page changes its icons (moving between NotesCube, NotesDrama, Arcade, ClockIt-Na and the rest).
const SEASON_JS = "function(n){var t=new Date(n+36e5),y=t.getUTCFullYear(),m=t.getUTCMonth(),d=t.getUTCDate(),D=Date.UTC(y,m,d),U=Date.UTC;" +
  "if((m===11&&d>=20)||(m===0&&d<=5))return'xmas';if(D>=U(y,1,9)&&D<=U(y,1,19))return'valentine';if(D>=U(y,8,26)&&D<=U(y,9,6))return'naija';" +
  "var a=y%19,b=Math.floor(y/100),c=y%100,h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30," +
  "l=(32+2*(b%4)+2*Math.floor(c/4)-h-(c%4))%7,k=Math.floor((a+11*h+22*l)/451),S=U(y,Math.floor((h+l-7*k+114)/31)-1,((h+l-7*k+114)%31)+1);" +
  "if(D>=S-7*864e5&&D<=S+6*864e5)return'easter';return null}";
export const SEASON_SCRIPT = `(function(){try{var s=(${SEASON_JS})(Date.now());if(!s)return;document.documentElement.setAttribute("data-season",s);var m=${JSON.stringify(FAVICONS)};var f=function(){var l=document.querySelectorAll('link[rel~="icon"]');for(var i=0;i<l.length;i++){var h=(l[i].getAttribute("href")||"").split("?")[0].replace(/^https?:\\/\\/[^/]+/,"");if(m[h])l[i].setAttribute("href","/images/seasonal/"+s+"/favicon-"+m[h]+".png");}};f();new MutationObserver(f).observe(document.head,{childList:true,subtree:true,attributes:true,attributeFilter:["href"]});document.addEventListener("DOMContentLoaded",f);}catch(e){}})();`;
