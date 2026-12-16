# Lớp CAD tải theo vùng: DWG/DXF → chỉ mục nhẹ + gói tọa độ theo vùng (+ ảnh tổng quan dựng sẵn cho zoom xa)
#  - chỉ mục (thuộc tính, hộp bao lượng tử hóa, thứ tự vẽ) tải lúc mở trang: data/<id>.bin
#  - tọa độ chia gói theo cây tứ phân lỏng ~80 nghìn điểm/gói: data/<id>/c/p<k>_0.bin, chỉ tải gói của vùng đang xem
#  - ảnh tổng quan AVIF 512 px cho zoom 8–13 (vẽ bằng chính hàm vẽ của trang): data/<id>/o/<z>/p<gx>_<gy>.bin
import os, sys, re, json, gzip, io, struct, shutil, subprocess, time, base64
import numpy as np
from common import TOOLS, REPO, WORK, die, pack, write_enc, catalog, save_catalog, upsert_layer, size_mb, layer_dir, new_key, wrap, set_legend
from vdread import read, al
from quad import build as qbuild

TARGET = 80000                      # số điểm tọa độ mỗi gói
OZ = (8, 14)                        # dải zoom có ảnh tổng quan (zoom 14 nặng nhất khi vẽ trực tiếp)
OGZ = {8: 8, 9: 8, 10: 8, 11: 4, 12: 2, 13: 2, 14: 2}   # số ô mỗi chiều trong một gói ảnh tổng quan (gói nhỏ ở zoom gần: ít tải thừa ngoài màn hình)
OVR_MIN_MB = 3.0                    # lớp nhỏ hơn thế thì không cần ảnh tổng quan (tải hết cũng nhanh)


def to_vd(src, lid, name, skip=(), zone=None, only=()):
    """DWG/DXF → JSON vd (header + b64). Tệp .json (đã chuyển) thì dùng luôn. skip: tên lớp CAD bỏ đi."""
    if src.lower().endswith('.json'): return src
    out = f'{WORK}/{lid}/src.json'; os.makedirs(os.path.dirname(out), exist_ok=True)
    node = f'{TOOLS}/node'
    if not os.path.exists(f'{node}/node_modules/@mlightcad/libredwg-web'): die('chưa cài bộ đọc DWG: chạy  python3 tools/qh.py setup')
    print('Đọc bản vẽ (bản lớn mất vài phút)…', flush=True)
    env = dict(os.environ, QH_SKIP='\n'.join(skip or ()), QH_ONLY='\n'.join(only or ()), QH_ZONE=json.dumps(zone) if zone else '')
    r = subprocess.run(['node', '--max-old-space-size=12000', f'{node}/dwg2vd.mjs', src, out, name or os.path.basename(src)], env=env)
    if r.returncode: die('không chuyển được bản vẽ')
    return out


def varint_delta(xy):  # (n,2) mét → delta cm, zigzag, varint
    v = np.round(xy.astype(np.float64) * 100).astype(np.int64).reshape(-1, 2)
    d = np.diff(np.vstack([[0, 0], v]), axis=0).reshape(-1)
    z = np.where(d >= 0, d * 2, -d * 2 - 1).astype(np.uint64)
    nb = np.ones(len(z), np.int64); t = z >> np.uint64(7)
    while (t > 0).any(): nb += (t > 0); t >>= np.uint64(7)
    W = int(nb.max()) if len(nb) else 1; cols = []; rem = z.copy()
    for k in range(W):
        byte = (rem & np.uint64(127)).astype(np.uint8); rem >>= np.uint64(7)
        cols.append(np.where(k < nb - 1, byte | 128, byte).astype(np.uint8))
    M = np.stack(cols, 1); mask = np.arange(W)[None, :] < nb[:, None]
    return M[mask].tobytes()


def clean_texts(h, fix=None):
    """Sửa chữ trên bản vẽ: bỏ khoảng trắng thừa (đầu/cuối dòng, cách đôi) và thay theo danh sách sửa [cũ, mới] (thay đúng nguyên văn)."""
    n = 0
    for t in h.get('texts') or []:
        s = t[6]
        o = '\n'.join(re.sub(r' {2,}', ' ', ln.strip()) for ln in s.split('\n'))
        for a, b in fix or []: o = o.replace(a, b)
        if o != s: t[6] = o; n += 1
    return n


def _rgb(c): return int(str(c).lstrip('#'), 16)


