# Lớp ảnh (bản đồ quét, ảnh nền, ảnh vệ tinh…) → lưới ảnh nhiều cấp theo VN-2000, gói và mã hóa như lớp QHTT trình.
# Nguồn nhận được:
#   .kmz / .kml           GroundOverlay (LatLonBox, có xoay, hoặc gx:LatLonQuad) — tọa độ WGS84
#   .tif / .tiff          GeoTIFF (tự đọc tọa độ); hoặc ảnh có tệp world (.tfw)
#   .jpg/.png/.webp/.tif  kèm tệp world cùng tên (.jgw .pgw .wld .tfw …) hoặc --points (điểm khống chế)
#   .pdf                  trang 1 dựng thành ảnh (--pdf-dpi), cần --points
# Hệ tọa độ nguồn (--crs): vn2000 (mặc định, kinh tuyến trục --lon0 105, k 0,9999), vn2000-6 (múi 6°, k 0,9996), wgs84, utm48
import os, io, re, json, math, shutil, zipfile, subprocess, struct
import numpy as np
from PIL import Image
from common import REPO, WORK, die, pack, write_enc, catalog, save_catalog, upsert_layer, size_mb, layer_dir, new_key, wrap, set_legend
import geo

Image.MAX_IMAGE_PIXELS = None
TS = 512                 # cỡ ô (điểm ảnh)
G = 4                    # số ô mỗi chiều trong một gói


# ---------------- hệ tọa độ ----------------
def to_vn(x, y, crs='vn2000', lon0=105.0):
    """Tọa độ nguồn → VN-2000 Hà Nội (kinh tuyến 105°, k 0,9999)."""
    x = np.asarray(x, float); y = np.asarray(y, float)
    if crs == 'vn2000' and abs(lon0 - 105.0) < 1e-9: return x, y
    if crs in ('vn2000', 'vn2000-6'):
        k0 = 0.9996 if crs == 'vn2000-6' else 0.9999
        la, lo = geo.tm_inv(x, y, lon0, k0)          # trên elipxoit VN-2000 (= WGS84 về hình dạng)
        return geo.tm_fwd(la, lo)
    if crs == 'wgs84': return geo.wgs2vn(y, x)        # x = kinh độ, y = vĩ độ
    if crs == 'utm48':
        la, lo = geo.tm_inv(x, y, 105.0, 0.9996)      # UTM 48N trên WGS84
        return geo.wgs2vn(la, lo)
    die('hệ tọa độ chưa hỗ trợ: ' + crs)


def fit_h(src_xy, dst_uv, affine=False):
    """Ma trận 3×3 H: [u v 1] ~ H·[E N 1]. ≥4 điểm: phối cảnh; 3 điểm hoặc affine=True: affine."""
    P = np.asarray(src_xy, float); Q = np.asarray(dst_uv, float); n = len(P)
    m = P.mean(0); s = max(P.std(0).max(), 1e-9)          # chuẩn hóa cho ổn định số
    Pn = (P - m) / s; Nrm = np.array([[1 / s, 0, -m[0] / s], [0, 1 / s, -m[1] / s], [0, 0, 1]])
    if affine or n == 3:
        X = np.c_[Pn, np.ones(n)]; cu = np.linalg.lstsq(X, Q[:, 0], rcond=None)[0]; cv = np.linalg.lstsq(X, Q[:, 1], rcond=None)[0]
        H = np.array([cu, cv, [0, 0, 1]])
    else:
        rows = []
        for (x, y), (u, v) in zip(Pn, Q):
            rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); rows.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
        H = np.linalg.svd(np.asarray(rows))[2][-1].reshape(3, 3)
    H = H @ Nrm; return H / H[2, 2]


def apply_h(H, x, y):
    w = H[2, 0] * x + H[2, 1] * y + H[2, 2]
    return (H[0, 0] * x + H[0, 1] * y + H[0, 2]) / w, (H[1, 0] * x + H[1, 1] * y + H[1, 2]) / w


def grid_fit(W, Hh, pix2src, crs, lon0, n=9):
    """Lấy lưới điểm trên ảnh, đổi sang VN-2000, khớp H; trả về H và sai số lớn nhất (m)."""
    u, v = np.meshgrid(np.linspace(0, W, n), np.linspace(0, Hh, n)); u = u.ravel(); v = v.ravel()
    sx, sy = pix2src(u, v); E, N = to_vn(sx, sy, crs, lon0)
    H = fit_h(np.c_[E, N], np.c_[u, v]); Hi = np.linalg.inv(H)
    e2, n2 = apply_h(Hi, u, v); err = float(np.hypot(e2 - E, n2 - N).max())
    return H, err


