#!/usr/bin/env python3
"""The reporting course's short walk-throughs (lib/course-media.ts CLIPS), drawn from the same words the page lists under each video.

    python3 scripts/course-clips.py [clip id ...]     needs ffmpeg, pdftoppm, and Python's weasyprint and pillow

Writes public/videos/academy/live-field-reporting/<id>.mp4 (1280 x 720, no sound) and <id>.webp, the picture before it plays. The drawings are
our own, the people are shapes, and the screens are the help articles' pictures of the real thing with made-up people. Nobody's face or voice.
"""
import json, math, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image
from weasyprint import HTML

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/videos/academy/live-field-reporting"
HELP = ROOT / "public/help/screenshots"
W, H, FPS, FADE = 1280, 720, 15, 0.4
INK, WINE, RED, GOLD, CREAM, GREEN, SAND, SKIN, BLUE = "#1c1013", "#7a0328", "#e8132f", "#f0b04a", "#fbf6f1", "#0f6b3f", "#eadfd4", "#8a5638", "#3b6ea5"

# ── Drawings ── in a 520 x 600 box.
def person(x, y, k=1.0, c=WINE, face=SKIN):
    return f'<g transform="translate({x} {y}) scale({k})"><circle cx="0" cy="-62" r="26" fill="{face}"/><path d="M-42 48 V6 a42 42 0 0 1 84 0 V48 Z" fill="{c}"/></g>'
def phone(x, y, w=150, h=280, inside="", rot=0):
    return f'<g transform="translate({x} {y}) rotate({rot})"><rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="22" fill="{INK}"/><rect x="{-w/2+9}" y="{-h/2+9}" width="{w-18}" height="{h-18}" rx="14" fill="{CREAM}"/>{inside}</g>'
def text(x, y, s, size=30, c=INK, w=700, a="middle"):
    return f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" fill="{c}" text-anchor="{a}" font-family="Inter">{s}</text>'
def arrow(x1, y1, x2, y2, c="#3bb273", w=12):
    t = math.atan2(y2 - y1, x2 - x1); L = 30
    p = " ".join(f"{x2 - L*math.cos(t+s):.1f},{y2 - L*math.sin(t+s):.1f}" for s in (.5, -.5))
    return f'<path d="M{x1} {y1} L{x2 - 16*math.cos(t):.1f} {y2 - 16*math.sin(t):.1f}" stroke="{c}" stroke-width="{w}" stroke-linecap="round" fill="none"/><polygon points="{x2},{y2} {p}" fill="{c}"/>'
def mark(ok, x=440, y=80):
    d = "M-20 2 L-6 16 L22 -16" if ok else "M-17 -17 L17 17 M17 -17 L-17 17"
    return f'<circle cx="{x}" cy="{y}" r="44" fill="{GREEN if ok else RED}"/><path transform="translate({x} {y})" d="{d}" stroke="#fff" stroke-width="11" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
def card(x, y, w, h, body="", c="#fff"):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="18" fill="{c}" stroke="{SAND}" stroke-width="4"/>{body}'
def lines(x, y, widths, c=SAND, gap=34):
    return "".join(f'<rect x="{x}" y="{y+i*gap}" width="{w}" height="14" rx="7" fill="{c}"/>' for i, w in enumerate(widths))
def queue(y=420, n=6, x=70, k=.95, step=74):
    cs = [WINE, "#3f4a3c", BLUE, "#8a6b2f", "#5b4a6b", "#7d3d2f"]
    return "".join(f'<g transform="translate({x+i*step} {y}) scale({k})"><circle cx="0" cy="-62" r="26" fill="{SKIN}"/><path d="M-36 48 V6 a36 36 0 0 1 72 0 V48 Z" fill="{cs[i%6]}"/></g>' for i in range(n))
def box(x, y):  # a ballot box
    return f'<rect x="{x}" y="{y}" width="190" height="150" rx="10" fill="#dfe9ee" stroke="#9fb3bd" stroke-width="6"/><rect x="{x-8}" y="{y-20}" width="206" height="28" rx="8" fill="#9fb3bd"/><rect x="{x+60}" y="{y-12}" width="70" height="10" rx="5" fill="{INK}"/>'
