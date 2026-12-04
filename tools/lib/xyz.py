# Cắt ảnh có tọa độ thành ô bản đồ chuẩn web (XYZ, Web Mercator) như guland: trình duyệt chỉ việc hiện ảnh.
# Nguồn: danh sách Src (raster.py) — mỗi nguồn có H: VN-2000 → điểm ảnh nguồn, bbox VN-2000, độ phân giải.
# Kết quả: <dir>/pyr.bin (bảng ô, nén gzip, mã hóa) + <dir>/<z>/p<gx>_<gy>.bin (gói g×g ô AVIF).
import os, io, math, json, gzip, shutil
import numpy as np
from PIL import Image
from common import REPO, WORK, die, pack, write_enc
import geo

Image.MAX_IMAGE_PIXELS = None
G = 4              # số ô mỗi chiều trong một gói
R_EARTH = 6378137.0


def lonlat_tile(lon, lat, z):
    n = 2 ** z; x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tile_lonlat(x, y, z):
    n = 2 ** z; lon = x / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n)))); return lon, lat


def fit_h(src, dst):
    """H: [dst 1] ~ H·[src 1] từ 4 cặp điểm"""
    rows = []
    for (x, y), (u, v) in zip(src, dst):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); rows.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    H = np.linalg.svd(np.asarray(rows, float))[2][-1].reshape(3, 3); return H / H[2, 2]


def tile_h(x, y, z, ts):
    """Điểm ảnh của ô (0..ts) → VN-2000 (phép phối cảnh khớp 4 góc; sai số rất nhỏ trong một ô)."""
    cs = [(0, 0), (ts, 0), (ts, ts), (0, ts)]; vn = []
    for px, py in cs:
        lon, lat = tile_lonlat(x + px / ts, y + py / ts, z); E, N = geo.wgs2vn(lat, lon); vn.append((float(E), float(N)))
    # chuẩn hóa tọa độ VN-2000 quanh góc đầu để giữ độ chính xác số
    e0, n0 = vn[0]; Hn = fit_h(cs, [(e - e0, n - n0) for e, n in vn])
    T = np.array([[1, 0, e0], [0, 1, n0], [0, 0, 1.0]]); return T @ Hn, vn


def choose(res, lat):
    """Zoom lớn nhất và cỡ ô (bội 32, 256–512 px) sao cho m/điểm ảnh gần độ phân giải gốc."""
    side = lambda z: 2 * math.pi * R_EARTH * math.cos(math.radians(lat)) / 2 ** z
    z = max(8, math.ceil(math.log2(2 * math.pi * R_EARTH * math.cos(math.radians(lat)) / (512 * res))))
    ts = int(min(512, max(256, round(side(z) / res / 32) * 32)))
    return min(z, 19), ts


