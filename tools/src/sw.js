/* Bộ nhớ đệm dữ liệu bản đồ trên máy người xem (Tra cứu quy hoạch).
   Chỉ giữ các tệp trong data/ có đuôi ?v=… (mã phiên bản theo khóa lớp: dựng lại lớp là đổi mã, tự tải bản mới).
   Mở lại trang lần sau đọc thẳng từ máy, không phải tải lại. Các yêu cầu khác đi thẳng ra mạng như thường. */
const C = 'qh-data-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || !u.searchParams.has('v') || u.pathname.indexOf('/data/') < 0) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(r); if (hit) return hit;
    const res = await fetch(r);
    if (res.ok) c.put(r, res.clone()).catch(() => {});
    return res;
  }).catch(() => fetch(r)));
});
