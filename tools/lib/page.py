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
    # Đoạn mã chạy ngay đầu trang (trước khi tải xong ~0,5 MB mã trang):
    #  - tải sẵn chỉ mục các lớp CAD người xem đang BẬT (theo trạng thái lưu trong trình duyệt; lớp tắt chỉ tải khi bật — không tranh đường mạng);
    #  - tải sẵn các ô bản đồ nền (vệ tinh…) của khung nhìn lần trước, để nền hiện ngay khi trang dựng xong.
    #  - gửi luôn yêu cầu danh sách lớp và tệp khóa (trước đây chờ đọc xong ~0,5 MB mã trang mới gửi).
    # Kết quả để trong window.__QH_PRE, app.js (preFetch) lấy dùng lại; không dùng <link rel=preload> vì Safari vẫn tải lại lần nữa.
    # Đường dẫn phải trùng hệt đường dẫn trang gọi (chỉ mục kèm ?v= theo khóa lớp; ô nền theo mẫu trong BASES của app.js), không thì tải hai lần.
    try:
        import json as _j
        from common import catalog
        idx = [[c['id'], f'{c["dir"]}.bin' + ('?v=' + ver(c['key']) if c.get('key') else ''), c.get('visible') is not False]
               for c in catalog()['layers'] if c.get('kind') == 'cad' and not c.get('off')]
        bases = {m.group(1): [m.group(2), m.group(3) or 'abc', int(m.group(4))]
                 for m in re.finditer(r"\{ id: '(\w+)'[^\n]*?url: '([^']+)'(?:, sub: '(\w+)')?, max: (\d+)", rep['/*APP_JS*/'])}
        js = r"""(function(P,B){var g=function(k){try{var v=localStorage.getItem('tcqh:'+k);return v==null?null:JSON.parse(v)}catch(e){return null}};
var R=window.__QH_PRE={},q=function(u,o){try{(R[u]=fetch(u,o)).catch(function(){})}catch(e){}};
try{q('data/layers.json',{cache:'no-cache'});q('data/key.json');P.forEach(function(p){var s=g('lay:'+p[0]);if(s&&s.visible!=null?s.visible:p[2])q(p[1]);});
var b=B[g('base')||'ghy'],vw=g('view')||{c:[21.0285,105.8542],z:11};if(!b||!vw.c)return;
var z=Math.max(0,Math.min(b[2],Math.round(vw.z))),sc=Math.pow(2,z-vw.z),n=Math.pow(2,z),S=256*n,x=(vw.c[1]+180)/360*S,sy=Math.sin(vw.c[0]*Math.PI/180),y=(0.5-Math.log((1+sy)/(1-sy))/(4*Math.PI))*S,hx=innerWidth*sc/2,hy=innerHeight*sc/2,T=[];
for(var i=Math.floor((x-hx)/256);i<=Math.floor((x+hx)/256);i++)for(var j=Math.max(0,Math.floor((y-hy)/256));j<=Math.min(n-1,Math.floor((y+hy)/256));j++){var ii=((i%n)+n)%n;T.push([Math.pow(i+.5-x/256,2)+Math.pow(j+.5-y/256,2),b[0].replace('{s}',b[1][Math.abs(ii+j)%b[1].length]).replace('{x}',ii).replace('{y}',j).replace('{z}',z)]);}
if(T.length>150)return;T.sort(function(a,c){return a[0]-c[0]});window.__QH_BP=T.map(function(t){var im=new Image();im.src=t[1];return im;});}catch(e){}})(""" + _j.dumps(idx, ensure_ascii=False) + ',' + _j.dumps(bases, ensure_ascii=False) + ');'
        if '</' in js: die('đoạn tải sẵn có chuỗi </')
        pre = '<script>' + js + '</script>'
    except SystemExit: raise
    except Exception as e: print('  (không dựng được đoạn tải sẵn:', e, ')'); pre = ''
    tpl = tpl.replace('<!--PRELOAD-->', pre)
    html = tpl.replace('<title>Tra cứu quy hoạch</title>', '<title>Tra cứu quy hoạch Hà Nội</title>')
    # Mã bản trang (h = dấu nội dung, t = lúc dựng) ghi cả vào trang lẫn data/layers.json: trang đang mở (hay trang cũ
    # trình duyệt giữ trong bộ nhớ đệm) thấy danh sách lớp ghi bản mới hơn thì tự tải lại. Nội dung không đổi thì giữ mã cũ
    # (dựng lại trang y hệt không làm máy người xem phải tải lại).
    import hashlib, time, json as _j2
    from common import catalog, save_catalog
    main = out is None or os.path.dirname(os.path.abspath(out)) == os.path.abspath(REPO)
    h = hashlib.sha256(html.encode('utf-8')).hexdigest()[:12]
    cat = catalog(); pg = cat.get('page') or {}
    t = pg.get('t') if pg.get('h') == h else int(time.time())
    html = html.replace('/*ENV*/', "window.QH_ENV='host';window.QH_BUILD=" + _j2.dumps({'h': h, 't': t}) + ';')
    if main and pg != {'h': h, 't': t}: cat['page'] = {'h': h, 't': t}; save_catalog(cat)
    out = out or f'{REPO}/index.html'
    open(out, 'w', encoding='utf-8').write(html)
    if main:
        shutil.copyfile(S + 'sw.js', os.path.join(REPO, 'sw.js'))   # bộ nhớ đệm dữ liệu trên máy người xem
    return out, len(html)
