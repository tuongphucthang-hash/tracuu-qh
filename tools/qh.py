#!/usr/bin/env python3
"""Công cụ cập nhật trang Tra cứu quy hoạch (bản GitHub Pages, dữ liệu khóa bằng mật khẩu).

  python3 tools/qh.py setup                       cài thư viện, kiểm tra công cụ
  python3 tools/qh.py list                        xem danh sách lớp
  python3 tools/qh.py page                        dựng lại index.html từ tools/src (khi sửa giao diện)
  python3 tools/qh.py cad BAN_VE.dwg --id moi     thay/thêm lớp CAD (DWG, DXF)
  python3 tools/qh.py raster ANH... --id ten      thêm/thay lớp ảnh, cắt sẵn thành ô bản đồ chuẩn web (KMZ, GeoTIFF, ảnh + world file / điểm khống chế, PDF)
  python3 tools/qh.py legend --id ten ANH.jpg     gắn chú giải
  python3 tools/qh.py edit --id ten [--name …]    sửa tên, mô tả, thứ tự, độ đậm, bật/tắt mặc định
  python3 tools/qh.py remove --id ten             gỡ lớp (xóa dữ liệu của lớp khỏi kho)
  python3 tools/qh.py danso SO_DAN.json           thay số dân theo cực (định dạng: tools/src/app.js, mục Dân số)
  python3 tools/qh.py base add|remove …           nền bản đồ dạng ô XYZ (đường dẫn máy chủ ảnh)
  python3 tools/qh.py check [--view lat,lng,z] [--show id,…] [--shot anh.png]
                                                  mở trang bằng trình duyệt không giao diện để kiểm tra
Không cần mật khẩu để thêm/thay lớp: mỗi lớp có khóa riêng, bọc bằng khóa công khai trong data/key.json.
Nếu phiên có mật khẩu (biến QH_PW hoặc tệp /tmp/qh_pw.txt — không bao giờ đưa vào kho) thì check mở được cả lớp cũ.
"""
import os, sys, json, argparse, subprocess, shutil
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
import common as C


def cmd_setup(a):
    need = []
    for mod, pipn in (('cryptography', 'cryptography'), ('numpy', 'numpy'), ('PIL', 'pillow>=11.3'), ('playwright', 'playwright'), ('shapely', 'shapely'), ('scipy', 'scipy'), ('matplotlib', 'matplotlib')):
        try: __import__(mod)
        except ImportError: need.append(pipn)
    if need: subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--break-system-packages', *need], check=True)
    from PIL import features
    if not features.check('avif'):
        subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--break-system-packages', '-U', 'pillow>=11.3'], check=True)
        print('Đã nâng Pillow để ghi được AVIF — chạy lại setup một lần nữa.'); return
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw: pw.chromium.launch().close()
    except Exception:
        subprocess.run([sys.executable, '-m', 'playwright', 'install', '--with-deps', 'chromium'], check=False)
    node = os.path.join(C.TOOLS, 'node')
    if not os.path.exists(os.path.join(node, 'node_modules', 'leaflet')) or not os.path.exists(os.path.join(node, 'node_modules', '@mlightcad')):
        subprocess.run([shutil.which('npm') or 'npm', 'install', '--no-audit', '--no-fund', '--silent'], cwd=node, check=True)  # Windows: npm.cmd
    C.pub()
    print('Sẵn sàng:', C.REPO, '·', 'có mật khẩu (kiểm tra được mọi lớp)' if C.master() else 'không có mật khẩu (chỉ kiểm tra được lớp ghi trong phiên này — đủ dùng)')


