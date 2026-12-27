# Tách "triện" (khối ký hiệu ô đất / ô quy hoạch: mã chức năng, diện tích, dân số, mật độ, tầng cao, hệ số SDĐ… cùng khung
# tròn/lục giác/ô và các vạch chia của nó) của một bản vẽ quy hoạch sang các lớp CAD riêng tên "Triện · <lớp gốc>",
# để trang bật/tắt riêng phần này (nút "Triện" trên thẻ bộ lớp).
#
# Cách nhận (theo thứ tự):
#  1. lớp có tên kiểu bảng ký hiệu ô đất (thong ke, ô đất, OQH, chỉ tiêu, triện, ghi chú chức năng…): lấy cả lớp;
#  2. khối (INSERT) cỡ ký hiệu mà mọi chữ trong khối đều là số / khoảng số / mã ngắn: lấy trọn khối (chữ, khung, vạch chia);
#  3. lớp có ≥ 20 chữ mà phần lớn là số/mã ngắn (40 · 1-5 · 60-80 · 0,05 · ĐVO · NT-1 · A-A1; chữ cái đơn đứng cạnh số):
#     chỉ lấy các chữ đó và nét/vùng nhỏ sát chúng, phần còn lại của lớp giữ nguyên;
#  4. khung (tròn, lục giác, chữ nhật) bao quanh chữ triện và vạch chia ngắn sát chữ triện, ở bất kỳ lớp nào
#     (khung triện thường nằm ở lớp của ô đất vì khối chèn trên lớp đó) — trừ vùng tô của lớp sử dụng đất.
#  Bỏ qua lớp giao thông, hạ tầng kỹ thuật, địa danh, chú giải… (số hiệu đường 413, 414C… không phải triện).
# Ép / loại theo từng bản vẽ: trường "trien" / "khong_trien" (tên lớp CAD) trong danh sách phần (…_parts.json).
import re
import numpy as np

PREFIX = 'Triện · '
TEN = re.compile(r'th[oố]ng ?k[eê]|[oô][ _-]?[dđ][aấ]t|oqh|ch[iỉ] ?ti[eê]u|tri[eệ]n|khhl|ghi ?ch[uú] ?ch[uứ]c ?n[aă]ng', re.I)
KHONG = re.compile(r'du?[oờ]ng|\bgt|giao|\bga\b|dsdt|đsđt|xe|b[aã]i ?[dđ]|c[aầ]u|s[oô]ng|th[oô]n\b|x[oó]m\b|[dđ][iị]a ?danh|'
                   r'ch[uú] ?gi[aả]i|ch[iỉ] ?h[uư][oớ]ng|h[uư][oớ]ng|khung|\btl\b|\bql\b|qu[oố]c ?l[oộ]|t[iỉ]nh ?l[oộ]|ten ?xa|ranh|rg|htkt|linename', re.I)
DAT = re.compile(r'd[aấ]t', re.I)


def la_trien(s):
    s = (s or '').strip()
    if not s: return False
    if re.fullmatch(r'[-–—]+', s): return True
    if re.fullmatch(r'[-–]?\s*\d[\d.,]*\s*([-–÷]\s*\d[\d.,]*)?\s*%?', s): return True          # 40 · 1-5 · 60-80 · 35.500 · 0,05
    if len(s) >= 2 and re.fullmatch(r'[A-ZĐ]{1,6}(\s*[-.]?\s*[A-Z0-9Đ]{1,4}){0,3}', s): return True   # ĐVO · CT · NT-1 · A-A1 · THCS-01
    return False


def chu_don(s):
    return bool(re.fullmatch(r'[A-ZĐ]', (s or '').strip()))


