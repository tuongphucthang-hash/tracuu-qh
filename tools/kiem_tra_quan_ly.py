# Kiểm tra mục Quản lý lớp gốc (tools/src/quanly.js) từ đầu đến cuối, KHÔNG cần mật khẩu của trang và không đụng tới GitHub thật.
# Chạy: python3 tools/kiem_tra_quan_ly.py     → phải ra "KẾT QUẢ: ỔN". Chạy mỗi khi sửa quanly.js, phần cửa vào trong app.js, đoạn tải sẵn ở lib/page.py.
#
# Cách kiểm: dựng một TRANG THỬ trong thư mục tạm (index.html + quanly.js của bản đang sửa, khóa trang thử tự sinh, một danh sách lớp nhỏ)
# thành một kho git thật; lib/ghmock.py đóng vai GitHub (các lệnh API blob / tree / commit / ref ghi vào kho đó theo đúng luật của git,
# không đẩy đè) và phục vụ trang từ chính kho đó. Trình duyệt làm như người quản trị: nhập mã, thêm thử ranh từ bảng tọa độ, đăng lớp,
# tải lại xem, sửa, thay bản vẽ, gỡ, hoàn tác; có thêm kho đổi từ nơi khác, GitHub lỗi giữa chừng, mã chỉ đọc.
# GitHub thật chỉ khác ở chỗ không thử được từ máy dựng (lệnh ghi cần mã của chủ kho) — xem QUANLY.md mục "Chưa thử với GitHub thật".
import sys, os, json, base64, secrets, shutil, subprocess, tempfile, socket, gzip, struct, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, 'lib'))
import common, page
from common import Key, ec_priv, b64u
from playwright.sync_api import sync_playwright

R = []
def ok(name, cond, more=''):
    R.append((name, bool(cond))); print(('  ĐẠT  ' if cond else '✗ HỎNG ') + name + (f' — {more}' if more != '' else ''), flush=True)

def make_site(d):
    """Trang thử: khóa riêng (không liên quan khóa trang thật), danh sách lớp có 2 lớp giả kiểu dựng bằng công cụ (có thư mục gói) để thử gỡ / thay."""
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    from cryptography.hazmat.primitives import hashes
    page.build()
    for f in ('index.html', 'quanly.js', 'sw.js'): shutil.copy(os.path.join(common.REPO, f), d)
    os.makedirs(d + '/data/cu_a/c'); os.makedirs(d + '/data/cu_b/o/8'); os.makedirs(d + '/data/legend')
    salt = secrets.token_bytes(16); raw = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=1000).derive(b'thu-nghiem'); m = Key(raw)
    n = ec_priv(raw).public_key().public_numbers()
    kj = {'salt': base64.b64encode(salt).decode(), 'iter': 1000, 'check': base64.b64encode(m.enc(b'tracuu-qh-ok')).decode(), 'pub': {'x': b64u(n.x.to_bytes(32, 'big')), 'y': b64u(n.y.to_bytes(32, 'big'))}}
    json.dump(kj, open(d + '/data/key.json', 'w'))
    old = common.REPO; common.REPO = d
    try:
        L = []
        for i, name in (('cu_a', 'Lớp cũ A'), ('cu_b', 'Lớp cũ B')):
            k = Key(); open(f'{d}/data/{i}.bin', 'wb').write(k.enc(b'chi muc gia')); open(f'{d}/data/{i}/{"c/p0_0.bin" if i == "cu_a" else "o/8/p0_0.bin"}', 'wb').write(k.enc(b'goi gia'))
            L.append({'id': i, 'kind': 'cad', 'dir': 'data/' + i, 'name': name, 'sub': 'lớp giả để thử', 'z': 6, 'visible': False, 'opacity': 1.0, 'key': common.wrap(k), 'group': 'Nhóm thử', 'ovr': {'z0': 8, 'z1': 14}})
        open(d + '/data/legend/chung.bin', 'wb').write(b'x')
        cat = json.load(open(os.path.join(old, 'data/layers.json'))); common.save_catalog({'v': 1, 'layers': L, 'page': cat.get('page')})
    finally: common.REPO = old
    g = lambda *a: subprocess.run(['git', '-C', d] + list(a), check=True, capture_output=True)
    g('init', '-q', '-b', 'main', '.'); g('config', 'user.name', 'Thu'); g('config', 'user.email', 'thu@example.invalid'); g('config', 'core.autocrlf', 'false'); g('add', '-A'); g('commit', '-q', '-m', 'Ban dau')
    return kj, m