# ---------------- đọc nguồn ----------------
class Src:
    def __init__(self, name, opener, W, Hh, H, err=0.0):
        self.name, self.open, self.W, self.Hh, self.H, self.err = name, opener, W, Hh, H, err
        Hi = np.linalg.inv(H); cu = np.array([0, W, W, 0, W / 2]); cv = np.array([0, 0, Hh, Hh, Hh / 2])
        E, N = apply_h(Hi, cu, cv); self.bbox = (E.min(), N.min(), E.max(), N.max())
        # m/điểm ảnh tại giữa ảnh
        e1, n1 = apply_h(Hi, np.array([W / 2, W / 2 + 1, W / 2]), np.array([Hh / 2, Hh / 2, Hh / 2 + 1]))
        self.res = math.sqrt(abs((e1[1] - e1[0]) * (n1[2] - n1[0]) - (e1[2] - e1[0]) * (n1[1] - n1[0])))


def _img_opener(path_or_bytes):
    def o():
        im = Image.open(io.BytesIO(path_or_bytes) if isinstance(path_or_bytes, bytes) else path_or_bytes); im.load()
        return im.convert('RGBA')
    return o


def read_world(path):
    stem = os.path.splitext(path)[0]; ext = os.path.splitext(path)[1].lower().lstrip('.')
    cands = [stem + '.wld', stem + '.' + (ext[0] + ext[-1] + 'w' if len(ext) >= 2 else 'w'), stem + '.' + ext + 'w']
    for c in cands + [c.upper() for c in cands]:
        if os.path.exists(c):
            v = [float(x) for x in open(c).read().split()[:6]]
            A, D, B, E, C, F = v
            return lambda u, vv: (C + A * (u - 0.5) + B * (vv - 0.5), F + D * (u - 0.5) + E * (vv - 0.5))
    return None


def read_geotiff(path):
    im = Image.open(path); t = im.tag_v2
    if 34264 in t:
        M = list(t[34264]); return im.size, (lambda u, v: (M[0] * u + M[1] * v + M[3], M[4] * u + M[5] * v + M[7]))
    if 33550 in t and 33922 in t:
        sx, sy = t[33550][:2]; tp = t[33922]; i, j, X, Y = tp[0], tp[1], tp[3], tp[4]
        off = 0.0
        if 34735 in t:  # GeoKeyDirectory: 1025 = GTRasterTypeGeoKey (2 = điểm ảnh là điểm → lệch nửa ô)
            k = list(t[34735])
            for q in range(4, len(k), 4):
                if k[q] == 1025 and k[q + 3] == 2: off = 0.5
        return im.size, (lambda u, v: (X + (u - i - off) * sx, Y - (v - j - off) * sy))
    return im.size, None


def read_points(path):
    """Điểm khống chế: JSON [[u, v, E, N], …] hoặc CSV/TXT mỗi dòng 'u v E N' (u, v: cột, hàng điểm ảnh)."""
    txt = open(path, encoding='utf-8').read()
    try: rows = json.loads(txt)
    except Exception: rows = [[float(x) for x in re.split(r'[,;\s]+', l.strip())[:4]] for l in txt.splitlines() if re.match(r'\s*-?\d', l)]
    rows = [r for r in rows if len(r) >= 4]
    if len(rows) < 3: die('cần ít nhất 3 điểm khống chế (cột, hàng, X, Y)')
    return np.asarray(rows, float)


def kml_overlays(kml, get_bytes):
    out = []
    for m in re.finditer(r'<GroundOverlay\b.*?</GroundOverlay>', kml, re.S):
        g = m.group(0)
        nm = (re.search(r'<name>(.*?)</name>', g, re.S) or [None, ''])[1].strip()
        href = re.search(r'<href>(.*?)</href>', g, re.S)
        if not href: continue
        href = href.group(1).strip()
        q = re.search(r'<gx:LatLonQuad>.*?<coordinates>(.*?)</coordinates>', g, re.S)
        if q:
            pts = [[float(a) for a in c.split(',')[:2]] for c in q.group(1).split()]   # lon,lat: dưới trái, dưới phải, trên phải, trên trái
            lon = np.array([pts[3][0], pts[2][0], pts[1][0], pts[0][0]]); lat = np.array([pts[3][1], pts[2][1], pts[1][1], pts[0][1]])
            E, N = geo.wgs2vn(lat, lon)
        else:
            f = lambda k: float(re.search(rf'<{k}>(.*?)</{k}>', g, re.S).group(1))
            n_, s_, e_, w_ = f('north'), f('south'), f('east'), f('west')
            rot = float(re.search(r'<rotation>(.*?)</rotation>', g, re.S).group(1)) if '<rotation>' in g else 0.0
            E, N = geo.wgs2vn(np.array([n_, n_, s_, s_]), np.array([w_, e_, e_, w_]))
            if rot:
                cx, cy = E.mean(), N.mean(); a = math.radians(rot); c, s = math.cos(a), math.sin(a)
                E, N = cx + (E - cx) * c - (N - cy) * s, cy + (E - cx) * s + (N - cy) * c
        data = get_bytes(href)
        if data is None: print('  bỏ qua (không thấy ảnh):', href); continue
        W, Hh = Image.open(io.BytesIO(data)).size
        H = fit_h(np.c_[E, N], np.array([[0, 0], [W, 0], [W, Hh], [0, Hh]]))
        out.append(Src(nm or href, _img_opener(data), W, Hh, H))
    return out


