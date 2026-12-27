# Bộ ảnh tổng quan cỡ nhỏ (256 px) cho màn hình thường (tỉ lệ điểm ảnh ≤ 1,3), dựng từ bộ 512 px của lớp CAD.
# Màn hình thường chỉ hiện ô 256 px: tải ảnh 512 px rồi thu nhỏ là tải gấp ~2,5 lần và giải mã gấp 4 lần cần thiết.
# Kết quả: <dir>/o1/<z>/p<gx>_<gy>.bin (cùng cách chia gói như <dir>/o/, cùng khóa lớp), danh sách lớp ghi ovr.o1 = 1.
# `qh.py cad` tự gọi sau khi dựng ảnh tổng quan; dựng riêng: python3 tools/ovr_nho.py <mã lớp>.
import os, io, glob, shutil
from multiprocessing import Pool
from common import REPO, catalog, save_catalog, key_for, read_enc, write_enc, pack, unpack, die

Q = 55  # ảnh nhỏ: chất lượng nhỉnh hơn bản 512 (q50) cho nét mảnh khỏi nhòe


def shrink(item):
    from PIL import Image
    i, j, b = item
    im = Image.open(io.BytesIO(b)).convert('RGBA')
    if im.width > 256:
        # thu nhỏ trên ảnh nhân sẵn độ trong (premultiplied) để viền trong suốt không bị quầng màu
        im = im.convert('RGBa').resize((256, 256), Image.LANCZOS).convert('RGBA')
    out = io.BytesIO(); im.save(out, 'AVIF', quality=Q, speed=6, subsampling='4:4:4')
    return i, j, out.getvalue()


def run(lid, k=None):
    cat = catalog(); c = next((x for x in cat['layers'] if x['id'] == lid), None)
    if not c: die('không có lớp ' + lid)
    if not c.get('ovr'): die('lớp ' + lid + ' không có ảnh tổng quan')
    d = c['dir']; src = f'{REPO}/{d}/o'; dst = f'{REPO}/{d}/o1'
    k = k or key_for(f'{d}/o/x')
    if not k: die('không có khóa của lớp ' + lid + ' (cần mật khẩu)')
    shutil.rmtree(dst, ignore_errors=True)
    files = sorted(glob.glob(f'{src}/*/p*.bin')); a = b = n = 0
    with Pool(max(1, os.cpu_count() or 2)) as pool:
        for f in files:
            rel = os.path.relpath(f, REPO); z = os.path.basename(os.path.dirname(f))
            ents = unpack(read_enc(rel, k)); a += os.path.getsize(f)
            small = sorted(pool.map(shrink, ents))
            b += write_enc(f'{d}/o1/{z}/{os.path.basename(f)}', pack(small), k); n += len(small)
    cat = catalog(); c = next(x for x in cat['layers'] if x['id'] == lid)
    c['ovr']['o1'] = 1; save_catalog(cat)
    print(f'  ảnh tổng quan 256 px: {len(files)} gói, {n} ô · {a / 1e6:.1f} MB → {b / 1e6:.1f} MB', flush=True)