def add_fills(h, A, fills):
    """Tô kín vùng nằm trong một đường kín (vd ranh phân khu chưa có hatch).
    Mỗi mục {line: lớp CAD của đường ranh, at: [X, Y] VN-2000 điểm nằm trong vùng, like: '#màu'}:
    vùng mới lấy lớp, màu, mẫu hatch của vùng có sẵn cùng màu (không có thì tô đặc màu đó trên lớp của đường ranh).
    Vùng mới vẽ dưới cùng (trước mọi vùng khác), nên các vùng nằm trong nó vẫn hiện."""
    from matplotlib.path import Path
    if not fills: return 0
    L = [n for n, c in h['layers']]; ox, oy = h['origin']; C = A['C'].reshape(-1, 2); lo = A['lOff']
    new = []
    for f in fills:
        if f['line'] not in L: print('  tô kín: không có lớp', f['line']); continue
        li = L.index(f['line']); P = (f['at'][0] - ox, f['at'][1] - oy); best = None
        for j in np.where((A['lLayer'] == li) & (A['lZ'] > 0))[0]:
            seg = C[lo[j]:lo[j + 1]]
            if len(seg) >= 3 and Path(seg).contains_point(P):
                a = abs(float(np.dot(seg[:, 0], np.roll(seg[:, 1], -1)) - np.dot(seg[:, 1], np.roll(seg[:, 0], -1)))) / 2
                if best is None or a < best[1]: best = (j, a)       # đường kín nhỏ nhất bao điểm
        if best is None: print('  tô kín: không thấy đường kín nào của lớp', f['line'], 'bao điểm', f['at']); continue
        j, area = best; ring = C[lo[j]:lo[j + 1]].copy()
        if len(ring) > 3 and np.allclose(ring[0], ring[-1]): ring = ring[:-1]
        col = _rgb(f['like']); lay, pat = li, -1
        same = np.where(A['pColor'] == col)[0]
        if len(same): lay, pat = int(A['pLayer'][same[0]]), int(A['pPat'][same[0]])
        new.append((ring.astype(np.float32), lay, col, pat, area))
        print(f'  tô kín vùng {area / 1e6:.1f} km² ({f["like"]}, lớp {L[lay]})', flush=True)
    if not new: return 0
    k = len(new); rings = [r for r, *_ in new]; n = sum(len(r) for r in rings)
    A['C'] = np.concatenate([np.concatenate(rings).reshape(-1), A['C']]).astype(np.float32)
    A['ringOff'] = np.concatenate([np.cumsum([0] + [len(r) for r in rings]), A['ringOff'][1:] + n]).astype(np.uint32)
    A['pRing'] = np.concatenate([np.arange(k), A['pRing'] + k]).astype(np.uint32)
    A['lOff'] = (A['lOff'] + n).astype(np.uint32)
    A['pLayer'] = np.concatenate([[x[1] for x in new], A['pLayer']]).astype(np.uint16)
    A['pColor'] = np.concatenate([[x[2] for x in new], A['pColor']]).astype(np.uint32)
    A['pPat'] = np.concatenate([[x[3] for x in new], A['pPat']]).astype(np.int16)
    A['pArea'] = np.concatenate([[x[4] for x in new], A['pArea']]).astype(np.float32)
    h['nP'] += k; h['nRings'] += k; h['nC'] += n
    if h.get('wo'): h['wo'] = [[w[0] + k, w[1], w[2] + k, w[3]] for w in h['wo']]
    return k


def restyle_lines(h, A, style):
    """Đổi nét theo lớp CAD: {lớp: {color: '#rrggbb', px: độ dày điểm ảnh, halo: viền trắng, keep_lt: giữ nét đứt}}.
    Độ dày điểm ảnh ghi bằng số âm trong lW (trang hiểu là điểm ảnh, không theo mét). Viền trắng = bản sao nét
    rộng hơn, màu trắng, vẽ trước (đầu danh sách đường)."""
    if not style: return 0
    L = [n for n, c in h['layers']]; C = A['C'].reshape(-1, 2); lo = A['lOff']; halo = []; cnt = 0
    for lay, st in style.items():
        if lay not in L: print('  đổi nét: không có lớp', lay); continue
        m = A['lLayer'] == L.index(lay); cnt += int(m.sum())
        if st.get('color'): A['lColor'][m] = _rgb(st['color'])
        if st.get('px'):
            A['lW'][m] = -float(st['px'])
            if not st.get('keep_lt'): A['lLt'][m] = -1     # keep_lt: giữ kiểu nét đứt của CAD
        if st.get('halo'):
            hc = _rgb(st['halo']) if isinstance(st['halo'], str) else 0xffffff
            halo += [(int(j), -(float(st.get('px') or 1.2) + (2.4 if hc == 0xffffff else 1.4)), hc) for j in np.where(m)[0]]
    if halo:
        idx = np.array([j for j, _, _ in halo]); k = len(idx)
        segs = [C[lo[j]:lo[j + 1]] for j in idx]; n = sum(len(x) for x in segs)
        # nét viền đứng đầu danh sách đường: dựng lại tọa độ các đường cho liền mạch (vùng giữ nguyên ở đầu)
        old = [C[lo[j]:lo[j + 1]] for j in range(h['nL'])]
        Cp = A['C'][:2 * int(A['ringOff'][-1])].reshape(-1, 2) if h['nRings'] else np.zeros((0, 2), np.float32)
        allL = segs + old
        A['lOff'] = (len(Cp) + np.cumsum([0] + [len(x) for x in allL])).astype(np.uint32)
        A['C'] = np.concatenate([Cp.reshape(-1)] + [x.reshape(-1) for x in allL]).astype(np.float32)
        A['lLayer'] = np.concatenate([A['lLayer'][idx], A['lLayer']]); A['lColor'] = np.concatenate([np.array([c for _, _, c in halo], np.uint32), A['lColor']])
        A['lLt'] = np.concatenate([np.full(k, -1, np.int16), A['lLt']]); A['lW'] = np.concatenate([np.array([w for _, w, _ in halo], np.float32), A['lW']])
        A['lZ'] = np.concatenate([A['lZ'][idx], A['lZ']])
        h['nL'] += k; h['nC'] = len(A['C']) // 2
        if h.get('wo'): h['wo'] = [[w[0], w[1] + k, w[2], w[3] + k] for w in h['wo']]
    print(f'  đổi nét {cnt} đường' + (' (thêm viền)' if halo else ''), flush=True)
    return cnt


