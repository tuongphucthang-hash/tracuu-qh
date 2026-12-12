# Tách "triện" (khối ký hiệu ô đất: mã chức năng, diện tích, mật độ, tầng cao, hệ số SDĐ… cùng khung tròn/ô của nó)
# của một bản vẽ quy hoạch sang các lớp CAD riêng tên "Triện · <lớp gốc>", để trang bật/tắt riêng phần này.
#
# Cách nhận:
#  - lớp có tên kiểu bảng ký hiệu ô đất (thong ke, ô đất, OQH, chỉ tiêu, triện…): lấy cả lớp (chữ + nét + vùng);
#  - lớp có ≥ 20 chữ mà phần lớn là số/khoảng số/mã ngắn (40, 1-5, 60-80, 0,05, ĐVO, NT-1, A-A1…): chỉ lấy các chữ đó
#    và nét/vùng nhỏ nằm sát chúng (khung triện), phần còn lại của lớp giữ nguyên;
#  - bỏ qua lớp giao thông, địa danh, chú giải… (số hiệu đường 413, 414C… không phải triện).
# Danh sách lớp ép buộc / loại trừ theo từng bản vẽ: trường "trien" / "khong_trien" trong danh sách phần (…_parts.json).
import re
import numpy as np

PREFIX = 'Triện · '
TEN = re.compile(r'th[oố]ng ?k[eê]|[oô][ _-]?[dđ][aấ]t|oqh|ch[iỉ] ?ti[eê]u|tri[eệ]n|khhl', re.I)
KHONG = re.compile(r'du?[oờ]ng|\bgt|giao|\bga\b|dsdt|đsđt|xe|b[aã]i ?[dđ]|c[aầ]u|s[oô]ng|th[oô]n\b|x[oó]m\b|[dđ][iị]a ?danh|ch[uú] ?gi[aả]i|ch[iỉ] ?h[uư][oớ]ng|h[uư][oớ]ng|khung|\btl\b|\bql\b|ten ?xa|ranh|rg', re.I)


def la_trien(s):
    s = (s or '').strip()
    if not s: return False
    if re.fullmatch(r'[-–—]+', s): return True
    if re.fullmatch(r'[-–]?\s*\d[\d.,]*\s*([-–÷]\s*\d[\d.,]*)?\s*%?', s): return True          # 40 · 1-5 · 60-80 · 35.500 · 0,05
    if len(s) >= 2 and re.fullmatch(r'[A-ZĐ]{1,6}(\s*[-.]?\s*[A-Z0-9Đ]{1,4}){0,3}', s): return True   # ĐVO · CT · NT-1 · A-A1 · THCS-01
    return False


def tach(d, ep=(), loai=()):
    """d: phần bản vẽ (layers, T, P, L như ghep_qhpk). Đổi chỗ các đối tượng triện sang lớp mới. Trả về danh sách (lớp, cách, số chữ)."""
    names = [l[0] for l in d['layers']]
    T = d['T']
    by = {}
    for k, t in enumerate(T):
        if t[8] is None: continue
        by.setdefault(int(t[8]), []).append(k)
    ca_lop, theo_chu = set(), {}
    for li, n in enumerate(names):
        if n in loai: continue
        ks = by.get(li, [])
        if n in ep or (TEN.search(n) and not KHONG.search(n) and ks):
            ca_lop.add(li); continue
        if len(ks) < 20 or KHONG.search(n): continue
        ok = [k for k in ks if la_trien(T[k][6])]
        if len(ok) >= 0.7 * len(ks): theo_chu[li] = ok
    if not ca_lop and not theo_chu: return []
    new = {}
    # lớp sử dụng đất (HT_DAT_…, QHDD_DAT_…): không lấy mảnh nào (ô đất nhỏ có triện bên trong vẫn là ô đất)
    loai_i = {i for i, n in enumerate(names) if n in loai or KHONG.search(n) or re.search(r'd[aấ]t', n, re.I)}
    def nli(li):
        if li not in new:
            e = list(d['layers'][li]); e[0] = PREFIX + e[0]; new[li] = len(d['layers']); d['layers'].append(e)
        return new[li]
    rep = []
    # chữ
    pts = {}   # lớp → (toạ độ chữ triện, chiều cao trung vị)
    for li in ca_lop:
        for k in by.get(li, []): T[k][8] = nli(li)
    for li, ks in theo_chu.items():
        for k in ks: T[k][8] = nli(li)
        xy = np.array([[T[k][0], T[k][1]] for k in ks]); h = float(np.median([T[k][2] for k in ks]) or 1)
        pts[li] = (xy, h)
    # nét, vùng: cả lớp, hoặc (lớp lấy theo chữ) mảnh nhỏ nằm sát chữ triện
    from scipy.spatial import cKDTree
    kd = {li: (cKDTree(xy), h) for li, (xy, h) in pts.items()}
    def nho_sat(li, c):
        t, h = kd[li]
        b0, b1 = c.min(0), c.max(0)
        if np.hypot(*(b1 - b0)) > 14 * h: return False
        dist, _ = t.query((b0 + b1) / 2)
        return dist < 6 * h
    cnt = {}
    P2 = []
    for (li, col, pat), rs in d['P']:
        if li in ca_lop or (li in kd and nho_sat(li, np.vstack(rs))): li = nli(li); cnt[li] = cnt.get(li, 0) + 1
        P2.append(((li, col, pat), rs))
    L2 = []
    for (li, col, lt, w, z), c in d['L']:
        if li in ca_lop or (li in kd and nho_sat(li, c)): li = nli(li); cnt[li] = cnt.get(li, 0) + 1
        L2.append(((li, col, lt, w, z), c))
    # khung tròn/ô của triện vẽ ở lớp khác (vd chữ ở lớp 0, vòng tròn ở lớp ký hiệu): mảnh nhỏ bao quanh đúng một chữ triện
    moved = set(new.values())
    tt = [(t[0], t[1], max(t[2], 0.1)) for t in T if t[8] in moved]
    if tt:
        A = np.array(tt); kt = cKDTree(A[:, :2])
        def bao_chu(c):
            b0, b1 = c.min(0), c.max(0); m = (b0 + b1) / 2
            dist, k = kt.query(m); h = A[k, 2]
            if dist > 1.5 * h or np.hypot(*(b1 - b0)) > 8 * h: return False
            x, y = A[k, 0], A[k, 1]
            return b0[0] - h * .2 <= x <= b1[0] + h * .2 and b0[1] - h * .2 <= y <= b1[1] + h * .2
        P3, L3 = [], []
        for (li, col, pat), rs in P2:
            if li not in moved and li not in loai_i and bao_chu(np.vstack(rs)): li = nli(li); cnt[li] = cnt.get(li, 0) + 1
            P3.append(((li, col, pat), rs))
        for (li, col, lt, w, z), c in L2:
            if li not in moved and li not in loai_i and bao_chu(c): li = nli(li); cnt[li] = cnt.get(li, 0) + 1
            L3.append(((li, col, lt, w, z), c))
        P2, L2 = P3, L3
    d['P'], d['L'] = P2, L2
    for li in sorted(new):
        rep.append((names[li], 'cả lớp' if li in ca_lop else 'theo chữ' if li in theo_chu else 'khung', len(by.get(li, [])) if li in ca_lop else len(theo_chu.get(li, [])), cnt.get(new[li], 0)))
    return rep