def cmd_list(a):
    cat = C.catalog()
    print(f"{'mã':<14}{'loại':<8}{'z':>3}  {'mặc định':<9}{'tên'}")
    for c in cat['layers']:
        st = 'tắt' if c.get('off') else ('hiện' if c.get('visible', c['kind'] == 'cad') else 'ẩn')
        print(f"{c['id']:<14}{c['kind']:<8}{c.get('z', ''):>3}  {st:<9}{c.get('name', '')}  — {c.get('sub', '')}")
        p = os.path.join(C.REPO, c['dir'])
        if os.path.exists(p): print(f"{'':<14}dữ liệu {C.size_mb(p):.1f} MB  ({c['dir']})" + (f"  chú giải {c['legend']}" if c.get('legend') else ''))
        elif os.path.exists(p + '.bin'):   # lớp kiểu "một tệp" (đăng từ mục Quản lý trên trang): không có thư mục gói
            print(f"{'':<14}dữ liệu {os.path.getsize(p + '.bin') / 1e6:.2f} MB  ({c['dir']}.bin, một tệp" + (', đăng từ mục Quản lý' if c.get('ql') else '') + ')' + (f"  chú giải {c['legend']}" if c.get('legend') else ''))
    for b in cat.get('bases', []): print(f"nền: {b['id']} — {b['name']}  {b['url']}")


def cmd_page(a):
    import page
    out, n = page.build(); print('Đã dựng', out, f'({n / 1e3:.0f} KB)')


def _common_layer_args(a):
    return dict(name=a.name, sub=a.sub, z=a.z, opacity=a.opacity, visible=(False if a.hidden else (True if a.shown else None)))


def cmd_cad(a):
    import cad
    box = lambda t: [float(v) for v in t.split(',')]
    zone = None
    if a.bo_vung or a.chi_vung or a.doi:
        zone = {}
        if a.bo_vung: zone['drop'] = [box(t) for t in a.bo_vung]
        if a.chi_vung: zone['keep'] = box(a.chi_vung)
        if a.tru_vung: zone['out'] = [box(t) for t in a.tru_vung]
        if a.doi: zone['shift'] = box(a.doi)
    fix = []
    for t in a.sua_chu or []:
        if '=>' not in t: C.die('--sua-chu phải dạng "chữ cũ=>chữ mới"')
        fix.append(t.split('=>', 1))
    style = {}
    for t in a.net or []:   # "Lớp CAD=#màu,độ dày px[,vien]"
        lay, _, v = t.rpartition('='); v = [x.strip() for x in v.split(',')]
        if not lay or not v[0].startswith('#'): C.die('--net phải dạng "Lớp CAD=#rrggbb,1.6[,vien][,giunet]"')
        style[lay] = {'color': v[0], **({'px': float(v[1])} if len(v) > 1 and v[1] else {}), **({'halo': next((x.split(':', 1)[1] if ':' in x else True) for x in v[2:] if x.startswith('vien'))} if any(x.startswith('vien') for x in v[2:]) else {}), **({'keep_lt': True} if 'giunet' in v[2:] else {})}
    tstyle = {}
    for t in a.chu or []:   # "Lớp CAD=hệ số[,dam][,nhan|nhanto|vong][,mau:#rrggbb]"
        lay, _, v = t.rpartition('='); v = [x.strip() for x in v.split(',')]
        if not lay: C.die('--chu phải dạng "Lớp CAD=1.5,dam,nhan"')
        mau = next((x.split(':', 1)[1] for x in v[1:] if x.startswith('mau:')), None)
        tstyle[lay] = {**({'scale': float(v[0])} if v[0] else {}), **({'bold': True} if 'dam' in v[1:] else {}), **({'label': x for x in v[1:] if x in ('nhan', 'nhanto', 'vong')}), **({'color': mau} if mau else {})}
    hide = None
    if a.an_khung or a.giu_khung or a.khong_an:
        hide = {} if a.khong_an else {**({'boxes': [box(b) for b in a.an_khung]} if a.an_khung else {}), **({'keep': box(a.giu_khung)} if a.giu_khung else {})}
    fills = []
    for t in a.to_kin or []:   # "Lớp CAD của đường ranh|X,Y|#màu"
        q = t.split('|')
        if len(q) != 3: C.die('--to-kin phải dạng "Lớp ranh|X,Y|#màu"')
        fills.append({'line': q[0], 'at': [float(v) for v in q[1].split(',')], 'like': q[2]})
    cad.run(a.src, a.id, legend=a.legend, ovr=('auto' if a.ovr is None else a.ovr), skip=a.bo_lop, keep=a.khong_bo, zone=zone, nozone=a.khong_vung, fix=fix, nofix=a.khong_sua, only=a.chi_lop, style=style, fills=fills, tstyle=tstyle, nomask=(True if a.bo_nen_chu else None), nostyle=a.khong_net, hide=hide, **_common_layer_args(a))
    cmd_page(a)   # trang tải sẵn chỉ mục các lớp CAD: dựng lại cho khớp danh sách lớp