def sources(paths, crs='vn2000', lon0=105.0, points=None, affine=False, pdf_dpi=200):
    S = []
    for p in paths:
        low = p.lower()
        if not os.path.exists(p): die('không thấy tệp ' + p)
        if low.endswith('.kmz'):
            z = zipfile.ZipFile(p); names = z.namelist()
            kml = next((n for n in names if n.lower().endswith('.kml')), None)
            if not kml: die('KMZ không có tệp KML')
            base = os.path.dirname(kml)
            def gb(h, z=z, names=names, base=base):
                for c in (h, os.path.join(base, h), h.lstrip('/')):
                    if c in names: return z.read(c)
                return None
            S += kml_overlays(z.read(kml).decode('utf-8', 'replace'), gb)
            continue
        if low.endswith('.kml'):
            d = os.path.dirname(p)
            S += kml_overlays(open(p, encoding='utf-8').read(), lambda h: open(os.path.join(d, h), 'rb').read() if os.path.exists(os.path.join(d, h)) else None)
            continue
        img = p
        if low.endswith('.pdf'):
            out = f'{WORK}/pdf_{os.path.basename(p)}'
            subprocess.run(['pdftoppm', '-r', str(pdf_dpi), '-f', '1', '-l', '1', '-png', '-singlefile', p, out], check=True); img = out + '.png'
        size, f = (read_geotiff(img) if img.lower().endswith(('.tif', '.tiff')) else (Image.open(img).size, None))
        if f is None: f = read_world(img)
        W, Hh = size
        if points is not None:
            P = read_points(points); E, N = to_vn(P[:, 2], P[:, 3], crs, lon0)
            H = fit_h(np.c_[E, N], P[:, :2], affine); Hi = np.linalg.inv(H)
            e2, n2 = apply_h(Hi, P[:, 0], P[:, 1]); r = np.hypot(e2 - E, n2 - N)
            print('  sai số điểm khống chế (m):', ', '.join(f'{x:.2f}' for x in r), f'· lớn nhất {r.max():.2f}')
            S.append(Src(os.path.basename(p), _img_opener(img), W, Hh, H, float(r.max())))
        elif f is not None:
            sx, sy = f(np.array([0.0, W]), np.array([0.0, Hh]))
            c = crs
            if crs == 'vn2000' and np.all(np.abs(sx) <= 180) and np.all(np.abs(sy) <= 90): c = 'wgs84'; print('  tọa độ là độ → hiểu theo WGS84')
            H, err = grid_fit(W, Hh, f, c, lon0)
            S.append(Src(os.path.basename(p), _img_opener(img), W, Hh, H, err))
        else:
            die(f'{os.path.basename(p)}: không có tọa độ (không phải GeoTIFF, không có tệp world) — cần --points')
    if not S: die('không có ảnh nào để dựng')
    return S


# ---------------- dựng lưới ảnh ----------------
def white_alpha(a):
    """Làm trong suốt nền giấy trắng (giống cách làm lớp QHTT trình bản đầu)."""
    rgb = a[:, :, :3].astype(np.int16); mn = rgb.min(2); sat = rgb.max(2) - mn
    p = np.clip((mn - 232) / 18.0, 0, 1) * np.clip((24 - sat) / 12.0, 0, 1)
    a[:, :, 3] = (a[:, :, 3] * (1 - p)).astype(np.uint8); return a


