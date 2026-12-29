#!/usr/bin/env python3
# Bộ lớp quy hoạch gồm nhiều bản vẽ (QHPK đang xin ý kiến, QHC xã Tây Bắc…): MỖI bản vẽ một lớp CAD riêng, trang gộp
# các lớp cùng bộ vào MỘT thẻ (bật/tắt cả bộ hoặc từng phân khu/xã, nút "Triện" bật/tắt ký hiệu ô đất của cả bộ).
# Thêm/bớt một bản vẽ chỉ dựng lại đúng lớp đó, các lớp khác giữ nguyên.
# Mỗi bản vẽ: đọc → tìm ranh lập quy hoạch trong chính bản vẽ → cắt bỏ khung tên, chú giải, nền xung quanh →
# tách triện (ký hiệu ô đất) sang lớp CAD "Triện · <lớp gốc>" (tools/lib/trien.py) → dựng lớp (qh.py cad).
#
#   python3 tools/ghep_qhpk.py [--bo qhpk|qhc_tb] them <MÃ> "<nhãn>" bản_vẽ.dwg [--lop-ranh "tên lớp ranh"] [--chon-ranh dan|lon|tat|lo] [--khong-cat] [--bo-nen] [--gon] [--xa "tên xã"] [--khung …] [--tru-ranh "lớp"] [--xref tệp [--xref-duc]] [--ngay dd/mm/yyyy] [--cuc tt|b|d|n|ntn|tn|t|tb|sh]
#   python3 tools/ghep_qhpk.py [--bo …] dung [--chi MÃ]      # dựng lớp cho từng bản vẽ (mặc định tất cả; --chi để dựng riêng bản vừa thêm/sửa)
#   python3 tools/ghep_qhpk.py [--bo …] bo <MÃ>              # bỏ một bản vẽ khỏi bộ (gỡ luôn lớp của nó)
#   python3 tools/ghep_qhpk.py [--bo …] ds                   # xem danh sách
#   python3 tools/ghep_qhpk.py [--bo …] bo-tao <MÃ_BỘ> "<tên bộ>" --nhom "<nhóm trên trang>" --don-vi "Xã" --tien-to xa [--loai qhc|qhpk] [--cuc …]   # tạo bộ mới; --loai: xếp vào nhóm "Quy hoạch theo cực"
#
# Bộ mặc định `qhpk` (QHPK đang xin ý kiến): danh sách tools/qhpk_parts.json, bản cắt QH_WORK/qhpk/<MÃ>.json.gz.
# Bộ khác `<bo>`: tools/<bo>_parts.json, QH_WORK/<bo>/. Bản cắt KHÔNG đưa vào kho GitHub (kho công khai, bản vẽ chưa mã hóa);
# phiên mới chưa có bản cắt thì tải lại các bản vẽ từ thư mục Drive rồi chạy `lam-lai --thu-muc …`.
# Danh sách mỗi bản vẽ có thể ghi thêm "trien": [lớp CAD ép là triện], "khong_trien": [lớp CAD không phải triện].
import sys, os, io, json, gzip, base64, argparse, subprocess, collections
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
WORK = os.environ.get('QH_WORK', '/home/claude/qhwork')
PARTS = f'{WORK}/qhpk'
MANIFEST = f'{HERE}/qhpk_parts.json'
BO = 'qhpk'
# cấu hình mặc định của bộ QHPK (danh sách cũ chưa có trường "set")
SET_QHPK = {'id': 'qhpk_xyk', 'name': 'QHPK đang xin ý kiến', 'group': 'Quy hoạch phân khu', 'unit': 'Phân khu', 'prefix': 'pk', 'z': 6,
            'legend': 'data/legend/qhtt_trinh.jpg', 'thang': '12/2026'}


def chon_bo(bo):
    global PARTS, MANIFEST, BO
    BO = bo
    PARTS, MANIFEST = (f'{WORK}/qhpk', f'{HERE}/qhpk_parts.json') if bo == 'qhpk' else (f'{WORK}/{bo}', f'{HERE}/{bo}_parts.json')
sys.path.insert(0, f'{HERE}/lib')
from vdread import read  # noqa: E402
from cad import varint_delta  # noqa: E402

# cửa sổ Hà Nội (VN-2000, m): loại điểm rác ở tọa độ rất xa
WIN = (400000, 2250000, 700000, 2400000)
GRAY = {0x505050, 0x828282, 0xbebebe, 0x808080, 0x969696, 0xc0c0c0}
import re
# lớp không in / khung bản vẽ: luôn bỏ
LOP_BO = re.compile(r'khung|defpoint|viewport|vport|t[êe]n t[ưu] v[ấa]n|^ten_hatch$', re.I)
RANH_MAC_DINH = ['lapquyhoach', 'lap quy hoach', 'ranh qhpk', 'rg.qh', 'ranh giới lập quy hoạch', 'rgnc', 'rgqh', 'ranh gioi khu', 'khu quy hoach']


def al(n): return (n + 3) & ~3


def die(m):
    print('LỖI:', m); sys.exit(1)


def manifest():
    m = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {'parts': []}
    if 'set' not in m and BO == 'qhpk': m['set'] = dict(SET_QHPK)
    return m


def thu_tu(s):
    """Khóa xếp theo vần tiếng Việt (Đ sau D, bỏ dấu thanh khi so)."""
    import unicodedata
    s = s.replace('Đ', 'D\uffff').replace('đ', 'd\uffff')
    return ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c)).lower()


def save_manifest(m):
    json.dump(m, open(MANIFEST, 'w'), ensure_ascii=False, indent=1)


def lop_id(st, code):
    return st['prefix'] + '_' + re.sub(r'[^a-z0-9]+', '_', code.lower()).strip('_')