def bubble(lines_, y=120, size=36, c="#fff"):
    h = 70 + 48 * len(lines_)
    return f'<rect x="20" y="{y}" width="480" height="{h}" rx="30" fill="{c}" stroke="{SAND}" stroke-width="4"/><polygon points="110,{y+h-3} 170,{y+h-3} 112,{y+h+44}" fill="{c}"/>' + "".join(text(260, y + 66 + i*48, s, size) for i, s in enumerate(lines_))
def sun(x, y):
    return f'<circle cx="{x}" cy="{y}" r="42" fill="{GOLD}"/>' + "".join(f'<path d="M{x+58*math.cos(a):.0f} {y+58*math.sin(a):.0f} L{x+78*math.cos(a):.0f} {y+78*math.sin(a):.0f}" stroke="{GOLD}" stroke-width="10" stroke-linecap="round"/>' for a in [i*math.pi/4 for i in range(8)])
def camera_off(x, y):
    return f'<rect x="{x-60}" y="{y-38}" width="92" height="76" rx="14" fill="{CREAM}"/><polygon points="{x+38},{y-12} {x+70},{y-32} {x+70},{y+32} {x+38},{y+12}" fill="{CREAM}"/><path d="M{x-72} {y+52} L{x+76} {y-52}" stroke="{RED}" stroke-width="13" stroke-linecap="round"/>'
def number(n):
    return f'<circle cx="80" cy="80" r="56" fill="{WINE}"/>' + text(80, 98, n, 54, "#fff", 800)
def row(y, label, on, icon):
    c = WINE if on else "#fff"
    return f'<rect x="30" y="{y}" width="460" height="78" rx="39" fill="{c}" stroke="{WINE if on else SAND}" stroke-width="4"/>' + text(76, y + 51, icon, 32, "#fff" if on else WINE, 800) + text(116, y + 50, label, 31, "#fff" if on else INK, 700, "start")
def ladder(on):
    names = ["Live video", "Sound only", "A recorded clip", "Photo with words", "Message or call"]
    return "".join(row(30 + i*108, n, i == on, str(i+1)) for i, n in enumerate(names))
def wind(x, y):
    return "".join(f'<path d="M{x} {y+i*34} h{70-i*12}" stroke="{BLUE}" stroke-width="9" stroke-linecap="round"/>' for i in range(3))
def notice(title, *say):
    return card(20, 200, 480, 150 + 30*len(say), f'<circle cx="80" cy="258" r="30" fill="{WINE}"/>' + text(80, 268, "na", 26, "#fff", 800) + text(130, 254, title, 27, INK, 800, "start") + "".join(text(130, 292 + i*36, s, 25, "#5c534e", 500, "start") for i, s in enumerate(say)))
def screen(label, c, foot, seen):
    p = f'<rect x="100" y="10" width="320" height="580" rx="44" fill="{INK}"/><rect x="114" y="24" width="292" height="552" rx="32" fill="#2b1c20"/>'
    p += f'<rect x="136" y="50" width="{len(label)*21+36}" height="48" rx="10" fill="{c}"/>' + text(154, 83, label, 27, "#fff", 800, "start")
    return p + person(260, 330, 1.9, "#3f4a3c") + f'<rect x="136" y="462" width="248" height="82" rx="18" fill="#000" opacity=".75"/>' + text(260, 496, foot, 24, "#fff") + text(260, 528, seen, 22, GOLD, 600)

def picture(path, top=0.0, bottom=1.0):  # a help article's own picture, cut to one part
    im = Image.open(HELP / path).convert("RGB"); im = im.crop((0, int(im.height*top), im.width, int(im.height*bottom)))
    f = Path(tempfile.gettempdir()) / f"clip-{path.replace('/', '-')}-{top}.png"; im.save(f)
    k = min(520/im.width, 620/im.height)
    return f'<img src="file://{f}" style="width:{im.width*k:.0f}px;height:{im.height*k:.0f}px;border-radius:22px;border:4px solid {SAND}">'