def render_level0(S, out, r0, x0, y0, white=False):
    tm = TS * r0; os.makedirs(out, exist_ok=True); keys = set()
    for n, s in enumerate(S):
        im = s.open(); e0, n0, e1, n1 = s.bbox
        i0, i1 = int(math.floor((e0 - x0) / tm)), int(math.floor((e1 - x0) / tm)); j0, j1 = int(math.floor((n0 - y0) / tm)), int(math.floor((n1 - y0) / tm))
        cnt = 0
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                T = np.array([[r0, 0, x0 + i * tm], [0, -r0, y0 + (j + 1) * tm], [0, 0, 1]])
                M = s.H @ T; M = M / M[2, 2]
                t = im.transform((TS, TS), Image.PERSPECTIVE, tuple(M.ravel()[:8]), Image.BICUBIC, fillcolor=(0, 0, 0, 0))
                a = np.asarray(t).copy()
                if not a[:, :, 3].any(): continue
                if white: a = white_alpha(a)
                k = f'{i}_{j}'; f = f'{out}/{k}.png'; t = Image.fromarray(a, 'RGBA')
                if k in keys: base = Image.open(f).convert('RGBA'); base.alpha_composite(t); t = base
                t.save(f, compress_level=1); keys.add(k); cnt += 1
        print(f'  [{n + 1}/{len(S)}] {s.name}: {cnt} ô', flush=True)
        im.close()
    return sorted(keys)


def _merge(args):
    R, z, pi, pj, ch = args
    cv = Image.new('RGBA', (TS * 2, TS * 2), (0, 0, 0, 0))
    for i, j in ch: cv.paste(Image.open(f'{R}/{z}/{i}_{j}.png').convert('RGBA'), ((i - 2 * pi) * TS, (1 - (j - 2 * pj)) * TS))
    cv.resize((TS, TS), Image.LANCZOS).save(f'{R}/{z + 1}/{pi}_{pj}.png', compress_level=1)
    return f'{pi}_{pj}'


def _avif(args):
    R, z, k, q = args
    a = np.asarray(Image.open(f'{R}/{z}/{k}.png').convert('RGBA')).copy()
    al = a[:, :, 3]
    if not al.any(): return z, k, None
    b = io.BytesIO()
    if al.min() == 255: Image.fromarray(np.ascontiguousarray(a[:, :, :3]), 'RGB').save(b, 'AVIF', quality=q, speed=6, subsampling='4:4:4')
    else:
        a[al == 0] = 0; Image.fromarray(a, 'RGBA').save(b, 'AVIF', quality=q, speed=6, subsampling='4:4:4')
    return z, k, b.getvalue()


def nice(r):
    e = 10 ** math.floor(math.log10(r)); m = r / e
    for c in (1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10):
        if m <= c * 1.0001: return c * e
    return 10 * e


def run(paths, lid, name=None, sub=None, legend=None, z=None, visible=None, opacity=None,
        crs='vn2000', lon0=105.0, points=None, affine=False, res=None, white=False, q=45, pdf_dpi=200, bbox=None):
    """Dựng lớp ảnh thành ô bản đồ chuẩn web (XYZ) như guland — trình duyệt chỉ việc hiện ảnh."""
    import xyz
    S = sources(paths, crs, lon0, points, affine, pdf_dpi)
    worst = max(s.err for s in S)
    if worst > 0: print(f'Sai số khớp tọa độ lớn nhất: {worst:.2f} m')
    cat = catalog(); d = layer_dir(cat, lid, 'xyz')   # lớp đã có thì ghi đè đúng thư mục cũ
    for c in cat['layers']:                           # chú giải nằm trong thư mục sắp xóa thì không được
        if (c.get('legend') or '').startswith(d + '/'): die(f'chú giải của lớp {c["id"]} nằm trong {d}: chuyển chú giải ra data/legend trước')
    key = new_key(d)
    man, Ec, Nc = xyz.build(S, d, key, name or lid, white=white, q=q, res=res, tag='xyz_' + lid)
    e = upsert_layer(cat, {'id': lid, 'kind': 'xyz', 'dir': d, 'name': name, 'sub': sub, 'z': z, 'visible': visible, 'opacity': opacity, 'key': wrap(key),
                           'z0': man['z0'], 'z1': man['z1']})  # dải zoom: trang mở lớp ẩn mà chưa cần tải mục lục ô
    if not e.get('name'): e['name'] = lid
    if legend: set_legend(cat, e, legend)
    save_catalog(cat)
    la, lo = geo.vn2wgs(Ec, Nc)
    print(f'Xong lớp {lid} ({d}). Tâm vùng ảnh: {float(la):.5f},{float(lo):.5f}', flush=True)
    return float(la), float(lo)
