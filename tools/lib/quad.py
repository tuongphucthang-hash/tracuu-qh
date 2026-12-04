# Chia đối tượng CAD vào các gói theo cây tứ phân "lỏng" (loose quadtree), mỗi gói ~TARGET điểm
import numpy as np
def build(boxes, npts, target=60000, maxdepth=9, ext=None):
    cx = (boxes[:, 0] + boxes[:, 2]) / 2; cy = (boxes[:, 1] + boxes[:, 3]) / 2
    sz = np.maximum(boxes[:, 2] - boxes[:, 0], boxes[:, 3] - boxes[:, 1])
    if ext is None: ext = (*np.percentile(cx, [1, 99]), *np.percentile(cy, [1, 99]))[::1]
    x0, y0, x1, y1 = ext
    S = float(max(x1 - x0, y1 - y0)) * 1.001
    assign = np.full(len(boxes), -1, np.int32); chunks = []  # (depth, gx, gy, ids)
    inside = (cx >= x0) & (cx < x0 + S) & (cy >= y0) & (cy < y0 + S)
    out = np.nonzero(~inside)[0]
    def rec(ids, depth, gx, gy):
        cell = S / 2 ** depth
        if npts[ids].sum() <= target or depth >= maxdepth:
            chunks.append((depth, gx, gy, ids)); return
        half = cell / 2
        small = sz[ids] <= half
        own = ids[~small]; rest = ids[small]
        if len(own): chunks.append((depth, gx, gy, own))
        bx = np.floor((cx[rest] - x0) / half).astype(int) - gx * 2; by = np.floor((cy[rest] - y0) / half).astype(int) - gy * 2
        bx = np.clip(bx, 0, 1); by = np.clip(by, 0, 1)
        for qx in (0, 1):
            for qy in (0, 1):
                m = (bx == qx) & (by == qy)
                if m.any(): rec(rest[m], depth + 1, gx * 2 + qx, gy * 2 + qy)
    rec(np.nonzero(inside)[0], 0, 0, 0)
    if len(out): chunks.append((-1, 0, 0, out))  # điểm lạc ngoài phạm vi
    for k, c in enumerate(chunks): assign[c[3]] = k
    return chunks, assign, (x0, y0, S)
