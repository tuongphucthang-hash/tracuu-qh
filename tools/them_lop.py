# Thêm hoặc thay lớp CAD cho trang Tra cứu quy hoạch, chạy ngay trên máy (không cần Claude).
# Windows: kéo thả tệp .dwg/.dxf vào ThemLopCAD.bat. Máy khác: python tools/them_lop.py "bản_vẽ.dwg"
# Các bước: lấy bản mới nhất của kho → chọn lớp (thay lớp có sẵn hoặc tạo lớp mới) → đọc bản vẽ, mã hóa
# → chụp ảnh kiểm tra → hỏi lại → đẩy lên GitHub. Không cần mật khẩu trang (lớp mới tự có khóa riêng).
import os, sys, re, json, subprocess, unicodedata, datetime, argparse

TOOLS = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(TOOLS, 'lib'))
import common as C
REPO, PY, URL = C.REPO, sys.executable, 'https://tuongphucthang-hash.github.io/tracuu-qh/'

def say(*t): print(*t, flush=True)
def ask(q, default='', need=False):
    try: v = input(q).strip().strip('"').strip()
    except EOFError:
        if need: raise SystemExit('\nThiếu thông tin, dừng lại.')
        v = ''
    return v or default
def yes(q, default=True):
    v = ask(q).lower()
    return default if not v else v[0] in ('c', 'y', '1')
def git(*a, check=True, quiet=False):
    r = subprocess.run(['git', *a], cwd=REPO, capture_output=quiet, text=True, encoding='utf-8', errors='replace')
    if check and r.returncode: raise SystemExit(f'Lệnh git {" ".join(a[:2])} lỗi — xem dòng báo ở trên.')
    return r
