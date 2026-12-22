/* Bộ nhớ đệm trên máy người xem (Tra cứu quy hoạch).
   1. Dữ liệu bản đồ: tệp trong data/ có đuôi ?v=… (mã phiên bản theo khóa lớp: dựng lại lớp là đổi mã, tự tải bản mới) → giữ trên máy,
      mở lại trang lần sau đọc thẳng từ máy, không phải tải lại.
   2. Trang, danh sách lớp, tệp khóa: LUÔN lấy từ mạng; chỉ khi mất mạng mới dùng bản lưu lần trước → đi hiện trường mất sóng vẫn mở được
      trang và xem được những vùng đã xem (nền Google cần mạng).
   Bộ đọc CAD (lib/…?v=) cũng giữ như mục 1.
   Các yêu cầu khác đi thẳng ra mạng như thường. */
const C = 'qh-data-1', P = 'qh-page-1';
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
    e.respondWith(fetch(r).then(res => {
      if (res.ok && !res.redirected) { const cp = res.clone(); e.waitUntil(caches.open(P).then(c => c.put(key, cp)).catch(() => {})); }
      return res;
    }, err => caches.open(P).then(c => c.match(key)).then(hit => { if (hit) return hit; throw err; })));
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