# ---------- đọc bản vẽ thành danh sách đối tượng tuyệt đối ----------
def to_vd(src, out, on=None):
    node = f'{HERE}/node'
    env = dict(os.environ, QH_ON='\n'.join(on)) if on else None
    r = subprocess.run(['node', '--max-old-space-size=12000', f'{node}/dwg2vd.mjs', src, out, os.path.basename(src)], env=env)
    if r.returncode: die('không chuyển được bản vẽ ' + src)


def objects(h, A):
    C = A['C'].reshape(-1, 2).astype(np.float64); ox, oy = h['origin']; C = C + (ox, oy)
    pr, ro, lo = A['pRing'], A['ringOff'], A['lOff']
    polys = []
    for i in range(h['nP']):
        rings = [C[ro[r]:ro[r + 1]] for r in range(pr[i], pr[i + 1])]
        polys.append(rings)
    lines = [C[lo[i]:lo[i + 1]] for i in range(h['nL'])]
    return polys, lines


def in_win(c):
    return bool(((c[:, 0] > WIN[0]) & (c[:, 0] < WIN[2]) & (c[:, 1] > WIN[1]) & (c[:, 1] < WIN[3])).all())


def tim_ranh(h, A, polys, lines, lop_ranh, chon, buf=10.0, khung=None):
    """Ranh lập quy hoạch: ghép các nét của lớp ranh thành vùng khép kín. Nhiều vùng (bản sao sơ đồ) → chọn vùng chứa nhiều đối tượng nhất.
    khung (x0, y0, x1, y1): chỉ xét nét ranh nằm trong khung (bản vẽ có bản sao đặt lệch chỗ)."""
    import shapely
    from shapely.geometry import LineString, Polygon, Point
    from shapely.ops import unary_union, polygonize
    names = [l[0] for l in h['layers']]
    if lop_ranh: idx = [i for i, n in enumerate(names) if n in lop_ranh]
    else: idx = [i for i, n in enumerate(names) if any(k in n.lower() for k in RANH_MAC_DINH)]
    if not idx: return None, []
    segs = []
    for i in range(h['nP']):
        if int(A['pLayer'][i]) in idx:
            for r in polys[i]:
                if len(r) >= 2 and in_win(r): segs.append(LineString(r))
    for i in range(h['nL']):
        if int(A['lLayer'][i]) in idx and len(lines[i]) >= 2 and in_win(lines[i]): segs.append(LineString(lines[i]))
    if khung: segs = [g for g in segs if g.bounds[0] > khung[0] and g.bounds[1] > khung[1] and g.bounds[2] < khung[2] and g.bounds[3] < khung[3]]
    if not segs: return None, idx
    u = unary_union(segs)
    if chon == 'lo':   # nét ranh vẽ thành nhiều đoạn hở (không nối kín): vùng đệm 30 m quanh các nét, lấy lỗ lớn nhất bên trong
        b = u.buffer(30); gs = list(b.geoms) if hasattr(b, 'geoms') else [b]
        holes = sorted((Polygon(r) for g in gs for r in g.interiors), key=lambda p: -p.area)
        return (holes[0].buffer(30 + buf), idx) if holes and holes[0].area > 5e5 else (None, idx)
    cand = [p for p in polygonize(u) if p.area > 5e5]
    if not cand:   # nét hở: nối bằng vùng đệm rồi lấp lỗ
        b = u.buffer(25); gs = list(b.geoms) if hasattr(b, 'geoms') else [b]
        cand = [Polygon(g.exterior) for g in gs if g.area > 5e5]
    if not cand: return None, idx
    cand.sort(key=lambda p: -p.area)
    def lap(g):   # lấp lỗ: nét ranh vẽ cả quanh hồ, công viên… thì polygonize để lại lỗ, làm mất đối tượng bên trong
        gs = list(g.geoms) if hasattr(g, 'geoms') else [g]
        return unary_union([Polygon(x.exterior) for x in gs])
    cand = [lap(c) for c in cand]
    if chon == 'tat': return lap(unary_union(cand)).buffer(buf), idx   # hợp tất cả vùng ranh
    cand = cand[:4]
    if len(cand) > 1 and chon != 'lon':
        pts = [Point(c.mean(0)) for ring in (polys[i] for i in range(h['nP'])) for c in ring[:1] if len(c)]
        best, bn = None, -1
        for p in cand:
            pp = shapely.prepared.prep(p); n = sum(1 for q in pts if pp.contains(q))
            if n > bn: best, bn = p, n
        R = best
    else: R = cand[0]
    return R.buffer(buf), idx