class GridSrc:
    """Nhiều ô ảnh nằm trên một lưới VN-2000 đều nhau (như lớp QHTT trình): ghép khảm các ô cần rồi biến đổi một lần,
    không có đường nối giữa các ô."""
    def __init__(self, files, x0, y0, tm, px):
        self.f = files; self.x0, self.y0, self.tm, self.px = x0, y0, tm, px; self.r = tm / px; self.res = self.r
        ij = np.array(list(files.keys())); self.bbox = (x0 + ij[:, 0].min() * tm, y0 + ij[:, 1].min() * tm, x0 + (ij[:, 0].max() + 1) * tm, y0 + (ij[:, 1].max() + 1) * tm)
        self.cache = {}
    def tile(self, i, j):
        k = (i, j)
        if k not in self.cache:
            if len(self.cache) > 64: self.cache.clear()
            p = self.f.get(k); self.cache[k] = Image.open(p).convert('RGB') if p else None
        return self.cache[k]
    def draw(self, Ht, ts, vn):
        es = [p[0] for p in vn]; ns = [p[1] for p in vn]
        i0, i1 = int((min(es) - self.x0) // self.tm), int((max(es) - self.x0) // self.tm); j0, j1 = int((min(ns) - self.y0) // self.tm), int((max(ns) - self.y0) // self.tm)
        P = self.px; mos = Image.new('RGBA', ((i1 - i0 + 1) * P, (j1 - j0 + 1) * P), (0, 0, 0, 0)); any_ = False
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                t = self.tile(i, j)
                if t is not None: mos.paste(t, ((i - i0) * P, (j1 - j) * P)); any_ = True
        if not any_: return None
        X = self.x0 + i0 * self.tm; Yt = self.y0 + (j1 + 1) * self.tm; r = self.r
        M = np.array([[1 / r, 0, -X / r], [0, -1 / r, Yt / r], [0, 0, 1.0]]) @ Ht; M = M / M[2, 2]
        return mos.transform((ts, ts), Image.PERSPECTIVE, tuple(M.ravel()[:8]), Image.BICUBIC, fillcolor=(0, 0, 0, 0))


def draw_src(s, img, Ht, ts):
    """Ảnh nguồn thường: nới mép 2 điểm ảnh (lặp mép) để các tờ giáp nhau chồng lên nhau, không lộ đường nối."""
    M = np.array([[1, 0, 2], [0, 1, 2], [0, 0, 1.0]]) @ s.H @ Ht; M = M / M[2, 2]
    return img.transform((ts, ts), Image.PERSPECTIVE, tuple(M.ravel()[:8]), Image.BICUBIC, fillcolor=(0, 0, 0, 0))


def pad_open(s):
    a = np.asarray(s.open().convert('RGBA'))
    return Image.fromarray(np.pad(a, ((2, 2), (2, 2), (0, 0)), mode='edge'), 'RGBA')


# ---- dựng ô cấp chi tiết nhất (chạy song song theo khối) ----
_S = None; _MASK = None
def _init(srcs, mask):
    global _S, _MASK
    _S = srcs; _MASK = mask


def _block(args):
    tiles, z, ts, out, white = args
    cache = {}; done = []
    BB = np.array([s.bbox for s in _S])
    for x, y in tiles:
        Ht, vn = tile_h(x, y, z, ts)
        es = [p[0] for p in vn]; ns = [p[1] for p in vn]; tb = (min(es), min(ns), max(es), max(ns))
        idx = np.nonzero((BB[:, 0] <= tb[2]) & (BB[:, 2] >= tb[0]) & (BB[:, 1] <= tb[3]) & (BB[:, 3] >= tb[1]))[0]
        if not len(idx): continue
        canvas = None
        for i in idx:
            s = _S[i]
            if isinstance(s, GridSrc): t = s.draw(Ht, ts, vn)
            else:
                if i not in cache:
                    if len(cache) > 48: cache.clear()
                    cache[i] = pad_open(s)
                t = draw_src(s, cache[i], Ht, ts)
            if t is None: continue
            if canvas is None: canvas = t
            else: canvas.alpha_composite(t)
        if canvas is None: continue
        a = np.asarray(canvas).copy()
        a[a[:, :, 3] < 8] = 0
        if _MASK is not None:
            mimg, MH = _MASK; M = MH @ Ht; M = M / M[2, 2]
            m = np.asarray(mimg.transform((ts, ts), Image.PERSPECTIVE, tuple(M.ravel()[:8]), Image.BILINEAR, fillcolor=0)).astype(np.uint16)
            a[:, :, 3] = (a[:, :, 3].astype(np.uint16) * m // 255).astype(np.uint8)
        if white:
            from raster import white_alpha
            a = white_alpha(a)
        if not a[:, :, 3].any(): continue
        Image.fromarray(a, 'RGBA').save(f'{out}/{z}/{x}_{y}.png', compress_level=1); done.append(f'{x}_{y}')
    return done


def _merge(args):
    R, z, px, py, ts = args
    cv = Image.new('RGBA', (ts * 2, ts * 2), (0, 0, 0, 0)); any_ = False
    for dx in (0, 1):
        for dy in (0, 1):
            f = f'{R}/{z}/{2 * px + dx}_{2 * py + dy}.png'
            if os.path.exists(f): cv.paste(Image.open(f).convert('RGBA'), (dx * ts, dy * ts)); any_ = True
    if not any_: return None
    cv.resize((ts, ts), Image.LANCZOS).save(f'{R}/{z - 1}/{px}_{py}.png', compress_level=1)
    return f'{px}_{py}'


def _avif(args):
    R, z, k, q = args
    a = np.asarray(Image.open(f'{R}/{z}/{k}.png').convert('RGBA')).copy(); al = a[:, :, 3]
    if not al.any(): return z, k, None
    b = io.BytesIO()
    if al.min() == 255: Image.fromarray(np.ascontiguousarray(a[:, :, :3]), 'RGB').save(b, 'AVIF', quality=q, speed=6, subsampling='4:4:4')
    else:
        a[al == 0] = 0; Image.fromarray(a, 'RGBA').save(b, 'AVIF', quality=q, speed=6, subsampling='4:4:4')
    return z, k, b.getvalue()


def build(srcs, d, key, name, white=False, mask=None, q=40, zmin=8, zmax=None, ts=None, extra=None, tag='xyz', res=None):
    from multiprocessing import Pool
    E0 = min(s.bbox[0] for s in srcs); N0 = min(s.bbox[1] for s in srcs); E1 = max(s.bbox[2] for s in srcs); N1 = max(s.bbox[3] for s in srcs)
    lats, lons = geo.vn2wgs(np.array([E0, E1, E0, E1]), np.array([N0, N0, N1, N1]))
    lat_c = float(np.mean(lats)); res = res or min(s.res for s in srcs)
    z1, t1 = choose(res, lat_c)
    zmax = zmax or z1; ts = ts or t1
    xa, ya = lonlat_tile(float(lons.min()), float(lats.max()), zmax); xb, yb = lonlat_tile(float(lons.max()), float(lats.min()), zmax)
    tiles = [(x, y) for x in range(int(xa), int(xb) + 1) for y in range(int(ya), int(yb) + 1)]
    only = os.environ.get('XYZ_ONLY')   # thử nhanh một vùng: "lon0,lat0,lon1,lat1"
    if only:
        o = [float(v) for v in only.split(',')]; pa = lonlat_tile(o[0], o[3], zmax); pb = lonlat_tile(o[2], o[1], zmax)
        tiles = [(x, y) for x, y in tiles if pa[0] - 1 <= x <= pb[0] and pa[1] - 1 <= y <= pb[1]]
    m_px = 2 * math.pi * R_EARTH * math.cos(math.radians(lat_c)) / 2 ** zmax / ts
    print(f'{len(srcs)} ảnh nguồn, gốc {res:.2f} m/điểm ảnh → ô zoom {zmin}–{zmax}, {ts} px ({m_px:.2f} m/điểm ảnh); khung {len(tiles)} ô', flush=True)
    R = f'{WORK}/{tag}'; shutil.rmtree(R, ignore_errors=True)
    for z in range(zmin, zmax + 1): os.makedirs(f'{R}/{z}', exist_ok=True)
    blocks = {}
    for x, y in tiles: blocks.setdefault((x >> 3, y >> 3), []).append((x, y))
    jobs = [(b, zmax, ts, R, white) for b in blocks.values()]
    levels = {}; n = 0
    with Pool(max(1, os.cpu_count() or 2), initializer=_init, initargs=(srcs, mask)) as pool:
        got = []
        for r in pool.imap_unordered(_block, jobs, chunksize=1):
            got += r; n += 1
            if n % 50 == 0: print(f'  ô zoom {zmax}: {n}/{len(jobs)} khối, {len(got)} ô', flush=True)
        levels[zmax] = sorted(got); print(f'  zoom {zmax}: {len(got)} ô', flush=True)
        for z in range(zmax, zmin, -1):
            par = sorted({(int(k.split('_')[0]) >> 1, int(k.split('_')[1]) >> 1) for k in levels[z]})
            levels[z - 1] = sorted(k for k in pool.map(_merge, [(R, z, px, py, ts) for px, py in par], chunksize=8) if k)
        print('  số ô theo zoom:', {z: len(levels[z]) for z in sorted(levels)}, flush=True)
        enc = {}
        for i, (z, k, b) in enumerate(pool.imap_unordered(_avif, [(R, z, k, q) for z in levels for k in levels[z]], chunksize=8)):
            if b: enc[(z, k)] = b
            if i % 2000 == 0 and i: print(f'  nén ảnh {i}…', flush=True)
    D = f'{REPO}/{d}'; shutil.rmtree(D, ignore_errors=True); tot = 0; nf = 0
    tl = {}
    for z in sorted(levels):
        ks = [k for k in levels[z] if (z, k) in enc]; tl[str(z)] = ks; groups = {}
        for k in ks:
            x, y = map(int, k.split('_')); groups.setdefault((x // G, y // G), []).append((x, y, enc[(z, k)]))
        for (gx, gy), ts_ in groups.items():
            ts_.sort(); tot += write_enc(f'{d}/{z}/p{gx}_{gy}.bin', pack(ts_), key); nf += 1
    man = {'kind': 'xyz', 'name': name, 'z0': zmin, 'z1': zmax, 'ts': ts, 'g': G, 'fmt': 'avif', 'tiles': tl}
    if extra: man.update(extra)
    write_enc(f'{d}/pyr.bin', gzip.compress(json.dumps(man, separators=(',', ':')).encode(), 9), key)
    print(f'  {nf} gói, {tot / 1e6:.1f} MB', flush=True)
    return man, (E0 + E1) / 2, (N0 + N1) / 2
