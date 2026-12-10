"""Makes fonts/unbounded-<subset>-<weight>.woff2: static Unbounded weights with overlapping contours removed.

The variable font draws some letters from overlapping shapes; with -webkit-text-stroke (the outline headings of the
landing) the overlaps show as lines inside the letters. Source: the variable woff2 files of @fontsource-variable/unbounded
(npm pack @fontsource-variable/unbounded). Needs: pip install fonttools brotli skia-pathops
Run: python3 tools/landing/fonts.py <folder with unbounded-{cyrillic,latin}-wght-normal.woff2>
"""
import os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.ttLib.removeOverlaps import removeOverlaps

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'fonts')
os.makedirs(out, exist_ok=True)
for sub in ('cyrillic', 'latin'):
    for w in (600, 700, 800, 900):
        f = instancer.instantiateVariableFont(TTFont(os.path.join(src, f'unbounded-{sub}-wght-normal.woff2')), {'wght': w})
        removeOverlaps(f)
        f.flavor = 'woff2'
        f.save(os.path.join(out, f'unbounded-{sub}-{w}.woff2'))
        print(sub, w)