def port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def main():
    d = tempfile.mkdtemp(prefix='qlthu_'); kj, m = make_site(d)
    git = lambda *a: subprocess.run(['git', '-C', d] + list(a), capture_output=True, text=True).stdout
    cat = lambda: json.loads(git('show', 'main:data/layers.json')); lay = lambda i: next((x for x in cat()['layers'] if x['id'] == i), None)
    names = lambda: set(git('ls-tree', '--name-only', 'main', 'data/').split())
    pa, ps = port(), port(); api, site = f'http://127.0.0.1:{pa}', f'http://127.0.0.1:{ps}/'
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, 'lib', 'ghmock.py'), d, str(pa), str(ps)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT); srv.stdout.readline()
    ctl = lambda **kw: json.loads(urllib.request.urlopen(api + '/__ctl?' + '&'.join(f'{k}={urllib.request.quote(str(v))}' for k, v in kw.items())).read())
    def unwrap(w):   # mở bọc khóa lớp bằng khóa bí mật của trang thử (như trình duyệt của người xem)
        from cryptography.hazmat.primitives.asymmetric import ec
        u = base64.b64decode(w); eph = u[:65]; pk = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), eph)
        return Key(common._kek(ec_priv(m.raw).exchange(ec.ECDH(), pk), eph).dec(u[65:]))
    def header(c):
        enc = subprocess.run(['git', '-C', d, 'show', f'main:{c["dir"]}.bin'], capture_output=True).stdout
        raw = gzip.decompress(unwrap(c['key']).dec(enc)); hl = struct.unpack('<I', raw[:4])[0]; return json.loads(raw[4:4 + hl])
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(); ctx = b.new_context(viewport={'width': 1366, 'height': 768})
            ctx.add_init_script('window.__QH_GH=' + json.dumps({'api': api, 'owner': 'o', 'repo': 'r', 'branch': 'main'}) + ';try{localStorage.setItem("tcqh:base",\'"none"\');localStorage.setItem(%s,%s)}catch(e){}' % (json.dumps('tcqh:key:' + kj['salt']), json.dumps(json.dumps(base64.b64encode(m.raw).decode()))))
            pg = ctx.new_page(); pg.set_default_timeout(30000); ev = pg.evaluate; log = []; auth = []
            pg.on('pageerror', lambda e: log.append('LỖI ' + str(e)[:300]))
            ctx.on('request', lambda r: auth.append(r.url) if 'authorization' in {k.lower() for k in r.headers} else None)
            ready = lambda: pg.wait_for_function('() => window.__QH && window.__QH.ready', timeout=120000)
            def open_ql():
                if not pg.query_selector('#qlBox'): ev("()=>{ if (location.hash === '#quanly') window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = '#quanly'; }")
                pg.wait_for_selector('#qlBox .ql-tabs, #qlBox #qlTok')
            def close_ql():
                if pg.query_selector('#qlBox'): pg.click('#qlBox [data-q=close]'); pg.wait_for_selector('#qlBox', state='detached')
            def paste(name, dx, w, h):   # thêm thử một ranh từ bảng tọa độ (không cần tệp CAD)
                close_ql(); n0 = ev("()=>window.__QH.layers.length")
                pts = ev("([dx,w,h])=>{const o=Geo.fromWGS(Geo.HN,21.0285,105.8542);return [[0,0],[w,0],[w,h],[0,h]].map(([a,b],i)=>(i+1)+' '+(o[1]+b).toFixed(3)+' '+(o[0]+dx+a).toFixed(3)).join('\\n')}", [dx, w, h])
                if ev("()=>innerWidth>760 && document.body.classList.contains('nopanel')"): pg.click('#btnPanel')
                pg.click('#btnPaste'); pg.wait_for_selector('#dlg.on #ptT'); pg.fill('#ptT', pts); pg.fill('#ptN', name); pg.wait_for_timeout(150); pg.click('#ptOk')
                pg.wait_for_function("(n)=>window.__QH.layers.length>n", arg=n0); pg.wait_for_timeout(300); return ev("()=>window.__QH.layers[window.__QH.layers.length-1].id")
            def publish(wait=True):
                pg.click('#qlBox [data-q=go]'); pg.click('#dlg.on button[data-r="ok"]')
                if not wait: return
                pg.wait_for_function("()=>!QHQuanLy.state.busy && QHQuanLy.state.ops.length===0 && !document.querySelector('#dlg.on')", timeout=60000); pg.wait_for_function("()=>QHQuanLy.state.deploy && QHQuanLy.state.deploy.done", timeout=40000)
            def reload(): pg.goto(site); ready(); pg.reload(); ready()

            pg.goto(site + '#quanly'); ready(); pg.wait_for_selector('#qlBox #qlTok')
            pg.fill('#qlTok', 'sai'); pg.click('[data-q=connect]'); pg.wait_for_selector('#qlBox .ql-note.err'); ok('mã sai: báo lỗi', 'không đúng' in pg.inner_text('#qlBox .ql-note.err'))
            pg.fill('#qlTok', 'ro-token'); pg.click('[data-q=connect]'); pg.wait_for_selector('#qlBox .ql-note.err'); ok('mã chỉ đọc: báo thiếu quyền ghi, không lưu mã', 'quyền ghi' in pg.inner_text('#qlBox .ql-note.err') and not ev("()=>localStorage.getItem('tcqh:ghtok')"))
            pg.fill('#qlTok', 'good-token'); pg.click('[data-q=connect]'); pg.wait_for_selector('#qlBox .ql-tabs')
            ok('mã đúng: đọc được danh sách lớp; ghi lại chưa sửa giống hệt từng byte', ev("()=>{const S=QHQuanLy.state;return S.cat0.layers.length===2 && QHQuanLy._t.catText(S.cat0,S.raw)===S.text0}"))
            a = paste('Ranh thử A', 0, 100, 60); bb = paste('Ranh thử B', 300, 40, 40)
            open_ql(); pg.click('[data-q=tab][data-id=them]'); pg.click(f'[data-q=pub][data-id="{a}"]'); pg.wait_for_selector('#qlForm'); pg.fill('#qlN', 'Lớp mới A'); pg.locator('#qlForm details summary').click(); pg.fill('#qlId', 'moi_a'); pg.click('#qlForm [data-k=ok]')
            h0 = git('rev-parse', 'main').strip(); ok('thêm vào danh sách chờ: chưa ghi gì lên kho', ev("()=>QHQuanLy.state.ops.length") == 1)
            publish(); e = lay('moi_a'); ch = sorted(x for x in git('diff', '--name-status', 'HEAD~1', 'HEAD').split('\n') if x)
            ok('đăng lớp: một lần ghi, chỉ thêm tệp lớp và sửa danh sách lớp', ch == ['A\tdata/moi_a.bin', 'M\tdata/layers.json'] and git('log', '-1', '--format=%s', 'main').startswith('[Quản lý] Đăng lớp mới'), ch)
            hd = header(e); ok('tệp lớp: mở bằng khóa của trang được, đúng 1 vùng 1 đường', hd['nP'] == 1 and hd['nL'] == 1 and hd.get('enc') == 'vd1' and e['visible'] is False and e['ql']['src'] == 'Bảng tọa độ')
            old = common.REPO; common.REPO = d
            try: git('reset', '--hard', '-q', 'main'); t0 = open(d + '/data/layers.json', encoding='utf-8').read(); common.save_catalog(common.catalog()); ok('công cụ Python ghi lại danh sách lớp: không đổi chữ nào', open(d + '/data/layers.json', encoding='utf-8').read() == t0)
            finally: common.REPO = old; git('checkout', '-q', '--', 'data/layers.json')
            reload(); ev("()=>window.__QH.show('moi_a',true)"); pg.wait_for_function("()=>{const l=window.__QH.layers.find(l=>l.id==='moi_a');return l&&l.kind==='vector'}")
            ok('tải lại trang: lớp mới là lớp gốc, mở được', ev("()=>{const l=window.__QH.layers.find(l=>l.id==='moi_a');return l.builtIn && l.vd.h.nP===1 && !l.tile}"))
            open_ql(); pg.click('[data-q=edit][data-id=moi_a]'); pg.wait_for_selector('#qlForm'); pg.fill('#qlN', 'Lớp mới A (đổi tên)'); pg.check('#qlV'); pg.click('#qlForm [data-k=ok]'); publish()
            ok('sửa thông tin: chỉ đổi danh sách lớp', lay('moi_a')['name'] == 'Lớp mới A (đổi tên)' and 'visible' not in lay('moi_a') and git('diff', '--name-only', 'HEAD~1', 'HEAD').split() == ['data/layers.json'])
            reload(); ok('tải lại: tên mới hiện dù máy đã lưu trạng thái lớp; lớp bật sẵn', ev("()=>{const l=window.__QH.layers.find(l=>l.id==='moi_a');return l.name==='Lớp mới A (đổi tên)' && l.visible}"))
            k0 = lay('cu_a')['key']; open_ql(); pg.click('[data-q=edit][data-id=cu_a]'); pg.wait_for_selector('#qlForm'); pg.click('#qlForm [data-k=rep]'); pg.wait_for_selector('.ql-pick'); pg.check(f'input[name=qlR][value="{bb}"]'); pg.click('#dlg.on button[data-r="ok"]'); pg.wait_for_selector('#qlBox .ql-pend'); publish()
            e = lay('cu_a'); nm = names(); ok('thay bản vẽ lớp dựng bằng công cụ: khóa mới, bỏ thư mục gói cũ và thiết lập ảnh tổng quan, giữ tên / nhóm', e['key'] != k0 and 'ovr' not in e and e['name'] == 'Lớp cũ A' and 'data/cu_a' not in nm and 'data/cu_a.bin' in nm and 'data/cu_b' in nm and header(e)['nP'] == 1, sorted(nm))
            tree0 = git('rev-parse', 'main^{tree}').strip(); pg.click('[data-q=edit][data-id=cu_b]'); pg.wait_for_selector('#qlForm'); pg.click('#qlForm [data-k=del]'); pg.click('#dlg.on button[data-r="ok"]'); pg.wait_for_selector('#qlBox .ql-row.del'); publish(); nm = names()
            ok('gỡ lớp: mất khỏi danh sách, gỡ cả tệp và thư mục dữ liệu; tệp khác còn nguyên', not lay('cu_b') and 'data/cu_b' not in nm and 'data/cu_b.bin' not in nm and {'data/key.json', 'data/legend', 'data/moi_a.bin', 'data/cu_a.bin'} <= nm, sorted(nm))
            pg.click('[data-q=tab][data-id=su]'); pg.wait_for_selector('[data-q=undo]:not([disabled])'); pg.click('[data-q=undo]'); pg.click('#dlg.on button[data-r="ok"]'); pg.wait_for_function("()=>!QHQuanLy.state.busy && QHQuanLy.state.head.msg.includes('Hoàn tác')", timeout=60000)
            ok('hoàn tác: kho về đúng như trước lần gỡ (cùng mã cây thư mục)', git('rev-parse', 'main^{tree}').strip() == tree0 and lay('cu_b') is not None)
            pg.click('[data-q=tab][data-id=lop]'); pg.click('[data-q=edit][data-id=cu_b]'); pg.wait_for_selector('#qlForm'); pg.fill('#qlS', 'mô tả mới'); pg.click('#qlForm [data-k=ok]')
            ctl(push='lan ghi tu noi khac'); ext = git('rev-parse', 'main').strip(); publish(False); pg.wait_for_selector('#dlg.on h3:has-text("Kho vừa có thay đổi")'); pg.click('#dlg.on button[data-r="x"]')
            ok('kho đổi từ nơi khác: dừng, không ghi đè, giữ thay đổi chờ', git('rev-parse', 'main').strip() == ext and ev("()=>QHQuanLy.state.ops.length") == 1)
            ctl(fail='git/commits:500'); h1 = git('rev-parse', 'main').strip(); publish(False); pg.wait_for_selector('#dlg.on h3:has-text("Chưa đăng được")'); pg.click('#dlg.on button[data-r="x"]'); pg.wait_for_function("()=>!QHQuanLy.state.busy")
            ok('GitHub lỗi giữa chừng: trang không đổi, thay đổi vẫn chờ', git('rev-parse', 'main').strip() == h1 and ev("()=>QHQuanLy.state.ops.length") == 1)
            publish(); ok('đăng lại: ghi nối tiếp, không đẩy đè', git('rev-parse', 'main~1').strip() == ext and lay('cu_b')['sub'] == 'mô tả mới' and not any(l[0] == 'FORCE' for l in ctl()['log']))
            pg.click('[data-q=tab][data-id=lop]'); pg.click('[data-q=edit][data-id=cu_b]'); pg.wait_for_selector('#qlForm'); pg.select_option('#qlSet', '__new'); pg.fill('#qlNsN', 'QHC xã'); pg.select_option('#qlNsL', 'qhc'); pg.select_option('#qlC', 'd'); pg.fill('#qlSh', 'Cũ B'); pg.click('#qlForm [data-k=ok]'); publish()
            reload(); ok('bộ QHC xã mới: lớp nằm ở dòng cực đã chọn', lay('cu_b')['cuc'] == 'd' and ev("()=>[...document.querySelectorAll('#layers .cuc')].map(r=>r.dataset.c+':'+[...r.querySelectorAll('.kid')].map(k=>k.innerText)).join()") == 'd:Cũ B')
            sid = lay('cu_b')['set']; open_ql(); pg.click('[data-q=edit][data-id=cu_a]'); pg.wait_for_selector('#qlForm'); pg.select_option('#qlSet', sid); c1 = pg.input_value('#qlC'); pg.select_option('#qlC', ''); c2 = pg.input_value('#qlC'); pg.select_option('#qlC', 'tt'); pg.fill('#qlSh', 'Cũ A'); pg.click('#qlForm [data-k=ok]'); publish()
            ok('chuyển lớp vào bộ theo cực: chọn sẵn cực của bộ, đổi cực khác được', (c1, c2) == ('d', '') and lay('cu_a')['cuc'] == 'tt')
            ok('ngoài thư mục data không tệp nào bị đổi', git('diff', '--name-only', git('rev-list', '--max-parents=0', 'main').strip(), 'main', '--', '.', ':!data').strip() == '')
            ok('mã truy cập chỉ gửi tới địa chỉ API của kho', auth and all(u.startswith(api + '/repos/o/r') for u in auth), len(auth))
            pg.click('[data-q=forget]'); pg.wait_for_selector('#qlBox #qlTok'); ok('quên mã: xóa khỏi máy', not ev("()=>localStorage.getItem('tcqh:ghtok')||sessionStorage.getItem('tcqh:ghtok')"))
            ok('trang không báo lỗi', not log, log[:3]); b.close()
    finally:
        srv.terminate(); shutil.rmtree(d, ignore_errors=True)
    bad = [n for n, c in R if not c]; print('\nKẾT QUẢ: ' + ('ỔN' if not bad else f'{len(bad)} mục hỏng — ' + '; '.join(bad)) + f' ({len(R) - len(bad)}/{len(R)})'); return not bad

if __name__ == '__main__': sys.exit(0 if main() else 1)
