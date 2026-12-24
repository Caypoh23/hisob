# Pictures of Hisob for the README and for design reviews: the site and the cabinet on the invented shop of tests/cabinet/mock.py.
#   python3 tools/brand/preview.py            → brand/preview/{site,home,goods,finance,phone}.webp (logo.webp is made by hand)
# One of them: python3 tools/brand/preview.py site. Needs python3 with playwright and pillow. Real shops never get into these pictures.
import os, subprocess, sys, time, urllib.request
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); OUT = os.path.join(ROOT, 'brand', 'preview')
PORT = os.environ.get('PORT', '8795'); B = f'http://127.0.0.1:{PORT}/'
SHOTS = [('site', '', 'light', 1440, 900), ('home', 'app.html#home', 'light', 1440, 900), ('goods', 'app.html#products', 'dark', 1440, 900), ('finance', 'app.html#finance', 'light', 1440, 900), ('phone', 'app.html#home', 'light', 390, 844)]

mock = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tests', 'cabinet', 'mock.py')], env={**os.environ, 'PORT': PORT, 'MOCK_DUMP': '0'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try: urllib.request.urlopen(B + 'app.html'); break
        except OSError: time.sleep(0.25)
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for name, page, theme, w, h in SHOTS:
            if sys.argv[1:] and name not in sys.argv[1:]: continue
            small = w < 700; c = br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if small else 1, is_mobile=small, has_touch=small, color_scheme=theme, timezone_id='Asia/Tashkent')
            if page: c.add_init_script(f"localStorage.setItem('hisob.token','ring-key');localStorage.setItem('hisob.theme','{theme}')")
            c.add_init_script('window.hisobSoft3d = true')  # the 3D abacus of the site is drawn here without a graphics card
            p = c.new_page(); p.goto(B + page)
            if page: p.wait_for_function("!document.querySelector('.skel') && document.querySelector('.card')", timeout=60000)
            p.wait_for_timeout(2500 if page else 6000); png = os.path.join(OUT, name + '.png'); p.screenshot(path=png); c.close()
            im = Image.open(png).convert('RGB'); im.save(png[:-3] + 'webp', quality=84, method=6); os.remove(png); print(name, im.size, os.path.getsize(png[:-3] + 'webp') // 1024, 'KB')
        br.close()
finally:
    mock.terminate()
