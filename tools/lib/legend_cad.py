# Dựng chú giải cho lớp CAD từ chính bảng chú giải vẽ trong bản vẽ (ô mẫu hatch, ký hiệu, nét ranh giới):
# vẽ nét bằng hàm vẽ của trang (độ nét gấp 3 ảnh quét), chữ lấy đúng chữ trong CAD.
# Ghi: <dir>/leg.bin (danh sách: ô mẫu + tên, mã hóa bằng khóa của lớp) và <dir>/legfull.bin (ảnh cả bảng chú giải).
import base64, gzip, io, json, os, re, statistics
from common import WORK, REPO, catalog, save_catalog, key_for, write_enc, die
import browser

SC = 3            # ảnh ô mẫu nét gấp 3 kích thước hiển thị (rõ trên màn hình điện thoại)
CA = (84, 42)     # ô mẫu sử dụng đất (điểm ảnh hiển thị)
CB = (96, 72)     # ô ký hiệu
FULL_PX_M = 0.6   # ảnh cả bảng: điểm ảnh / mét (vừa đọc được, nhẹ để điện thoại giải mã nhanh)
KEEP = {'TMDV', 'TOD', 'TTCN', 'ICD', 'CNC', 'NNCNC', 'TDTT', 'KCN', 'CCN', 'HTKT', 'TT', 'DV'}
FIX = {'ba đình': 'Ba Đình', 'hà nội': 'Hà Nội', 'dự an': 'dự án'}


def nice(s):
    """CHỮ IN HOA trong CAD → chữ thường, viết hoa đầu câu; giữ chữ viết tắt."""
    s = re.sub(r'\s+', ' ', s.replace('\n', ' ')).strip().rstrip(':').strip()
    toks = s.split(' ')
    out = ' '.join(t if re.sub(r'[^A-Z]', '', t) in KEEP and re.sub(r'[^A-Za-z]', '', t).isupper() and len(re.sub(r'[^A-Z]', '', t)) == len(re.sub(r'[^A-Za-zÀ-ỹ]', '', t)) else t.lower() for t in toks)
    for a, b in FIX.items(): out = out.replace(a, b)
    out = re.sub(r'(^|\(\s*)(\w)', lambda m: m.group(1) + m.group(2).upper(), out)
    return out.replace(' )', ')').replace('( ', '(')


def load_texts(lid):
    f = f'{WORK}/{lid}/src.json'
    if not os.path.exists(f): die('chưa có dữ liệu bản vẽ trong phiên này: chạy lại lệnh cad cho lớp ' + lid)
    h = json.load(open(f))['header']; ox, oy = h['origin']; L = [n for n, c in h['layers']]
    return [dict(x=t[0] + ox, y=t[1] + oy, h=t[2], lay=L[t[8]], s=t[6], u=re.sub(r'\s+', ' ', t[6].replace('\n', ' ')).strip().upper()) for t in h['texts']]


def split(s):
    """tên + phần giải thích trong ngoặc (hiện chữ nhỏ)"""
    s = nice(s); i = s.find(' (')
    return (s[:i], s[i + 1:]) if i > 0 else (s, '')


def find(T, txt, near=None, lim=5000):
    c = [t for t in T if t['u'].rstrip(':').strip() == txt]
    if near: c = [t for t in c if abs(t['x'] - near['x']) < lim and abs(t['y'] - near['y']) < lim]
    return sorted(c, key=lambda t: (t['x'], -t['y']))


