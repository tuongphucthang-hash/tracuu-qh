# Đọc dữ liệu vector đầy đủ (định dạng vd1) thành mảng numpy
import json, gzip, base64, numpy as np
def al(n): return (n + 3) & ~3
def expand_coords(src, pre, nC):
    # varint zigzag delta theo cm
    b = np.frombuffer(src, np.uint8, offset=pre)
    # giải varint bằng numpy
    cont = (b & 128) != 0
    ends = np.nonzero(~cont)[0]
    starts = np.concatenate([[0], ends[:-1] + 1])
    vals = np.zeros(len(ends), np.int64)
    shift = 0
    # tối đa 5 byte mỗi số
    for k in range(6):
        idx = starts + k
        ok = idx <= ends
        vals[ok] += (b[idx[ok]].astype(np.int64) & 127) << (7 * k)
    z = vals
    v = np.where(z % 2 == 1, -(z + 1) // 2, z // 2)
    v = v[:nC * 2].reshape(-1, 2)
    xy = np.cumsum(v, axis=0) / 100.0
    return xy.astype(np.float32).reshape(-1)
def read(path):
    d = json.load(open(path)); h = d['header']; raw = gzip.decompress(base64.b64decode(d['b64']))
    nP, nL, nR, nC = h['nP'], h['nL'], h['nRings'], h['nC']
    o = 0; A = {}
    def mk(name, dt, n, sz):
        nonlocal o; A[name] = np.frombuffer(raw, dt, n, o).copy(); o += sz
    mk('pLayer', np.uint16, nP, al(nP * 2)); mk('pColor', np.uint32, nP, nP * 4); mk('pPat', np.int16, nP, al(nP * 2)); mk('pArea', np.float32, nP, nP * 4)
    mk('pRing', np.uint32, nP + 1, (nP + 1) * 4); mk('ringOff', np.uint32, nR + 1, (nR + 1) * 4)
    mk('lLayer', np.uint16, nL, al(nL * 2)); mk('lColor', np.uint32, nL, nL * 4); mk('lLt', np.int16, nL, al(nL * 2)); mk('lW', np.float32, nL, nL * 4); mk('lZ', np.uint8, nL, al(nL)); mk('lOff', np.uint32, nL + 1, (nL + 1) * 4)
    assert o == h['pre'], (o, h['pre'])
    A['C'] = expand_coords(raw, h['pre'], nC)
    return h, A