def drop_items(h, A, kp, kl, kt=None):
    """Bỏ vùng/đường/chữ theo mặt nạ giữ (kp, kl, kt: mảng bool), dựng lại mảng tọa độ và chỉ số vùng che (wo)."""
    C = A['C'].reshape(-1, 2); pr, ro, lo = A['pRing'], A['ringOff'], A['lOff']
    ip, il = np.where(kp)[0], np.where(kl)[0]
    rings = [C[ro[r]:ro[r + 1]] for p in ip for r in range(pr[p], pr[p + 1])]
    nr = [int(pr[p + 1] - pr[p]) for p in ip]
    segs = [C[lo[j]:lo[j + 1]] for j in il]
    Cp = np.concatenate(rings) if rings else np.zeros((0, 2), np.float32)
    A['ringOff'] = np.concatenate([[0], np.cumsum([len(r) for r in rings])]).astype(np.uint32)
    A['pRing'] = np.concatenate([[0], np.cumsum(nr)]).astype(np.uint32)
    A['lOff'] = (len(Cp) + np.concatenate([[0], np.cumsum([len(x) for x in segs])])).astype(np.uint32)
    A['C'] = np.concatenate([Cp.reshape(-1)] + [x.reshape(-1) for x in segs]).astype(np.float32) if segs or rings else np.zeros(0, np.float32)
    for k_ in ('pLayer', 'pColor', 'pPat', 'pArea'): A[k_] = A[k_][kp]
    for k_ in ('lLayer', 'lColor', 'lLt', 'lW', 'lZ'): A[k_] = A[k_][kl]
    if h.get('wo'):   # chỉ số biên là "đếm số phần tử trước nó" (biên mở)
        cp = np.concatenate([[0], np.cumsum(kp)]); cl = np.concatenate([[0], np.cumsum(kl)])
        h['wo'] = [[int(cp[w[0]]), int(cl[w[1]]), int(cp[w[2]]), int(cl[w[3]])] for w in h['wo'] if kp[w[0]]]
        if not h['wo']: h.pop('wo')
    if kt is not None: h['texts'] = [t for t, k_ in zip(h['texts'], kt) if k_]
    h['nP'] = int(kp.sum()); h['nL'] = int(kl.sum()); h['nRings'] = len(rings); h['nC'] = len(A['C']) // 2


def drop_masks(h, A):
    """Bỏ mọi vùng che nền (wipeout, nền chữ ACET-TEXTMASK): lớp phủ lên lớp khác thì nền trắng sẽ che mất bản đồ bên dưới."""
    kp = A['pPat'] != -2
    if kp.all(): return 0
    n = int((~kp).sum()); drop_items(h, A, kp, np.ones(h['nL'], bool))
    print(f'  bỏ {n} vùng che nền', flush=True)
    return n


HIDE_LAYER = 'Khung bản vẽ, bảng chú giải (ẩn)'