def cmd_raster(a):
    import raster
    raster.run(a.src, a.id, legend=a.legend_img, crs=a.crs, lon0=a.lon0, points=a.points, affine=a.affine, res=a.res,
               white=a.white, q=a.q, pdf_dpi=a.pdf_dpi, **_common_layer_args(a))


def cmd_legend(a):
    from PIL import Image
    import io
    cat = C.catalog(); c = C.find_layer(cat, a.id)
    if not c: C.die('không có lớp ' + a.id)
    C.set_legend(cat, c, a.img); C.save_catalog(cat); print('Đã gắn chú giải cho', a.id, '→', c['legend'])


def cmd_edit(a):
    cat = C.catalog(); c = C.find_layer(cat, a.id)
    if not c: C.die('không có lớp ' + a.id)
    for k in ('name', 'sub', 'z', 'opacity'):
        v = getattr(a, k)
        if v is not None: c[k] = v
    if a.hatch: c['hatch'] = a.hatch
    if a.hidden: c['visible'] = False
    if a.shown: c['visible'] = True
    if a.off: c['off'] = True
    if a.on: c.pop('off', None)
    if a.new_id:
        if C.find_layer(cat, a.new_id): C.die('đã có lớp ' + a.new_id)
        c['id'] = a.new_id
    C.save_catalog(cat); print(json.dumps(c, ensure_ascii=False))


def cmd_legcad(a):
    import cad
    cad.legend_from_cad(a.id)


def cmd_remove(a):
    cat = C.catalog(); c = C.find_layer(cat, a.id)
    if not c: C.die('không có lớp ' + a.id)
    cat['layers'] = [x for x in cat['layers'] if x['id'] != a.id]; C.save_catalog(cat); cmd_page(a)
    if not a.keep_data:
        d = os.path.join(C.REPO, c['dir'])
        if os.path.isdir(d): shutil.rmtree(d)
        if c['kind'] == 'cad' and os.path.exists(d + '.bin'): os.remove(d + '.bin')
        lg = c.get('legend') or ''
        if lg.startswith('data/legend/') and not any(x.get('legend') == lg for x in cat['layers']):
            f = os.path.join(C.REPO, lg.replace('.jpg', '.bin'))
            if os.path.exists(f): os.remove(f)
    print('Đã gỡ lớp', a.id)


def cmd_danso(a):
    d = json.load(open(a.src, encoding='utf-8'))
    codes = {'tt', 'b', 'd', 'n', 'ntn', 'tn', 't', 'tb', 'sh'}
    if not d.get('ngay') or not d.get('cuc') or set(d['cuc']) - codes: C.die('tệp cần có "ngay" và "cuc" (mã: ' + ' '.join(sorted(codes)) + ')')
    rel = 'data/danso.bin'; k = C.new_key(rel)
    C.write_enc(rel, json.dumps(d, ensure_ascii=False, separators=(',', ':')).encode(), k)
    cat = C.catalog(); cat['danso'] = {'f': rel, 'key': C.wrap(k), 'ngay': d['ngay']}; C.save_catalog(cat)
    print('Đã ghi', rel)


def cmd_base(a):
    cat = C.catalog(); bs = cat.setdefault('bases', [])
    if a.action == 'add':
        if not a.url or not a.name: C.die('cần --name và --url (dạng …/{z}/{x}/{y}.png)')
        bs[:] = [b for b in bs if b['id'] != a.id]
        b = {'id': a.id, 'name': a.name, 'url': a.url, 'max': a.max, 'attr': a.attr or ''}
        if a.subdomains: b['sub'] = a.subdomains
        if a.dark: b['dark'] = True
        bs.append(b)
    else: bs[:] = [b for b in bs if b['id'] != a.id]
    C.save_catalog(cat); print('Nền:', [b['id'] for b in bs])


