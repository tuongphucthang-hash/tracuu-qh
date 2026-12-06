# Ghép src/*.js|css + Leaflet thành index.html (một tệp) cho bản GitHub (dữ liệu khóa bằng mật khẩu)
import shutil, re, os
from common import TOOLS, REPO, die

def ver(key):
    """Mã phiên bản tệp dữ liệu, giống hashStr() trong app.js (FNV-1a 32 bit, viết cơ số 36)."""
    h = 2166136261
    for ch in key: h = ((h ^ ord(ch)) * 16777619) & 0xffffffff
    d = '0123456789abcdefghijklmnopqrstuvwxyz'; o = ''
    while True:
        o = d[h % 36] + o; h //= 36
        if not h: return o


def build(out=None):
    S = f'{TOOLS}/src/'; LF = f'{TOOLS}/node/node_modules/leaflet/dist/'
    if not os.path.exists(LF + 'leaflet.js'): die('chưa cài Leaflet: chạy  python3 tools/qh.py setup')
    tpl = open(S + 'index.tpl.html', encoding='utf-8').read()
    lcss = re.sub(r'url\(images/[^)]+\)', 'none', open(LF + 'leaflet.css', encoding='utf-8').read())
    rep = {'/*LEAFLET_CSS*/': lcss, '/*APP_CSS*/': open(S + 'app.css', encoding='utf-8').read(),
           '/*LEAFLET_JS*/': open(LF + 'leaflet.js', encoding='utf-8').read().replace('//# sourceMappingURL=leaflet.js.map', ''),
           '/*GEO_JS*/': open(S + 'geo.js', encoding='utf-8').read(), '/*CADCONV_JS*/': open(S + 'cadconv.js', encoding='utf-8').read(),
           '/*APP_JS*/': open(S + 'app.js', encoding='utf-8').read()}
    for k, v in rep.items():
        if k not in tpl: die('mẫu trang thiếu chỗ chèn ' + k)
        tpl = tpl.replace(k, v)
    if '</script' in rep['/*APP_JS*/'] or '</script' in rep['/*CADCONV_JS*/']: die('mã có chuỗi </script, sẽ làm hỏng trang')
    # tải sẵn chỉ mục các lớp CAD đang dùng ngay khi trang bắt đầu mở (song song với lúc dựng trang, mở khóa)
    try:
        from common import catalog
        # đường dẫn tải trước phải trùng hệt đường dẫn trang gọi (kèm ?v= theo khóa lớp), không thì tải hai lần
        pre = ''.join(f'<link rel="preload" href="{c["dir"]}.bin{"?v=" + ver(c["key"]) if c.get("key") else ""}" as="fetch" crossorigin="anonymous">' for c in catalog()['layers'] if c.get('kind') == 'cad' and not c.get('off'))
    except Exception: pre = ''
    tpl = tpl.replace('<!--PRELOAD-->', pre)
    html = tpl.replace('<title>Tra cứu quy hoạch</title>', '<title>Tra cứu quy hoạch Hà Nội</title>').replace('/*ENV*/', "window.QH_ENV='host';")
    out = out or f'{REPO}/index.html'
    open(out, 'w', encoding='utf-8').write(html)
    if out is None or os.path.dirname(os.path.abspath(out)) == os.path.abspath(REPO):
        shutil.copyfile(S + 'sw.js', os.path.join(REPO, 'sw.js'))   # bộ nhớ đệm dữ liệu trên máy người xem
    return out, len(html)
