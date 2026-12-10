"""Merge the light and dark landing designs into one page that follows the theme.

The two design files (Landing3L = light, Landing3 = dark) have the same markup; only colours differ. Every colour that
differs becomes a CSS variable with its light and dark value. SVG presentation attributes (fill, stroke, stop-color)
don't accept var(), so those move into the element's style.
"""
import re

COLOR = r'#[0-9A-Fa-f]{3,8}\b|rgba?\([^)]*\)'
TOK = re.compile(COLOR + r'|[^#r]+|.', re.S)


def tokens(s):
    return TOK.findall(s)


def merge(light, dark):
    a, b = tokens(light), tokens(dark)
    if len(a) != len(b):
        raise SystemExit(f'designs are not aligned: {len(a)} vs {len(b)} tokens')
    names, out = {}, []
    for x, y in zip(a, b):
        if x != y:
            if not (re.fullmatch(COLOR, x) and re.fullmatch(COLOR, y)):
                raise SystemExit(f'non-colour difference: {x[:60]!r} vs {y[:60]!r}')
            norm = lambda c: c.upper() if c.startswith('#') else c
            key = (norm(x), norm(y))
            if key not in names:
                names[key] = f'--k{len(names)}'
            out.append(f'var({names[key]})')
        else:
            out.append(x)
    html = ''.join(out)

    # SVG attributes → style properties (var() works only in CSS)
    def fix_tag(m):
        tag = m.group(0)
        moved = []
        def take(a):
            moved.append(f'{a.group(1)}: {a.group(2)}')
            return ''
        tag2 = re.sub(r'\s(fill|stroke|stop-color)="(var\(--k\d+\))"', take, tag)
        if not moved:
            return tag
        if re.search(r'\sstyle="', tag2):
            return re.sub(r'\sstyle="', lambda s: ' style="' + '; '.join(moved) + '; ', tag2, count=1)
        return re.sub(r'(/?>)$', lambda e: f' style="{"; ".join(moved)}"{e.group(1)}', tag2, count=1)
    html = re.sub(r'<[a-zA-Z][^<>]*>', fix_tag, html)

    light_css = ';'.join(f'{v}:{k[0]}' for k, v in names.items())
    dark_css = ';'.join(f'{v}:{k[1]}' for k, v in names.items())
    css = (f':root{{{light_css}}}\n'
           f':root[data-theme=dark]{{{dark_css}}}\n'
           f'@media (prefers-color-scheme: dark){{:root:not([data-theme=light]){{{dark_css}}}}}\n')
    return html, css, names


if __name__ == '__main__':
    import sys
    h, c, n = merge(open(sys.argv[1]).read(), open(sys.argv[2]).read())
    print(len(n), 'variables;', len(h), 'chars')