def hide_items(h, A, hide):
    """Ẩn khỏi bản đồ phần thừa của bản vẽ: khung tên, bảng chú giải đặt cạnh bản đồ, rác ở tọa độ rất xa.
    hide = {boxes: [[x0,y0,x1,y1], …] (VN-2000): đối tượng nằm gọn trong khung chuyển sang một lớp CAD riêng, mặc định tắt
            (vẫn giữ trong dữ liệu để dựng chú giải từ bảng chú giải của bản vẽ, người xem bật lại được ở "Lớp CAD");
            keep: [x0,y0,x1,y1]: đối tượng nằm hẳn ngoài khung này (rác tọa độ xa) thì bỏ hẳn}."""
    if not hide: return 0
    ox, oy = h['origin']; C = A['C'].reshape(-1, 2); pr, ro, lo = A['pRing'], A['ringOff'], A['lOff']
    B = [(b[0] - ox, b[1] - oy, b[2] - ox, b[3] - oy) for b in hide.get('boxes') or []]
    K = hide.get('keep'); K = (K[0] - ox, K[1] - oy, K[2] - ox, K[3] - oy) if K else None
    def far(x0, y0, x1, y1): return bool(K) and (x1 < K[0] or x0 > K[2] or y1 < K[1] or y0 > K[3])
    def inb(x0, y0, x1, y1): return any(b[0] <= x0 and x1 <= b[2] and b[1] <= y0 and y1 <= b[3] for b in B)
    def bbx(q): return (*q.min(0), *q.max(0)) if len(q) else (0, 0, 0, 0)
    pb = [bbx(C[ro[pr[p]]:ro[pr[p + 1]]]) for p in range(h['nP'])]
    lb = [bbx(C[lo[j]:lo[j + 1]]) for j in range(h['nL'])]
    T = h.get('texts') or []
    kp = np.array([not far(*b) for b in pb], bool); kl = np.array([not far(*b) for b in lb], bool); kt = [not far(t[0], t[1], t[0], t[1]) for t in T]
    nfar = int((~kp).sum() + (~kl).sum() + kt.count(False))
    hp = np.array([inb(*b) for b in pb], bool); hl = np.array([inb(*b) for b in lb], bool)
    nh = int((hp & kp).sum() + (hl & kl).sum())
    if B:
        names = [n for n, c in h['layers']]
        if HIDE_LAYER not in names: h['layers'].append([HIDE_LAYER, 0x808080])
        hi = [n for n, c in h['layers']].index(HIDE_LAYER)
        A['pLayer'][hp] = hi; A['lLayer'][hl] = hi
        for t in T:
            if inb(t[0], t[1], t[0], t[1]): t[8] = hi; nh += 1
        h['hl'] = sorted(set(h.get('hl') or []) | {hi})
    if nfar: drop_items(h, A, kp, kl, kt)
    print(f'  ẩn {nh} đối tượng thừa (khung tên, bảng chú giải cạnh bản đồ) vào lớp CAD tắt sẵn' + (f'; bỏ {nfar} đối tượng ở tọa độ rất xa' if nfar else ''), flush=True)
    return nh + nfar


def restyle_texts(h, tstyle):
    """Kiểu chữ theo lớp CAD: {lớp: {scale: hệ số cỡ chữ, bold, label: nhan|nhanto|vong|vongdac, color: '#rrggbb'}}.
    label = nhãn tên: trang giữ cỡ chữ trong khoảng dễ đọc (nhan 12–17 px, nhanto 13–24 px) khi phóng to/thu nhỏ."""
    if not tstyle: return 0
    L = [n for n, c in h['layers']]; n = 0
    for t in h.get('texts') or []:
        st = tstyle.get(L[t[8]])
        if not st: continue
        if st.get('scale') and t[2] > 0: t[2] = round(t[2] * float(st['scale']), 3)
        if st.get('bold'): t[7] |= 2
        if st.get('label') == 'nhan': t[7] |= 8
        if st.get('label') == 'nhanto': t[7] |= 16
        if st.get('label') == 'vong': t[7] |= 8 | 32          # số trong vòng tròn (dòng 2 trở đi: tên dưới vòng)
        if st.get('label') == 'vongdac': t[7] |= 16 | 32 | 128   # số trắng trong vòng tô kín màu chữ (ký hiệu cực)
        if st.get('color'): t[5] = int(str(st['color']).lstrip('#'), 16)   # đổi màu chữ (vd chữ xanh trên ô xanh → chữ trắng)
        n += 1
    print(f'  đổi kiểu {n} chữ', flush=True)
    return n