SCENES = {
    "safe": [
        lambda: person(150, 380, 1.7) + phone(300, 320, 90, 170) + arrow(350, 470, 490, 470) + mark(True),
        lambda: card(40, 60, 440, 470, f'<path d="M40 300 H480 M260 60 V530" stroke="{SAND}" stroke-width="46"/>', "#f4ece3") + person(260, 330, .8) + arrow(260, 250, 260, 90) + arrow(310, 300, 465, 300),
        lambda: "".join(person(70 + (i % 5)*76, 170 + (i//5)*110, .72, "#b9a79b", "#a98d7c") for i in range(15)) + person(410, 520, 1.0) + arrow(445, 470, 505, 400),
        lambda: camera_off(130, 130) + card(290, 60, 190, 150, text(385, 168, "!", 110, RED, 800)) + "".join(person(260 + 150*math.cos(a), 430 + 95*math.sin(a), .62, "#b9a79b", "#a98d7c") for a in [i*math.pi/4 for i in range(8)]) + person(260, 440, .8),
        lambda: phone(260, 190, 120, 220) + f'<path d="M60 470 q120 -90 200 -120 q60 -20 70 20 q-10 34 -70 60 q90 -10 150 -34 q50 -8 44 34 q-90 80 -230 96 l-164 20 Z" fill="{SKIN}"/>',
        lambda: picture("stay-safe-reporting/questions.webp", 0.0, 0.53),
        lambda: picture("stay-safe-reporting/questions.webp", 0.74, 1.0) + f'<div style="margin-top:34px;text-align:center;font:800 96px Inter;color:{CREAM}">112</div><div style="text-align:center;font:600 28px Inter;color:{SAND}">Nigeria\'s emergency number</div>',
    ],
    "film": [
        lambda: box(60, 300) + phone(380, 330, 130, 240, f'<circle r="30" fill="{RED}"/>'),
        lambda: queue(400) + mark(True, 260, 110) + arrow(60, 520, 460, 520, GOLD),
        lambda: card(110, 60, 300, 400, text(260, 120, "Result sheet", 30) + lines(150, 160, [220, 180, 210, 160, 200, 170])) + mark(True, 410, 470),
        lambda: card(110, 100, 260, 340, "".join(f'<rect x="150" y="{150+i*70}" width="40" height="40" rx="6" fill="none" stroke="{INK}" stroke-width="5"/><rect x="210" y="{163+i*70}" width="120" height="14" rx="7" fill="{SAND}"/>' for i in range(4)) + f'<path d="M300 420 L390 300" stroke="{BLUE}" stroke-width="16" stroke-linecap="round"/>') + mark(False),
        lambda: f'<rect x="90" y="120" width="340" height="420" rx="14" fill="#c9d8df"/><rect x="120" y="150" width="280" height="390" fill="#8fa7b3"/><rect x="180" y="330" width="160" height="16" fill="{INK}"/>' + person(260, 440, 1.25) + mark(False),
        lambda: person(150, 380, 1.9) + person(350, 470, 1.15, GOLD) + f'<rect x="308" y="360" width="84" height="76" rx="12" fill="{SAND}" stroke="#cbbcae" stroke-width="4"/>' + mark(False),
        lambda: phone(260, 310, 220, 420, f'<rect x="-52" y="-52" width="104" height="104" rx="16" fill="{RED}"/>'),
    ],
    "report": [
        lambda: "".join(card(40, 40 + i*135, 440, 110, f'<circle cx="104" cy="{95+i*135}" r="34" fill="{WINE}"/>' + text(104, 108 + i*135, str(i+1), 36, "#fff", 800) + text(160, 106 + i*135, s, 32, INK, 700, "start")) for i, s in enumerate(["Where you are", "What you see now", "What has changed", "How you know"])),
        lambda: f'<path d="M260 150 a110 110 0 0 1 110 110 c0 80 -110 200 -110 200 s-110 -120 -110 -200 a110 110 0 0 1 110 -110 Z" fill="{RED}"/><circle cx="260" cy="262" r="44" fill="#fff"/>' + text(260, 530, "Mushin, Lagos", 40, CREAM) + number("1"),
        lambda: queue(420) + text(260, 250, "about 60 people", 42, CREAM) + number("2"),
        lambda: f'<circle cx="260" cy="320" r="170" fill="#fff" stroke="{SAND}" stroke-width="10"/><path d="M260 320 L346 334 M260 320 L396 252" stroke="{INK}" stroke-width="14" stroke-linecap="round"/><circle cx="260" cy="320" r="14" fill="{WINE}"/>' + text(260, 560, "9:10 AM", 46, CREAM) + number("3"),
        lambda: card(120, 150, 300, 380, lines(160, 200, [220, 180]) + "".join(f'<path d="M{170+g*110} {330+r*90} v56 m18 -56 v56 m18 -56 v56 m18 -56 v56 m-66 -14 l78 -28" stroke="{WINE}" stroke-width="7" stroke-linecap="round" fill="none"/>' for g in range(2) for r in range(2))) + number("4"),
        lambda: bubble(["I don't know yet.", "I'm asking."], 130, 44) + person(110, 500, 1.3),
    ],
    "phone": [
        lambda: "".join(f'<rect x="{50+i*42}" y="{300-h/2:.0f}" width="24" height="{h}" rx="12" fill="{GOLD if i%2 else CREAM}"/>' for i, h in enumerate([60, 130, 220, 320, 180, 260, 360, 200, 120, 60])),
        lambda: person(150, 380, 1.8) + phone(360, 260, 90, 170) + f'<path d="M212 200 h98" stroke="{GOLD}" stroke-width="9" stroke-dasharray="6 18" stroke-linecap="round"/>' + wind(0, 500) + arrow(90, 536, 190, 536, BLUE, 9),
        lambda: phone(260, 300, 210, 400, f'<circle cy="0" cx="0" r="34" fill="{RED}"/>', 90) + f'<circle cx="54" cy="330" r="46" fill="{SKIN}"/><circle cx="466" cy="330" r="46" fill="{SKIN}"/>',
        lambda: sun(90, 130) + person(190, 420, 1.35, BLUE) + phone(262, 350, 56, 104) + arrow(300, 350, 380, 350, GOLD, 9) + person(450, 420, 1.35),
        lambda: f'<circle cx="260" cy="290" r="180" fill="none" stroke="{SAND}" stroke-width="26"/><path d="M260 110 a180 180 0 1 1 -156 90" fill="none" stroke="{GOLD}" stroke-width="26" stroke-linecap="round"/>' + text(260, 330, "10", 130, CREAM, 800) + text(260, 384, "seconds", 34, SAND, 600),
        lambda: card(60, 20, 400, 170, f'<g transform="translate(75 40) scale(.62)">{queue(200, 8, 50, .8)}</g>') + card(60, 215, 400, 170, person(200, 345, .95) + person(320, 345, .95, BLUE)) + card(60, 410, 400, 170, f'<path d="M110 520 q80 -70 150 -70 q100 0 150 40 v60 h-300 Z" fill="{SKIN}"/>'),
    ],
    "line": [
        lambda: picture("report-for-a-show/join.webp"),
        lambda: notice("You're approved", "Open your link when", "you're in place.") + f'<rect x="60" y="470" width="400" height="86" rx="43" fill="{WINE}" stroke="{CREAM}" stroke-width="4"/>' + text(260, 524, "I'm ready to report", 32, "#fff"),
        lambda: picture("report-for-a-show/waiting.webp"),
        lambda: picture("stay-safe-reporting/questions.webp", 0.0, 0.53),
        lambda: screen("BACKSTAGE", "#5c534e", "Producers see you", "Viewers don't"),
        lambda: screen("ON AIR", RED, "Everyone sees you", "45 seconds, then stop"),
    ],
    "network": [
        lambda: "".join(f'<rect x="{90+i*90}" y="{420-i*85}" width="62" height="{90+i*85}" rx="12" fill="{GOLD if i == 0 else "#4a3a3e"}"/>' for i in range(4)) + f'<path d="M80 110 L200 230 M200 110 L80 230" stroke="{RED}" stroke-width="18" stroke-linecap="round"/>',
        lambda: ladder(0), lambda: ladder(1), lambda: ladder(2), lambda: ladder(3), lambda: ladder(4),
        lambda: f'<path d="M60 130 h130 l50 50 v170 h-180 Z" fill="{GOLD}"/><rect x="92" y="220" width="104" height="92" rx="12" fill="none" stroke="{INK}" stroke-width="7"/>' + text(144, 285, "2", 56, INK, 800) + person(330, 470, 1.2) + arrow(390, 470, 500, 470),
    ],
}

def frame(clip, i, tmp):
    step, n = clip["steps"][i], len(clip["steps"])
    art = SCENES[clip["id"]][i]()
    if not art.startswith("<img"):
        art = f'<svg width="520" height="600" viewBox="0 0 520 600">{art}</svg>'
    bars = "".join(f'<i style="background:{GOLD if j <= i else "#4a3a3e"}"></i>' for j in range(n))
    size = 60 if len(step["say"]) < 60 else 53 if len(step["say"]) < 90 else 48
    html = f'''<style>@page{{size:{W}px {H}px;margin:0}}body{{margin:0;width:{W}px;height:{H}px;background:{INK};color:{CREAM};font-family:Inter;position:relative}}
    .b{{position:absolute;left:48px;right:48px;top:30px;display:flex;gap:10px}}.b i{{flex:1;height:9px;border-radius:9px}}
    .a{{position:absolute;left:48px;top:66px;width:520px;height:630px;display:flex;flex-direction:column;justify-content:center;align-items:center}}
    .s{{position:absolute;left:618px;top:66px;width:610px;height:560px;display:flex;align-items:center}}.s p{{margin:0;font-size:{size}px;line-height:1.24;font-weight:700}}
    .f{{position:absolute;left:618px;bottom:30px;font-size:25px;color:#b9a79b;font-weight:500}}</style>
    <div class="b">{bars}</div><div class="a">{art}</div><div class="s"><p>{step["say"]}</p></div><div class="f">Notes Academy · {clip["title"]}</div>'''
    pdf, out = tmp / f'{clip["id"]}{i}.pdf', tmp / f'{clip["id"]}{i}'
    HTML(string=html).write_pdf(pdf)
    subprocess.run(["pdftoppm", "-r", "96", "-png", "-singlefile", "-scale-to-x", str(W), "-scale-to-y", str(H), pdf, out], check=True)
    return Path(f"{out}.png")

def make(clip):
    steps = clip["steps"]
    assert len(SCENES[clip["id"]]) == len(steps), f'{clip["id"]}: a drawing for each step'
    with tempfile.TemporaryDirectory() as d:
        shots = [frame(clip, i, Path(d)) for i in range(len(steps))]
        ends = [s["at"] for s in steps[1:]] + [clip["seconds"]]
        args, graph, last = [], [], "0:v"
        for i, (s, p) in enumerate(zip(steps, shots)):
            args += ["-loop", "1", "-framerate", str(FPS), "-t", str(ends[i] - s["at"] + (FADE if i < len(steps) - 1 else 0)), "-i", str(p)]
        for i in range(1, len(steps)):
            graph.append(f"[{last}][{i}:v]xfade=transition=fade:duration={FADE}:offset={steps[i]['at']}[v{i}]"); last = f"v{i}"
        OUT.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", *args, "-filter_complex", ";".join(graph) + f";[{last}]format=yuv420p[out]", "-map", "[out]", "-r", str(FPS), "-c:v", "libx264", "-preset", "slow", "-tune", "stillimage",
                        "-crf", "27", "-g", str(FPS * 5), "-movflags", "+faststart", "-map_metadata", "-1", str(OUT / f'{clip["id"]}.mp4')], check=True)
        Image.open(shots[0]).convert("RGB").resize((960, 540)).save(OUT / f'{clip["id"]}.webp', quality=82)
    print(clip["id"], clip["seconds"], "seconds", (OUT / f'{clip["id"]}.mp4').stat().st_size // 1024, "KB", flush=True)

if __name__ == "__main__":
    js = subprocess.run(["npx", "-y", "tsx", "-e", 'import { CLIPS } from "./lib/course-media"; console.log(JSON.stringify(CLIPS))'], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    want = sys.argv[1:]
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(make, [c for c in json.loads(js) if not want or c["id"] in want]))