def vung_noi_dung(h, A, polys, buf=300.0, min_km2=5.0):
    """Vùng chứa phần nội dung chính: hợp các vùng tô màu (nới 300 m), bỏ các cụm nhỏ (bảng chú giải, ô mẫu), lấp lỗ."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    sh = []
    for i in range(h['nP']):
        if int(A['pPat'][i]) == -2 or not polys[i] or len(polys[i][0]) < 3 or not in_win(polys[i][0]): continue
        q = Polygon(polys[i][0]).buffer(0)
        if 0 < q.area < 5e6: sh.append(q.buffer(buf))
    u = unary_union(sh); gs = list(u.geoms) if hasattr(u, 'geoms') else [u]
    keep = [Polygon(g.exterior) for g in gs if g.area > min_km2 * 1e6]
    return unary_union(keep).buffer(-buf + 10)


def ranh_xa(ten, tep=None, buf=10.0):
    """Vùng của một hay nhiều xã, phường (tên không kèm "xã"/"phường") lấy từ bản vẽ ranh xã phường (tệp DWG: biến môi trường QH_RANH_XA)."""
    from shapely.geometry import LineString, Point
    from shapely.ops import unary_union, polygonize
    tep = tep or os.environ.get('QH_RANH_XA') or die('cần bản vẽ ranh xã phường: đặt QH_RANH_XA=<tệp .dwg>')
    os.makedirs(WORK, exist_ok=True); tmp = f'{WORK}/_ranh_xa_{os.getpid()}.json'; to_vd(tep, tmp); h, A = read(tmp); os.remove(tmp)
    polys, lines = objects(h, A); ox, oy = h['origin']
    segs = [LineString(c) for rs in polys for c in rs if len(c) > 2] + [LineString(np.vstack([c, c[:1]]) if A['lZ'][i] else c) for i, c in enumerate(lines) if len(c) > 1]
    vung = [g for g in polygonize(unary_union(segs)) if g.area > 1e5]; out = []
    for t in ten:
        k = re.compile(r'(XÃ|PHƯỜNG)\s+' + re.escape(t.upper()) + r'\s*$')
        g = [v for v in vung if any(k.search(str(x[6]).upper()) and v.contains(Point(x[0] + ox, x[1] + oy)) for x in h['texts'])]
        out += g or die('không thấy xã/phường ' + t)
    return unary_union(out).buffer(buf)


def duc_nen(b, a):
    """Đục phần của nền b nằm dưới các vùng tô của bản chính a: bản in che nền ở các khu quy hoạch mới (wipeout), trang thì không che nên hai lớp mẫu hatch sẽ chồng lên nhau."""
    import shapely
    from shapely.geometry import LineString
    U = shapely.unary_union([g.buffer(0.5) for g in (evenodd(rs) for _, rs in a['P']) if g is not None and g.area > 500]); shapely.prepare(U)
    P, Pg, L, Lg = [], [], [], []
    for (m, rs), g in zip(b['P'], b['Pg']):
        q = evenodd(rs)
        if q is None or q.is_empty: continue
        if not U.intersects(q): P.append((m, rs)); Pg.append(g); continue
        for p in pparts(q.difference(U)):
            if p.area > 1: P.append((m, [np.asarray(p.exterior.coords)] + [np.asarray(x.coords) for x in p.interiors])); Pg.append(g)
    for (m, c), g in zip(b['L'], b['Lg']):
        q = LineString(np.vstack([c, c[:1]]) if m[4] else c)
        if not U.intersects(q): L.append((m, c)); Lg.append(g); continue
        for p in lparts(q.difference(U)):
            if len(p.coords) >= 2: L.append((m[:4] + (0,), np.asarray(p.coords))); Lg.append(g)
    print(f"  đục nền dưới vùng tô của bản chính: {len(b['P'])} → {len(P)} vùng, {len(b['L'])} → {len(L)} đường")
    return {**b, 'P': P, 'Pg': Pg, 'L': L, 'Lg': Lg}


def gop(a, b):
    """Gộp bản cắt b (bản vẽ tham chiếu, xref) xuống dưới bản cắt a."""
    nl, np_, nt, ng = len(b['layers']), len(b['pats']), len(b['lts']), max([0] + b['Pg'] + b['Lg'] + [t[10] for t in b['T'] if len(t) > 10 and t[10]]) + 1
    P = [((m[0] + nl, m[1], m[2] + np_ if m[2] >= 0 else m[2]), rs) for m, rs in a['P']]
    L = [((m[0] + nl, m[1], m[2] + nt if m[2] >= 0 else m[2]) + tuple(m[3:]), c) for m, c in a['L']]
    T = [t[:8] + [t[8] + nl if t[8] is not None else None] + t[9:10] + [g + ng if g else g for g in t[10:11]] + t[11:] for t in a['T']]
    return {**a, 'P': b['P'] + P, 'L': b['L'] + L, 'T': b['T'] + T, 'Pg': b['Pg'] + [g + ng if g else g for g in a['Pg']], 'Lg': b['Lg'] + [g + ng if g else g for g in a['Lg']],
            'layers': b['layers'] + a['layers'], 'pats': b['pats'] + a['pats'], 'lts': b['lts'] + a['lts'], 'ncut': a['ncut'] + b['ncut']}


def bo_vien_trung(rings):
    """Bỏ đường bao lặp (hatch có 2 đường bao trùng nhau: tô chẵn-lẻ sẽ triệt tiêu thành lỗ trắng, AutoCAD vẫn tô kín)."""
    out, keys = [], []
    for r in rings:
        k = np.r_[r.min(0), r.max(0)]
        if any(np.abs(k - q).max() < 1.0 for q in keys): continue
        keys.append(k); out.append(r)
    return out


def evenodd(rings):
    import shapely
    from shapely.geometry import Polygon
    g = None
    for r in rings:
        if len(r) < 3: continue
        q = shapely.make_valid(Polygon(r))
        if q.geom_type not in ('Polygon', 'MultiPolygon'):
            q = shapely.unary_union([x for x in getattr(q, 'geoms', []) if x.geom_type in ('Polygon', 'MultiPolygon')]) if hasattr(q, 'geoms') else q
        g = q if g is None else g.symmetric_difference(q)
    return g


def pparts(g):
    if g is None or g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    if hasattr(g, 'geoms'): return [p for q in g.geoms for p in pparts(q)]
    return []


def lparts(g):
    if g.is_empty: return []
    if g.geom_type == 'LineString': return [g]
    if g.geom_type == 'LinearRing': return [type(g)(g.coords)]
    if hasattr(g, 'geoms'): return [p for q in g.geoms for p in lparts(q)]
    return []


def lop_nen(h, A, giu=()):
    """Lớp CAD coi là nền (địa hình, đường, nhà, đường điện… vẽ thuần nét): lớp có nét mà không có vùng tô nào. Lớp ranh (giu) luôn giữ."""
    pat = A['pPat']
    to = collections.Counter(int(A['pLayer'][i]) for i in range(h['nP']) if int(pat[i]) != -2)
    nL = collections.Counter(int(x) for x in A['lLayer'])
    return {i for i, l in enumerate(h['layers']) if nL[i] and not to[i] and l[0] not in giu}


def cat_ban_ve(h, A, R, bo_them=()):
    """Trả về dict đối tượng (tọa độ tuyệt đối) đã cắt theo R (R=None: giữ hết đối tượng trong cửa sổ Hà Nội)."""
    import shapely
    from shapely.geometry import LineString, Polygon, Point, box
    from shapely.prepared import prep
    polys, lines = objects(h, A)
    Rp = prep(R) if R is not None else None
    Rb = R.bounds if R is not None else WIN
    out = {'P': [], 'L': [], 'T': [], 'Pg': [], 'Lg': []}   # Pg, Lg: số khối (INSERT) chứa đối tượng, để tách trọn khối triện
    pG, lG = h.get('pG') or [0] * h['nP'], h.get('lG') or [0] * h['nL']
    ncut = 0
    bo = {i for i, l in enumerate(h['layers']) if LOP_BO.search(l[0])} | set(bo_them)
    for i in range(h['nP']):
        pat = int(A['pPat'][i])
        if pat == -2: continue          # ô che nền chữ (wipeout): bỏ, vì lớp phủ lên lớp khác thì nền trắng che mất bản đồ bên dưới
        if int(A['pLayer'][i]) in bo: continue
        rings = bo_vien_trung([r for r in polys[i] if len(r) >= 3])
        if not rings: continue
        allc = np.vstack(rings)
        if not in_win(allc): continue
        b = (allc[:, 0].min(), allc[:, 1].min(), allc[:, 0].max(), allc[:, 1].max())
        if b[2] < Rb[0] or b[0] > Rb[2] or b[3] < Rb[1] or b[1] > Rb[3]: continue
        meta = (int(A['pLayer'][i]), int(A['pColor'][i]), pat)
        if R is None or Rp.contains(box(*b)):
            out['P'].append((meta, rings)); out['Pg'].append(pG[i]); continue
        g = evenodd(rings)
        if g is None or g.is_empty: continue
        g = g.intersection(R); ncut += 1
        for p in pparts(g):
            rs = [np.asarray(p.exterior.coords)] + [np.asarray(x.coords) for x in p.interiors]
            out['P'].append((meta, rs)); out['Pg'].append(pG[i])
    for i in range(h['nL']):
        c = lines[i]
        if len(c) < 2 or not in_win(c): continue
        b = (c[:, 0].min(), c[:, 1].min(), c[:, 0].max(), c[:, 1].max())
        if b[2] < Rb[0] or b[0] > Rb[2] or b[3] < Rb[1] or b[1] > Rb[3]: continue
        if int(A['lLayer'][i]) in bo: continue
        z = int(A['lZ'][i])   # lZ = nét khép kín (trang tự nối điểm cuối về điểm đầu)
        meta = (int(A['lLayer'][i]), int(A['lColor'][i]), int(A['lLt'][i]), float(A['lW'][i]), z)
        if R is None or Rp.contains(box(*b)):
            out['L'].append((meta, c)); out['Lg'].append(lG[i]); continue
        # nét khép kín bị cắt: thêm đoạn khép rồi cắt, các mảnh còn lại là nét hở (không để trang nối thành đường thẳng dài)
        g = LineString(np.vstack([c, c[:1]]) if z else c).intersection(R)
        meta = meta[:4] + (0,)
        for q in lparts(g):
            if len(q.coords) >= 2: out['L'].append((meta, np.asarray(q.coords))); out['Lg'].append(lG[i])
    ox, oy = h['origin']
    for t in h.get('texts') or []:
        x, y = t[0] + ox, t[1] + oy
        if not (WIN[0] < x < WIN[2] and WIN[1] < y < WIN[3]): continue
        if R is not None and not Rp.contains(Point(x, y)): continue
        if t[8] is not None and int(t[8]) in bo: continue
        out['T'].append([x, y] + list(t[2:]))
    out['layers'] = h['layers']; out['pats'] = h['pats']; out['lts'] = h['lts']
    out['ncut'] = ncut
    return out


# ---------- lưu / đọc bản đã cắt ----------
def save_part(code, label, part, src, ranh_layers):
    os.makedirs(PARTS, exist_ok=True)
    def enc(o):
        if isinstance(o, np.ndarray): return o.round(3).tolist()
        if isinstance(o, (np.integer,)): return int(o)
        if isinstance(o, (np.floating,)): return float(o)
        raise TypeError(type(o))
    with gzip.open(f'{PARTS}/{code}.json.gz', 'wt', encoding='utf-8') as f:
        json.dump({'code': code, 'label': label, 'src': src, 'ranh': ranh_layers, **part}, f, default=enc, ensure_ascii=False)


def load_part(code):
    p = f'{PARTS}/{code}.json.gz'
    if not os.path.exists(p): die(f'chưa có bản cắt của {code} trong {PARTS} (chạy "them {code} …" với bản vẽ gốc)')
    d = json.load(gzip.open(p, 'rt', encoding='utf-8'))
    for k in ('P',):
        d[k] = [(tuple(m), [np.asarray(r, np.float64) for r in rs]) for m, rs in d[k]]
    d['L'] = [(tuple(m), np.asarray(c, np.float64)) for m, c in d['L']]
    return d


# ---------- ghép ----------
def ghep(codes, out_json, name='QHPK đang xin ý kiến', tien_to=True, cfg=None):
    import trien
    parts = [load_part(c) for c in codes]
    for d in parts:   # triện (ký hiệu ô đất) sang lớp riêng "Triện · …"
        pc = (cfg or {}).get(d['code'], {})
        r = trien.tach(d, pc.get('trien') or (), pc.get('khong_trien') or ())
        print(f"  {d['label']} · triện: " + ('; '.join(f'{n} ({c}, {k} chữ, {g} nét/vùng)' for n, c, k, g in r) or 'không thấy'))
    # màu chuẩn cho bản chỉ có màu xám (nền sử dụng đất không kèm màu): lấy màu theo tên lớp từ các bản khác
    ref = collections.defaultdict(collections.Counter)
    for d in parts:
        if d.get('recolor'): continue
        for (li, col, pat), rs in d['P']:
            if col not in GRAY: ref[d['layers'][li][0]][col] += 1
    layers, pats, lts, texts = [], [], [], []
    P, Ln = [], []
    minx = miny = 1e18; maxx = maxy = -1e18
    for d in parts:
        label = d['label']; po, lo_ = len(pats), len(lts); pats += d['pats']; lts += d['lts']
        used = {}
        def lay(i, recol=None):
            if i not in used:
                e = list(d['layers'][i])
                if tien_to: e[0] = f"Phân khu {label} · {e[0]}"
                used[i] = len(layers); layers.append(e)
            return used[i]
        nrec = 0
        for (li, col, pat), rs in d['P']:
            if d.get('recolor') and col in GRAY:
                n0 = d['layers'][li][0]
                if ref.get(n0): col = ref[n0].most_common(1)[0][0]; nrec += 1
            P.append(((lay(li), col, pat + po if pat >= 0 else pat), rs))
        for (li, col, lt, w, z), c in d['L']:
            Ln.append(((lay(li), col, lt + lo_ if lt >= 0 else lt, w, z), c))
        for t in d['T']:
            t = list(t)[:10]; t[8] = lay(int(t[8])); texts.append(t)   # bỏ số khối (chỉ dùng lúc tách triện)
        for _, rs in d['P']:
            for r in rs: minx = min(minx, r[:, 0].min()); miny = min(miny, r[:, 1].min()); maxx = max(maxx, r[:, 0].max()); maxy = max(maxy, r[:, 1].max())
        print(f"  {label}: {len(d['P'])} vùng, {len(d['L'])} đường, {len(d['T'])} chữ, {len(used)} lớp" + (f', tô lại {nrec} vùng theo màu chuẩn' if nrec else ''))
    # layer màu: nếu lớp xám của bản recolor thì giữ nguyên
    ox, oy = round((minx + maxx) / 2), round((miny + maxy) / 2)
    nP, nL = len(P), len(Ln)
    pLayer = np.array([m[0] for m, _ in P], np.uint16); pColor = np.array([m[1] for m, _ in P], np.uint32); pPat = np.array([m[2] for m, _ in P], np.int16)
    pRing = np.zeros(nP + 1, np.uint32); nring = [len(rs) for _, rs in P]; pRing[1:] = np.cumsum(nring)
    rings = [r for _, rs in P for r in rs]
    ringOff = np.zeros(len(rings) + 1, np.uint32); ringOff[1:] = np.cumsum([len(r) for r in rings])
    from shapely.geometry import Polygon
    def dt(rs):   # diện tích thực (tô chẵn-lẻ), như bộ đọc gốc: trang dùng để xếp thứ tự vẽ (vùng lớn vẽ trước)
        try:
            g = evenodd(rs); return abs(g.area) if g is not None else 0.0
        except Exception:
            a = sorted((abs(Polygon(r).area) for r in rs if len(r) >= 3), reverse=True); return max(a[0] - sum(a[1:]), 0) if a else 0.0
    pArea = np.array([dt(rs) for _, rs in P], np.float32)
    lLayer = np.array([m[0] for m, _ in Ln], np.uint16); lColor = np.array([m[1] for m, _ in Ln], np.uint32); lLt = np.array([m[2] for m, _ in Ln], np.int16)
    lW = np.array([m[3] for m, _ in Ln], np.float32); lZ = np.array([m[4] for m, _ in Ln], np.uint8)
    nCp = int(ringOff[-1]); lOff = np.zeros(nL + 1, np.uint32); lOff[0] = nCp; lOff[1:] = nCp + np.cumsum([len(c) for _, c in Ln])
    coords = np.vstack([r for r in rings] + [c for _, c in Ln]) - (ox, oy)
    for t in texts: t[0] -= ox; t[1] -= oy
    bio = io.BytesIO()
    def put(a, n=None):
        b = np.ascontiguousarray(a).tobytes(); bio.write(b)
        if n is not None and n > len(b): bio.write(b'\0' * (n - len(b)))
    put(pLayer, al(nP * 2)); put(pColor); put(pPat, al(nP * 2)); put(pArea); put(pRing); put(ringOff)
    put(lLayer, al(nL * 2)); put(lColor); put(lLt, al(nL * 2)); put(lW); put(lZ, al(nL)); put(lOff)
    pre = bio.tell(); bio.write(varint_delta(coords))
    texts_out = [[round(t[0], 2), round(t[1], 2)] + t[2:] for t in texts]
    hdr = {'v': 1, 'origin': [ox, oy], 'view': [float(minx - ox), float(miny - oy), float(maxx - ox), float(maxy - oy)], 'layers': layers, 'pats': pats, 'lts': lts,
           'nP': nP, 'nL': nL, 'nRings': len(rings), 'nC': int(len(coords)), 'texts': texts_out, 'name': name, 'src': 'ghep_qhpk', 'crs': 'VN2000_105', 'enc': 'vd1', 'pre': pre}
    json.dump({'header': hdr, 'b64': base64.b64encode(gzip.compress(bio.getvalue(), 9)).decode()}, open(out_json, 'w'), ensure_ascii=False)
    print(f'Đã ghép {len(codes)} phân khu: {nP} vùng, {nL} đường, {len(texts)} chữ, {len(layers)} lớp → {out_json}')
    return hdr


def gon(part, ranh_names, tol=0.3, min_area=2.0, close=0.25):
    """Lớp nhẹ (hiện trạng): gộp các vùng liền nhau cùng lớp, cùng màu; bỏ mẫu hatch (tô đặc), bỏ chữ, bỏ mọi nét trừ ranh."""
    import shapely
    from shapely.geometry import Polygon, MultiPolygon
    from shapely.ops import unary_union
    groups = collections.OrderedDict()
    for (li, col, pat), rs in part['P']:
        g = None
        for r in rs:
            r = np.asarray(r)
            if len(r) < 3: continue
            q = shapely.make_valid(Polygon(r))
            g = q if g is None else g.symmetric_difference(q)
        if g is not None and not g.is_empty: groups.setdefault((li, col), []).append(g)
    P = []
    for (li, col), gs in groups.items():
        u = unary_union([g.buffer(close, join_style=2) for g in gs]).buffer(-close, join_style=2).simplify(tol, preserve_topology=True)   # khép khe hở nhỏ giữa các ô
        ps = [u] if isinstance(u, Polygon) else [x for x in getattr(u, 'geoms', []) if isinstance(x, (Polygon, MultiPolygon))]
        ps = [y for x in ps for y in (x.geoms if isinstance(x, MultiPolygon) else [x])]
        for q in ps:
            if q.area < min_area: continue
            rings = [np.asarray(q.exterior.coords)] + [np.asarray(i.coords) for i in q.interiors if Polygon(i).area >= min_area]
            P.append(((li, col, -1), rings))
    names = set(ranh_names or [])
    L = [(m, c) for m, c in part['L'] if part['layers'][m[0]][0] in names]
    n0 = (len(part['P']), len(part['L']), len(part['T']))
    part.update(P=P, L=L, T=[], Pg=[0] * len(P), Lg=[0] * len(L), pats=[])
    print(f"  lớp nhẹ: {n0[0]} → {len(P)} vùng (gộp cùng lớp, cùng màu; tô đặc), {n0[1]} → {len(L)} đường (chỉ giữ ranh), bỏ {n0[2]} chữ")
    return part


# ---------- lệnh ----------
def cmd_them(a):
    from shapely.ops import unary_union
    os.makedirs(PARTS, exist_ok=True); tmp = f'{PARTS}/_{a.code}.vd.json'
    to_vd(a.src, tmp, a.lop_tat)
    h, A = read(tmp); polys, lines = objects(h, A)
    R = None
    khung = [float(v) for v in a.khung.split(',')] if getattr(a, 'khung', None) else None
    if getattr(a, 'xa', None):
        R = ranh_xa(a.xa); print(f"  cắt theo ranh xã {', '.join(a.xa)}: {R.area / 1e6:.1f} km2")
    elif a.theo_noi_dung:
        R = vung_noi_dung(h, A, polys); print(f'  vùng nội dung chính: {R.area / 1e6:.1f} km2 · khung {[round(v) for v in R.bounds]}')
    elif not a.khong_cat:
        R, idx = tim_ranh(h, A, polys, lines, a.lop_ranh, a.chon_ranh, khung=khung)
        if R is None: die('không tìm thấy ranh lập quy hoạch trong bản vẽ: chỉ ra lớp ranh bằng --lop-ranh "tên lớp" (hoặc --khong-cat để giữ nguyên)')
        print(f"  ranh lấy từ lớp: {[h['layers'][i][0] for i in idx]} · diện tích {R.area / 1e6:.1f} km2 · khung {[round(v) for v in R.bounds]}")
    if getattr(a, 'tru_ranh', None):
        R = R.difference(tim_ranh(h, A, polys, lines, a.tru_ranh, 'tat')[0]); R = unary_union([g for g in getattr(R, 'geoms', [R]) if g.area > 5e5])
        print(f'  sau khi trừ vùng của {a.tru_ranh}: {R.area / 1e6:.1f} km2')
    bo_them = set()
    if getattr(a, 'bo_nen', False):
        bo_them = lop_nen(h, A, set(a.lop_ranh or []))
        print(f"  bỏ nền: {len(bo_them)} lớp CAD chỉ có nét (địa hình, đường, nhà…): " + ', '.join(sorted(h['layers'][i][0] for i in bo_them))[:600])
    part = cat_ban_ve(h, A, R, bo_them)
    for x in getattr(a, 'xref', None) or []:   # bản vẽ tham chiếu (bộ đọc không tự mở): cắt cùng ranh, đặt dưới bản chính
        to_vd(x if os.path.exists(x) else os.path.join(os.path.dirname(a.src), x), tmp); hx, Ax = read(tmp); nen = cat_ban_ve(hx, Ax, R)
        part = gop(part, duc_nen(nen, part) if getattr(a, 'xref_duc', False) else nen)
    part['recolor'] = bool(a.to_mau_chuan)
    if getattr(a, 'gon', False): gon(part, a.lop_ranh)
    save_part(a.code, a.label, part, os.path.basename(a.src), a.lop_ranh or [])
    os.remove(tmp)
    m = manifest(); old = next((p for p in m['parts'] if p['code'] == a.code), {}); m['parts'] = [p for p in m['parts'] if p['code'] != a.code]
    m['parts'].append({'code': a.code, 'label': a.label, 'src': os.path.basename(a.src), 'ranh': a.lop_ranh or [], 'chon_ranh': a.chon_ranh, 'cat': not a.khong_cat, 'to_mau_chuan': bool(a.to_mau_chuan), 'theo_noi_dung': bool(a.theo_noi_dung), 'lop_tat': a.lop_tat or [],
                       **({'bo_nen': True} if getattr(a, 'bo_nen', False) else {}), **({'gon': True} if getattr(a, 'gon', False) else {}), 
                       **{k: getattr(a, k) for k in THEM if getattr(a, k, None)}, **{k: old[k] for k in ('trien', 'khong_trien', 'cuc') if k in old}, **({'cuc': a.cuc} if getattr(a, 'cuc', None) else {})})
    m['parts'].sort(key=lambda p: thu_tu(p['label']))
    save_manifest(m)
    print(f"Đã lưu {a.code}: {len(part['P'])} vùng, {len(part['L'])} đường, {len(part['T'])} chữ (cắt {part['ncut']} vùng theo ranh)")


THEM = ('xa', 'khung', 'tru_ranh', 'xref', 'xref_duc', 'ngay')   # tùy chọn ít dùng: chỉ ghi vào danh sách khi có


def cmd_lam_lai(a):
    """Cắt lại tất cả phân khu theo danh sách (bản vẽ gốc trong --thu-muc), dùng khi sửa công cụ."""
    for p in manifest()['parts']:
        ns = argparse.Namespace(code=p['code'], label=p['label'], src=os.path.join(a.thu_muc, p['src']), lop_ranh=p['ranh'] or None,
                                chon_ranh=p.get('chon_ranh', 'dan'), khong_cat=not p.get('cat', True), to_mau_chuan=p.get('to_mau_chuan', False),
                                theo_noi_dung=p.get('theo_noi_dung', False), lop_tat=p.get('lop_tat') or None, bo_nen=p.get('bo_nen', False), gon=p.get('gon', False),
                                **{k: p.get(k) for k in THEM})
        print('==', p['label']); cmd_them(ns)


def cmd_bo(a):
    m = manifest(); m['parts'] = [p for p in m['parts'] if p['code'] != a.code]
    save_manifest(m)
    p = f'{PARTS}/{a.code}.json.gz'
    if os.path.exists(p): os.remove(p)
    lid = lop_id(m['set'], a.code)
    from common import catalog
    if any(c['id'] == lid for c in catalog()['layers']):
        subprocess.run(['python3', f'{HERE}/qh.py', 'remove', '--id', lid])
    print('đã bỏ', a.code)


def cmd_bo_tao(a):
    m = manifest(); old = m.get('set') or {}; loai, cuc = a.loai or old.get('loai'), a.cuc or old.get('cuc')
    m['set'] = {'id': a.ma, 'name': a.ten, 'group': a.nhom, 'unit': a.don_vi, 'prefix': a.tien_to, 'z': a.z, 'legend': a.legend, 'thang': a.thang, **({'loai': loai} if loai else {}), **({'cuc': cuc} if cuc else {})}
    save_manifest(m); print('đã tạo bộ', a.ma, '→', MANIFEST)


def cmd_ds(a):
    for p in manifest()['parts']:
        print(p['code'], '·', p['label'], '·', p['src'], '·', 'có bản cắt' if os.path.exists(f"{PARTS}/{p['code']}.json.gz") else 'CHƯA có bản cắt trong phiên này')


def cmd_dung(a):
    """Dựng mỗi bản vẽ một lớp CAD (id <tiền tố>_<mã>), ghi bộ vào danh sách lớp để trang gộp thành một thẻ."""
    from common import catalog, save_catalog
    m = manifest(); st = m['set']; parts = m['parts']
    if not parts: die('chưa có bản vẽ nào')
    if a.chi: parts = [p for p in parts if p['code'] in a.chi] or die('không có mã ' + ', '.join(a.chi))
    cfg = {p['code']: p for p in m['parts']}
    os.makedirs(WORK, exist_ok=True)
    for p in parts:
        print('==', p['label'])
        out = f"{WORK}/{BO}_{p['code']}.json"; lid = lop_id(st, p['code'])
        ghep([p['code']], out, name=f"{st['name']} · {p['label']}", tien_to=False, cfg=cfg)
        sub = f"{st['unit']} {p['label']} · {p['src']} · CAD {p.get('ngay') or st.get('thang', '')}".rstrip(' ·')
        cmd = ['python3', f'{HERE}/qh.py', 'cad', out, '--id', lid, '--name', f"{st['name']} · {p['label']}", '--sub', sub, '--z', str(st.get('z', 6)), '--hidden', '--no-ovr' if a.khong_anh else '--ovr']   # luôn có ảnh tổng quan: bật cả bộ ở zoom xa vẫn nhanh
        if st.get('legend'): cmd += ['--legend', st['legend']]
        r = subprocess.run(cmd)
        if r.returncode: die('không dựng được lớp ' + lid)
        os.remove(out)
        cat = catalog(); c = next(x for x in cat['layers'] if x['id'] == lid)
        c.update({'set': st['id'], 'short': p['label'], 'group': st['group']})
        cuc = p.get('cuc') or st.get('cuc')
        if cuc:
            if c.get('cuc', cuc) != cuc: print(f"LƯU Ý: trang đang xếp {p['code']} ở cực {c['cuc']} (sửa trong mục Quản lý), danh sách ghi {cuc}: lấy theo danh sách. Giữ như trang thì sửa \"cuc\" trong {os.path.basename(MANIFEST)} rồi chạy lại")
            c['cuc'] = cuc
        elif st.get('loai'): print(f"LƯU Ý: {p['code']} chưa xếp cực, trang để ở dòng 'Chưa xếp cực' (thêm --cuc khi chạy lệnh them)")
        save_catalog(cat)
    # bộ: tên, nhóm, thứ tự các lớp thành viên theo danh sách
    cat = catalog(); sets = [s for s in cat.get('sets', []) if s['id'] != st['id']]
    sets.append({'id': st['id'], 'name': st['name'], 'group': st['group'], 'unit': st['unit'], 'sub': st.get('sub') or f"{len(m['parts'])} {st['unit'].lower()} · CAD {st.get('thang', '')}".rstrip(' ·'),
                 'members': [lop_id(st, p['code']) for p in m['parts']], **({'loai': st['loai']} if st.get('loai') else {})})
    cat['sets'] = sets; save_catalog(cat)
    print(f"Xong bộ {st['id']}: {len(m['parts'])} lớp")


CUC = ['tt', 'b', 'd', 'n', 'ntn', 'tn', 't', 'tb', 'sh']   # Trung tâm, Bắc, Đông, Nam, Nam – Tây Nam, Tây Nam, Tây, Tây Bắc, Sông Hồng (tên hiện trên trang: CUC trong src/app.js)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--bo', default='qhpk', help='bộ lớp: qhpk (mặc định) hoặc mã bộ khác, vd qhc_tb')
    sp = ap.add_subparsers(dest='c', required=True)
    q = sp.add_parser('them'); q.add_argument('code'); q.add_argument('label'); q.add_argument('src')
    q.add_argument('--lop-ranh', action='append', metavar='TÊN_LỚP', help='lớp CAD chứa ranh lập quy hoạch (mặc định tự tìm)')
    q.add_argument('--chon-ranh', choices=['dan', 'lon', 'tat', 'lo'], default='dan', help='nhiều vùng ranh: dan = vùng chứa nhiều đối tượng nhất (mặc định), lon = vùng lớn nhất, tat = hợp tất cả các vùng ranh (một bản vẽ có nhiều khu liền kề), lo = nét ranh hở nhiều đoạn: lấy vùng bên trong các nét')
    q.add_argument('--gon', action='store_true', help='lớp nhẹ (hiện trạng): gộp vùng liền nhau cùng lớp, cùng màu, tô đặc không mẫu hatch, bỏ chữ, bỏ mọi nét trừ ranh')
    q.add_argument('--bo-nen', action='store_true', help='không lấy nền: bỏ các lớp CAD chỉ có nét, không có vùng tô (địa hình, đường, nhà, đường điện…), giữ lớp ranh')
    q.add_argument('--khong-cat', action='store_true', help='không cắt theo ranh (giữ mọi đối tượng trong cửa sổ Hà Nội)')
    q.add_argument('--lop-tat', action='append', metavar='TÊN_LỚP', help='lớp CAD đang tắt trong bản vẽ nhưng vẫn lấy (vd. hatch đất quy hoạch bị tắt nhầm)')
    q.add_argument('--theo-noi-dung', action='store_true', help='cắt theo vùng nội dung chính (hợp các vùng tô màu), bỏ khung tên, chú giải, nét lạc')
    q.add_argument('--to-mau-chuan', action='store_true', help='bản chỉ có màu xám: tô lại theo màu chuẩn của cùng tên lớp ở các phân khu khác')
    q.add_argument('--xa', action='append', metavar='TÊN_XÃ', help='cắt theo ranh xã, phường (bản vẽ không có ranh lập quy hoạch); cần QH_RANH_XA=<bản vẽ ranh xã phường .dwg>')
    q.add_argument('--khung', metavar='x0,y0,x1,y1', help='chỉ xét nét ranh trong khung này (bản vẽ có bản sao đặt lệch chỗ)')
    q.add_argument('--tru-ranh', action='append', metavar='TÊN_LỚP', help='trừ vùng bên trong lớp ranh này (phần thuộc đồ án khác, bản vẽ chỉ tô xám)')
    q.add_argument('--xref', action='append', metavar='TỆP', help='bản vẽ tham chiếu đi kèm (cùng thư mục): gộp vào, đặt dưới bản chính')
    q.add_argument('--xref-duc', action='store_true', help='đục phần nền (--xref) nằm dưới các vùng tô của bản chính (xref là hiện trạng, bản chính vẽ khu quy hoạch mới đè lên)')
    q.add_argument('--cuc', choices=CUC, help='cực của phân khu, xã này (mặc định: giữ như lần trước, hoặc theo cực của bộ)')
    q.add_argument('--ngay', help='ngày của tệp bản vẽ, vd. 26/12/2026, hiện ở mô tả lớp (mặc định dùng tháng của bộ)')
    q.set_defaults(f=cmd_them)
    q = sp.add_parser('bo'); q.add_argument('code'); q.set_defaults(f=cmd_bo)
    q = sp.add_parser('lam-lai'); q.add_argument('--thu-muc', required=True, help='thư mục chứa các bản vẽ gốc (tên tệp như trong danh sách)'); q.set_defaults(f=cmd_lam_lai)
    q = sp.add_parser('ds'); q.set_defaults(f=cmd_ds)
    q = sp.add_parser('dung'); q.add_argument('--chi', action='append', metavar='MÃ', help='chỉ dựng lại các bản vẽ này')
    q.add_argument('--khong-anh', action='store_true', help='không dựng ảnh tổng quan (máy không có Chromium); lớp nhỏ vẫn hiện đủ, zoom xa tải gói tọa độ'); q.set_defaults(f=cmd_dung)
    q = sp.add_parser('bo-tao'); q.add_argument('ma'); q.add_argument('ten'); q.add_argument('--nhom', required=True); q.add_argument('--don-vi', default='Xã')
    q.add_argument('--tien-to', required=True); q.add_argument('--z', type=int, default=6); q.add_argument('--legend', default='data/legend/qhtt_trinh.jpg'); q.add_argument('--thang', default=''); q.add_argument('--loai', choices=['qhc', 'qhpk'], help='gộp vào thẻ QHC xã / QHPK và xếp theo 9 cực'); q.add_argument('--cuc', choices=CUC, help='cả bộ thuộc một cực')
    q.set_defaults(f=cmd_bo_tao)
    a = ap.parse_args(); chon_bo(a.bo); a.f(a)
