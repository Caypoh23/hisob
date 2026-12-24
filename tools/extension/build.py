#!/usr/bin/env python3
"""Builds the browser extension: copies js/marketcalc.js next to the worker, draws the icons, packs hisob-extension.zip.

Run after any change in extension/ or js/marketcalc.js:  python3 tools/extension/build.py
The zip is what the page «Конкуренты» offers to download, so it is committed. Same input — same bytes.
"""
import json, struct, zipfile, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXT = ROOT / "extension"
FILES = ["manifest.json", "worker.js", "marketcalc.js", "reader.js", "panel.js", "bridge.js", "icons/16.png", "icons/48.png", "icons/128.png"]


def icon(size):
    """The Hisob mark, lime on black, drawn with 8x8 samples a pixel (no image library needed)."""
    k, n = 24 / size, 8
    lime, black = (200, 245, 60), (11, 11, 13)

    def rounded(x, y, x0, y0, x1, y1, r):
        cx, cy = min(max(x, x0 + r), x1 - r), min(max(y, y0 + r), y1 - r)
        return x0 <= x <= x1 and y0 <= y <= y1 and (x - cx) ** 2 + (y - cy) ** 2 <= r * r

    def mark(x, y):
        # the mark takes 64% of the tile
        x, y = (x - 12) / 0.68 + 12, (y - 12) / 0.68 + 12
        if rounded(x, y, 4, 2.5, 8.6, 21.5, 2.3) or (x - 16.9) ** 2 + (y - 4.4) ** 2 <= 2.5 ** 2:
            return True
        if x >= 14.6 and 14.2 <= y <= 19.2 and x <= 19.2 or (x - 16.9) ** 2 + (y - 19.2) ** 2 <= 2.3 ** 2:
            return True
        ex, ey = (x - 11.6), (y - 14.2)  # the arch: a ring between two ellipses, its upper half
        return ey <= 0 and (ex / 7.6) ** 2 + (ey / 6.9) ** 2 <= 1 and (ex / 3.0) ** 2 + (ey / 2.3) ** 2 >= 1

    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            tile = lit = 0
            for i in range(n):
                for j in range(n):
                    x, y = (px + (i + .5) / n) * k, (py + (j + .5) / n) * k
                    if rounded(x, y, 0, 0, 24, 24, 6.4):
                        tile += 1
                        lit += mark(x, y)
            f = lit / tile if tile else 0
            row += bytes(round(b + (a - b) * f) for a, b in zip(lime, black)) + bytes([round(255 * tile / n / n)])
        rows.append(bytes(row))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")


def main():
    (EXT / "marketcalc.js").write_text((ROOT / "js/marketcalc.js").read_text())
    (EXT / "icons").mkdir(exist_ok=True)
    for s in (16, 48, 128):
        (EXT / f"icons/{s}.png").write_bytes(icon(s))
    version = json.loads((EXT / "manifest.json").read_text())["version"]
    page = (ROOT / "js/market.js").read_text()
    if f"EXT_VERSION = '{version}'" not in page:
        raise SystemExit(f"js/market.js: EXT_VERSION must be '{version}', as in extension/manifest.json")
    out = ROOT / "extension/hisob-extension.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            i = zipfile.ZipInfo("hisob-extension/" + f, (2026, 1, 1, 0, 0, 0))
            i.compress_type, i.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(i, (EXT / f).read_bytes())
    print(f"extension {version}: {out.relative_to(ROOT)}, {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