def build(lid, quiet=False):
    T = load_texts(lid)
    A = find(T, 'KÝ HIỆU CHỨC NĂNG SỬ DỤNG ĐẤT')
    if not A: return None                       # bản vẽ không có bảng chú giải kiểu QH06
    a = A[0]; lay = a['lay']
    qh = [t for t in find(T, 'QUY HOẠCH', a) if t['x'] < a['x']]
    if not qh: return None
    qh = min(qh, key=lambda t: abs(t['x'] - a['x']) + abs(t['y'] - a['y']))
    kf = [t for t in find(T, 'KÝ HIỆU CHỨC NĂNG', a)]; kr = [t for t in find(T, 'KÝ HIỆU RANH GIỚI', a)]
    xl0, xl1 = qh['x'] + 500, a['x'] - 200                        # cột tên loại đất
    lab = sorted([t for t in T if t['lay'] == lay and xl0 < t['x'] < xl1 and a['y'] - 4500 < t['y'] < qh['y'] + 400], key=lambda t: -t['y'])
    bot = min(t['y'] for t in lab) - 120
    X0, Y0, X1, Y1 = qh['x'] - 120, bot, a['x'] + 1300, max(t['y'] for t in lab) + 120
    with browser.serve() as url, browser.page(url, tiler=True, viewport=(800, 600), dpr=1) as (pg, errors):
        pg.evaluate(f'() => window.__QH.tiler.loadAll({json.dumps(lid)})')
        pg.evaluate(f'() => window.__QH.layers.find(l => l.id === {json.dumps(lid)}).vd.hidden.fill(0)')   # bảng chú giải có thể nằm trong lớp CAD tắt sẵn
        geo, lgeo = pg.evaluate('''([id, x0, y0, x1, y1]) => { const v = window.__QH.layers.find(l => l.id === id).vd, B = v.pBox, LB = v.lBox;
          const f = (idx, B) => idx.search(x0 - v.ox, y0 - v.oy, x1 - v.ox, y1 - v.oy).map(i => [B[4*i] + v.ox, B[4*i+1] + v.oy, B[4*i+2] + v.ox, B[4*i+3] + v.oy]);
          return [f(v.idxP, B), f(v.idxL, LB)]; }''', [lid, X0, Y0, X1, Y1])
        def png(x0, y0, x1, y1, W, H, text=True, R=SC):   # W×H: cỡ hiển thị; ảnh thật gấp R (nét dày như trên bản đồ)
            from PIL import Image
            b = pg.evaluate(f'() => window.__QH.tiler.box({json.dumps(lid)}, {x0}, {y0}, {x1}, {y1}, {W}, {H}, {json.dumps(text)}, {R})')
            return Image.open(io.BytesIO(base64.b64decode(b))).convert('RGBA')
        # --- ô mẫu sử dụng đất: cột theo các ô hatch cỡ chuẩn, hàng theo tên loại đất
        items = [t for t in lab if t['h'] < 30 and t['y'] < qh['y']]
        heads = [t for t in lab if t['h'] >= 30 and t['y'] < qh['y'] + 40]
        xlab = min(t['x'] for t in items)
        sw = [g for g in geo if 90 < g[2] - g[0] < 170 and 40 < g[3] - g[1] < 90 and g[0] < xlab - 30]
        if len(sw) < 8: die('không nhận ra ô mẫu trong bảng chú giải CAD')
        cw = statistics.median(g[2] - g[0] for g in sw); chh = statistics.median(g[3] - g[1] for g in sw)
        xs = sorted(g[0] for g in sw); cols = []
        for x in xs:
            if not cols or x - cols[-1][-1] > 40: cols.append([x])
            else: cols[-1].append(x)
        cols = [statistics.median(c) for c in cols if len(c) >= 2][:4]
        dy = statistics.median(min(((g[1] + g[3]) / 2 - t['y'] for t in items), key=abs) for g in sw)
        top = [t for t in lab if t['y'] > qh['y'] + 40 and abs(t['x'] - xlab) < 60]                   # ranh giới đặt trên đầu bảng (2045, 2065)
        cells, rows_a = [], []
        from PIL import Image
        def ink(im):   # ô có nét vẽ (nền trong suốt coi là trắng)
            g = Image.alpha_composite(Image.new('RGBA', im.size, (255, 255, 255, 255)), im).convert('L')
            return sum(g.point(lambda v: 255 if v < 230 else 0).histogram()[255:]) > 0.02 * im.width * im.height
        ev = sorted([(t['y'], 'h', t) for t in heads] + [(t['y'], 'i', t) for t in items], key=lambda e: -e[0])
        pad = 2.0; bw = cw + 2 * pad; bh = bw * CA[1] / CA[0]
        for _, k, t in ev:
            if k == 'h': rows_a.append({'h': nice(t['s'])}); continue
            c0 = t['y'] + dy; near = [(g[1] + g[3]) / 2 for g in sw if abs((g[1] + g[3]) / 2 - c0) < 45]
            cy = statistics.median(near) if near else c0; s4 = []
            for cx in cols:
                g = min((g for g in sw if abs((g[0] + g[2]) / 2 - (cx + cw / 2)) < 40 and abs((g[1] + g[3]) / 2 - cy) < 40), key=lambda g: abs((g[1] + g[3]) / 2 - cy), default=None)
                if g: gx, gy, gw = (g[0] + g[2]) / 2, (g[1] + g[3]) / 2, g[2] - g[0] + 2 * pad
                else: gx, gy, gw = cx + cw / 2, cy, bw + 4
                im = png(gx - gw / 2, gy - gw * CA[1] / CA[0] / 2, gx + gw / 2, gy + gw * CA[1] / CA[0] / 2, CA[0], CA[1], False)
                if ink(im): cells.append(im); s4.append(len(cells) - 1)
                else: s4.append(-1)
            while len(s4) < 4: s4.append(-1)
            tt_, nn_ = split(t['s']); r = {'t': tt_, 's': s4}
            if nn_: r['n'] = nn_
            rows_a.append(r)
        # --- ký hiệu chức năng, ranh giới
        xb0 = a['x'] + 80; bl = sorted([t for t in T if t['lay'] == lay and xb0 < t['x'] < a['x'] + 420 and bot < t['y'] < a['y'] + 60 and 24 < t['h'] < 31.5], key=lambda t: -t['y'])
        lb = []
        for t in bl:   # dòng "(...)" ngay dưới là phần tiếp của tên
            if lb and t['u'].startswith('(') and lb[-1]['y'] - t['y'] < 80: lb[-1] = dict(lb[-1], s=lb[-1]['s'] + ' ' + t['s'])
            else: lb.append(dict(t))
        hb = sorted([t for t in A[:1] + kf[:1] + kr[:1]], key=lambda t: -t['y'])
        sy = [g for g in geo if 30 < g[2] - g[0] < 70 and 30 < g[3] - g[1] < 70 and a['x'] - 60 < g[0] < a['x'] + 80]
        dyb = statistics.median(min(((g[1] + g[3]) / 2 - t['y'] for t in lb), key=abs) for g in sy) if sy else dy
        cellsb, rows_b = [], []
        ev = sorted([(t['y'], 'h', t) for t in hb] + [(t['y'], 'i', t) for t in lb], key=lambda e: -e[0])
        rg_y = kr[0]['y'] if kr else -1e18
        def fit(x0, x1, cy, h_m):   # khung hình vẽ (vùng + đường) nằm trong cột ký hiệu quanh hàng
            bb = [g for g in geo + lgeo if g[0] >= x0 - 5 and g[2] <= x1 + 5 and abs((g[1] + g[3]) / 2 - cy) < h_m * 0.6 and (g[2] - g[0]) < (x1 - x0) * 1.2]
            if not bb: return cy, h_m, (x0 + x1) / 2
            gy0, gy1 = min(g[1] for g in bb), max(g[3] for g in bb); gx0, gx1 = min(g[0] for g in bb), max(g[2] for g in bb)
            return (gy0 + gy1) / 2, max(h_m, (gy1 - gy0) * 1.12, (gx1 - gx0) * 1.12 * CB[1] / CB[0]), (gx0 + gx1) / 2
        def sym(x0, x1, cy, h_m, text=True, centre=True):
            W, H = CB[0], CB[1]
            if centre:
                cy, h_m, cx = fit(x0, x1, cy, h_m); w2 = h_m * W / H; x0, x1 = cx - w2 / 2, cx + w2 / 2
            wm = x1 - x0
            if wm / h_m > W / H:      # khung rộng (nét ranh giới): lấy đủ bề ngang, giữ tỉ lệ, đặt giữa ô
                hh = max(2, round(W * h_m / wm)); im = png(x0, cy - h_m / 2, x1, cy + h_m / 2, W, hh, text)
                c = Image.new('RGBA', (W * SC, H * SC), (255, 255, 255, 0)); c.alpha_composite(im, (0, (H * SC - im.height) // 2)); return c
            cx = (x0 + x1) / 2; w2 = h_m * W / H
            return png(cx - w2 / 2, cy - h_m / 2, cx + w2 / 2, cy + h_m / 2, W, H, text)
        for _, k, t in ev:
            if k == 'h':
                rows_b.append({'h': nice(t['s'])})
                if t is (kr[0] if kr else None):   # ranh giới trên đầu bảng
                    for tt in sorted(top, key=lambda q: -q['y']):
                        cellsb.append(sym(cols[-1] - 4, cols[-1] + cw + 4, tt['y'] + dy, 70, False, False)); rows_b.append({'t': nice(tt['s']), 'i': len(cellsb) - 1})
                continue
            if t['y'] < rg_y: im = sym(a['x'] - 20, t['x'] - 15, t['y'] + dyb, 60, False, False)
            else: im = sym(a['x'] - 40, a['x'] + 88, t['y'] + dyb, 56)
            tt_, nn_ = split(t['s']); r = {'t': tt_, 'i': len(cellsb)}; cellsb.append(im)
            if nn_: r['n'] = nn_
            rows_b.append(r)
        # --- ảnh cả bảng chú giải
        FW, FH = int((X1 - X0) * FULL_PX_M), int((Y1 - Y0) * FULL_PX_M); full = Image.new('RGBA', (FW, FH), (255, 255, 255, 255)); TS = 1400
        for py in range(0, FH, TS):
            for px in range(0, FW, TS):
                w, h = min(TS, FW - px), min(TS, FH - py)
                im = png(X0 + px / FULL_PX_M, Y1 - (py + h) / FULL_PX_M, X0 + (px + w) / FULL_PX_M, Y1 - py / FULL_PX_M, w, h, True, 1)
                full.alpha_composite(im, (px, py))
        bad = [e for e in errors if 'net::ERR' not in e]
        if bad and not quiet: print('  cảnh báo khi vẽ:', bad[:2])

    def sprite(cs, cell, ncol):   # nền trong suốt: chỉ nét CAD, không thêm nền
        W, H = cell[0] * SC, cell[1] * SC; n = max(1, len(cs)); nr = (n + ncol - 1) // ncol
        im = Image.new('RGBA', (W * ncol, H * nr), (255, 255, 255, 0))
        for i, c in enumerate(cs): im.alpha_composite(c, ((i % ncol) * W, (i // ncol) * H))
        b = io.BytesIO(); im.save(b, 'WEBP', quality=92, alpha_quality=100, method=6)
        return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode(), (ncol * cell[0], nr * cell[1])
    spa, (swa, sha) = sprite(cells, CA, 10); spb, (swb, shb) = sprite(cellsb, CB, 8)
    leg = {'title': 'Chú giải', 'src': 'Theo bảng chú giải trong bản vẽ CAD của lớp (vẽ lại từ CAD)',
           'a': {'cols': ['Quy hoạch', 'Đợt đầu', 'Dài hạn', 'Trong tuyến xanh'], 'cw': CA[0], 'ch': CA[1], 'sw': swa, 'sh': sha, 'sprite': spa, 'rows': rows_a},
           'b': {'cw': CB[0], 'ch': CB[1], 'sw': swb, 'sh': shb, 'sprite': spb, 'rows': rows_b}}
    fb = io.BytesIO(); full.convert('RGB').save(fb, 'WEBP', quality=88, method=4)
    cat = catalog(); e = next(c for c in cat['layers'] if c['id'] == lid); d = e['dir']; key = key_for(d + '.bin')
    if not key: die('không có khóa của lớp ' + lid)
    n1 = write_enc(f'{d}/leg.bin', gzip.compress(json.dumps(leg, ensure_ascii=False).encode()), key)
    n2 = write_enc(f'{d}/legfull.bin', fb.getvalue(), key)
    e['leg'], e['legimg'] = f'{d}/leg.bin', f'{d}/legfull.bin'; save_catalog(cat)
    if not quiet:
        print(f'Chú giải từ CAD: {sum(1 for r in rows_a if "t" in r)} loại đất ({len(cells)} ô mẫu), {sum(1 for r in rows_b if "t" in r)} ký hiệu; '
              f'{n1 / 1e3:.0f} KB + ảnh cả bảng {FW}×{FH} {n2 / 1e3:.0f} KB')
    return leg, full


# ---- chú giải một cột (ô mẫu + tên) lấy từ một khung chú giải trong bản vẽ, ghi cho lớp khác (vd lớp RGPK tách từ sơ đồ)
NAMES = ['Sông Hồng', 'Hà Đông', 'Xuân Mai', 'Tây Thăng Long', 'Thăng Long', 'Hồ Tây', 'Ba Vì', 'Pháp Vân', 'Cầu Giẽ', 'Hòa Lạc',
         'Phú Xuyên', 'Vân Đình', 'Đại Nghĩa', 'Sơn Tây', 'Tây Đằng', 'Tản Viên Sơn', 'Hà Nội']
ABBR = ['QL6', 'QL 32', 'QL 1', 'QL', 'ĐL', 'CNC', 'CN']


def proper(s):
    s = nice(s)
    for n in NAMES: s = re.sub(re.escape(n), n, s, flags=re.I)
    for a_ in ABBR: s = re.sub(r'(?<![\wÀ-ỹ])' + re.escape(a_) + r'(?![\wÀ-ỹ])', a_, s, flags=re.I)
    s = re.sub(r'phía (bắc|nam|đông|tây)( (bắc|nam))?', lambda m: 'phía ' + ' '.join(w.capitalize() for w in m.group(0)[5:].split()), s)
    return s


def build_column(src_lid, dst_lid, box, title, tab_name, quiet=False):
    """Ô mẫu (vùng/đường) ở bên trái tên trong khung box (tọa độ của lớp nguồn) → chú giải thẻ 'b' của lớp đích."""
    from PIL import Image
    T = load_texts(src_lid)
    x0, y0, x1, y1 = box
    lab = sorted([t for t in T if x0 <= t['x'] <= x1 and y0 <= t['y'] <= y1], key=lambda t: -t['y'])
    if not lab: die('không thấy chữ trong khung chú giải')
    xl = min(t['x'] for t in lab)
    with browser.serve() as url, browser.page(url, tiler=True, viewport=(800, 600), dpr=1) as (pg, errors):
        pg.evaluate(f'() => window.__QH.tiler.loadAll({json.dumps(src_lid)})')
        pg.evaluate(f'() => window.__QH.layers.find(l => l.id === {json.dumps(src_lid)}).vd.hidden.fill(0)')
        geo = pg.evaluate('''([id, x0, y0, x1, y1]) => { const v = window.__QH.layers.find(l => l.id === id).vd, B = v.pBox;
          return v.idxP.search(x0 - v.ox, y0 - v.oy, x1 - v.ox, y1 - v.oy).map(i => [B[4*i] + v.ox, B[4*i+1] + v.oy, B[4*i+2] + v.ox, B[4*i+3] + v.oy]); }''', [src_lid, x0, y0, xl, y1])
        sw = [g for g in geo if g[2] <= xl and g[2] - g[0] > 100]
        cells, rows = [], []
        for t in lab:
            g = min(sw, key=lambda g: abs((g[1] + g[3]) / 2 - t['y']), default=None)
            if g is None or abs((g[1] + g[3]) / 2 - t['y']) > (g[3] - g[1]): continue
            gx, gy, gw = (g[0] + g[2]) / 2, (g[1] + g[3]) / 2, (g[2] - g[0]) * 1.08
            b = pg.evaluate(f'() => window.__QH.tiler.box({json.dumps(src_lid)}, {gx - gw / 2}, {gy - gw * CA[1] / CA[0] / 2}, {gx + gw / 2}, {gy + gw * CA[1] / CA[0] / 2}, {CA[0]}, {CA[1]}, false, {SC})')
            cells.append(Image.open(io.BytesIO(base64.b64decode(b))).convert('RGBA'))
            rows.append({'t': proper(t['s']), 'i': len(cells) - 1})
    W, H = CA[0] * SC, CA[1] * SC; ncol = 8; nr = (len(cells) + ncol - 1) // ncol
    im = Image.new('RGBA', (W * ncol, H * nr), (255, 255, 255, 0))
    for i, c in enumerate(cells): im.alpha_composite(c, ((i % ncol) * W, (i // ncol) * H))
    bb = io.BytesIO(); im.save(bb, 'WEBP', quality=92, alpha_quality=100, method=6)
    leg = {'title': title, 'src': 'Theo chú giải của sơ đồ trong bản vẽ CAD (vẽ lại từ CAD)', 'nb': tab_name,
           'b': {'cw': CA[0], 'ch': CA[1], 'sw': ncol * CA[0], 'sh': nr * CA[1], 'sprite': 'data:image/webp;base64,' + base64.b64encode(bb.getvalue()).decode(), 'rows': rows}}
    # khóa riêng (không theo khóa lớp): dựng lại lớp không làm mất chú giải này
    from common import new_key, wrap
    cat = catalog(); e = next(c for c in cat['layers'] if c['id'] == dst_lid); rel = f'data/legend/{dst_lid}_leg.bin'; key = new_key(rel)
    n1 = write_enc(rel, gzip.compress(json.dumps(leg, ensure_ascii=False).encode()), key)
    old = e.get('leg')
    if old and old != rel and os.path.exists(f"{REPO}/{old}"): os.remove(f"{REPO}/{old}")
    e['leg'], e['legk'] = rel, wrap(key); e.pop('legimg', None); save_catalog(cat)
    if not quiet: print(f'Chú giải lớp {dst_lid}: {len(rows)} mục, {n1 / 1e3:.0f} KB')
    return leg
