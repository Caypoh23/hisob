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
    """The Hisob mark on its lapis plate (the shapes of tools/brand/build.py), drawn with 8x8 samples a pixel."""
    k, n = 32 / size, 8
    amber, lapis, white = (240, 174, 75), (28, 60, 178), (255, 255, 255)

    def rounded(x, y, x0, y0, x1, y1, r):
        cx, cy = min(max(x, x0 + r), x1 - r), min(max(y, y0 + r), y1 - r)
        return x0 <= x <= x1 and y0 <= y <= y1 and (x - cx) ** 2 + (y - cy) ** 2 <= r * r

    def colour(x, y):
        if (x - 16) ** 2 + (y - 17.25) ** 2 <= 3.25 ** 2:
            return amber
        return white if rounded(x, y, 7, 6, 12, 26, .9) or rounded(x, y, 20, 14, 25, 26, .9) else lapis

    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            hit = [colour(x, y) for i in range(n) for j in range(n) for x, y in [((px + (i + .5) / n) * k, (py + (j + .5) / n) * k)] if rounded(x, y, 0, 0, 32, 32, 7.4)]
            row += bytes(round(sum(c[q] for c in hit) / len(hit)) if hit else 0 for q in range(3)) + bytes([round(255 * len(hit) / n / n)])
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