def prepare(vdjson, fix=None, style=None, fills=None, tstyle=None, nomask=False, hide=None):
    h, A = read(vdjson)
    A = {k: np.array(v) for k, v in A.items()}
    n = clean_texts(h, fix)
    if n: print(f'  sửa {n} dòng chữ (khoảng trắng thừa, danh sách sửa chữ)', flush=True)
    hide_items(h, A, hide)
    if nomask: drop_masks(h, A)
    add_fills(h, A, fills)
    restyle_lines(h, A, style)
    restyle_texts(h, tstyle)
    nP, nL, nR, nC = h['nP'], h['nL'], h['nRings'], h['nC']
    if h.get('pa') or h.get('la'): die('bản vẽ có kiểu dữ liệu chưa hỗ trợ (pa/la)')
    C = A['C'].reshape(-1, 2); pr, ro, lo = A['pRing'], A['ringOff'], A['lOff']
    def boxes(s, e, w=None):
        b = np.zeros((len(s), 4), np.float64)
        for i in range(len(s)):
            c = C[s[i]:e[i]]
            if len(c): b[i] = [c[:, 0].min(), c[:, 1].min(), c[:, 0].max(), c[:, 1].max()]
        if w is not None: b += np.c_[-w, -w, w, w]
        return b
    pb = boxes(ro[pr[:-1]], ro[pr[1:]]); lb = boxes(lo[:-1], lo[1:], np.maximum(A['lW'].astype(np.float64), 0) / 2)
    pn = (ro[pr[1:]] - ro[pr[:-1]]).astype(np.int64); ln = (lo[1:] - lo[:-1]).astype(np.int64)
    v = h['view']; ext = (v[0] - 5000, v[1] - 5000, v[2] + 5000, v[3] + 5000)
    chunks, asg, _ = qbuild(np.r_[pb, lb], np.r_[pn, ln], TARGET, ext=ext); K = len(chunks)
    if K > 65535: die('quá nhiều gói')
    pCk, lCk = asg[:nP].astype(np.int64), asg[nP:].astype(np.int64)
    pOrd = np.lexsort((np.arange(nP), pCk)); lOrd = np.lexsort((np.arange(nL), lCk))
    nRing = pr[1:] - pr[:-1]
    newPR = np.zeros(nP + 1, np.uint32); newPR[1:] = np.cumsum(nRing[pOrd])
    ringLen = (ro[1:] - ro[:-1]).astype(np.int64)
    ringIdx = np.concatenate([np.arange(pr[o], pr[o + 1]) for o in pOrd]) if nP else np.zeros(0, np.int64)
    newRO = np.zeros(nR + 1, np.uint32); newRO[1:] = np.cumsum(ringLen[ringIdx])
    Cp = np.concatenate([C[ro[r]:ro[r + 1]] for r in ringIdx]) if nP else np.zeros((0, 2), np.float32)
    newLO = np.zeros(nL + 1, np.uint32); newLO[1:] = np.cumsum(ln[lOrd])
    Cl = np.concatenate([C[lo[o]:lo[o + 1]] for o in lOrd]) if nL else np.zeros((0, 2), np.float32)
    NC = np.concatenate([Cp, Cl]); assert len(NC) == nC
    nCp = len(Cp); newLO = newLO + nCp
    pCkN, lCkN = pCk[pOrd], lCk[lOrd]
    pS = np.searchsorted(pCkN, np.arange(K + 1)); lS = np.searchsorted(lCkN, np.arange(K + 1))
    PBn, LBn = pb[pOrd], lb[lOrd]
    ck = []; pQ = np.zeros((nP, 4), np.uint16); lQ = np.zeros((nL, 4), np.uint16); payload = []
    for k in range(K):
        bb = np.vstack([PBn[pS[k]:pS[k + 1]], LBn[lS[k]:lS[k + 1]]])
        cb = [bb[:, 0].min(), bb[:, 1].min(), bb[:, 2].max(), bb[:, 3].max()]
        sx = max(cb[2] - cb[0], 1e-6); sy = max(cb[3] - cb[1], 1e-6)
        def q(B):
            o = np.zeros((len(B), 4))
            o[:, 0] = np.floor((B[:, 0] - cb[0]) / sx * 65535); o[:, 1] = np.floor((B[:, 1] - cb[1]) / sy * 65535)
            o[:, 2] = np.ceil((B[:, 2] - cb[0]) / sx * 65535); o[:, 3] = np.ceil((B[:, 3] - cb[1]) / sy * 65535)
            return np.clip(o, 0, 65535).astype(np.uint16)
        pQ[pS[k]:pS[k + 1]] = q(PBn[pS[k]:pS[k + 1]]); lQ[lS[k]:lS[k + 1]] = q(LBn[lS[k]:lS[k + 1]])
        cp0, cp1 = int(newRO[newPR[pS[k]]]), int(newRO[newPR[pS[k + 1]]]); cl0, cl1 = int(newLO[lS[k]]), int(newLO[lS[k + 1]])
        payload.append(gzip.compress(varint_delta(np.vstack([NC[cp0:cp1], NC[cl0:cl1]])), 9))
        ck.append([int(pS[k]), int(pS[k + 1]), int(lS[k]), int(lS[k + 1]), cp0, cp1, cl0, cl1] + [round(float(x), 3) for x in cb])
    bio = io.BytesIO()
    def put(arr, n_al=None):
        b = np.ascontiguousarray(arr).tobytes(); bio.write(b)
        if n_al is not None and n_al > len(b): bio.write(b'\0' * (n_al - len(b)))
    # phần đầu: đúng bố cục CadConv.unpack (không có tọa độ); sau đó phần thêm của bản tải theo vùng
    put(A['pLayer'][pOrd], al(nP * 2)); put(A['pColor'][pOrd]); put(A['pPat'][pOrd], al(nP * 2)); put(A['pArea'][pOrd])
    put(newPR); put(newRO)
    put(A['lLayer'][lOrd], al(nL * 2)); put(A['lColor'][lOrd]); put(A['lLt'][lOrd], al(nL * 2)); put(A['lW'][lOrd]); put(A['lZ'][lOrd], al(nL)); put(newLO)
    pre = bio.tell()
    put(pQ); put(lQ); put(pCkN.astype(np.uint16), al(nP * 2)); put(lCkN.astype(np.uint16), al(nL * 2)); put(pOrd.astype(np.uint32)); put(lOrd.astype(np.uint32))
    hdr = {k: v for k, v in h.items() if k not in ('enc', 'pre')}
    hdr['tile'] = {'v': 2, 'pre': pre, 'K': K, 'ck': ck, 'pext': 'bin'}
    ox_, oy_ = h.get('origin') or [0, 0]; BB = pb if len(pb) else lb
    if len(BB):   # tâm để kiểm tra: ô 1 km có nhiều diện tích tô nhất trong phạm vi Hà Nội — khung tên, chú giải không kéo lệch
        pc = (BB[:, :2] + BB[:, 2:]) / 2; ar = np.minimum((BB[:, 2] - BB[:, 0]) * (BB[:, 3] - BB[:, 1]), 1e6) + 1
        m = (pc[:, 0] + ox_ > 480000) & (pc[:, 0] + ox_ < 660000) & (pc[:, 1] + oy_ > 2200000) & (pc[:, 1] + oy_ < 2420000)
        if m.any(): pc, ar = pc[m], ar[m]
        g = np.floor(pc / 1000).astype(np.int64); ks, inv = np.unique(g, axis=0, return_inverse=True)
        b = ks[np.bincount(inv.ravel(), weights=ar).argmax()]; sel = np.all(np.abs(g - b) <= 1, axis=1)
        hdr['ctr'] = [round(float(x), 1) for x in np.median(pc[sel], 0)]
    print(f'{nP} vùng, {nL} đường → {K} gói tọa độ ({sum(map(len, payload)) / 1e6:.1f} MB); chỉ mục {len(gzip.compress(bio.getvalue(), 9)) / 1e6:.2f} MB nén', flush=True)
    return hdr, bio.getvalue(), payload


