#!/usr/bin/env python3
"""The Hisob logo: one geometry, every file made from it.   python3 tools/brand/build.py

The mark is a lower-case «h»: a tall bar (the revenue), a short bar (what is left of it) and between them the bead of an
abacus — «hisob» is «count», and counting is what the product does. The word is drawn from Unbounded Bold (SIL OFL), the
typeface of the site's headings. Rules: the bead is the only coloured part; no tile in the interface, a tile only where the
system asks for an icon; clear space around the mark — the width of its bar; never smaller than 14 px high.

Writes brand/*.svg, icons/* and manifest.webmanifest. The pages, js/ui.js and extension/panel.js hold the same shapes.
Needs: pip install playwright (for the PNG files).
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INK, PAPER, LIME, LIME_ON_LIGHT = "#0B0B0D", "#FFFFFF", "#C8F53C", "#A3DA00"
# on a 32 grid: x, y, width, height; the bead: centre and radius. Whole numbers keep the bars sharp at 32, 64, 96 px.
TALL, SHORT, BEAD, RX = (7, 6, 5, 20), (20, 14, 5, 12), (16, 17.25, 3.25), 0.9
WORD = (ROOT / "tools/brand/word.path").read_text().strip()  # «hisob» without the dot of «i»; 1000 units, baseline at y = 0
WORD_W, WORD_TOP, DOT = 3350, 845.5, (917.5, -726, 119.5)


def mark(ink, bead):
    bars = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{RX}" fill="{ink}"/>' for x, y, w, h in (TALL, SHORT))
    return bars + f'<circle cx="{BEAD[0]}" cy="{BEAD[1]}" r="{BEAD[2]}" fill="{bead}"/>'


def svg(box, body, w=None, h=None):
    size = (f' width="{w}"' if w else "") + (f' height="{h}"' if h else "")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"{size}>{body}</svg>'


def word(ink, x, base, k):
    return f'<g fill="{ink}" transform="translate({x} {base}) scale({k})"><path d="{WORD}"/><circle cx="{DOT[0]}" cy="{DOT[1]}" r="{DOT[2]}"/></g>'


def logo(ink, bead):
    """The mark and the word on one baseline; the word is as high as the mark's tall bar less its dot."""
    k = 20 / WORD_TOP
    return svg(f"0 0 {18 + 6.5 + WORD_W * k:.2f} 20.3", f'<g transform="translate(-7 -6)">{mark(ink, bead)}</g>' + word(ink, 24.5, 20, round(k, 5)))


def icon(rx=7.4, scale=1.0):
    g = mark(PAPER, LIME)
    if scale != 1:
        g = f'<g transform="translate(16 16) scale({scale}) translate(-16 -16)">{g}</g>'
    return svg("0 0 32 32", f'<rect width="32" height="32" rx="{rx}" fill="{INK}"/>{g}')


def og():
    """The picture messengers show for a link: 1200 × 630."""
    return f"""<!doctype html><meta charset=utf-8><style>
@font-face{{font-family:U;src:url(file://{ROOT}/fonts/unbounded-cyrillic-800.woff2);font-weight:800;unicode-range:U+0400-052F}}
@font-face{{font-family:U;src:url(file://{ROOT}/fonts/unbounded-latin-800.woff2);font-weight:800;unicode-range:U+0000-024F,U+2000-206F}}
body{{margin:0;width:1200px;height:630px;background:{INK};color:#fff;position:relative;overflow:hidden}}
.l{{position:absolute;left:72px;top:64px}} h1{{position:absolute;left:72px;bottom:64px;margin:0;width:560px;font:800 48px/1.2 U;letter-spacing:-.025em}}
.b{{position:absolute;right:72px;bottom:0}}</style>
<div class=l>{logo(PAPER, LIME).replace('<svg ', '<svg height=46 ')}</div><h1>Сколько вы заработали на&nbsp;Uzum на&nbsp;самом деле</h1>
<div class=b>{svg("7 6 18 20", mark("#FFFFFF", LIME), h=520).replace('<svg ', '<svg style="display:block" ')}</div>"""


def main():
    (ROOT / "brand").mkdir(exist_ok=True); (ROOT / "icons").mkdir(exist_ok=True)
    out = {
        "brand/hisob-mark.svg": svg("7 6 18 20", mark(INK, LIME_ON_LIGHT)), "brand/hisob-mark-dark.svg": svg("7 6 18 20", mark(PAPER, LIME)),
        "brand/hisob-logo.svg": logo(INK, LIME_ON_LIGHT), "brand/hisob-logo-dark.svg": logo(PAPER, LIME),
        "brand/hisob-icon.svg": icon(), "icons/favicon.svg": icon(),
    }
    for name, text in out.items():
        (ROOT / name).write_text(text + "\n")
    (ROOT / "manifest.webmanifest").write_text(json.dumps({
        "name": "Hisob — чистая прибыль на Uzum", "short_name": "Hisob", "lang": "ru", "start_url": "./app.html", "scope": "./", "display": "standalone",
        "background_color": INK, "theme_color": INK,
        "icons": [{"src": "icons/192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icons/512.png", "sizes": "512x512", "type": "image/png"},
                  {"src": "icons/maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, ensure_ascii=False, indent=2) + "\n")
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        # iPhone and Android cut their own corners, so those files are square; the launcher may crop a maskable icon to a circle
        for name, size, art in (("32", 32, icon()), ("180", 180, icon(0)), ("192", 192, icon()), ("512", 512, icon()), ("maskable", 512, icon(0, 0.8)), ("telegram", 640, icon(0, 0.86))):
            pg.set_viewport_size({"width": size, "height": size})
            pg.set_content(f'<body style="margin:0;background:transparent">{art.replace("<svg ", f"<svg style=display:block width={size} height={size} ")}')
            pg.screenshot(path=str(ROOT / ("brand" if name == "telegram" else "icons") / f"{name}.png"), omit_background=True)
        (ROOT / "tools/brand/og.html").write_text(og())
        pg.set_viewport_size({"width": 1200, "height": 630}); pg.goto(f"file://{ROOT}/tools/brand/og.html"); pg.wait_for_timeout(300); pg.screenshot(path=str(ROOT / "icons/og.png"))
        (ROOT / "tools/brand/og.html").unlink(); b.close()
    print("brand:", ", ".join([*out, "manifest.webmanifest", "icons/*.png", "brand/telegram.png"]))


if __name__ == "__main__":
    main()
