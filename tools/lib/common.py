# Dùng chung: đường dẫn, khóa mã hóa, gói dữ liệu, danh sách lớp
#
# Khóa: mỗi lớp có khóa AES-GCM riêng (ngẫu nhiên), được "bọc" bằng khóa công khai P-256 trong data/key.json
# và ghi vào danh sách lớp data/layers.json. Công cụ chỉ cần khóa công khai để ghi dữ liệu mới — KHÔNG cần mật khẩu.
# Người xem nhập mật khẩu → trình duyệt suy ra khóa chính → khóa bí mật P-256 → mở bọc khóa từng lớp.
# Dữ liệu cũ (chưa có khóa riêng) vẫn mở bằng khóa chính. Mật khẩu chỉ cần khi muốn kiểm tra lớp cũ.
import os, sys, json, base64, struct, secrets

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.environ.get('QH_REPO') or os.path.dirname(TOOLS)
WORK = os.environ.get('QH_WORK') or ('/home/claude/qhwork' if os.path.isdir('/home/claude') else os.path.join(os.path.expanduser('~'), 'qhwork'))  # máy Windows/Mac: thư mục người dùng
PW_FILE = os.environ.get('QH_PW_FILE', '/tmp/qh_pw.txt')
os.makedirs(WORK, exist_ok=True)
P256N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551

# 2 lớp gốc (giống CAT0 trong app.js) — chỉ dùng khi kho chưa có data/layers.json
CAT0 = {'v': 1, 'layers': [
    {'id': 'trinh', 'kind': 'raster', 'dir': 'data/qhtt_trinh', 'name': 'QHTT trình', 'sub': 'QH-06B SDĐ GĐ 2065 · 55 tờ quét gốc 150 dpi (~1,7 m/điểm ảnh)', 'legend': 'data/qhtt_trinh/chu_giai.jpg', 'z': 5, 'visible': False, 'opacity': 0.9},
    {'id': 'moi', 'kind': 'cad', 'dir': 'data/qhtt_moi', 'name': 'QHTT mới nhất', 'sub': 'QH06 SDĐ — xác nhận 25/09/2026 · CAD', 'legend': 'data/qhtt_trinh/chu_giai.jpg', 'z': 6},
]}


def die(msg):
    print('LỖI: ' + msg, file=sys.stderr); sys.exit(1)


def b64u(b): return base64.urlsafe_b64encode(b).rstrip(b'=').decode()
def ub64u(s): return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))


class Key:
    """Khóa AES-GCM 256: tệp = iv(12) + bản mã."""
    def __init__(self, raw=None):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        self.raw = raw or secrets.token_bytes(32); self.A = AESGCM(self.raw)
    def enc(self, b):
        iv = secrets.token_bytes(12); return iv + self.A.encrypt(iv, b, None)
    def dec(self, b):
        return self.A.decrypt(b[:12], b[12:], None)


def keyjson():
    return json.load(open(f'{REPO}/data/key.json'))


_M = 0
def master():
    """Khóa chính suy từ mật khẩu (nếu phiên có mật khẩu), không có thì None."""
    global _M
    if _M != 0: return _M
    if os.environ.get('QH_NOPW'): _M = None; return None     # giả lập phiên không có mật khẩu
    pw = os.environ.get('QH_PW')
    if not pw and os.path.exists(PW_FILE): pw = open(PW_FILE, encoding='utf-8').read().strip()
    if not pw: _M = None; return None
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    from cryptography.hazmat.primitives import hashes
    kj = keyjson()
    raw = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=base64.b64decode(kj['salt']), iterations=kj['iter']).derive(pw.encode())
    k = Key(raw)
    try: ok = k.dec(base64.b64decode(kj['check'])) == b'tracuu-qh-ok'
    except Exception: ok = False
    if not ok: die('mật khẩu trong ' + PW_FILE + ' không khớp với data/key.json của kho')
    _M = k; return k