def run(cmd):  # chạy, in ra ngay, giữ lại nội dung để đọc kết quả
    p = subprocess.Popen(cmd, cwd=REPO, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', env={**os.environ, 'PYTHONUTF8': '1'})
    out = []
    for line in p.stdout: print(line, end='', flush=True); out.append(line)
    return p.wait(), ''.join(out)
def slug(s):
    s = unicodedata.normalize('NFD', s.lower().replace('đ', 'd')); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = re.sub(r'[^a-z0-9]+', '_', s).strip('_')[:40] or 'lop'
    return s if not s[0].isdigit() else 'lop_' + s
def discard():
    git('reset', '-q', '--hard', 'HEAD'); git('clean', '-fdq', 'data', 'index.html', check=False)
def open_file(p):
    try:
        if hasattr(os, 'startfile'): os.startfile(p)
        else: subprocess.Popen(['open' if sys.platform == 'darwin' else 'xdg-open', p], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception: pass

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('file', nargs='?'); ap.add_argument('--khong-day', action='store_true', help='thử, không đẩy lên')
    ap.add_argument('--khong-kiem', action='store_true', help='bỏ bước chụp ảnh kiểm tra'); a = ap.parse_args()
    say('\n=== THÊM / THAY LỚP CAD — Tra cứu quy hoạch ===\n')
    # 1. Kho sạch và mới nhất
    if not git('config', 'user.email', check=False, quiet=True).stdout.strip():
        git('config', 'user.name', 'Thang'); git('config', 'user.email', 'tuongphucthang-hash@users.noreply.github.com')
    if git('status', '--porcelain', quiet=True).stdout.strip():
        if yes('Còn thay đổi dở dang từ lần chạy trước (chưa đẩy lên). Bỏ đi để làm lại? (Enter = có, k = không): '): discard()
        else: raise SystemExit('Dừng lại, chưa làm gì thêm.')
    ahead = git('rev-list', '--count', '@{u}..HEAD', check=False, quiet=True).stdout.strip()
    if ahead not in ('', '0'):
        say('Có bản cập nhật lần trước chưa lên trang, đẩy lên trước…'); git('push', '-q', 'origin', 'HEAD')
    say('Lấy bản mới nhất của trang…'); git('pull', '-q', '--ff-only')
    # 2. Tệp bản vẽ
    src = (a.file or ask('Kéo thả tệp bản vẽ (.dwg hoặc .dxf) vào đây rồi bấm Enter:\n> ', need=True)).strip('"')
    if not os.path.isfile(src) or not src.lower().endswith(('.dwg', '.dxf')): raise SystemExit(f'Không thấy tệp .dwg/.dxf: {src}')
    say(f'\nBản vẽ: {os.path.basename(src)} ({os.path.getsize(src) / 1e6:.1f} MB)')
    # 3. Chọn lớp
    cat = C.catalog(); cads = [l for l in cat['layers'] if l['kind'] == 'cad']
    say('\nCác lớp CAD đang có trên trang:')
    for i, l in enumerate(cads, 1): say(f'  {i}. {l["name"]}  — {l.get("sub", "")}')
    ch = ask('\nGõ SỐ của lớp muốn THAY bằng bản vẽ này, hoặc bấm Enter để TẠO LỚP MỚI: ')
    today = datetime.date.today().strftime('%d/%m/%Y'); cmd = [PY, os.path.join('tools', 'qh.py'), 'cad', os.path.abspath(src)]
    if ch.isdigit() and 1 <= int(ch) <= len(cads):
        L = cads[int(ch) - 1]; lid, name = L['id'], L['name']
        sub = ask(f'Dòng mô tả mới (Enter = giữ "{L.get("sub", "")}"): ')
        cmd += ['--id', lid] + (['--sub', sub] if sub else []); msg = f'Cập nhật lớp {name} từ {os.path.basename(src)}'
    else:
        name = ''
        while not name: name = ask('Tên lớp (vd: QHPK Đông Anh): ', need=True)
        sub = ask(f'Dòng mô tả nhỏ dưới tên (Enter = "CAD · {today}"): ', f'CAD · {today}')
        show = yes('Bật sẵn lớp khi mở trang? (c = có, Enter = không): ', False)
        ids = {l['id'] for l in cat['layers']}; lid = base = slug(name); k = 2
        while lid in ids: lid = f'{base}_{k}'; k += 1
        cmd += ['--id', lid, '--name', name, '--sub', sub, '--shown' if show else '--hidden']; msg = f'Thêm lớp {name} từ {os.path.basename(src)}'
    # 4. Dựng lớp
    say(f'\nĐang đọc và mã hóa bản vẽ (bản lớn mất vài phút)…\n')
    rc, out = run(cmd)
    if rc:
        discard(); raise SystemExit('\nKHÔNG dựng được lớp — xem dòng LỖI ở trên. Trang giữ nguyên.')
    m = re.search(r'Tâm bản vẽ: ([\d.]+),([\d.]+)', out)
    # 5. Kiểm tra
    if not a.khong_kiem and m:
        shot = os.path.join(C.WORK, 'kiem_tra.png'); say('\nĐang chụp ảnh kiểm tra…')
        rc, out2 = run([PY, os.path.join('tools', 'qh.py'), 'check', '--show', lid, '--only', '--view', f'{m[1]},{m[2]},13', '--shot', shot])
        ok = 'KẾT QUẢ: ỔN' in out2
        if os.path.exists(shot): open_file(shot); say(f'Ảnh kiểm tra: {shot}  (nền trắng là bình thường)')
        if not ok and not yes('Kiểm tra báo CÓ VẤN ĐỀ. Vẫn đẩy lên? (c = có, Enter = không): ', False):
            discard(); raise SystemExit('Đã huỷ, trang giữ nguyên.')
    # 6. Đẩy lên
    if a.khong_day: say('\n(Chạy thử: không đẩy lên. Thay đổi vẫn nằm trong thư mục kho.)'); return
    if not yes(f'\nĐẩy lớp "{name}" lên trang? (Enter = có, k = không): '):
        discard(); say('Đã huỷ, trang giữ nguyên.'); return
    git('add', '-A'); git('commit', '-q', '-m', msg)
    say('Đang đẩy lên GitHub (lần đầu sẽ hiện cửa sổ đăng nhập GitHub)…')
    if git('push', '-q', 'origin', 'HEAD', check=False).returncode:
        raise SystemExit('Chưa đẩy được (mạng hoặc chưa đăng nhập GitHub). Chạy lại ThemLopCAD.bat là nó đẩy tiếp, không phải dựng lại.')
    say(f'\nXONG. Khoảng 1–3 phút nữa trang cập nhật: {URL}\nNếu còn thấy bản cũ, bấm Ctrl+F5.')

if __name__ == '__main__':
    try: main()
    except KeyboardInterrupt: say('\nĐã dừng.')