def cmd_check(a):
    import browser, time
    cat = C.catalog(); m = C.master(); sk = C.session_keys()
    want = [c for c in cat['layers'] if not c.get('off')]
    can = [c['id'] for c in want if m or (c.get('key') and c['dir'] in sk)]
    skip = [c['id'] for c in want if c['id'] not in can]
    with browser.serve() as url, browser.page(url) as (pg, errors):
        got = pg.evaluate('() => window.__QH.layers.filter(l => l.builtIn).map(l => ({id: l.id, name: l.name, kind: l.kind, visible: l.visible}))')
        miss = [i for i in can if i not in [g['id'] for g in got]]
        for g in got: print(f"  ✓ {g['id']:<14}{g['kind']:<8}{'hiện' if g['visible'] else 'ẩn':<6}{g['name']}")
        # ảnh tổng quan dựng sẵn phải khớp cách hiển thị mặc định, lệch thì trang bỏ không dùng → vẽ trực tiếp, tải rất chậm
        bad_ovr = pg.evaluate('''() => window.__QH.layers.filter(l => l.tile && l.tile.ovr && l.tile.ovr.opt).map(l => { const was = l.visible; const ok = (function () { const o = l.tile.ovr.opt, h = l.vd.hidden;
          return o.hidden.length === h.length && o.hidden.every((v, i) => !!v === !!h[i]) && (l.hatchMode || 'cad') === o.mode && !!l.showText === !!o.text; })(); return ok ? null : l.id; }).filter(Boolean)''')
        if bad_ovr: errors.append('Ảnh tổng quan không khớp cách hiển thị mặc định (trang sẽ vẽ trực tiếp, rất chậm): ' + ', '.join(bad_ovr) + ' — dựng lại lớp bằng lệnh cad')
        if skip: print('  (không mở thử: ' + ', '.join(skip) + ' — phiên không có mật khẩu, lớp này không đổi nên không cần kiểm)')
        if a.only:
            for g in got: pg.evaluate(f"() => window.__QH.show({g['id']!r}, false)")
        if a.base: pg.evaluate(f'() => window.__QH.base({a.base!r})')
        if a.show:
            for i in a.show.split(','): pg.evaluate(f'() => window.__QH.show({i.strip()!r}, true)')
        if a.view:
            la, lo, z = [float(x) for x in a.view.split(',')]; pg.evaluate(f'() => window.__QH.view({la},{lo},{z})')
        if a.show or a.view or a.shot:
            time.sleep(0.5); browser.settle(pg); time.sleep(0.8)
        if a.shot: pg.screenshot(path=a.shot); print('  ảnh chụp:', a.shot)
        if a.identify:
            la, lo = [float(x) for x in a.identify.split(',')]
            pg.evaluate(f'() => window.__QH.identify(L.latLng({la},{lo}))'); time.sleep(2.5)
            print('  bảng thông tin:', pg.evaluate("() => (document.querySelector('#info') || document.body).innerText.slice(0, 300)").replace('\n', ' | '))
        stats = pg.evaluate('() => window.__QH.STATS'); print('  thống kê tải:', json.dumps(stats)[:300])
    errs = [e for e in errors if 'favicon' not in e and 'net::ERR_' not in e and (m or not ('OperationError' in e or 'Chưa có khóa' in e))]  # net::ERR_: ảnh nền bên ngoài bị chặn ở máy dựng
    if miss: print('THIẾU LỚP:', miss)
    if errs: print('LỖI TRANG:', *errs[:10], sep='\n  ')
    print('KẾT QUẢ:', 'ỔN' if not miss and not errs else 'CÓ VẤN ĐỀ')
    sys.exit(0 if not miss and not errs else 1)


