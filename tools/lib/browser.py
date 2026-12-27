# Mở trang trong kho bằng Chromium không giao diện (Playwright), tự mở khóa bằng khóa của trang
import threading, http.server, socketserver, functools, socket, contextlib, time
import json, base64
from common import REPO, master, keyjson, session_keys


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()


@contextlib.contextmanager
def serve(root=REPO):
    # luôn dựng lại index.html từ mã nguồn trước: ảnh tổng quan, chú giải, kiểm tra đều phải chạy đúng bản trang mới nhất
    # (lần trước dựng ảnh tổng quan bằng trang cũ nên lệch cách ẩn lớp CAD, trang bỏ không dùng ảnh tổng quan → tải chậm)
    if root == REPO:
        import page; page.build()
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(_Quiet, directory=root))
    httpd.daemon_threads = True
    t = threading.Thread(target=httpd.serve_forever, daemon=True); t.start()
    try: yield f'http://127.0.0.1:{port}/'
    finally: httpd.shutdown(); httpd.server_close()


@contextlib.contextmanager
def page(url, tiler=False, viewport=(1280, 800), dpr=1, timeout=300000):
    """Mở trang, chờ nạp xong các lớp. Trả về (page, errors)."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--allow-file-access-from-files'])
        ctx = b.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, device_scale_factor=dpr)
        # nền trắng (máy dựng không tải ảnh vệ tinh); có mật khẩu thì nạp khóa chính như người xem đã đăng nhập,
        # không có thì chỉ đưa khóa của các lớp ghi trong phiên này (lớp cũ sẽ không mở được — bình thường)
        init = 'try{localStorage.setItem("tcqh:base",\'"none"\')}catch(e){}'
        m = master()
        if m: init += ';try{localStorage.setItem(%s,%s)}catch(e){}' % (json.dumps('tcqh:key:' + keyjson()['salt']), json.dumps(json.dumps(base64.b64encode(m.raw).decode())))
        else: init += ';window.__QH_TESTKEYS=' + json.dumps(session_keys())
        if tiler: init += ';window.__QH_TILER=1'
        ctx.add_init_script(init)
        pg = ctx.new_page(); errors = []
        pg.on('console', lambda m: (m.type == 'error' or (m.type == 'warning' and 'Luồng phụ' in m.text)) and errors.append(m.text[:400]))  # luồng phụ vẽ hỏng cũng là lỗi
        pg.on('pageerror', lambda e: errors.append('uncaught: ' + str(e)[:400]))
        pg.goto(url)
        pg.wait_for_function('() => window.__QH && window.__QH.ready', timeout=timeout)
        try: yield pg, errors
        finally: b.close()


def settle(pg, quiet=1.2, limit=120):
    """Chờ hàng đợi vẽ ô trống và không còn tải gói."""
    t0 = time.time(); calm = 0
    while time.time() - t0 < limit:
        busy = pg.evaluate('() => window.__QH.qlen() + (window.__QH.pending ? window.__QH.pending() : 0)')
        calm = calm + 1 if not busy else 0
        if calm * 0.3 >= quiet: return True
        time.sleep(0.3)
    return False