def write_index(d, hdr, idx, key):
    hb = json.dumps(hdr, ensure_ascii=False, separators=(',', ':')).encode()
    return write_enc(f'{d}.bin', gzip.compress(struct.pack('<I', len(hb)) + hb + idx, 9), key)


def write_chunks(d, payload, key):
    D = f'{REPO}/{d}'; shutil.rmtree(D, ignore_errors=True); os.makedirs(D + '/c')
    for k, b in enumerate(payload): write_enc(f'{d}/c/p{k}_0.bin', pack([(k, 0, b)]), key)


def render_overview(lid):
    """Vẽ ô tổng quan bằng trang thật (đã có chỉ mục + gói tọa độ trong kho), lưu PNG vào thư mục làm việc."""
    from browser import serve, page
    out = f'{WORK}/{lid}/ovr_png'; shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    with serve() as url, page(url, tiler=True, viewport=(800, 600), dpr=2) as (pg, errors):
        if not pg.evaluate(f'() => window.__QH.layers.some(l => l.id === {lid!r})'): die('trang không nạp được lớp ' + lid + ': ' + '; '.join(errors[:3]))
        # lớp mặc định ẩn chỉ là "lớp chờ" (chưa tải): bật lên cho trang tải chỉ mục
        pg.evaluate(f'() => window.__QH.show({lid!r}, true)')
        pg.wait_for_function(f'() => {{ const l = window.__QH.layers.find(l => l.id === {lid!r}); return l && l.kind !== "stub" && l.tile; }}', timeout=120000)
        # ảnh tổng quan không vẽ triện (ký hiệu ô đất): nút Triện bật hay tắt thì zoom xa vẫn dùng chung bộ ảnh này
        pg.evaluate(f'() => {{ const v = window.__QH.layers.find(l => l.id === {lid!r}).vd; for (const l of v.layers) if (l.n.startsWith("Triện · ")) v.hidden[l.i] = 1; }}')
        K = pg.evaluate(f'() => window.__QH.layers.find(l => l.id === {lid!r}).tile.ck.length')
        got = pg.evaluate(f'() => window.__QH.tiler.loadAll({lid!r})')
        if got != K: die(f'chỉ nạp được {got}/{K} gói tọa độ khi dựng ảnh tổng quan')
        opt = pg.evaluate(f'() => window.__QH.tiler.opt({lid!r})')
        tiles = {}
        for z in range(OZ[0], OZ[1] + 1):
            L = pg.evaluate(f'() => window.__QH.tiler.list({lid!r},{z})'); os.makedirs(f'{out}/{z}'); t0 = time.time(); keys = []
            for x, y in L:
                d = base64.b64decode(pg.evaluate(f'() => window.__QH.tiler.render({lid!r},{z},{x},{y},2)'))
                open(f'{out}/{z}/{x}_{y}.png', 'wb').write(d); keys.append(f'{x}_{y}')
            tiles[z] = keys; print(f'  ảnh tổng quan z{z}: {len(L)} ô, {time.time() - t0:.0f}s', flush=True)
    return out, tiles, opt