def ec_priv(raw):
    """Khóa bí mật P-256 suy từ khóa chính (giống ecPriv() trong app.js)."""
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    b = HKDF(algorithm=hashes.SHA256(), length=32, salt=b'tracuu-qh', info=b'ec-p256').derive(raw)
    return ec.derive_private_key(int.from_bytes(b, 'big') % (P256N - 1) + 1, ec.SECP256R1())


def pub():
    from cryptography.hazmat.primitives.asymmetric import ec
    kj = keyjson()
    if 'pub' not in kj: die('data/key.json chưa có khóa công khai (cần chạy initkey một lần, có mật khẩu)')
    return ec.EllipticCurvePublicNumbers(int.from_bytes(ub64u(kj['pub']['x']), 'big'), int.from_bytes(ub64u(kj['pub']['y']), 'big'), ec.SECP256R1()).public_key()


def _kek(shared, eph):
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    from cryptography.hazmat.primitives import hashes
    return Key(HKDF(algorithm=hashes.SHA256(), length=32, salt=eph, info=b'tracuu-qh-layer').derive(shared))


def wrap(k):
    """Bọc khóa lớp bằng khóa công khai: eph_pub(65) + iv(12) + bản mã(48), base64."""
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives import serialization
    e = ec.generate_private_key(ec.SECP256R1())
    eph = e.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return base64.b64encode(eph + _kek(e.exchange(ec.ECDH(), pub()), eph).enc(k.raw)).decode()


def unwrap(w):
    from cryptography.hazmat.primitives.asymmetric import ec
    m = master()
    if not m: return None
    u = base64.b64decode(w); eph = u[:65]
    pk = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), eph)
    return Key(_kek(ec_priv(m.raw).exchange(ec.ECDH(), pk), eph).dec(u[65:]))


# khóa của các lớp ghi trong phiên này (để kiểm tra bằng trình duyệt khi không có mật khẩu); chỉ nằm ở thư mục làm việc
def _kfile(): return f'{WORK}/keys.json'
def session_keys():
    return json.load(open(_kfile())) if os.path.exists(_kfile()) else {}
def new_key(path):
    k = Key(); d = session_keys(); d[path] = base64.b64encode(k.raw).decode()
    json.dump(d, open(_kfile(), 'w')); os.chmod(_kfile(), 0o600); return k


def key_for(rel, cat=None):
    """Khóa để đọc lại một tệp đã mã hóa: có mật khẩu thì mở khóa ghi trong danh sách lớp; không thì khóa phiên → khóa chính.
    (Khóa phiên có thể đã cũ nếu lớp được dựng lại ở phiên làm việc khác, nên chỉ dùng khi không có mật khẩu.)"""
    cat = cat or catalog(); sk = session_keys()
    def pick(name, wrapped):
        if master(): return unwrap(wrapped)
        return Key(base64.b64decode(sk[name])) if name in sk else None
    for c in cat['layers']:
        lg = (c.get('legend') or '').replace('.jpg', '.bin')
        if rel == lg and c.get('lkey'): return pick(lg, c['lkey'])
        if rel == c.get('leg') and c.get('legk'): return pick(rel, c['legk'])
    for c in sorted(cat['layers'], key=lambda c: -len(c['dir'])):
        if rel == c['dir'] + '.bin' or rel.startswith(c['dir'] + '/'):
            return pick(c['dir'], c['key']) if c.get('key') else master()
    return master()


def pack(entries):
    """Gói nhiều ô: '\\0asm' + u32 1 + u32 n + n×(i32 i, i32 j, u32 len) + dữ liệu."""
    return b'\0asm' + struct.pack('<I', 1) + struct.pack('<I', len(entries)) + b''.join(struct.pack('<iiI', i, j, len(d)) for i, j, d in entries) + b''.join(d for _, _, d in entries)


def unpack(b):
    n = struct.unpack_from('<I', b, 8)[0]; o = 12 + n * 12; out = []
    for q in range(n):
        i, j, ln = struct.unpack_from('<iiI', b, 12 + q * 12); out.append((i, j, b[o:o + ln])); o += ln
    return out


def write_enc(rel, data, k):
    p = f'{REPO}/{rel}'; os.makedirs(os.path.dirname(p), exist_ok=True); b = k.enc(data); open(p, 'wb').write(b); return len(b)