def tach(d, ep=(), loai=()):
    """d: phần bản vẽ (layers, T, P, L, Pg, Lg như ghep_qhpk). Đổi các đối tượng triện sang lớp "Triện · …".
    Trả về danh sách (lớp, cách, số chữ, số nét/vùng)."""
    from scipy.spatial import cKDTree
    names = [l[0] for l in d['layers']]
    T, P, L = d['T'], d['P'], d['L']
    Pg = d.get('Pg') or [0] * len(P); Lg = d.get('Lg') or [0] * len(L)
    tg = [int(t[10]) if len(t) > 10 and t[10] else 0 for t in T]
    khong = {i for i, n in enumerate(names) if n in loai or KHONG.search(n)}
    # chữ cái đơn ("L", "A") đứng sát chữ số triện cũng là triện
    num = [k for k, t in enumerate(T) if la_trien(t[6])]
    kn = cKDTree(np.array([[T[k][0], T[k][1]] for k in num])) if num else None
    def tr_chu(k):
        t = T[k]
        if la_trien(t[6]): return True
        if kn is None or not chu_don(t[6]): return False
        return len(kn.query_ball_point([t[0], t[1]], 3 * max(t[2], .5))) > 0
    by = {}
    for k, t in enumerate(T):
        if t[8] is not None: by.setdefault(int(t[8]), []).append(k)

    mv_t, mv_p, mv_l = set(), set(), set()          # chỉ số đối tượng chuyển sang triện
    how = {}
    # 1. cả lớp theo tên
    ca_lop = set()
    for li, n in enumerate(names):
        if n in loai: continue
        if n in ep or (TEN.search(n) and not KHONG.search(n) and by.get(li)): ca_lop.add(li); how[li] = 'cả lớp'
    for k, t in enumerate(T):
        if int(t[8]) in ca_lop: mv_t.add(k)
    for i, (m, _r) in enumerate(P):
        if m[0] in ca_lop: mv_p.add(i)
    for i, (m, _c) in enumerate(L):
        if m[0] in ca_lop: mv_l.add(i)
    # 2. khối ký hiệu
    gt = {}
    for k, g in enumerate(tg):
        if g: gt.setdefault(g, []).append(k)
    if gt:
        gp, gl = {}, {}
        for i, g in enumerate(Pg):
            if g in gt: gp.setdefault(g, []).append(i)
        for i, g in enumerate(Lg):
            if g in gt: gl.setdefault(g, []).append(i)
        for g, ks in gt.items():
            if len(ks) > 12 or not all(tr_chu(k) for k in ks): continue
            if len(ks) <= 2 and all(re.fullmatch(r'[\d.,\s-]+', T[k][6].strip()) for k in ks): continue   # số hiệu đường (412, 417…) trong ô thoi
            ps, ls = gp.get(g, []), gl.get(g, [])
            if len(ps) + len(ls) > 60: continue
            lays = {int(T[k][8]) for k in ks} | {P[i][0][0] for i in ps} | {L[i][0][0] for i in ls}
            if lays & khong: continue
            a = np.vstack([np.array([[T[k][0], T[k][1]] for k in ks])] + [np.vstack(P[i][1]) for i in ps] + [L[i][1] for i in ls])
            hmax = max(T[k][2] for k in ks) or 1
            if np.hypot(*(a.max(0) - a.min(0))) > 12 * hmax: continue
            mv_t.update(ks); mv_p.update(ps); mv_l.update(ls)
            for k in ks: how.setdefault(int(T[k][8]), 'khối')
    # 3. lớp nhiều chữ số/mã: lấy chữ + mảnh nhỏ sát chữ cùng lớp
    kd = {}
    for li, ks in by.items():
        if li in ca_lop or li in khong or len(ks) < 20: continue
        ok = [k for k in ks if tr_chu(k)]
        if len(ok) < 0.7 * len(ks): continue
        ok = [k for k in ok if k not in mv_t]
        if not ok: continue
        mv_t.update(ok); how.setdefault(li, 'theo chữ')
        kd[li] = (cKDTree(np.array([[T[k][0], T[k][1]] for k in ok])), float(np.median([T[k][2] for k in ok]) or 1))
    def nho_sat(li, c):
        t, h = kd[li]; b0, b1 = c.min(0), c.max(0)
        if np.hypot(*(b1 - b0)) > 14 * h: return False
        return t.query((b0 + b1) / 2)[0] < 6 * h
    for i, (m, rs) in enumerate(P):
        if i not in mv_p and m[0] in kd and nho_sat(m[0], np.vstack(rs)): mv_p.add(i)
    for i, (m, c) in enumerate(L):
        if i not in mv_l and m[0] in kd and nho_sat(m[0], c): mv_l.add(i)
    # 4. khung (tròn / đa giác đều / ô chữ nhật nhỏ) bao quanh chữ triện, vạch chia trong khung hoặc sát chữ triện
    #    (mọi lớp trừ giao thông/hạ tầng…; lớp đất: chỉ nét, vùng tô của ô đất giữ nguyên). Khung phải "đều" (các đỉnh cách tâm
    #    gần bằng nhau) và nhỏ so với chữ bên trong, để không lấy nhầm ranh ô đất nhỏ có triện nằm trong.
    if mv_t:
        idx = sorted(mv_t)
        A = np.array([[T[k][0], T[k][1], max(T[k][2], .1)] for k in idx]); kt = cKDTree(A[:, :2])
        frames = []
        def khung(c):
            b0, b1 = c.min(0), c.max(0); m = (b0 + b1) / 2; dg = np.hypot(*(b1 - b0))
            if len(c) < 4: return False
            q = c[:-1] if np.allclose(c[0], c[-1]) else c
            r = np.hypot(*(q - q.mean(0)).T)
            if r.mean() <= 0 or r.std() / r.mean() > 0.08: return False          # không đều: ranh ô đất, không phải khung
            ids = kt.query_ball_point(m, dg / 2 + 1e-6)
            inside = [k for k in ids if np.hypot(A[k, 0] - m[0], A[k, 1] - m[1]) < r.mean()]
            if not inside: return False
            h = A[inside, 2].max()
            if len(q) < 6 and all(re.fullmatch(r'[\d.,\s-]+', T[idx[k]][6].strip()) for k in inside): return False   # ô thoi/chữ nhật chỉ có số: số hiệu đường
            if dg > (9 if len(q) >= 6 else 3.5) * h: return False                 # tròn, lục giác: ≤ 9 lần cỡ chữ; ô chữ nhật bao sát chữ: ≤ 3,5
            frames.append((m, r.mean())); return True
        def vach(c):
            if len(c) > 3: return False
            b0, b1 = c.min(0), c.max(0); dg = np.hypot(*(b1 - b0)); m = (b0 + b1) / 2
            dist, k = kt.query(m); h = A[k, 2]
            if dg <= min(3 * h, 15) and dist <= h: return True                         # vạch ngắn sát chữ (triện không khung), ≤ 15 m
            for fm, fr in frames:                                                       # vạch chia trong khung: nằm trọn trong khung,
                rr = np.hypot(*(c - fm).T)                                              # dài ≥ 0,4 bán kính, chạm viền khung
                if np.all(rr <= fr * 1.02) and dg >= 0.4 * fr and rr.max() >= 0.85 * fr: return True
            return False
        for i, (m, rs) in enumerate(P):
            li = m[0]
            if i in mv_p or li in khong or DAT.search(names[li]) or m[2] == -2: continue
            if khung(rs[0]): mv_p.add(i); how.setdefault(li, 'khung')
        for i, (m, c) in enumerate(L):
            li = m[0]
            if i in mv_l or li in khong: continue
            if khung(c): mv_l.add(i); how.setdefault(li, 'khung')
        for i, (m, c) in enumerate(L):
            li = m[0]
            if i in mv_l or li in khong: continue
            if vach(c): mv_l.add(i); how.setdefault(li, 'khung')
    if not (mv_t or mv_p or mv_l): return []
    new = {}
    def nli(li):
        if li not in new:
            e = list(d['layers'][li]); e[0] = PREFIX + e[0]; new[li] = len(d['layers']); d['layers'].append(e)
        return new[li]
    cnt_t, cnt_g = {}, {}
    for k in mv_t:
        li = int(T[k][8]); T[k][8] = nli(li); cnt_t[li] = cnt_t.get(li, 0) + 1
    P2 = []
    for i, ((li, col, pat), rs) in enumerate(P):
        if i in mv_p: cnt_g[li] = cnt_g.get(li, 0) + 1; li = nli(li)
        P2.append(((li, col, pat), rs))
    L2 = []
    for i, ((li, col, lt, w, z), c) in enumerate(L):
        if i in mv_l: cnt_g[li] = cnt_g.get(li, 0) + 1; li = nli(li)
        L2.append(((li, col, lt, w, z), c))
    d['P'], d['L'] = P2, L2
    return [(names[li], how.get(li, 'khung'), cnt_t.get(li, 0), cnt_g.get(li, 0)) for li in sorted(new)]