def _avif(args):
    from PIL import Image
    f, z, k = args
    a = np.asarray(Image.open(f).convert('RGBA')).copy()
    if not a[:, :, 3].any(): return z, k, None                 # ô trống
    a[a[:, :, 3] == 0] = 0                                     # bỏ màu rác dưới phần trong suốt
    b = io.BytesIO(); Image.fromarray(a, 'RGBA').save(b, 'AVIF', quality=50, speed=6, subsampling='4:4:4')  # 50: nhẹ hơn 60 khoảng 20%, nhìn gần như không khác
    return z, k, b.getvalue()


def write_overview(d, pngdir, tiles, key):
    from multiprocessing import Pool
    D = f'{REPO}/{d}/o'; shutil.rmtree(D, ignore_errors=True); tot = 0; keep = {}; got = {}
    with Pool(max(1, os.cpu_count() or 2)) as pool:
        for z, k, b in pool.imap_unordered(_avif, [(f'{pngdir}/{z}/{k}.png', z, k) for z, ks in tiles.items() for k in ks], chunksize=8):
            if b: got[(z, k)] = b
    for z, keys in tiles.items():
        groups = {}; OG = OGZ[int(z)]; keep[z] = sorted(k for k in keys if (z, k) in got)
        for k in keep[z]:
            x, y = map(int, k.split('_')); groups.setdefault((x // OG, y // OG), []).append((x, y, got[(z, k)]))
        for (gx, gy), ts in groups.items():
            ts.sort(); tot += write_enc(f'{d}/o/{z}/p{gx}_{gy}.bin', pack(ts), key)
    return keep, tot


def run(src, lid, name=None, sub=None, legend=None, z=None, visible=None, opacity=None, ovr='auto', skip=None, keep=False, zone=None, nozone=False, fix=None, nofix=False, only=None, style=None, fills=None, tstyle=None, nomask=None, nostyle=False, hide=None):
    """skip: lớp CAD bỏ đi (nhớ trong danh sách lớp, lần cập nhật sau tự bỏ tiếp); keep=True: thôi bỏ, lấy lại hết."""
    if not os.path.exists(src): die('không thấy tệp ' + src)
    old = next((c for c in catalog()['layers'] if c['id'] == lid), None) or {}
    skip = [] if keep else sorted(set(old.get('skip') or []) | set(skip or []))
    # lọc theo vùng / dời lớp: nhớ trong danh sách lớp (trường zone), lần thay bản CAD sau tự áp lại
    zone = None if nozone else (zone or old.get('zone'))
    # sửa chữ sai chính tả: nhớ trong danh sách lớp (trường fix), lần thay bản CAD sau tự sửa tiếp
    fix = [] if nofix else [list(x) for x in dict([tuple(x) for x in (old.get('fix') or [])] + [tuple(x) for x in (fix or [])]).items()]
    if src.lower().endswith('.json') and skip: print('  (tệp .json đã chuyển sẵn: không bỏ được lớp, cần tệp DWG/DXF gốc)')
    # chỉ lấy lớp CAD / đổi nét / tô kín: nhớ trong danh sách lớp (only, style, fills)
    only = only if only is not None else (old.get('only') or [])
    style = dict({} if nostyle else (old.get('style') or {}), **(style or {}))
    tstyle = dict({} if nostyle else (old.get('tstyle') or {}), **(tstyle or {}))
    nomask = old.get('nomask', False) if nomask is None else nomask
    hide = old.get('hide') if hide is None else (hide or None)
    fills = (old.get('fills') or []) + [f for f in (fills or []) if f not in (old.get('fills') or [])]
    vdjson = to_vd(src, lid, name, skip, zone, only)
    hdr, idx, payload = prepare(vdjson, fix, style, fills, tstyle, nomask, hide)
    cat = catalog(); d = layer_dir(cat, lid, 'cad')   # lớp đã có thì ghi đè đúng thư mục cũ
    key = new_key(d)                                   # khóa mới cho lớp, bọc bằng khóa công khai của trang
    write_chunks(d, payload, key)
    hdr0 = json.loads(json.dumps(hdr)); write_index(d, hdr0, idx, key)   # lần 1: chưa có ảnh tổng quan
    e = upsert_layer(cat, {'id': lid, 'kind': 'cad', 'dir': d, 'name': name, 'sub': sub, 'z': z, 'visible': visible, 'opacity': opacity, 'key': wrap(key)})
    if legend: set_legend(cat, e, legend)
    if not e.get('name'): e['name'] = hdr.get('name') or lid
    if skip: e['skip'] = skip
    else: e.pop('skip', None)
    if zone: e['zone'] = zone
    else: e.pop('zone', None)
    if fix: e['fix'] = fix
    else: e.pop('fix', None)
    for k_, v_ in (('only', only), ('style', style), ('fills', fills), ('tstyle', tstyle), ('nomask', nomask), ('hide', hide)):
        if v_: e[k_] = v_
        else: e.pop(k_, None)
    save_catalog(cat)
    mb = sum(map(len, payload)) / 1e6
    if ovr == 'auto': ovr = mb >= OVR_MIN_MB
    if ovr:
        print('Dựng ảnh tổng quan cho zoom xa…', flush=True)
        pngdir, tiles, opt = render_overview(lid)
        keep, tot = write_overview(d, pngdir, tiles, key)
        hdr['tile']['ovr'] = {'z0': OZ[0], 'z1': OZ[1], 'g': 8, 'gz': {str(k): v for k, v in OGZ.items()}, 'tiles': {str(k): v for k, v in keep.items()}, 'opt': opt}
        write_index(d, hdr, idx, key)
        print(f'  ảnh tổng quan: {sum(len(v) for v in keep.values())} ô, {tot / 1e6:.1f} MB', flush=True)
        # thông số ảnh tổng quan ghi cả vào danh sách lớp: trang tải trước ô của khung nhìn đầu, khỏi chờ chỉ mục lớp
        cat = catalog(); e = next(c for c in cat['layers'] if c['id'] == lid)
        e['ovr'] = {'z0': OZ[0], 'z1': OZ[1], 'g': 8, 'gz': {str(k): v for k, v in OGZ.items()}, 'pext': hdr['tile'].get('pext', 'bin')}
        e['ovr']['packs'] = ovr_packs(keep)
        save_catalog(cat)
        import ovr_nho
        ovr_nho.run(lid, key)  # bộ 256 px cho màn hình thường
    else:
        cat = catalog(); e = next(c for c in cat['layers'] if c['id'] == lid)
        if e.pop('ovr', None) is not None: save_catalog(cat)
        shutil.rmtree(f'{REPO}/{d}/o1', ignore_errors=True)
    import geo
    o, v = hdr.get('origin') or [0, 0], hdr['view']
    cx, cy = hdr.get('ctr') or ((v[0] + v[2]) / 2, (v[1] + v[3]) / 2)
    la, lo = geo.vn2wgs(o[0] + cx, o[1] + cy)
    print(f'Tâm bản vẽ: {float(la):.5f},{float(lo):.5f}')
    legend_from_cad(lid)
    print(f'Xong lớp {lid} ({d}): chỉ mục {os.path.getsize(f"{REPO}/{d}.bin") / 1e6:.2f} MB, gói {size_mb(f"{REPO}/{d}"):.1f} MB', flush=True)


def ovr_packs(keep):
    """Danh sách gói ảnh tổng quan có thật theo từng zoom ("x_y" của gói): trang chỉ tải trước gói có thật, không gọi gói rỗng (404)."""
    out = {}
    for z, ts in keep.items():
        g = OGZ.get(int(z), 8); out[str(z)] = sorted({f'{int(t.split("_")[0]) // g}_{int(t.split("_")[1]) // g}' for t in ts})
    return out


def legend_from_cad(lid):
    """Dựng chú giải từ bảng chú giải trong bản vẽ (ô mẫu, ký hiệu vẽ nét). Khóa lớp đổi mỗi lần dựng,
    nên chú giải cũ không mở được nữa: không dựng được thì bỏ hẳn, trang quay về chú giải ảnh."""
    import legend_cad
    ok = False
    try: ok = legend_cad.build(lid) is not None
    except SystemExit as e: print('  không dựng được chú giải từ CAD:', e)
    except Exception as e: print('  không dựng được chú giải từ CAD:', e)
    if not ok:
        cat = catalog(); e = next((c for c in cat['layers'] if c['id'] == lid), None)
        if e and e.get('legk'):   # chú giải riêng có khóa riêng (vd lớp RGPK): giữ nguyên
            print('  (giữ chú giải riêng của lớp)'); return
        if e and (e.pop('leg', None) or e.pop('legimg', None)):
            for f in ('leg.bin', 'legfull.bin'):
                try: os.remove(f"{REPO}/{e['dir']}/{f}")
                except OSError: pass
            save_catalog(cat)
        print('  (bản vẽ không có bảng chú giải kiểu QH06: dùng chú giải ảnh như cũ)')
