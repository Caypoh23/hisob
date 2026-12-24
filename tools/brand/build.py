#!/usr/bin/env python3
"""The Hisob logo: one geometry, every file made from it.   python3 tools/brand/build.py

The mark is a lower-case «h»: a tall bar (the revenue), a short bar (what is left of it) and between them the bead of an
abacus — «hisob» is «count», and counting is what the product does. The word is drawn from Instrument Sans SemiBold
(SIL OFL). Colours: graphite ink, lapis for the plate of the icon, amber for the bead. Rules: the bead is the only coloured
part of the mark; no plate in the interface, a plate only where the system asks for an icon; clear space around the mark —
the width of its bar; never smaller than 14 px high.

Writes brand/*.svg, icons/* and manifest.webmanifest. The pages, js/ui.js and extension/panel.js hold the same shapes.
Needs: pip install playwright pillow (for the PNG files).
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
INK, PAPER, PAGE = "#17181C", "#FFFFFF", "#F3F4F7"
LAPIS, PLATE = "#1C3CB2", ("#2A4DC9", "#17329C")  # the plate is lit from above, a little, like the other icons in the Dock
BEAD, BEAD_ON_DARK = "#E39A2D", "#F0AE4B"
# on a 32 grid: x, y, width, height; the bead: centre and radius. Whole numbers keep the bars sharp at 32, 64, 96 px.
TALL, SHORT, DOTB, RX = (7, 6, 5, 20), (20, 14, 5, 12), (16, 17.25, 3.25), 0.9
WORD = (ROOT / "tools/brand/word.path").read_text().strip()  # «hisob» without the dot of «i»; 1000 units, baseline at y = 0
WORD_W, WORD_TOP, DOT = 2494, 733, (723.5, -662, 76)
SQUIRCLE = "M0 11.2C0 7.28 0 5.32.76 3.82A7.1 7.1 0 0 1 3.82.76C5.32 0 7.28 0 11.2 0h9.6c3.92 0 5.88 0 7.38.76a7.1 7.1 0 0 1 3.06 3.06C32 5.32 32 7.28 32 11.2v9.6c0 3.92 0 5.88-.76 7.38a7.1 7.1 0 0 1-3.06 3.06C26.68 32 24.72 32 20.8 32h-9.6c-3.92 0-5.88 0-7.38-.76a7.1 7.1 0 0 1-3.06-3.06C0 26.68 0 24.72 0 20.8Z"


def mark(ink, bead):
    bars = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{RX}" fill="{ink}"/>' for x, y, w, h in (TALL, SHORT))
    return bars + f'<circle class="bead" cx="{DOTB[0]}" cy="{DOTB[1]}" r="{DOTB[2]}" fill="{bead}"/>'


def svg(box, body, w=None, h=None):
    size = (f' width="{w}"' if w else "") + (f' height="{h}"' if h else "")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"{size}>{body}</svg>'


def word(ink, x, base, k):
    return f'<g fill="{ink}" transform="translate({x} {base}) scale({k})"><path d="{WORD}"/><circle cx="{DOT[0]}" cy="{DOT[1]}" r="{DOT[2]}"/></g>'


def logo(ink, bead):
    """The mark and the word on one baseline; the stems of the word are a hair lower than the tall bar."""
    k = 19.6 / WORD_TOP
    return svg(f"0 0 {18 + 6 + WORD_W * k:.2f} 20.3", f'<g transform="translate(-7 -6)">{mark(ink, bead)}</g>' + word(ink, 24, 20, round(k, 5)))


def icon(shape="squircle", scale=1.0, flat=False):
    g = mark(PAPER, BEAD_ON_DARK)
    if scale != 1:
        g = f'<g transform="translate(16 16) scale({scale}) translate(-16 -16)">{g}</g>'
    fill = LAPIS if flat else "url(#p)"
    grad = "" if flat else f'<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{PLATE[0]}"/><stop offset="1" stop-color="{PLATE[1]}"/></linearGradient></defs>'
    plate = f'<path d="{SQUIRCLE}" fill="{fill}"/>' if shape == "squircle" else f'<rect width="32" height="32" fill="{fill}"/>'
    return svg("0 0 32 32", grad + plate + g)


def og():
    """The picture messengers show for a link: 1200 × 630, the same 3D abacus as on the site (js/abacus.js)."""
    code = (ROOT / "js/abacus.js").read_text(encoding="utf-8").replace("export function", "function")
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:Inter;src:local("Inter")}}
body{{margin:0;width:1200px;height:630px;background:{PAGE};color:{INK};position:relative;overflow:hidden;font-family:Inter,sans-serif}}
.l{{position:absolute;left:72px;top:64px;height:44px}} .l svg{{height:44px;width:auto;display:block}}
h1{{position:absolute;left:72px;top:182px;margin:0;font-size:68px;line-height:1.04;letter-spacing:-.045em;font-weight:700}}
p{{position:absolute;left:74px;top:508px;margin:0;font-size:27px;line-height:1.3;color:#43464D;letter-spacing:-.012em}}
canvas{{position:absolute;left:556px;top:0;width:644px;height:630px}}
</style></head><body><div class="l">{logo(INK, BEAD)}</div><h1>Сколько вы<br>заработали<br>на Uzum<br>на самом деле</h1><p>Кабинет прибыли для продавцов</p><canvas></canvas>
<script type="module">{code}
const a = abacus(document.querySelector('canvas'), {{ still: true, soft: true }}); a.size(644, 630, 1); a.pose(a.fit({{ x: 40, y: 34, w: 548, h: 556 }}, -0.38, 0.24)); a.set({{ u: 29, p: 40, e: 6 }}); document.title = 'ready';
</script></body></html>"""