def read_enc(rel, k=None):
    k = k or key_for(rel)
    if not k: die('không có khóa để đọc ' + rel + ' (cần mật khẩu)')
    return k.dec(open(f'{REPO}/{rel}', 'rb').read())


def catalog():
    p = f'{REPO}/data/layers.json'
    if os.path.exists(p): return json.load(open(p, encoding='utf-8'))
    return json.loads(json.dumps(CAT0))


def save_catalog(cat):
    ids = [c['id'] for c in cat['layers']]
    if len(ids) != len(set(ids)): die('trùng mã lớp trong danh sách')
    with open(f'{REPO}/data/layers.json', 'w', encoding='utf-8') as f:
        f.write('{"v":1,"layers":[\n' + ',\n'.join(json.dumps(c, ensure_ascii=False, separators=(',', ':')) for c in cat['layers']) + '\n]')
        if cat.get('bases'): f.write(',"bases":' + json.dumps(cat['bases'], ensure_ascii=False, separators=(',', ':')))
        # bộ lớp (QHPK đang xin ý kiến, QHC xã…): trang gộp các lớp thành viên vào một thẻ
        if cat.get('sets'): f.write(',"sets":' + json.dumps(cat['sets'], ensure_ascii=False, separators=(',', ':')))
        if cat.get('danso'): f.write(',"danso":' + json.dumps(cat['danso'], ensure_ascii=False, separators=(',', ':')))
        # mã bản trang mới nhất (tools/lib/page.py ghi): trang cũ hơn bản này thì tự tải lại
        if cat.get('page'): f.write(',"page":' + json.dumps(cat['page'], ensure_ascii=False, separators=(',', ':')))
        f.write('}\n')


def find_layer(cat, lid):
    return next((c for c in cat['layers'] if c['id'] == lid), None)


def upsert_layer(cat, entry):
    """Thêm hoặc cập nhật lớp; giữ nguyên các thông tin cũ không được nêu lại."""
    old = find_layer(cat, entry['id'])
    if old: old.update({k: v for k, v in entry.items() if v is not None}); return old
    entry = {k: v for k, v in entry.items() if v is not None}
    if 'z' not in entry: entry['z'] = max([c.get('z', 5) for c in cat['layers']] + [6]) + 1
    cat['layers'].append(entry); return entry


def layer_dir(cat, lid, kind):
    """Thư mục dữ liệu của lớp: lớp đã có (cùng loại) thì dùng lại thư mục cũ; đổi loại thì xóa dữ liệu cũ."""
    import shutil
    old = find_layer(cat, lid)
    if old and (old['kind'] == kind or {old['kind'], kind} <= {'raster', 'xyz'}): return old['dir']   # lớp ảnh cũ (lưới VN-2000) → ô web: giữ thư mục
    if old:
        p = f"{REPO}/{old['dir']}"; shutil.rmtree(p, ignore_errors=True)
        if os.path.exists(p + '.bin'): os.remove(p + '.bin')
        old['dir'] = f'data/{lid}'
    return f'data/{lid}'


def set_legend(cat, entry, img):
    """Gắn chú giải: ảnh mới → data/legend/<id>.bin (khóa riêng); 'data/….jpg' → dùng chung chú giải có sẵn."""
    import io
    from PIL import Image
    if img.startswith('data/'):
        src = next((c for c in cat['layers'] if c.get('legend') == img and c is not entry), None)
        entry['legend'] = img
        if src and src.get('lkey'): entry['lkey'] = src['lkey']
        else: entry.pop('lkey', None)
        return
    b = io.BytesIO(); Image.open(img).convert('RGB').save(b, 'JPEG', quality=88)
    rel = f"data/legend/{entry['id']}.bin"; k = new_key(rel); write_enc(rel, b.getvalue(), k)
    entry['legend'] = f"data/legend/{entry['id']}.jpg"; entry['lkey'] = wrap(k)


def size_mb(path):
    t = 0
    for d, _, fs in os.walk(path):
        for f in fs: t += os.path.getsize(os.path.join(d, f))
    return t / 1e6
