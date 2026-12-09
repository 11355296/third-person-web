#!/usr/bin/env python3
"""把 vite dist 打成一个单 HTML：内联 js/css，并把相对资源转 base64 data URI。"""
import base64, mimetypes, os, re, sys

dist = sys.argv[1] if len(sys.argv) > 1 else '/tmp/tpmc-build/dist'
out  = sys.argv[2] if len(sys.argv) > 2 else '/tmp/tpmc-single.html'

html = open(os.path.join(dist, 'index.html'), encoding='utf-8').read()

def read_asset(rel):
    p = os.path.join(dist, rel)
    if not os.path.exists(p):
        return None
    return open(p, 'rb').read()

def to_data_uri(rel):
    data = read_asset(rel)
    if data is None:
        return None
    mime = mimetypes.guess_type(rel)[0] or 'application/octet-stream'
    return f'data:{mime};base64,' + base64.b64encode(data).decode()

# 1) 内联 <script src="...">
def inline_script(m):
    src = m.group(1)
    data = read_asset(src.lstrip('/'))
    if data is None:
        return m.group(0)
    return '<script type="module">' + data.decode('utf-8', 'replace').replace('</script>', '<\\/script>') + '</script>'

html = re.sub(r'<script[^>]*\bsrc="([^"]+)"[^>]*></script>', inline_script, html)

# 2) 内联 <link rel=stylesheet href="...">
def inline_css(m):
    href = m.group(1)
    data = read_asset(href.lstrip('/'))
    if data is None:
        return m.group(0)
    return '<style>' + data.decode('utf-8', 'replace') + '</style>'

html = re.sub(r'<link[^>]*\bhref="([^"]+\.css)"[^>]*>', inline_css, html)

# 3) js/css 内部引用的相对资源 → data URI（比如 url(/assets/xxx.png) 或 import.meta.url 资源）
#    把 assets/ 下所有文件路径替换成 data URI（按文件名逐一替换）
def replace_asset_refs(text):
    for root, dirs, files in os.walk(dist):
        for f in files:
            rel = os.path.relpath(os.path.join(root, f), dist).replace(os.sep, '/')
            full = os.path.join(root, f)
            try:
                if os.path.getsize(full) > 64 * 1024 * 1024:
                    continue
                uri = to_data_uri(rel)
                if uri is None:
                    continue
                for ref in ('/' + rel, rel):  # 先长（带斜杠）后短，避免 "/data:" 前缀残留
                    if ref in text:
                        text = text.replace(ref, uri)
            except Exception:
                pass
    return text

html = replace_asset_refs(html)

# 清理替换残留的前缀："/data:" -> "data:"，"/.data:" -> "data:"
import re as _re
html = _re.sub(r'(["\'(\s])\.?/?\.?data:', r'\1data:', html)

open(out, 'w', encoding='utf-8').write(html)
print('wrote', out, len(html), 'bytes')
