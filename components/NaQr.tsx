"use client";

import { useEffect, useState } from "react";

// A #NotesApp QR code on screen: crimson with the "na" mark in the middle (lib/na-qr.ts says how it looks). It's a PNG, so pressing and
// holding it saves a picture people can send. `size` is how wide it shows, its white edge included: codes are drawn at three times that,
// in whole pixels, so the squares stay sharp.
const drawn = new Map<string, Promise<string>>();
let mark: Promise<HTMLImageElement | null> | null = null;

async function draw(text: string, size: number, margin: number): Promise<string> {
  const { QR_DARK, QR_LOGO, qrMark, qrModules } = await import("@/lib/na-qr");
  mark ??= new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => { mark = null; done(null); }; i.src = QR_LOGO; });
  const m = qrModules(text), n = m.size, all = n + 2 * margin, px = Math.max(4, Math.ceil((size * 3) / all));
  const c = document.createElement("canvas"); c.width = c.height = all * px;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = QR_DARK;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(y, x)) g.fillRect((x + margin) * px, (y + margin) * px, px, px);
  // The mark, in its white rounded square. If its picture can't load, the plain code scans just as well.
  const logo = await mark;
  if (logo) {
    const k = qrMark(n), a = (k.at + margin) * px, b = k.box * px, r = k.radius * px, l = (k.logoAt + margin) * px;
    g.beginPath(); g.moveTo(a + r, a); g.arcTo(a + b, a, a + b, a + b, r); g.arcTo(a + b, a + b, a, a + b, r); g.arcTo(a, a + b, a, a, r); g.arcTo(a, a, a + b, a, r); g.closePath();
    g.fillStyle = "#ffffff"; g.fill(); g.strokeStyle = QR_DARK; g.lineWidth = k.line * px; g.stroke();
    g.imageSmoothingQuality = "high"; g.drawImage(logo, l, l, k.logo * px, k.logo * px);
  }
  return c.toDataURL("image/png");
}

export default function NaQr({ text, size, alt, margin = 2, className = "", waiting }: { text: string; size: number; alt: string; margin?: number; className?: string; waiting?: React.ReactNode }) {
  const [made, setMade] = useState<{ text: string; src: string } | null>(null);
  useEffect(() => {
    if (!text) return;
    let alive = true;
    const key = `${size}|${margin}|${text}`;
    if (!drawn.has(key)) drawn.set(key, draw(text, size, margin));
    drawn.get(key)!.then((src) => { if (alive) setMade({ text, src }); }).catch(() => { drawn.delete(key); });
    return () => { alive = false; };
  }, [text, size, margin]);
  // Never an older code under a new link.
  // eslint-disable-next-line @next/next/no-img-element
  if (made && made.text === text) return <img src={made.src} alt={alt} width={size} height={size} data-na-qr="" className={`block max-w-full ${className}`} style={{ width: size, height: "auto" }} />;
  return <span className={`flex items-center justify-center ${className}`} style={{ width: size, maxWidth: "100%", aspectRatio: "1" }}>{waiting}</span>;
}
