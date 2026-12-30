// Drawing the recap (lib/recap.ts) on a canvas, for "Share as a picture" and for each frame of the recap video. Browser only.
import { recapLines, recapTitle, type Recap } from "@/lib/recap";

export const CRIMSON = "#7a0026";
const CRIMSON_DEEP = "#4a0017";
const PAPER = "#fbf7f2";
const GOLD = "#f4c66b";
const FONT = "'Inter', 'Helvetica Neue', Arial, sans-serif";
const SERIF = "'Fraunces', Georgia, serif";

// Pictures the canvas may draw: our own site's copy (app/api/recap/picture) for outside addresses, so the canvas can be saved.
export const sameSite = (src: string) => (/^https?:/i.test(src) ? `/api/recap/picture?u=${encodeURIComponent(src)}` : src);
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = sameSite(src);
  });
}

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, zoom = 1, dx = 0) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const iw = img.width * s, ih = img.height * s;
  ctx.drawImage(img, x + (w - iw) / 2 + dx, y + (h - ih) / 2, iw, ih);
}
function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, CRIMSON);
  g.addColorStop(1, CRIMSON_DEEP);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}
function footer(ctx: CanvasRenderingContext2D, w: number, h: number, handle: string) {
  ctx.fillStyle = "rgba(251,247,242,0.85)";
  ctx.font = `600 ${Math.round(w * 0.03)}px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillText("#NotesApp", w * 0.07, h - w * 0.07);
  ctx.textAlign = "right";
  ctx.fillText(handle ? `@${handle}` : "notesapp.name.ng", w * 0.93, h - w * 0.07);
}

// The picture: 1080 × 1350 (a portrait post), everything on one card.
export function drawCard(ctx: CanvasRenderingContext2D, r: Recap, handle: string) {
  const { width: w, height: h } = ctx.canvas;
  backdrop(ctx, w, h);
  const pad = w * 0.07;
  ctx.fillStyle = GOLD;
  ctx.font = `700 ${Math.round(w * 0.028)}px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillText(r.partial ? `${r.label.toUpperCase()} · SO FAR` : r.label.toUpperCase(), pad, pad + w * 0.03);
  ctx.fillStyle = PAPER;
  const title = recapTitle(r);
  ctx.font = `600 ${Math.round(w * 0.075)}px ${SERIF}`;
  const wide = ctx.measureText(title).width / (w - 2 * pad);
  if (wide > 1) ctx.font = `600 ${Math.floor((w * 0.075) / wide)}px ${SERIF}`; // the whole title, smaller, never "#Note…"
  ctx.fillText(title, pad, pad + w * 0.13);
  let y = pad + w * 0.27;
  for (const l of recapLines(r)) {
    ctx.fillStyle = PAPER;
    ctx.font = `700 ${Math.round(w * 0.085)}px ${FONT}`;
    ctx.fillText(l.big, pad, y);
    const bw = ctx.measureText(l.big).width;
    ctx.fillStyle = "rgba(251,247,242,0.8)";
    ctx.font = `500 ${Math.round(w * 0.036)}px ${FONT}`;
    ctx.fillText(l.small, pad + bw + w * 0.025, y);
    y += w * 0.125;
  }
  if (r.top.length) {
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${Math.round(w * 0.026)}px ${FONT}`;
    ctx.fillText(`MY TOP ${r.top.length}`, pad, y + w * 0.01);
    ctx.font = `500 ${Math.round(w * 0.034)}px ${FONT}`;
    ctx.fillStyle = PAPER;
    r.top.forEach((t, i) => ctx.fillText(fit(ctx, `${i + 1}. ${t.title}`, w - 2 * pad), pad, y + w * 0.065 + i * w * 0.05));
  }
  footer(ctx, w, h, handle);
}

// One frame of the video (720 × 1280), `t` seconds in, `total` long. Scenes: the title over the first picture, then one number per
// picture, then the top posts, then the #NotesApp end card.
export function drawFrame(ctx: CanvasRenderingContext2D, r: Recap, handle: string, pics: HTMLImageElement[], t: number, total: number) {
  const { width: w, height: h } = ctx.canvas;
  const lines = recapLines(r);
  const scenes = 2 + lines.length + (r.top.length ? 1 : 0);
  const per = total / scenes;
  const i = Math.min(scenes - 1, Math.floor(t / per));
  const k = (t - i * per) / per; // 0 → 1 within the scene
  const pic = pics.length ? pics[i % pics.length] : null;
  backdrop(ctx, w, h);
  if (pic) {
    ctx.globalAlpha = 0.9;
    cover(ctx, pic, 0, 0, w, h, 1.05 + 0.08 * k, -20 + 40 * k); // a slow push-in
    ctx.globalAlpha = 1;
    const shade = ctx.createLinearGradient(0, h * 0.35, 0, h);
    shade.addColorStop(0, "rgba(74,0,23,0.1)");
    shade.addColorStop(1, "rgba(74,0,23,0.92)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  }
  const fade = Math.min(1, k * 4, (1 - k) * 6);
  ctx.globalAlpha = Math.max(0, fade);
  ctx.textAlign = "center";
  const pad = w * 0.08;
  if (i === 0) {
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${Math.round(w * 0.035)}px ${FONT}`;
    ctx.fillText(r.partial ? `${r.label.toUpperCase()} · SO FAR` : r.label.toUpperCase(), w / 2, h * 0.62);
    ctx.fillStyle = PAPER;
    ctx.font = `600 ${Math.round(w * 0.09)}px ${SERIF}`;
    const words = recapTitle(r).split(" ");
    const half = Math.ceil(words.length / 2);
    ctx.fillText(words.slice(0, half).join(" "), w / 2, h * 0.71);
    ctx.fillText(words.slice(half).join(" "), w / 2, h * 0.79);
  } else if (i <= lines.length) {
    const l = lines[i - 1];
    ctx.fillStyle = PAPER;
    ctx.font = `800 ${Math.round(w * 0.2)}px ${FONT}`;
    ctx.fillText(l.big, w / 2, h * 0.74);
    ctx.font = `600 ${Math.round(w * 0.055)}px ${FONT}`;
    ctx.fillText(l.small, w / 2, h * 0.81);
  } else if (r.top.length && i === lines.length + 1) {
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${Math.round(w * 0.04)}px ${FONT}`;
    ctx.fillText(`MY TOP ${r.top.length}`, w / 2, h * 0.6);
    ctx.fillStyle = PAPER;
    ctx.font = `600 ${Math.round(w * 0.048)}px ${FONT}`;
    r.top.forEach((x, j) => ctx.fillText(fit(ctx, `${j + 1}. ${x.title}`, w - 2 * pad), w / 2, h * 0.68 + j * h * 0.06));
  } else {
    ctx.fillStyle = PAPER;
    ctx.font = `800 ${Math.round(w * 0.13)}px ${FONT}`;
    ctx.fillText("#NotesApp", w / 2, h * 0.5);
    ctx.font = `500 ${Math.round(w * 0.045)}px ${FONT}`;
    ctx.fillText(handle ? `@${handle} on notesapp.name.ng` : "notesapp.name.ng", w / 2, h * 0.56);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  if (i !== scenes - 1) footer(ctx, w, h, handle);
}