def link_picture(pg):
    pg.set_viewport_size({"width": 1200, "height": 630}); pg.set_content(og()); pg.wait_for_function("document.title === 'ready'"); pg.wait_for_timeout(200); f = ROOT / "icons/og.png"; pg.screenshot(path=str(f))
    # a messenger takes a light picture: 256 colours, and the bead of the logo keeps its exact one
    full = Image.open(f).convert("RGB"); im = full.quantize(256, method=Image.Quantize.MEDIANCUT, kmeans=3, dither=Image.Dither.FLOYDSTEINBERG); at = (92, 88); pal = im.getpalette(); k = im.getpixel(at) * 3; pal[k:k + 3] = full.getpixel(at); im.putpalette(pal); im.save(f, optimize=True)


def main():
    (ROOT / "brand").mkdir(exist_ok=True); (ROOT / "icons").mkdir(exist_ok=True)
    out = {
        "brand/hisob-mark.svg": svg("7 6 18 20", mark(INK, BEAD)), "brand/hisob-mark-dark.svg": svg("7 6 18 20", mark(PAPER, BEAD_ON_DARK)),
        "brand/hisob-logo.svg": logo(INK, BEAD), "brand/hisob-logo-dark.svg": logo(PAPER, BEAD_ON_DARK),
        "brand/hisob-icon.svg": icon(), "icons/favicon.svg": icon(flat=True),
    }
    for name, text in out.items():
        (ROOT / name).write_text(text + "\n")
    (ROOT / "manifest.webmanifest").write_text(json.dumps({
        "name": "Hisob — чистая прибыль на Uzum", "short_name": "Hisob", "lang": "ru", "start_url": "./app.html", "scope": "./", "display": "standalone",
        "background_color": PAGE, "theme_color": PAGE,
        "icons": [{"src": "icons/192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icons/512.png", "sizes": "512x512", "type": "image/png"},
                  {"src": "icons/maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, ensure_ascii=False, indent=2) + "\n")
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        # iPhone, Mac and Android cut their own corners, so those files are square; the launcher may crop a maskable icon to a circle
        for name, size, art in (("32", 32, icon(flat=True)), ("180", 180, icon("square")), ("192", 192, icon()), ("512", 512, icon()), ("maskable", 512, icon("square", 0.8)), ("telegram", 640, icon("square", 0.86))):
            pg.set_viewport_size({"width": size, "height": size})
            pg.set_content(f'<body style="margin:0;background:transparent">{art.replace("<svg ", f"<svg style=display:block width={size} height={size} ")}')
            pg.screenshot(path=str(ROOT / ("brand" if name == "telegram" else "icons") / f"{name}.png"), omit_background=True)
        link_picture(pg)
        b.close()
    print("brand:", ", ".join([*out, "manifest.webmanifest", "icons/*.png", "brand/telegram.png"]))


if __name__ == "__main__":
    main()