def cmd_initkey(a):
    """Một lần: thêm khóa công khai vào data/key.json, tạo data/layers.json, chuyển chú giải lớp trình ra data/legend."""
    from cryptography.hazmat.primitives.asymmetric import ec
    m = C.master()
    if not m: C.die('cần mật khẩu trong ' + C.PW_FILE)
    kj = C.keyjson(); n = C.ec_priv(m.raw).public_key().public_numbers()
    kj['pub'] = {'x': C.b64u(n.x.to_bytes(32, 'big')), 'y': C.b64u(n.y.to_bytes(32, 'big'))}
    json.dump(kj, open(os.path.join(C.REPO, 'data/key.json'), 'w'))
    cat = C.catalog()
    old, new = 'data/qhtt_trinh/chu_giai', 'data/legend/qhtt_trinh'
    if os.path.exists(os.path.join(C.REPO, old + '.bin')):
        os.makedirs(os.path.join(C.REPO, 'data/legend'), exist_ok=True)
        os.replace(os.path.join(C.REPO, old + '.bin'), os.path.join(C.REPO, new + '.bin'))
    for c in cat['layers']:
        if c.get('legend') == old + '.jpg': c['legend'] = new + '.jpg'
    C.save_catalog(cat); print('Đã tạo khóa công khai và data/layers.json')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest='cmd', required=True)
    sp.add_parser('setup'); sp.add_parser('list'); sp.add_parser('page')

    def layer_opts(q):
        q.add_argument('--id', required=True, help='mã lớp: chữ thường không dấu, số, gạch dưới (vd qhpk_dong_anh)')
        q.add_argument('--name'); q.add_argument('--sub', help='dòng mô tả nhỏ dưới tên lớp')
        q.add_argument('--z', type=int, help='thứ tự vẽ: số lớn nằm trên (QHTT trình 5, QHTT mới 6)')
        q.add_argument('--opacity', type=float); q.add_argument('--hidden', action='store_true', help='mặc định ẩn'); q.add_argument('--shown', action='store_true', help='mặc định hiện')

    q = sp.add_parser('cad'); q.add_argument('src'); layer_opts(q); q.add_argument('--legend', help='đường dẫn chú giải có sẵn trong kho, vd data/qhtt_trinh/chu_giai.jpg')
    q.add_argument('--ovr', dest='ovr', action='store_true', default=None, help='luôn dựng ảnh tổng quan'); q.add_argument('--no-ovr', dest='ovr', action='store_false')
    q.add_argument('--bo-lop', action='append', metavar='TÊN_LỚP_CAD', help='bỏ hẳn một lớp CAD (lặp lại cho nhiều lớp); được nhớ cho các lần cập nhật sau')
    q.add_argument('--khong-bo', action='store_true', help='thôi bỏ các lớp CAD đã nhớ, lấy lại đủ')
    q.add_argument('--bo-vung', action='append', metavar='X0,Y0,X1,Y1', help='bỏ đối tượng nằm gọn trong khung VN-2000 (lặp lại được); được nhớ')
    q.add_argument('--chi-vung', metavar='X0,Y0,X1,Y1', help='chỉ lấy đối tượng nằm gọn trong khung này')
    q.add_argument('--tru-vung', action='append', metavar='X0,Y0,X1,Y1', help='trong --chi-vung, bỏ đối tượng nằm gọn trong khung này (lặp lại được)')
    q.add_argument('--doi', metavar='DX,DY', help='dời cả lớp (mét), vd đưa sơ đồ vẽ lệch về đúng chỗ')
    q.add_argument('--khong-vung', action='store_true', help='thôi lọc theo vùng/dời đã nhớ')
    q.add_argument('--sua-chu', action='append', metavar='CŨ=>MỚI', help='sửa chữ sai trên bản vẽ, thay đúng nguyên văn (lặp lại được); được nhớ')
    q.add_argument('--khong-sua', action='store_true', help='thôi danh sách sửa chữ đã nhớ')
    q.add_argument('--chi-lop', action='append', metavar='TÊN_LỚP_CAD', help='chỉ lấy các lớp CAD này (lặp lại được); được nhớ')
    q.add_argument('--net', action='append', metavar='LỚP=#MÀU,PX[,vien]', help='đổi nét một lớp CAD cho rõ: màu, độ dày điểm ảnh, vien = viền trắng (vien:#màu = viền màu khác), giunet = giữ nét đứt CAD; được nhớ')
    q.add_argument('--chu', action='append', metavar='LỚP=HỆ_SỐ[,dam][,nhan|nhanto|vong][,mau:#rrggbb]', help='kiểu chữ một lớp CAD: phóng cỡ, đậm, nhãn tên (giữ cỡ dễ đọc khi phóng), màu chữ; được nhớ')
    q.add_argument('--bo-nen-chu', action='store_true', help='bỏ nền trắng che dưới chữ (wipeout, text mask); được nhớ')
    q.add_argument('--khong-net', action='store_true', help='thôi các kiểu nét/kiểu chữ đã nhớ (về như CAD)')
    q.add_argument('--an-khung', action='append', metavar='X0,Y0,X1,Y1', help='ẩn khỏi bản đồ mọi thứ nằm gọn trong khung (khung tên, bảng chú giải cạnh bản đồ); lặp lại được; được nhớ')
    q.add_argument('--giu-khung', metavar='X0,Y0,X1,Y1', help='ẩn mọi thứ nằm hẳn ngoài khung này (rác ở tọa độ rất xa); được nhớ')
    q.add_argument('--khong-an', action='store_true', help='thôi ẩn khung đã nhớ')
    q.add_argument('--to-kin', action='append', metavar='LỚP_RANH|X,Y|#MÀU', help='tô kín vùng trong đường kín của lớp ranh bao điểm X,Y (VN-2000), theo vùng có sẵn cùng màu; được nhớ')
    q = sp.add_parser('raster'); q.add_argument('src', nargs='+'); layer_opts(q)
    q.add_argument('--legend-img', help='ảnh chú giải (jpg/png) hoặc đường dẫn data/… có sẵn')
    q.add_argument('--crs', default='vn2000', choices=['vn2000', 'vn2000-6', 'wgs84', 'utm48']); q.add_argument('--lon0', type=float, default=105.0)
    q.add_argument('--points', help='tệp điểm khống chế: mỗi dòng cột hàng X Y'); q.add_argument('--affine', action='store_true')
    q.add_argument('--res', type=float, help='m/điểm ảnh của cấp chi tiết nhất (mặc định theo ảnh gốc)')
    q.add_argument('--white', action='store_true', help='làm trong suốt nền giấy trắng (bản đồ quét)')
    q.add_argument('--q', type=int, default=45, help='chất lượng AVIF 0–100'); q.add_argument('--pdf-dpi', type=int, default=200)
    q = sp.add_parser('legend'); q.add_argument('--id', required=True); q.add_argument('img')
    q = sp.add_parser('edit'); layer_opts(q); q.add_argument('--hatch', choices=['cad', 'mix', 'fill'], help='kiểu hatch mặc định: cad = như CAD, mix = tô nhạt + nét, fill = tô kín'); q.add_argument('--off', action='store_true', help='tạm không nạp lớp'); q.add_argument('--on', action='store_true'); q.add_argument('--new-id')
    q = sp.add_parser('legcad', help='dựng lại chú giải của lớp CAD từ bảng chú giải vẽ trong bản vẽ'); q.add_argument('--id', required=True)
    q = sp.add_parser('remove'); q.add_argument('--id', required=True); q.add_argument('--keep-data', action='store_true')
    q = sp.add_parser('danso', help='thay số dân theo cực (data/danso.bin)'); q.add_argument('src')
    q = sp.add_parser('base'); q.add_argument('action', choices=['add', 'remove']); q.add_argument('--id', required=True)
    q.add_argument('--name'); q.add_argument('--url'); q.add_argument('--max', type=int, default=20); q.add_argument('--attr'); q.add_argument('--subdomains'); q.add_argument('--dark', action='store_true', help='nền tối (ảnh vệ tinh): nét màu 7 của CAD vẽ trắng')
    q = sp.add_parser('check'); q.add_argument('--view', help='lat,lng,zoom'); q.add_argument('--show', help='các lớp cần bật, cách nhau dấu phẩy')
    q.add_argument('--only', action='store_true', help='tắt các lớp khác, chỉ để lớp ở --show'); q.add_argument('--shot', help='lưu ảnh chụp màn hình')
    q.add_argument('--identify', help='lat,lng: thử bấm tra cứu tại điểm')
    q.add_argument('--base', help='mã nền khi chụp (vd gsat = nền tối; mặc định nền trắng)')
    sp.add_parser('initkey', help='(một lần, cần mật khẩu) tạo khóa công khai, chuyển danh sách lớp sang data/layers.json')
    a = p.parse_args()
    if getattr(a, 'id', None) and a.cmd != 'base':
        import re
        if not re.fullmatch(r'[a-z][a-z0-9_]{1,40}', a.id): C.die('mã lớp chỉ gồm chữ thường không dấu, số, gạch dưới, bắt đầu bằng chữ')
    globals()['cmd_' + a.cmd](a)


if __name__ == '__main__':
    main()
