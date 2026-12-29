/* Bộ nhớ đệm trên máy người xem (Tra cứu quy hoạch).
   1. Dữ liệu bản đồ: tệp trong data/ có đuôi ?v=… (mã phiên bản theo khóa lớp: dựng lại lớp là đổi mã, tự tải bản mới) → giữ trên máy,
      mở lại trang lần sau đọc thẳng từ máy, không phải tải lại.
   2. Trang, danh sách lớp, tệp khóa: lấy từ mạng; mất mạng, hoặc mạng quá chậm (quá 3 giây chưa trả lời), thì dùng bản lưu lần trước
      (vẫn tải tiếp để lần sau có bản mới) → đi hiện trường mất sóng, sóng yếu vẫn mở được trang ngay và xem được những vùng đã xem
      (nền Google cần mạng).
   Bộ đọc CAD (lib/…?v=) cũng giữ như mục 1.
   Các yêu cầu khác đi thẳng ra mạng như thường. */
const C = 'qh-data-1', P = 'qh-page-1';
const SLOW = 3000; let slowAt = 0;   // vừa phải chờ quá lâu: các tệp đi sau dùng bản lưu ngay, khỏi chờ thêm 3 giây nữa
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  const small = !u.searchParams.has('v') && /\/data\/(layers|key)\.json$/.test(u.pathname);
  if (r.mode === 'navigate' || small) {
    const root = new URL('./', location.href).pathname;   // chỉ trang chính (không giữ trang khác cùng tên miền)
    if (!small && u.pathname !== root && u.pathname !== root + 'index.html') return;
    const key = u.origin + (small ? u.pathname : root);
    const net = fetch(r);
    // đăng ký trước respondWith: bản sao phải lấy trước khi trang đọc mất nội dung; waitUntil giữ việc tải chạy tiếp khi đã trả bản lưu
    e.waitUntil(net.then(res => { if (!res.ok || res.redirected) return; const cp = res.clone(); return caches.open(P).then(c => c.put(key, cp)); }).catch(() => {}));
    const saved = () => caches.open(P).then(c => c.match(key)).catch(() => undefined);
    e.respondWith(new Promise((ok, fail) => {
      let done = false;
      const t = setTimeout(() => saved().then(hit => { if (hit && !done) { done = true; slowAt = Date.now(); ok(hit); } }), Date.now() - slowAt < 10000 ? 300 : SLOW);
      net.then(res => { if (!done) { done = true; clearTimeout(t); ok(res); } },
        err => saved().then(hit => { if (done) return; done = true; clearTimeout(t); if (hit) ok(hit); else fail(err); }));
    }));
    return;
  }
  if (!u.searchParams.has('v') || !/\/(data|lib)\//.test(u.pathname)) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(r); if (hit) return hit;
    const res = await fetch(r);
    if (res.ok) c.put(r, res.clone()).catch(() => {});
    return res;
  }).catch(() => fetch(r)));
});
