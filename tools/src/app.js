{
'use strict';
/* ====================== Tiện ích ====================== */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* ---------- Chế độ quay video ----------
   Địa chỉ: …/tracuu-qh/#quay&c=21.03,105.84,12&l=moi,cuc9&o=cuc9:0.85&b=ghy&ui=0
   c = vĩ độ, kinh độ, mức zoom (bước 0,25) · l = các lớp bật (mã lớp, mã bộ lớp, hoặc tiền tố*, vd xa_*) — lớp khác tắt
   o = độ đậm từng lớp (mã:0..1) · b = bản đồ nền (ghy, gsat, gmap, esri, egray, none) · ui=0 ẩn toàn bộ giao diện
   Đổi phần sau dấu # thì trang chuyển ngay, không tải lại. Không ghi gì vào máy người xem (trừ khóa đã ghi nhớ).
   Tải xong khung hình: có dòng ẩn "QUAY SẴN SÀNG n" (n tăng mỗi lần đổi) để công cụ chụp chờ. */
function quayParse() {
  const h = location.hash.replace(/^#/, ''), s = location.search.replace(/^\?/, '');
  const src = /(^|&)quay(=|&|$)/.test(h) ? h : /(^|&)quay(=|&|$)/.test(s) ? s : null;
  if (src == null) return null;
  const P = new URLSearchParams(src), Q = { ui: P.get('ui') !== '0', base: P.get('b') || null, want: null, op: {}, c: null };
  const c = (P.get('c') || '').split(',').map(Number);
  if (c.length >= 2 && c.every(isFinite)) Q.c = { c: [c[0], c[1]], z: isFinite(c[2]) ? c[2] : 12 };
  if (P.has('l')) Q.want = P.get('l').split(',').map(x => x.trim()).filter(Boolean);
  for (const kv of (P.get('o') || '').split(',')) { const [k, v] = kv.split(':'); if (k && isFinite(+v)) Q.op[k] = +v; }
  return Q;
}
let QUAY = quayParse();
function quayWant(id, set) {
  if (!QUAY || !QUAY.want) return null;
  set = set || (QUAY.mem && QUAY.mem[id]);
  return QUAY.want.some(w => w === id || (set && w === set) || (w.endsWith('*') && id.startsWith(w.slice(0, -1))));
}
const store = {
  get(k, d) {
    if (QUAY) {   // chế độ quay: vị trí, nền, lớp lấy từ địa chỉ, không theo lần xem trước
      if (k === 'view' && QUAY.c) return QUAY.c;
      if (k === 'base' && QUAY.base) return QUAY.base;
      if (k.startsWith('lay:') && QUAY.want) return { visible: !!quayWant(k.slice(4)) };
    }
    try { const v = localStorage.getItem('tcqh:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
  },
  set(k, v) { if (QUAY && !k.startsWith('key:')) return; try { localStorage.setItem('tcqh:' + k, JSON.stringify(v)); } catch (e) { /* trình duyệt chặn lưu */ } }
};
const nf = (v, d = 2) => Number(v).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const DPR = Math.min(2, window.devicePixelRatio || 1);
/* iPhone, iPad (Safari, và mọi trình duyệt trên iOS đều dùng lõi Safari): Safari giới hạn bộ nhớ mỗi trang chặt hơn nhiều so với
   Chrome; mỗi luồng vẽ trên Safari tốn 100–190 MB. Vượt giới hạn là Safari tắt trang ("Đã có sự cố xảy ra liên tục…"). */
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const COARSE = matchMedia('(pointer:coarse)').matches;   // màn hình cảm ứng (như MOBILE, khai báo sớm để dùng lúc dựng nền)
/* Chế độ nhẹ: trang vừa bị trình duyệt tắt giữa chừng (thiếu bộ nhớ) → 3 ngày tới chạy 1 luồng vẽ, bộ nhớ đệm nhỏ, để không bị tắt lặp lại.
   Dấu "đang mở" (open) để theo TỪNG TAB (sessionStorage), xóa khi ẩn hoặc rời trang. Điện thoại: vuốt tắt ứng dụng, đóng trang mở trong Zalo…
   thì trang KHÔNG nhận được tín hiệu nào, dấu còn nguyên y như bị tắt vì thiếu bộ nhớ. Phân biệt bằng nhịp 1 giây (beat): thiếu bộ nhớ thì
   trình duyệt tự tải lại ngay, nhịp cuối mới cách vài giây; người xem tự tắt rồi mở lại thì lâu hơn.
   CRASHED (điện thoại, khi đang bật nhiều lớp): 0 = mở bình thường; 1 = còn dấu "đang mở", hoặc mới bị tắt một lần: bật lại đủ lớp nhưng lần lượt,
   không báo gì; 2 = bị tắt thật từ 2 lần trong 10 phút (hoặc 3 lần mở liền không xong): chỉ bật vài lớp, báo một dòng kèm nút Bật lại.
   Máy tính phải bị 2 lần mới chuyển chế độ nhẹ. */
let CRASHED = 0, bootMark = () => {};
const SAFE = (() => {
  try {
    const now = Date.now(), ss = sessionStorage, ls = localStorage, mob = IOS || COARSE;
    ls.removeItem('tcqh:open'); ls.removeItem('tcqh:safe');   // dấu kiểu cũ
    if (ls.getItem('tcqh:hb') != null) { ls.removeItem('tcqh:hb'); if (mob) ls.removeItem('tcqh:crash'); }   // cách nhận biết cũ (trước 01/2027) hay nhầm: bỏ các lần đã ghi
    const open = ss.getItem('tcqh:open') === '1' && !ss.getItem('tcqh:cad');   // bị tắt vì đọc bản vẽ quá nặng: không phải lỗi của bản đồ, không chuyển chế độ nhẹ
    const died = open && (!mob || now - (+ss.getItem('tcqh:beat') || 0) < 8e3), boots = mob ? +ls.getItem('tcqh:boot') || 0 : 0;
    let C = []; try { C = JSON.parse(ls.getItem('tcqh:crash') || '[]').filter(t => now - t < 3 * 864e5); } catch (e) { C = []; }
    if (died) C.push(now);
    ls.setItem('tcqh:crash', JSON.stringify(C.slice(-5)));
    if (mob) CRASHED = (died && C.filter(t => now - t < 6e5).length >= 2) || boots >= 3 ? 2 : open || boots ? 1 : 0;
    // số lần mở liền nhau mà trang chưa kịp chạy ổn (v: đang mở với nhiều lớp; false: đã ổn, hoặc người xem rời trang bình thường)
    bootMark = v => { if (mob) try { if (v) ls.setItem('tcqh:boot', String(boots + 1)); else ls.removeItem('tcqh:boot'); } catch (e) { /* bỏ qua */ } };
    const beat = () => { try { ss.setItem('tcqh:beat', String(Date.now())); } catch (e) { /* bỏ qua */ } };
    const mark = v => { try { ss.setItem('tcqh:open', v ? '1' : '0'); } catch (e) { /* bỏ qua */ } if (v) beat(); else bootMark(false); };
    mark(!document.hidden);
    document.addEventListener('visibilitychange', () => mark(!document.hidden));
    window.addEventListener('pagehide', () => mark(false));
    window.addEventListener('pageshow', () => mark(!document.hidden));
    if (mob) setInterval(() => { if (!document.hidden) beat(); }, 1000);
    return C.length >= (mob ? 1 : 2);
  } catch (e) { return false; }
})();
const WEB = window.QH_ENV === 'web'; // bản đăng trên Claude: không có nền vệ tinh, GPS, tìm địa chỉ trực tuyến
const ENC = window.QH_ENV === 'host'; // bản đăng web riêng (Netlify, GitHub Pages…): dữ liệu khóa bằng mật khẩu
const NET = WEB || ENC; // tải dữ liệu bằng fetch
const HN = Geo.HN;
const colCache = new Map();
function rgba(c, a) { const k = c * 1000 + Math.round(a * 100); let s = colCache.get(k); if (!s) { s = `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`; colCache.set(k, s); } return s; }
function hex(c) { return '#' + (c & 0xffffff).toString(16).padStart(6, '0'); }
function lum(c) { return (0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)) / 255; }
let toastT = 0;
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
function busy(text, p) {
  const b = $('#busy');
  if (text === false) { b.classList.remove('on'); return; }
  $('#busyT').textContent = text; b.classList.add('on');
  const pg = $('#busyP'); if (p == null) pg.style.display = 'none'; else { pg.style.display = ''; pg.firstChild.style.width = Math.round(p * 100) + '%'; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('Không tìm thấy ' + src + '. Hãy giữ nguyên các thư mục data và lib cạnh file HTML.'));
    document.head.appendChild(s);
  });
}
/* Mã phiên bản tệp dữ liệu theo khóa lớp (dựng lại lớp là đổi khóa → đổi mã): tệp tải về kèm ?v=…,
   sw.js giữ lại trên máy, mở trang lần sau đọc thẳng từ máy thay vì tải lại qua mạng */
const VER = [];
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function catalogVersions(cat) {
  for (const c of cat.layers || []) {
    if (c.key && c.dir) { const v = hashStr(c.key); VER.push([c.dir + '/', v], [c.dir + '.', v]); }
    if (c.lkey && c.legend) VER.push([c.legend, hashStr(c.lkey)]);
    if (c.legk && c.leg) VER.push([c.leg, hashStr(c.legk)]);
  }
  if (cat.danso) VER.push([cat.danso.f, hashStr(cat.danso.key)]);
  VER.sort((a, b) => b[0].length - a[0].length);
}
function verUrl(u) { if (!NET) return u; for (const [p, v] of VER) if (u.startsWith(p)) return u + (u.includes('?') ? '&' : '?') + 'v=' + v; return u; }
async function cachePrune() {   // bỏ bản cũ (mã phiên bản không còn dùng) khỏi bộ nhớ đệm trên máy
  try {
    if (!window.caches) return; const c = await caches.open('qh-data-1');
    for (const r of await c.keys()) { const u = new URL(r.url), i = u.pathname.indexOf('/data/'); if (i < 0) continue;
      const w = new URL(verUrl(u.pathname.slice(i + 1)), location.href); if (w.searchParams.get('v') !== u.searchParams.get('v')) await c.delete(r); }
  } catch (e) { }
}
if (NET && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'))
  navigator.serviceWorker.register('sw.js').catch(() => { });
// yêu cầu đã gửi sớm từ đầu trang (tools/lib/page.py): lấy kết quả đó, khỏi gửi lại
function preFetch(u) { const P = window.__QH_PRE, p = P && P[u]; if (!p) return null; delete P[u]; return p.then(r => r && r.ok ? r : null, () => null); }
async function fetchSmall(u, opt) {   // tệp nhỏ cần lúc mở trang: rớt mạng thì thử lại 3 lần
  let r = await preFetch(u); if (r) return r;
  for (let a = 0; ; a++) {
    try { r = await fetch(u, opt); if (r.ok || r.status === 404 || a >= 3) return r; } catch (e) { if (a >= 3) throw e; }
    await sleep(400 * (a + 1) * (a + 1));
  }
}
async function fetchBytes(url, label) {
  const fu = verUrl(url); let r = await preFetch(fu);
  for (let a = 0; !r; a++) {   // thử lại 2 lần khi lỗi mạng/máy chủ (điện thoại hay rớt mạng giữa chừng)
    try { r = await fetch(fu); if (r.ok || r.status === 404 || a >= 2) break; } catch (e) { if (a >= 2) throw e; } r = null;
    await sleep(500 * (a + 1) * (a + 1));
  }
  if (!r.ok) throw new Error('Không tải được ' + url);
  const total = +r.headers.get('content-length') || 0; const rd = r.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (label) busy(label + ' ' + (got / 1e6).toFixed(1) + (total ? ' / ' + (total / 1e6).toFixed(1) : '') + ' MB', total ? got / total : null); }
  const u = new Uint8Array(got); let o = 0; for (const pt of parts) { u.set(pt, o); o += pt.length; }
  return u;
}
async function loadData(key, base, label) {
  if (!NET) { await loadScript(base + '.js'); return window.QH_DATA[key]; }
  return JSON.parse(new TextDecoder().decode(await fetchBytes(base + '.json', label)));
}
/* ---------- Khóa dữ liệu (bản đăng web riêng) ---------- */
let KEY = null, KRAW = null, ECPRIV = null;
// Dữ liệu cũ khóa bằng khóa chính (suy từ mật khẩu). Lớp mới có khóa riêng, bọc bằng khóa công khai trong data/key.json
// (công cụ cập nhật chỉ cần khóa công khai, không cần mật khẩu); trình duyệt mở bọc bằng khóa bí mật suy từ khóa chính.
const KDIR = [], KMAP = new Map();
const u8b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const b64u = u => u8b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function keyFor(url) {
  if (!url) return KEY; if (KMAP.has(url)) return KMAP.get(url);
  for (const [d, k] of KDIR) if (url === d + '.bin' || url.startsWith(d + '/')) return k;
  return KEY;
}
async function decBytes(u, url) {
  const k = keyFor(url); if (!k) throw new Error('Chưa có khóa để mở ' + (url || 'dữ liệu'));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12)));
}
const P256N = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551');
async function ecPriv(kj) {
  if (!kj.pub || !KRAW) return null;
  const te = new TextEncoder(), hk = await crypto.subtle.importKey('raw', KRAW, 'HKDF', false, ['deriveBits']);
  const b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('tracuu-qh'), info: te.encode('ec-p256') }, hk, 256));
  let n = BigInt(0); for (const x of b) n = (n << BigInt(8)) | BigInt(x); n = n % (P256N - BigInt(1)) + BigInt(1);
  const d = new Uint8Array(32); for (let i = 31; i >= 0; i--) { d[i] = Number(n & BigInt(255)); n >>= BigInt(8); }
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: b64u(d), x: kj.pub.x, y: kj.pub.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}
async function unwrapKey(w, path) {
  const t = window.__QH_TESTKEYS; if (t && t[path]) return crypto.subtle.importKey('raw', b64ToU8(t[path]), 'AES-GCM', false, ['decrypt']);
  if (!ECPRIV) return null;
  const u = b64ToU8(w), eph = u.subarray(0, 65), iv = u.subarray(65, 77), ct = u.subarray(77);
  const pub = await crypto.subtle.importKey('raw', eph, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sh = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, ECPRIV, 256);
  const hk = await crypto.subtle.importKey('raw', sh, 'HKDF', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: eph, info: new TextEncoder().encode('tracuu-qh-layer') }, hk, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return crypto.subtle.importKey('raw', await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, kek, ct), 'AES-GCM', false, ['decrypt']);
}
async function catalogKeys(cat) {   // mở khóa các lớp cùng lúc (trình duyệt làm song song), không chờ từng lớp một
  const one = (w, p, put) => unwrapKey(w, p).then(k => { if (k) put(k); }, e => console.error(e));
  const jobs = [];
  for (const c of cat.layers || []) {
    if (c.key) jobs.push(one(c.key, c.dir, k => KDIR.push([c.dir, k])));
    if (c.lkey && c.legend) { const p = c.legend.replace(/\.jpg$/, '.bin'); jobs.push(one(c.lkey, p, k => KMAP.set(p, k))); }
    if (c.legk && c.leg) jobs.push(one(c.legk, c.leg, k => KMAP.set(c.leg, k)));   // chú giải có khóa riêng
  }
  if (cat.danso) jobs.push(one(cat.danso.key, cat.danso.f, k => KMAP.set(cat.danso.f, k)));
  await Promise.all(jobs);
  KDIR.sort((a, b) => b[0].length - a[0].length);
}
async function unlock() {
  if (!window.crypto || !crypto.subtle) throw new Error('Trang cần mở qua https để giải khóa dữ liệu.');
  const kr = await fetchSmall('data/key.json'); if (!kr.ok) throw new Error('Không tải được tệp khóa của trang.'); const kj = await kr.json();
  const salt = b64ToU8(kj.salt), check = b64ToU8(kj.check);
  if (window.__QH_TESTKEYS && !store.get('key:' + kj.salt)) return; // kiểm tra tự động: chỉ mở các lớp có khóa thử
  const test = async () => { try { return new TextDecoder().decode(await decBytes(check)) === 'tracuu-qh-ok'; } catch (e) { return false; } };
  const saved = store.get('key:' + kj.salt);
  if (saved) { try { KRAW = b64ToU8(saved); KEY = await crypto.subtle.importKey('raw', KRAW, 'AES-GCM', false, ['decrypt']); if (await test()) { ECPRIV = await ecPriv(kj); return; } } catch (e) { /* khóa cũ không dùng được */ } KEY = null; KRAW = null; }
  let msg = '';
  for (;;) {
    busy(false);
    const v = await dialog(`<h3>Nhập mật khẩu</h3><p>Dữ liệu quy hoạch trên trang này đã được khóa. Nhập mật khẩu để mở.</p>${msg ? `<p style="color:#b42318;font-weight:600">${esc(msg)}</p>` : ''}<label for="pw">Mật khẩu</label><input type="password" id="pw" autocomplete="current-password" style="width:100%;height:44px;border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:16px"><label class="ck"><input type="checkbox" id="pwr" checked> Ghi nhớ trên máy này</label><div class="row2"><button class="pri" data-r="ok">Mở dữ liệu</button></div>`,
      { value: () => ({ pw: $('#pw').value, rem: $('#pwr').checked }), mount: (box, close) => box.querySelector('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') close({ pw: $('#pw').value, rem: $('#pwr').checked }); }) });
    if (!v || !v.pw) { msg = 'Cần nhập mật khẩu để xem lớp quy hoạch.'; continue; }
    busy('Đang giải khóa…'); await sleep(30);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(v.pw.trim()), 'PBKDF2', false, ['deriveKey']);
    KEY = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: kj.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
    if (await test()) { KRAW = new Uint8Array(await crypto.subtle.exportKey('raw', KEY)); ECPRIV = await ecPriv(kj); if (v.rem) { try { store.set('key:' + kj.salt, u8b64(KRAW)); } catch (e) { /* bỏ qua */ } } return; }
    KEY = null; msg = 'Mật khẩu chưa đúng, anh thử lại.';
  }
}
const blobUrls = new Map();
async function encUrl(url, type) {
  if (!ENC) return url;
  if (blobUrls.has(url)) return blobUrls.get(url);
  const u = await decBytes(await fetchBytes(url), url); const b = URL.createObjectURL(new Blob([u], { type }));
  blobUrls.set(url, b); return b;
}
function b64ToU8(b64) { const bin = atob(b64); const n = bin.length; const u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i); return u; }
async function gunzip(u8) { const st = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip')); return new Uint8Array(await new Response(st).arrayBuffer()); }
async function inflateRaw(u8) { const st = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return new Uint8Array(await new Response(st).arrayBuffer()); }
function fmtZ() { return String(+map.getZoom().toFixed(2)).replace('.', ','); }
function fmtLen(m) { return m >= 1000 ? nf(m / 1000, 3) + ' km' : nf(m, 1) + ' m'; }
function fmtArea(a) { return a >= 10000 ? nf(a / 10000, 2) + ' ha' : nf(a, 1) + ' m²'; }

/* ====================== Tên loại đất từ tên lớp CAD ====================== */
const LAND = [
  [/donvio_?noido/i, 'Đất đơn vị ở nội đô'], [/pho\s*co\b|phoco/i, 'Đất khu phố cổ'], [/pho\s*cu|phocu/i, 'Đất khu phố cũ'], [/donvio/i, 'Đất đơn vị ở'],
  [/honhop/i, 'Đất hỗn hợp (công cộng, TMDV, văn phòng, khách sạn, đơn vị ở)'], [/dvcc/i, 'Đất dịch vụ công cộng đô thị'], [/coquandothi/i, 'Đất cơ quan trụ sở cấp đô thị'],
  [/cayxanhcc/i, 'Đất cây xanh sử dụng công cộng'], [/\btod\b|daumoi/i, 'Đất hạ tầng đầu mối kết hợp phát triển chức năng đô thị (TOD)'], [/tt\s*cum\s*xa|ttcumxa/i, 'Đất trung tâm tiểu vùng, cụm xã, xã'],
  [/htkhacdothi/i, 'Đất hạ tầng kỹ thuật cấp đô thị'], [/thpt/i, 'Đất trường THPT'], [/dancunt/i, 'Đất dân cư nông thôn'], [/dexuat\s*ptdt|dexuatptdt/i, 'Khu vực đề xuất phát triển đô thị'],
  [/khu\s*cong\s*nghiep|khucongnghiep/i, 'Đất khu công nghiệp'], [/c[uụ]m\s*cong\s*nghiep|cumcongnghiep/i, 'Đất cụm công nghiệp, TTCN, làng nghề, SXKD'], [/logistic|khotang|kho\s*tang/i, 'Đất logistics, kho tàng'],
  [/congnghecao|_cnc\b/i, 'Đất khu công nghệ cao'], [/coquan/i, 'Đất cơ quan trụ sở ngoài đô thị'], [/tohop|phuchop/i, 'Đất phức hợp văn hóa, y tế, giáo dục'], [/daotao/i, 'Đất cơ sở đào tạo, nghiên cứu'],
  [/dulich/i, 'Đất du lịch'], [/yte/i, 'Đất trung tâm y tế'], [/vanhoa|thethao|tdtt/i, 'Đất trung tâm văn hóa, thể dục thể thao'], [/sdhc/i, 'Đất cây xanh sử dụng hạn chế'], [/cayxanhcd/i, 'Đất cây xanh chuyên dụng'],
  [/sinh\s*thai|sinhthai/i, 'Đất cây xanh (sinh thái, nông nghiệp đô thị)'], [/ditich|tongiao/i, 'Đất di tích, tôn giáo'], [/anninh/i, 'Đất an ninh'], [/quocphong/i, 'Đất quốc phòng'],
  [/htkhacdoingoai/i, 'Đất hạ tầng kỹ thuật ngoài đô thị'], [/nghia\s*trang|nghiatrang/i, 'Công viên nghĩa trang'], [/nongnghiep/i, 'Đất sản xuất nông nghiệp'],
  [/rung\s*dac\s*dung|rungdacdung/i, 'Đất rừng đặc dụng'], [/rungphongho/i, 'Đất rừng phòng hộ'], [/rungsanxuat/i, 'Đất rừng sản xuất'], [/thuysan|nuoitrong/i, 'Đất nuôi trồng thủy sản'],
  [/honuoc|mat\s*nuoc/i, 'Hồ, ao, đầm'], [/songsuoi/i, 'Sông, suối, kênh rạch'], [/dutru/i, 'Khu vực dự trữ phát triển'],
  [/nhomnhao|nhom\s*nha\s*o/i, 'Đất nhóm nhà ở'], [/langxom|lang\s*xom/i, 'Đất làng xóm'], [/truonghoc|thcs|tieuhoc|mamnon|mau\s*giao/i, 'Đất trường học'],
  [/cayxanhhanche/i, 'Đất cây xanh sử dụng hạn chế'], [/baidoxe|bai\s*do\s*xe/i, 'Đất bãi đỗ xe'], [/duonggt|giaothong/i, 'Đất giao thông']
];
function landName(n) {
  if (!/dat|mat\s*nuoc/i.test(n)) return '';
  const tail = n.replace(/^.*?DAT_?/i, '');
  for (const [re, v] of LAND) if (re.test(tail) || re.test(n)) return v;
  return '';
}
function groupOf(n) {
  const pk = /^(Phân khu [^·]+?) · /.exec(n); if (pk) return pk[1]; // lớp ghép nhiều phân khu: nhóm theo phân khu, bật/tắt cả phân khu
  const m = /^(\d+_[A-Za-z]+)/.exec(n); return m ? m[1] : (/^(HT|QHDH|QHDD)_/i.test(n) ? n.split('_')[0] : 'Khác');
}

// trạng thái bộ lọc loại đất (khai báo sớm: các hàm vẽ, bảng lớp đọc tới ngay từ lúc mở trang)
const LF = { sel: new Set(), lbl: new Map(), mode: store.get('lfm', 'only'), dim: store.get('lfd', 0.15), v: 0, el: null, q: '', all: false, raf: 0, hits: [] };
const cadShort = n => String(n).replace(/^Phân khu [^·]+? · /, '');   // bỏ tiền tố của bản ghép nhiều phân khu
/* ---------- Loại đất để lọc bản đồ ---------- */
/* [mã, tên hiển thị, mẫu nhận trên tên lớp CAD (đã bỏ dấu, _ - . thành dấu cách), chữ gõ tìm thêm]. Xét theo thứ tự, khớp đầu tiên thắng.
   Rút từ tên lớp của 64 bản vẽ (12/2026): HT/QHDD/QHDH_DAT_…, HT_/QHNT_ DXD…, IPU_…, H_… và tên tiếng Việt có dấu. */
const LTYPES = [
  ['rph', 'Rừng phòng hộ', /rung ?phong ?ho|(^| )rph( |$)/],
  ['rdd', 'Rừng đặc dụng', /rung ?dac ?dung|(^| )rdd( |$)/],
  ['rsx', 'Rừng sản xuất', /rung ?san ?xuat|(^| )rs[nx]( |$)/],
  ['rung', 'Rừng (khác)', /(^| )rung( |$)/],
  ['ts', 'Nuôi trồng thủy sản', /thuy ?san|ntts|(^| )nts( |$)|nuoi ?trong/, 'mat nuoc'],
  ['muoi', 'Làm muối', /lam ?muoi|(^| )muoi( |$)/],
  ['lua', 'Đất trồng lúa', /trong ?lua|(^| )(lua|luc|luk)( |$)/, 'nong nghiep'],
  ['song', 'Sông, suối, kênh rạch', /song ?suoi|song ?ngoi|song ?nguoi|songuoi|kenh ?rach|kenh ?muong/, 'mat nuoc thuy loi'],
  ['ho', 'Hồ, ao, đầm', /ho ?nuoc|hoao|ho ?ao/, 'mat nuoc'],
  ['mn', 'Mặt nước khác', /mat ?nuoc/],
  ['nt', 'Nghĩa trang', /nghia ?(trang|dia)|(^| )ntd( |$)/],
  ['ttcx', 'Trung tâm xã, cụm xã', /(^| )tt ?cum ?xa|trung ?tam ?xa/, 'trung tam'],
  ['dt', 'Di tích, tôn giáo', /di ?tich|ton ?giao|danh ?thang|dinh ?den/, 'dinh chua den mieu'],
  ['qpan', 'Quốc phòng, an ninh (gộp chung)', /quoc ?phong ?(va )?an ?ninh|qpan|(^| )an qp( |$)/, 'qp'],
  ['an', 'An ninh', /an ?ninh/, 'cong an'],
  ['qp', 'Quốc phòng', /quoc ?phong|quan ?su|(^| )qp( |$)/, 'qp quan su'],
  ['th', 'Tổ hợp đào tạo, y tế, văn hóa', /to ?hop|phuc ?hop/],
  ['truong', 'Trường học', /truong ?(hoc|mn|mam|mau|th|tieu|lien)|mam ?non|mau ?giao|tieu ?hoc|thcs|thpt|giao ?duc|^ipu th( |$)|cong ?cong ?(th|mn)( |$)/, 'giao duc'],
  ['dtao', 'Đào tạo, nghiên cứu', /dao ?tao/, 'dai hoc giao duc'],
  ['yte', 'Y tế', /y ?te|benh ?vien|cssk/, 'benh vien'],
  ['vhtt', 'Văn hóa, thể thao', /van ?hoa ?the ?thao/],
  ['vh', 'Văn hóa', /van ?hoa|(^| )n?vh( |$)/],
  ['cxst', 'Cây xanh sinh thái', /sinh ?thai/, 'cay xanh cx'],
  ['cxcd', 'Cây xanh chuyên dụng, cách ly', /(cay ?xanh|cx) ?(chuyen|cuyen|cd|cach ?ly|cly)/],
  ['cxhc', 'Cây xanh sử dụng hạn chế', /han ?che|sdhc/, 'cay xanh cx'],
  ['cxtt', 'Cây xanh, thể dục thể thao', /(cay ?xanh|(^| )cx).*(tdtt|the ?(duc ?the ?)?thao)|cxtdtt/],
  ['cxcc', 'Cây xanh công cộng', /(cay ?xanh|(^| )cx) ?(cc|cong ?cong|do ?thi|dt( |$))|cayxanh cc|cthtxh cay ?xanh|cong ?vien/, 'cong vien'],
  ['cx', 'Cây xanh khác', /cay ?xanh|(^| )cx( |$)|cxcq|canh ?quan/, 'cong vien'],
  ['tdtt', 'Thể dục thể thao', /the ?duc|the ?thao|tdtt|san ?golf/, 'san gon golf'],
  ['tod', 'Đầu mối, TOD', /(^| )tod( |$)|dau ?moi/],
  ['dl', 'Du lịch', /du ?lich/, 'nghi duong'],
  ['ccn', 'Cụm công nghiệp, làng nghề', /cum ?cong ?nghiep|lang ?nghe|ttcn|tieu ?thu ?cong/, 'ccn cn'],
  ['kcn', 'Khu công nghiệp', /khu ?cong ?nghiep/, 'kcn cn'],
  ['cnc', 'Công nghệ cao, công nghệ số', /(^| )cnc( |$)|cong ?nghe ?(cao|so)/],
  ['cn', 'Công nghiệp khác', /cong ?nghiep/, 'cn san xuat'],
  ['vlxd', 'Khoáng sản, vật liệu xây dựng', /khoang ?san|vat ?lieu|vlxd|sxvl/],
  ['kho', 'Logistics, kho tàng, bến bãi', /logistic|kho ?tang|ben ?bai/],
  ['sxnn', 'Hạ tầng phục vụ sản xuất', /phuc ?vu ?(sx|san ?xuat)/],
  ['csd', 'Chưa sử dụng', /chua ?su ?dung/],
  ['nn', 'Đất nông nghiệp', /nong ?nghiep|trong ?trot|trang ?trai|cay ?(hang|lau) ?nam|(^| )(nnk|hnk|cln)( |$)/],
  ['rac', 'Xử lý chất thải', /chat ?thai|xlctr|(^| )dra( |$)/, 'rac'],
  ['bdx', 'Bãi đỗ xe', /do ?xe|bai ?xe|(^| )bdx( |$)/],
  ['gt', 'Giao thông', /giao ?thong|duong ?gt|airport|san ?bay|depot/, 'duong gt san bay'],
  ['htkt', 'Hạ tầng kỹ thuật khác', /ha ?tang|htkt|ht ?khac/, 'htkt'],
  ['coquan', 'Cơ quan, trụ sở', /co ?quan|tru ?so|chinh ?tri/],
  ['dv', 'Dịch vụ, thương mại', /dvtm|tmdv|thuong ?mai|dich ?vu(?! ?cong ?cong)/, 'cho'],
  ['cc', 'Công cộng', /dvcc|cong ?cong|(^| )d?cc( |$)|datcc|cctp|ccdvo/, 'dich vu cong cong'],
  ['phoco', 'Khu phố cổ, phố cũ', /pho ?c[ou]( |$)/],
  ['hh', 'Hỗn hợp', /hon ?hop|ho ?hop|(^| )hh/],
  ['dvo', 'Đất đơn vị ở', /don ?vi ?o|donvio/, 'dat o'],
  ['nhom', 'Nhóm nhà ở', /nho?m? ?nha ?o|nhom ?nha|nhon ?hao|(^| )no nha|nha ?o/, 'dat o'],
  ['lang', 'Đất ở làng xóm, nông thôn', /lang ?xom|dan ?cu ?n(t|ong)|nong ?thon|thon ?xom|(^| )lx( |$)|(^| )dato(?! ?thap ?tang)|dat ?nt o( |$)|ntm dat o( |$)|(^| )olx( |$)|dancunt|datonongthon/, 'dat o dan cu'],
  ['o', 'Đất ở khác', /(^| )o( |$)|o ?lien ?ke|thap ?tang|dan ?cu/, 'dat o'],
  ['dexuat', 'Đề xuất phát triển, cải tạo', /de ?xuat/],
  ['dutru', 'Dự trữ phát triển', /du ?tru/],
  ['duan', 'Dự án', /du ?an/],
  ['cat', 'Bãi cát', /bai ?cat/],
  ['khac', 'Chức năng khác', /chuc ?nang ?khac|chucnangkhac|xay ?dung ?khac|xaydungcacchuc|(^| )cnk( |$)/]
];

/* mã loại đất của một lớp CAD theo tên lớp ('' = không nhận ra: khung, ranh, ký hiệu…; vẫn tìm được theo tên lớp) */
function landType(name) {
  let s = norm(cadShort(name));
  if (s.startsWith('trien ·')) return '';
  s = s.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\d /, '');
  if (/^kh |ky ?hieu|kyhieu|khung|phan ?vung|ranh|muiten|mui ten|ten ?o ?dat/.test(s)) return '';
  s = s.replace(/du lich sinh thai/, 'du lich').replace(/dan ?cu rung$/, 'dan cu');
  if (!/(^| )dat|mat ?nuoc|song ?suoi|^ho ao|nghia ?(trang|dia)|bai ?(do )?xe|^h |^ipu |^(thpt|thcs)( |$)|^(ht|qh|qhdd|qhdh|qhnt) |chuc ?nang ?khac|chucnangkhac|^nvh|mam ?non|^qh tdtt|di ?tich|van ?hoa|cong ?vien|du ?lich|^du an|^kv canh quan|airport|san ?bay|depot|^y te$/.test(s)) return '';
  const find = x => { for (const t of LTYPES) if (t[2].test(x)) return t[0]; return ''; };
  // đuôi "_CX" của bộ tên _QG/_CT/_DVO/_CX là cấp quản lý, không phải cây xanh
  const m = /^(.*) cx$/.exec(s), t = m && find(m[1]);
  return t || find(s);
}

/* ====================== Chỉ mục không gian (R-tree Hilbert) ====================== */
function hilbert(x, y) {
  let a = x ^ y, b = 0xFFFF ^ a, c = 0xFFFF ^ (x | y), d = x & (y ^ 0xFFFF);
  let A = a | (b >> 1), B = (a >> 1) ^ a, C = ((c >> 1) ^ (b & (d >> 1))) ^ c, D = ((a & (c >> 1)) ^ (d >> 1)) ^ d;
  a = A; b = B; c = C; d = D;
  A = (a & (a >> 2)) ^ (b & (b >> 2)); B = (a & (b >> 2)) ^ (b & ((a ^ b) >> 2)); C ^= (a & (c >> 2)) ^ (b & (d >> 2)); D ^= (b & (c >> 2)) ^ ((a ^ b) & (d >> 2));
  a = A; b = B; c = C; d = D;
  A = (a & (a >> 4)) ^ (b & (b >> 4)); B = (a & (b >> 4)) ^ (b & ((a ^ b) >> 4)); C ^= (a & (c >> 4)) ^ (b & (d >> 4)); D ^= (b & (c >> 4)) ^ ((a ^ b) & (d >> 4));
  a = A; b = B; c = C; d = D;
  C ^= (a & (c >> 8)) ^ (b & (d >> 8)); D ^= (b & (c >> 8)) ^ ((a ^ b) & (d >> 8));
  a = C ^ (C >> 1); b = D ^ (D >> 1);
  let i0 = x ^ y, i1 = b | (0xFFFF ^ (i0 | a));
  i0 = (i0 | (i0 << 8)) & 0x00FF00FF; i0 = (i0 | (i0 << 4)) & 0x0F0F0F0F; i0 = (i0 | (i0 << 2)) & 0x33333333; i0 = (i0 | (i0 << 1)) & 0x55555555;
  i1 = (i1 | (i1 << 8)) & 0x00FF00FF; i1 = (i1 | (i1 << 4)) & 0x0F0F0F0F; i1 = (i1 | (i1 << 2)) & 0x33333333; i1 = (i1 | (i1 << 1)) & 0x55555555;
  return ((i1 << 1) | i0) >>> 0;
}
class RIndex {
  constructor(box, n) {
    this.n = n; const M = 16;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { if (box[4 * i] < x0) x0 = box[4 * i]; if (box[4 * i + 1] < y0) y0 = box[4 * i + 1]; if (box[4 * i + 2] > x1) x1 = box[4 * i + 2]; if (box[4 * i + 3] > y1) y1 = box[4 * i + 3]; }
    const w = x1 - x0 || 1, h = y1 - y0 || 1;
    const hv = new Uint32Array(n), order = new Uint32Array(n);
    for (let i = 0; i < n; i++) { order[i] = i; hv[i] = hilbert(Math.floor(65535 * (((box[4 * i] + box[4 * i + 2]) / 2 - x0) / w)) & 0xFFFF, Math.floor(65535 * (((box[4 * i + 1] + box[4 * i + 3]) / 2 - y0) / h)) & 0xFFFF); }
    order.sort((p, q) => hv[p] - hv[q]);
    this.order = order; this.levels = [];
    let cnt = n, childBox = (j) => j;
    let prev = null;
    do {
      const k = Math.ceil(cnt / M); const nb = new Float64Array(k * 4);
      for (let j = 0; j < k; j++) {
        let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
        for (let t = j * M; t < Math.min(cnt, (j + 1) * M); t++) {
          let bx0, by0, bx1, by1;
          if (!prev) { const id = order[t]; bx0 = box[4 * id]; by0 = box[4 * id + 1]; bx1 = box[4 * id + 2]; by1 = box[4 * id + 3]; }
          else { bx0 = prev[4 * t]; by0 = prev[4 * t + 1]; bx1 = prev[4 * t + 2]; by1 = prev[4 * t + 3]; }
          if (bx0 < a0) a0 = bx0; if (by0 < b0) b0 = by0; if (bx1 > a1) a1 = bx1; if (by1 > b1) b1 = by1;
        }
        nb[4 * j] = a0; nb[4 * j + 1] = b0; nb[4 * j + 2] = a1; nb[4 * j + 3] = b1;
      }
      this.levels.push({ box: nb, cnt: k, child: cnt }); prev = nb; cnt = k;
    } while (cnt > 1);
    this.box = box; this.M = M;
  }
  search(x0, y0, x1, y1) {
    const out = []; if (!this.n) return out;
    const L = this.levels, M = this.M, box = this.box, order = this.order;
    const stack = [L.length - 1, 0];
    while (stack.length) {
      const j = stack.pop(), lv = stack.pop();
      const nb = L[lv].box;
      if (nb[4 * j] > x1 || nb[4 * j + 2] < x0 || nb[4 * j + 1] > y1 || nb[4 * j + 3] < y0) continue;
      const end = Math.min(L[lv].child, (j + 1) * M);
      if (lv === 0) {
        for (let t = j * M; t < end; t++) { const id = order[t]; if (box[4 * id] <= x1 && box[4 * id + 2] >= x0 && box[4 * id + 1] <= y1 && box[4 * id + 3] >= y0) out.push(id); }
      } else for (let t = j * M; t < end; t++) stack.push(lv - 1, t);
    }
    return out;
  }
}

/* ====================== Dữ liệu vector ====================== */
class VData {
  constructor(h, buf, pb0, lb0) {
    this.h = h; Object.assign(this, CadConv.unpack(h, buf)); this.buf = buf;
    this.ox = h.origin[0]; this.oy = h.origin[1];
    this.layers = h.layers.map(([n, c], i) => { const t = landType(n); return { n, c, i, nP: 0, nL: 0, nT: 0, sw: c, land: landName(n), lk: t && 't:' + t, nk: 'n:' + norm(cadShort(n)) }; });
    this.hidden = new Uint8Array(this.layers.length);
    for (const i of h.hl || []) if (i < this.hidden.length) this.hidden[i] = 1; // lớp CAD tắt sẵn (khung tên, bảng chú giải cạnh bản đồ)
    this.pats = h.pats || []; this.lts = h.lts || []; this.texts = h.texts || [];
    this.pa = h.pa || null; this.la = h.la || null;
    // che nền (wipeout): chỉ số gốc vùng → [số đường vẽ trước nó, hết vùng của ký hiệu, hết đường của ký hiệu]
    this.woL = h.wo && h.wo.length ? new Map(h.wo.map(w => [w[0], [w[1], w[2] === undefined ? Infinity : w[2], w[3] === undefined ? Infinity : w[3]]])) : null;
    const nP = h.nP, nL = h.nL, C = this.C;
    const pb = pb0 || new Float64Array(nP * 4);
    const swc = this.layers.map(() => new Map());
    for (let i = 0; i < nP; i++) {
      if (pb0) { const L = this.layers[this.pLayer[i]]; L.nP++; const m = swc[L.i]; m.set(this.pColor[i], (m.get(this.pColor[i]) || 0) + 1); continue; }
      const k0 = this.ringOff[this.pRing[i]], k1 = this.ringOff[this.pRing[i + 1]];
      let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      for (let k = k0; k < k1; k++) { const x = C[2 * k], y = C[2 * k + 1]; if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y; }
      pb[4 * i] = a0; pb[4 * i + 1] = b0; pb[4 * i + 2] = a1; pb[4 * i + 3] = b1;
      const L = this.layers[this.pLayer[i]]; L.nP++; const m = swc[L.i]; m.set(this.pColor[i], (m.get(this.pColor[i]) || 0) + 1);
    }
    const lb = lb0 || new Float64Array(nL * 4);
    for (let i = 0; i < nL; i++) {
      if (lb0) { const L = this.layers[this.lLayer[i]]; L.nL++; if (!L.nP) { const m = swc[L.i]; m.set(this.lColor[i], (m.get(this.lColor[i]) || 0) + 1); } continue; }
      const k0 = this.lOff[i], k1 = this.lOff[i + 1], w = Math.max(0, this.lW[i]) / 2;
      let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      for (let k = k0; k < k1; k++) { const x = C[2 * k], y = C[2 * k + 1]; if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y; }
      lb[4 * i] = a0 - w; lb[4 * i + 1] = b0 - w; lb[4 * i + 2] = a1 + w; lb[4 * i + 3] = b1 + w;
      const L = this.layers[this.lLayer[i]]; L.nL++; if (!L.nP) { const m = swc[L.i]; m.set(this.lColor[i], (m.get(this.lColor[i]) || 0) + 1); }
    }
    const T = this.texts, tb = new Float64Array(T.length * 4);
    T.forEach((t, i) => {
      const h = t[2] > 0 ? t[2] : 120; const lines = String(t[6]).split('\n'); const len = Math.max(...lines.map(s => s.length));
      const r = h * (len * 0.75 + 1) + h * lines.length * 1.7;
      tb[4 * i] = t[0] - r; tb[4 * i + 1] = t[1] - r; tb[4 * i + 2] = t[0] + r; tb[4 * i + 3] = t[1] + r;
      this.layers[t[8]] && this.layers[t[8]].nT++;
    });
    this.layers.forEach((L, i) => { let best = -1, bc = L.c; for (const [c, k] of swc[i]) if (k > best) { best = k; bc = c; } L.sw = bc; });
    this.pBox = pb; this.lBox = lb; this.tBox = tb;
    this.idxP = new RIndex(pb, nP); this.idxL = new RIndex(lb, nL); this.idxT = new RIndex(tb, T.length);
  }
  pip(id, x, y) {
    const C = this.C, RO = this.ringOff; let ins = false;
    for (let r = this.pRing[id]; r < this.pRing[id + 1]; r++) {
      const k0 = RO[r], k1 = RO[r + 1];
      for (let i = k0, j = k1 - 1; i < k1; j = i++) {
        const yi = C[2 * i + 1], yj = C[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < (C[2 * j] - C[2 * i]) * (y - yi) / (yj - yi) + C[2 * i]) ins = !ins;
      }
    }
    return ins;
  }
  extent() { const v = this.h.view; return v ? [v[0], v[1], v[2], v[3]] : [-1000, -1000, 1000, 1000]; }
}

/* ====================== Bản đồ ====================== */
// zoomSnap 0,25: cuộn chuột/bàn di/chụm 2 ngón phóng to liên tục, không nhảy cả bậc như trước
/* Cuộn chuột / bàn di trên máy tính: phóng liên tục từng khung hình như chụm 2 ngón trên điện thoại.
   Kiểu gốc của Leaflet nhảy từng bậc có hoạt cảnh 0,25 s, nấc cuộn đến trong lúc hoạt cảnh bị bỏ → giật.
   Trong lúc cuộn chỉ phóng ảnh các ô đang có (như chụm ngón); dừng tay thì trượt nốt về bậc 0,25 gần nhất rồi mới vẽ ô bậc mới. */
const WHEEL_END = 130;   // ms không có nấc cuộn mới thì coi là dừng tay
const SmoothWheel = L.Handler.extend({
  addHooks() { L.DomEvent.on(this._map._container, 'wheel', this._wheel, this); this._fr = this._frame.bind(this); },
  removeHooks() { L.DomEvent.off(this._map._container, 'wheel', this._wheel, this); },
  _clamp(z) { const map = this._map; return Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z)); },
  _snapZ(z) { const zs = this._map.options.zoomSnap; return zs ? this._clamp(Math.round(z / zs) * zs) : z; },
  _wheel(e) {
    const map = this._map; L.DomEvent.stop(e);
    if (map._animatingZoom && !this._on) return; // đang chạy hoạt cảnh nút +/−
    let d = e.deltaY; if (e.deltaMode === 1) d *= 33; else if (e.deltaMode === 2) d *= 600;
    if (!d) return;
    // chuột: 1 nấc (100) ≈ 0,55 bậc như trước; chụm 2 ngón trên bàn di (ctrl) nhạy hơn
    const dz = Math.max(-1.2, Math.min(1.2, -d / (e.ctrlKey ? 70 : 180))), dir = dz > 0 ? 'in' : 'out';
    if (!this._on) { map._stop(); this._on = true; map._qhWheel = true; this._moved = false; this._z = this._goal = this._acc = map.getZoom(); snapTake(dir, !COARSE); }
    // ô nét đã hiện (hoặc đang chờ hiện) mà cuộn tiếp: lấy lại ảnh chụp để phóng tiếp bằng một hình
    else if (SNAP.hold || (!SNAP.wait && !(SNAP.el && SNAP.live) && performance.now() - (this._rt || 0) > 150)) { this._rt = performance.now(); snapTake(dir, !COARSE); }
    this._ending = false; this._soft = false; this._issued = false; map._qhGoal = null;
    this._acc = this._clamp(this._acc + dz);
    /* Chuột có nấc: đích luôn là bậc 0,25 gần nhất ngay từng nấc — dừng tay không phải trượt thêm một đoạn (có khi trượt ngược) để về bậc,
       ô của đích vẽ được ngay. Bàn di / chụm 2 ngón (nhiều bước nhỏ liên tục): bám sát tay, dừng tay mới về bậc. */
    this._goal = !e.ctrlKey && Math.abs(d) >= 50 ? this._snapZ(this._acc) : this._acc;
    this._pos = map.mouseEventToContainerPoint(e); this._anchor = map.containerPointToLatLng(this._pos);
    clearTimeout(this._tm); this._tm = setTimeout(() => this._end(), WHEEL_END);
    clearTimeout(this._sp); this._sp = setTimeout(() => this._ahead(), 45);
    if (!this._raf) { this._t = performance.now(); this._raf = requestAnimationFrame(this._fr); }
  },
  _center(z) { const map = this._map, dl = this._pos.subtract(map.getSize().divideBy(2)); return map.unproject(map.project(this._anchor, z).subtract(dl), z); },
  _frame() {
    this._raf = 0; if (!this._on) return; const map = this._map, z0 = this._z, now = performance.now(), dt = Math.min(120, now - (this._t || now)); this._t = now;
    // trượt theo thời gian (không theo số khung hình): máy chậm vẫn phóng đúng nhịp, chỉ ít khung hình hơn
    const k = 1 - Math.exp(-dt / 65), z = Math.abs(this._goal - z0) < 0.004 ? this._goal : z0 + (this._goal - z0) * Math.max(k, 0.12);
    if (z !== z0) {
      if (!this._moved) { map._moveStart(true, false); this._moved = true; }
      map._move(this._center(z), z, { pinch: true, round: false }); this._z = z;
    }
    /* Gần tới đích (còn dưới 0,03 bậc ≈ 2% tỉ lệ, mắt gần như không thấy chuyển động nữa nhưng theo đà trượt phải 0,13 s mới hết):
       ô bậc mới đã gọi xong thì thay ảnh chụp bằng ô nét luôn, không đợi trượt hết. */
    if (this._ending && this._issued && !this._soft && this._moved && Math.abs(this._goal - this._z) < 0.03) { this._soft = true; snapRelease(true); }
    if (this._z !== this._goal) this._raf = requestAnimationFrame(this._fr);
    else if (this._ending) this._finish();
  },
  // ngừng tay một nhịp ngắn (chưa chắc đã dừng hẳn): luồng phụ vẽ luôn ô của khung nhìn đích vào bộ nhớ đệm, tải trước ô nền của đích
  _ahead() {
    if (!this._on || this._ending) return; const g = this._snapZ(this._goal), c = this._center(g);
    bpGo(bpList(c, g, 0), true); aheadGo([[c, g, 0, 1]]);
  },
  _end() { // dừng cuộn: về bậc zoomSnap gần nhất (bàn di), gọi ô của khung nhìn đích
    const map = this._map; this._ending = true; clearTimeout(this._sp);
    this._goal = this._acc = this._snapZ(this._goal);
    // biết chắc bậc đích rồi: cho các lớp ô tải/vẽ luôn ô của khung nhìn đích trong lúc bản đồ còn trượt nốt (như hoạt cảnh zoom của Leaflet)
    if (this._moved && this._z !== this._goal) {
      const goal = this._goal, e = { center: this._center(goal), zoom: goal, noUpdate: false }; bpGo(bpList(e.center, goal, 0), true);
      aheadStop();   // ô thật của đích sắp được gọi: thôi vẽ đón đầu (ô đang vẽ dở vẫn dùng được)
      map._qhGoal = goal;   // các lớp tính vùng ô theo bậc đích, không theo bậc đang trượt dở (thu nhỏ: thiếu một vòng ô ngoài, phải đợi trượt xong mới gọi)
      const ls = snapGrids(() => true), step = () => {
        if (!this._on || this._goal !== goal || !this._ending) return; const l = ls.shift();
        if (l && l._map) l._animateZoom(e);
        if (ls.length) setTimeout(step, 0); else this._issued = true;   // mỗi lớp một lượt ngắn: gộp cả 5–6 lớp vào một lượt thì mất 2–3 khung hình
      };
      setTimeout(step, 0);
    }
    if (this._z === this._goal) this._finish(); else if (!this._raf) { this._t = performance.now(); this._raf = requestAnimationFrame(this._fr); }
  },
  _finish() {
    const map = this._map; this._on = false; this._ending = false; map._qhWheel = false; map._qhGoal = null; cancelAnimationFrame(this._raf); this._raf = 0; clearTimeout(this._sp);
    if (!this._moved) { snapDrop(); return; }
    // như kết thúc hoạt cảnh zoom của Leaflet: các lớp ô cập nhật bậc mới, rồi zoomend/moveend
    map._move(this._center(this._z), this._z); map.fire('zoom'); map._moveEnd(true); snapRelease(true);
  }
});
L.Map.addInitHook('addHandler', 'smoothWheel', SmoothWheel);
// Trong lúc cuộn phóng, các lớp ô (cả nền) không tạo ô mới: Leaflet vẫn cập nhật lưới ô mỗi 120 ms khi bản đồ "di chuyển",
// thu nhỏ thì tạo thêm cả trăm ô của bậc cũ rồi bỏ ngay → luồng chính bận, khung hình bị trễ. Dừng tay mới cập nhật một lần.
/* Đổi bậc zoom, Leaflet đọc offsetWidth của khung ô mới để chạy hiệu ứng phóng bằng CSS: mỗi lớp một lần buộc trình duyệt dàn trang lại
   (đo trên máy thật: 5 lớp mất 17–50 ms ngay lúc bản đồ đang trượt). Khi đang phóng bằng ảnh chụp thì các lớp ô đang ẩn, không cần hiệu ứng đó.
   Nội dung còn lại giữ như Leaflet 1.9.4. */
const _gridUpdateLevels = L.GridLayer.prototype._updateLevels;
L.GridLayer.prototype._updateLevels = function () {
  const zoom = this._tileZoom, maxZoom = this.options.maxZoom, map = this._map;
  if (zoom === undefined || this._levels[zoom] || !SNAP.live || SNAP.panes.length < 2) return _gridUpdateLevels.call(this);
  const level = this._levels[zoom] = {}; level.el = L.DomUtil.create('div', 'leaflet-tile-container leaflet-zoom-animated', this._container);
  level.el.style.zIndex = maxZoom; level.origin = map.project(map.unproject(map.getPixelOrigin()), zoom).round(); level.zoom = zoom;
  this._setZoomTransform(level, map.getCenter(), map.getZoom()); this._onCreateLevel(level);
  return _gridUpdateLevels.call(this);   // khung ô đã có: phần còn lại chỉ xếp thứ tự và dọn khung cũ
};
// Đang trượt nốt về bậc đích của lần cuộn (map._qhGoal): tính vùng ô theo bậc đích; đang phóng to thì theo bậc đang trượt (vùng rộng hơn, đủ che khung)
function goalBounds(l, center) {
  const g = map._qhGoal; if (g == null || l._tileZoom === undefined) return null;
  const sc = map.getZoomScale(Math.min(g, map.getZoom()), l._tileZoom), pc = map.project(center, l._tileZoom).floor(), h = map.getSize().divideBy(sc * 2);
  return L.bounds(pc.subtract(h), pc.add(h));
}
const _gridMoveEnd = L.GridLayer.prototype._onMoveEnd;
L.GridLayer.prototype._onMoveEnd = function () { if (this._map && this._map._qhWheel) return; return _gridMoveEnd.call(this); };
const map = L.map('map', { zoomControl: false, maxZoom: 21, minZoom: 5, zoomSnap: 0.25, zoomDelta: 1, scrollWheelZoom: false, smoothWheel: true, attributionControl: true });
// Góc bản đồ chỉ ghi nguồn ảnh nền đang dùng (© Google, © Esri…); nền trắng thì không có chữ gì.
// Lời ghi nhận thư viện Leaflet nằm trong mục "Ghi chú sử dụng" của bảng lớp (không để chữ "Leaflet" lẻ loi ở góc).
map.attributionControl.setPrefix(false);
const v0 = store.get('view', { c: [21.0285, 105.8542], z: 11 });
map.setView(v0.c, v0.z);
const ZOOMC = L.control.zoom({ position: 'bottomright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
// nút phóng to/thu nhỏ nằm cuối cột công cụ bên phải (cùng cột với nút lớp, độ đậm, công cụ)
try { document.getElementById('rail').appendChild(ZOOMC.getContainer()); } catch (e) { /* giữ chỗ cũ của Leaflet */ }
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
map.createPane('plan'); map.getPane('plan').style.zIndex = 350;
map.createPane('hl'); map.getPane('hl').style.zIndex = 450;
/* ---------- Ảnh chụp tạm khung nhìn khi cuộn phóng ----------
   Lúc bắt đầu cuộn: ghép các ô đang hiện của nền và các lớp quy hoạch vào MỘT canvas, ẩn các lớp ô, chỉ phóng canvas đó.
   Máy không có tăng tốc đồ họa (máy văn phòng) mỗi khung hình chỉ ghép 1 hình thay vì hàng trăm ô của nhiều lớp chồng nhau.
   Dừng tay: các lớp vẽ bậc mới (vẫn ẩn), vẽ xong mới hiện lại và bỏ ảnh chụp, không bị chớp trống. */
map.createPane('snap'); map.getPane('snap').style.zIndex = 360; map.getPane('snap').style.pointerEvents = 'none';
const SNAP = { el: null, tl: null, z0: 0, tm: 0, panes: [], live: false, hold: null, drag: false };
// ảnh chụp gồm cả một vòng quanh khung nhìn (ô đã tải sẵn quanh khung): kéo/thu nhỏ một đoạn vẫn có hình
// (vòng ngoài lấy từ nền rộng độ phân giải thấp đã dựng sẵn — không phải tải thêm ô; giữa khung là các ô nét)
const DBG = window.__QH_DBG || {};   // chỉ dùng khi kiểm tra tự động: gpu = coi như máy có card đồ họa, nogpu = coi như không
const SNAP_M = matchMedia('(pointer:coarse)').matches ? 0 : (DPR > 1.5 ? 160 : 288);
// how: 'drag' kéo (chỉ dùng nền rộng đã dựng sẵn) · 'in' phóng to (không cần nền rộng) · 'out' thu nhỏ (dựng nhanh nếu chưa có sẵn)
/* Kho canvas lớn cho ảnh chụp và nền rộng: tạo canvas mới thì lần vẽ đầu tiên phải chờ card đồ họa cấp phát 15–35 ms (đo trên máy thật),
   mỗi lần zoom một lần khựng → dùng xong cất lại để dùng tiếp (giữ tối đa 2 cái mỗi cỡ, đổi cỡ cửa sổ thì bỏ cái cũ). */
const CVP = [];
function cvTake(w, h) {
  const i = CVP.findIndex(c => c.width === w && c.height === h), cv = i >= 0 ? CVP.splice(i, 1)[0] : document.createElement('canvas');
  if (i < 0) { cv.width = w; cv.height = h; } else { const g = cv.getContext('2d'); g.globalAlpha = 1; g.clearRect(0, 0, w, h); }
  cv.style.cssText = ''; return cv;
}
function cvGive(cv) {
  if (!cv || !cv.width || CVP.includes(cv)) return; if (COARSE || SAFE || CVP.filter(c => c.width === cv.width && c.height === cv.height).length >= 2) { cv.width = cv.height = 0; return; }
  CVP.push(cv); if (CVP.length > 4) { const o = CVP.shift(); o.width = o.height = 0; }
}
// chạy một hàm sinh (function*) từng đoạn ngắn ms mili giây, xen giữa các khung hình; ok() trả false thì bỏ
function runSliced(it, ms, ok, done, stop) {
  const step = () => { if (!ok()) { stop && stop(); return; } const t = performance.now(); do { if (it.next().done) { done && done(); return; } } while (performance.now() - t < ms); setTimeout(step, 8); };
  setTimeout(step, 0);
}
function* snapDrawG(m, out) { // ghép các ô đang có (nền + quy hoạch) của khung nhìn, thêm vòng ngoài m px, vào một canvas
  const sz = map.getSize(), cr0 = map.getContainer().getBoundingClientRect(), cv = cvTake(Math.round((sz.x + 2 * m) * DPR), Math.round((sz.y + 2 * m) * DPR));
  const cr = { left: cr0.left - m, top: cr0.top - m, right: cr0.right + m, bottom: cr0.bottom + m };
  out.cv = cv; cv.style.width = (sz.x + 2 * m) + 'px'; cv.style.height = (sz.y + 2 * m) + 'px';
  cv.style.position = 'absolute'; cv.style.left = cv.style.top = '0'; cv.style.transformOrigin = '0 0';
  const g = cv.getContext('2d'), gl = [];
  map.eachLayer(l => { if (l instanceof L.GridLayer && l._container && (l.options.pane === 'tilePane' || l.options.pane === 'plan')) gl.push(l); });
  gl.sort((a, b) => ((a.options.pane === 'plan') - (b.options.pane === 'plan')) || byStack(a, b));
  pruneFlush();
  const ops = [], cov = [Infinity, Infinity, -Infinity, -Infinity];   // đọc vị trí mọi ô một lượt (bản đồ có thể đang chuyển động lúc vẽ), rồi mới vẽ
  for (const l of gl) {
    const op = l.options.opacity == null ? 1 : l.options.opacity, plan = l.options.pane === 'plan';
    for (const t of Object.values(l._tiles || {}).sort((a, b) => a.coords.z - b.coords.z)) { // bậc thấp (ô giữ lại) vẽ trước
      const el = t.el; if (!t.loaded || el.tagName === 'DIV' || (el.tagName === 'IMG' && !el.complete)) continue;
      const r = el.getBoundingClientRect(); if (r.right < cr.left || r.left > cr.right || r.bottom < cr.top || r.top > cr.bottom) continue;
      ops.push([el, op * (el.style.opacity === '' ? 1 : +el.style.opacity), (r.left - cr.left) * DPR, (r.top - cr.top) * DPR, r.width * DPR, r.height * DPR, el._job]);
      if (plan) { cov[0] = Math.min(cov[0], r.left - cr.left); cov[1] = Math.min(cov[1], r.top - cr.top); cov[2] = Math.max(cov[2], r.right - cr.left); cov[3] = Math.max(cov[3], r.bottom - cr.top); }
    }
  }
  out.cover = cov[0] < cov[2] ? cov : null;   // vùng các ô quy hoạch nét phủ tới (điểm ảnh, tính từ góc ảnh chụp)
  yield;
  // ghép từng đoạn: trong lúc đó ô có thể đã bị gỡ khỏi bản đồ (canvas được dùng lại cho ô khác) → bỏ qua, không vẽ nhầm hình ô khác
  for (const o of ops) { const el = o[0]; if (el.isConnected && el._job === o[6]) { g.globalAlpha = o[1]; try { g.drawImage(el, o[2], o[3], o[4], o[5]); } catch (e) { /* ô hỏng: bỏ qua */ } } yield; }
}
/* Ảnh chụp dựng sẵn lúc rảnh (máy tính): vừa cuộn là phóng ngay, không phải ghép cả trăm ô ở khung hình đầu tiên (trước đây khựng 50–140 ms).
   Máy có card đồ họa: dựng kèm vòng ngoài để dùng luôn cho lúc kéo. Máy ghép hình bằng CPU: chỉ đúng khung nhìn (mỗi khung hình trình duyệt chép lại cả
   canvas đang hiện, canvas to hơn là chậm hơn — đo: thêm 2 ms mỗi khung hình), lúc kéo thì ghép dần bản có vòng ngoài.
   Còn dùng được khi khung nhìn, các lớp, độ đậm không đổi và không có ô nào vừa vẽ thêm (TV: đếm ô vẽ xong). */
let TV = 0;
// đúng thứ tự trình duyệt chồng các lớp: theo zIndex, cùng zIndex (các lớp trong một bộ) thì lớp gắn sau nằm trên
const byStack = (a, b) => (a.options.zIndex || 0) - (b.options.zIndex || 0) || (a.getContainer().compareDocumentPosition(b.getContainer()) & 4 ? -1 : 1);
const snapGrids = f => { const a = []; map.eachLayer(l => { if (l instanceof L.GridLayer && f(l)) a.push(l); }); return a; };
function snapPreOk() { const c = PRE.snap; if (!c || c.tv !== TV || c.z !== map.getZoom() || c.sig !== bdSig()) return false; const p = map.getPixelBounds().min; return Math.abs(p.x - c.px) < 0.5 && Math.abs(p.y - c.py) < 0.5; }
let snapPreT = 0;
function snapPreDrop() { if (PRE.snap) cvGive(PRE.snap.cv); PRE.snap = null; }
function snapPreSoon(ms, n) {
  if (COARSE || SAFE) return; clearTimeout(snapPreT);
  snapPreT = setTimeout(() => {
    if (map._qhWheel || SNAP.el || CMP || (M3.on && M3.map) || (map.dragging && map.dragging.moving()) || snapPreOk()) return;
    if (snapGrids(l => l._loading).length) { if (n < 12) snapPreSoon(300, n + 1); return; }
    const p = map.getPixelBounds().min, c = { tv: TV, z: map.getZoom(), sig: bdSig(), px: p.x, py: p.y, m: GPU.ok ? SNAP_M : 0 }, o = {};
    const same = () => { if (map._qhWheel || SNAP.el || map._animatingZoom || c.tv !== TV || c.z !== map.getZoom()) return false; const q = map.getPixelBounds().min; return Math.abs(q.x - c.px) < 0.5 && Math.abs(q.y - c.py) < 0.5; };
    runSliced(snapDrawG(c.m, o), 5, same, () => { snapPreDrop(); c.cv = o.cv; c.cover = o.cover; PRE.snap = c; }, () => { cvGive(o.cv); if (n < 12) snapPreSoon(300, n + 1); });
  }, ms);
}
map.on('moveend', () => snapPreSoon(250, 0));
function snapTake(how, lazy) {
  SNAP.wait = null; if (MG.gl) return;   // đang gộp ô (điện thoại): mỗi chỗ chỉ một ảnh, không cần ảnh chụp tạm
  if (SNAP.hold) { // vừa dừng tay, ô mới chưa hiện ra mà cuộn tiếp: dùng tiếp ảnh chụp đang có, không chụp lại (ô mới còn dở dang)
    SNAP.hold = null; clearTimeout(SNAP.tm); const k = map.getZoomScale(map.getZoom(), SNAP.z0);
    if (how !== 'drag' && SNAP.live && k < 3.2 && k > 0.3) return;
    snapReveal();
  }
  if (SNAP.el && SNAP.live) return; // đang phóng: dùng tiếp
  if (SNAP.el) snapDrop(true);     // ảnh nền tạm của lần trước: chụp lại từ các ô đang hiện (có cả ô mới đã vẽ)
  if (CMP || (M3.on && M3.map)) return;
  const t0 = performance.now(), drag = how === 'drag';
  try {
    const sz = map.getSize();
    let bk = null;
    SNAP._pre = false;
    if (how !== 'in' && preOk()) { bk = PRE.box; PRE.box = null; SNAP._pre = true; } // chưa dựng sẵn: ghép dần sau, trong lúc phóng (không để khựng lúc bắt đầu)
    // ảnh chụp dựng sẵn lúc rảnh (có vòng ngoài) dùng cho cả cuộn lẫn kéo; chưa có thì ghép dần trong lúc bản đồ đã chuyển động (không khựng lúc bắt đầu)
    const ready = snapPreOk() && (!drag || PRE.snap.m >= SNAP_M), m = ready ? PRE.snap.m : drag ? SNAP_M : 0, at = { tl: map.containerPointToLatLng([-m, -m]), z0: map.getZoom(), c: map.getCenter() };
    if (!ready && lazy) {
      snapPreDrop(); const o = {}, it = snapDrawG(m, o), tok = SNAP.wait = {}; it.next();
      const on = drag ? () => !!(map.dragging && map.dragging.moving()) : () => !!map._qhWheel;
      runSliced(it, 5, () => SNAP.wait === tok && on(), () => { SNAP.wait = null; snapMount(o.cv, bk, m, sz, how, at, o.cover); }, () => { if (SNAP.wait === tok) SNAP.wait = null; cvGive(o.cv); bdDrop(bk); });
      STATS.snapMs = Math.round(performance.now() - t0); return;
    }
    let cv, cover; if (ready) { cv = PRE.snap.cv; cover = PRE.snap.cover; PRE.snap = null; } else { snapPreDrop(); const o = {}; for (const _ of snapDrawG(m, o)) void _; cv = o.cv; cover = o.cover; }
    snapMount(cv, bk, m, sz, how, at, cover); STATS.snapMs = Math.round(performance.now() - t0);
  } catch (e) { console.warn(e); snapDrop(); }
}
function snapMount(cv, bk, m, sz, how, at, cover) { // đưa ảnh chụp lên bản đồ, ẩn các lớp ô
  try {
    const wr = document.createElement('div'); wr.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0';
    const drag = how === 'drag';
    if (bk) {
      bk.style.left = (-1.5 * sz.x + m) + 'px'; bk.style.top = (-1.5 * sz.y + m) + 'px';
      /* Kéo: nền rộng (mờ) chỉ lót trong vòng m px quanh khung nhìn, và CHỈ ở chỗ ô nét không phủ tới (ô nét thường chờm ra ngoài khung tới 255 px).
         Trước đây nền rộng lót cả dưới phần ô nét chờm ra: lớp trong suốt bị vẽ hai lần, hiện thành một dải màu đậm hẳn lên ở mép lúc kéo. Xa hơn vòng m px để ô nền thật hiện. */
      const x0 = 1.5 * sz.x - m, y0 = 1.5 * sz.y - m, x1 = 2.5 * sz.x + m, y1 = 2.5 * sz.y + m, C = cover || [m, m, m + sz.x, m + sz.y];
      const i0 = Math.max(x0, Math.min(C[0], m) + x0), j0 = Math.max(y0, Math.min(C[1], m) + y0), i1 = Math.min(x1, Math.max(C[2], m + sz.x) + x0), j1 = Math.min(y1, Math.max(C[3], m + sz.y) + y0);
      bk.style.clipPath = drag && m ? `polygon(evenodd, ${x0}px ${y0}px, ${x1}px ${y0}px, ${x1}px ${y1}px, ${x0}px ${y1}px, ${x0}px ${y0}px, ${i0}px ${j0}px, ${i1}px ${j0}px, ${i1}px ${j1}px, ${i0}px ${j1}px, ${i0}px ${j0}px)` : '';
    }
    // cuộn phóng: chỉ dùng phần trong khung của ảnh chụp (vòng ngoài để nền rộng lo, khỏi chồng hai lần lớp trong suốt)
    cv.style.clipPath = !drag && m ? `inset(${m}px)` : '';
    SNAP.back = bk; SNAP.thin = false; SNAP.drag = drag; if (bk) wr.appendChild(bk); wr.appendChild(cv); SNAP.cv = cv;
    SNAP.el = wr; SNAP.tl = at.tl; SNAP.z0 = at.z0;
    map.getPane('snap').style.zIndex = 360; map.getPane('snap').appendChild(wr); SNAP.live = true; snapPos();
    // kéo: lớp nền vẫn hiện bên dưới ảnh chụp và gắn ô vùng mới ngay trong lúc kéo (ngoài mép ảnh chụp không còn trắng)
    SNAP.panes = drag ? [map.getPane('plan')] : [map.getPane('tilePane'), map.getPane('plan')]; for (const p of SNAP.panes) p.style.visibility = 'hidden';
    if (how === 'out' && !bk) { const el = SNAP.el, b = snapBackdrop(sz, false, at); if (b) runSliced(b._run(), 5, () => SNAP.el === el && (SNAP.live || SNAP.hold), () => { SNAP.back = b; SNAP.thin = true; b.style.left = (-1.5 * sz.x + m) + 'px'; b.style.top = (-1.5 * sz.y + m) + 'px'; el.insertBefore(b, el.firstChild); if (!SNAP.anim) snapPos(); else b.style.display = ''; }, () => bdDrop(b)); }
  } catch (e) { console.warn(e); snapDrop(); }
}
function snapPos() { if (SNAP.el) snapXf(map.latLngToLayerPoint(SNAP.tl), map.getZoomScale(map.getZoom(), SNAP.z0)); }
// nền rộng (khoét sẵn chỗ khung nhìn ở giữa) chỉ hiện khi thu nhỏ; không có nền rộng thì cho lớp nền bên dưới hiện ra ở phần ngoài ảnh chụp
function snapXf(p, k) {
  L.DomUtil.setTransform(SNAP.el, p, k);
  if (SNAP.back) SNAP.back.style.display = SNAP.drag || k < 0.97 ? '' : 'none';
  // nền rộng ghép vội (thin) chưa có ảnh nền: để lớp nền thật hiện bên dưới
  if ((!SNAP.back || SNAP.thin) && SNAP.live && k < 0.97 && SNAP.panes.length > 1) map.getPane('tilePane').style.visibility = '';
}
/* Nền rộng cho lúc thu nhỏ: vùng gấp 4 khung nhìn, độ phân giải thấp, ghép từ ô bậc thấp hơn 1–2 bậc (ô quy hoạch đã vẽ sẵn trong
   bộ nhớ đệm hoặc gói ảnh tổng quan, ô nền tải lại — thường đã có trong bộ nhớ trình duyệt) và bản sao ảnh chụp ở giữa.
   Dựng sẵn lúc rảnh (đủ cả phần tải không đồng bộ, ghép một lần) để trong lúc cuộn không phải vẽ lại canvas lớn;
   chưa kịp dựng sẵn thì dựng nhanh từ phần có sẵn trong bộ nhớ đệm. Thu nhỏ thì ngoài khung cũ hiện ngay bản mờ thay vì để trắng. */
const PRE = { gen: -1, sig: '', box: null, busy: false };
// nền rộng dựng sẵn còn dùng được: đúng khung nhìn lúc dựng (bản đồ chưa dịch chuyển), cùng các lớp
function preOk() { if (!PRE.box || PRE.sig !== bdSig() || PRE.z !== map.getZoom()) return false; const p = map.getPixelBounds().min; return Math.abs(p.x - PRE.px) < 1 && Math.abs(p.y - PRE.py) < 1; }
function bdSig() { return (CUR_BASE || '') + '|' + map.getSize().toString() + '|' + layers.filter(l => l.visible && l.gl).map(l => l.id + ':' + (l.ver || 0) + ':' + l.gl.options.opacity + ':' + l.gl.options.zIndex).join(','); }
function snapBackdrop(sz, wait, at) {   // at: khung nhìn lúc chụp (bản đồ có thể đã phóng đi một đoạn)
  const z0 = at ? at.z0 : map.getZoom(), zr = Math.round(z0), c = at ? at.c : map.getCenter(), lv = [zr - 2, zr - 1].filter(z => z >= map.getMinZoom());
  if (!lv.length) return null;
  const W = sz.x * 4, H = sz.y * 4, f = Math.min(DPR / 3, Math.sqrt((wait ? 2.2e6 : 1.1e6) / (W * H))), pb = at ? map.getPixelBounds(c, z0) : map.getPixelBounds(), ox = pb.min.x - sz.x * 1.5, oy = pb.min.y - sz.y * 1.5;
  const box = document.createElement('div'); box.style.cssText = `position:absolute;left:${-sz.x * 1.5}px;top:${-sz.y * 1.5}px;width:${W}px;height:${H}px;display:none`;
  const cv = cvTake(Math.round(W * f), Math.round(H * f)); cv.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`; box.appendChild(cv);
  const gp = cv.getContext('2d'), base = [], items = [], waits = []; gp.imageSmoothingQuality = 'low';   // ảnh tạm chỉ hiện lúc thu nhỏ: thu nhanh, đỡ khựng (kiểu 'high' tốn gấp đôi)
  box._f = f; box._sz = sz; box._items = items;
  const tiles = zb => { const b = map.getPixelBounds(c, zb), n = 2 ** zb, out = [];
    for (let x = Math.floor(b.min.x / 256) - 1; x <= Math.floor(b.max.x / 256) + 1; x++) for (let y = Math.max(0, Math.floor(b.min.y / 256) - 1); y <= Math.min(n - 1, Math.floor(b.max.y / 256) + 1); y++) out.push([x, y]);
    return out; };
  const rect = (zb, x, y) => { const ts = 256 / map.getZoomScale(zb, z0); return [(x * ts - ox) * f, (y * ts - oy) * f, ts * f + 0.5, ts * f + 0.5]; };
  if (wait && baseLayer && map.hasLayer(baseLayer)) {
    const o = baseLayer.options;
    for (const zb of lv) { if (o.maxNativeZoom && zb > o.maxNativeZoom) continue;
      for (const [x, y] of tiles(zb)) {
        const im = new Image(), n = 2 ** zb, xx = ((x % n) + n) % n, it = { im, z: zb, r: rect(zb, x, y), ok: false };
        base.push(it); waits.push(new Promise(res => { im.onload = () => { it.ok = true; res(); }; im.onerror = res; }));
        im.src = L.Util.template(baseLayer._url, L.Util.extend({ s: baseLayer._getSubdomain({ x: xx, y }), x: xx, y, z: zb, r: '' }, o));
      } }
  }
  const gls = layers.filter(l => l.visible && l.gl && l.kind === 'vector').sort((a, b) => (a.gl.options.zIndex || 0) - (b.gl.options.zIndex || 0));
  for (const LY of gls) {
    const op = LY.gl.options.opacity == null ? 1 : LY.gl.options.opacity;
    for (const zb of lv) {
      const ov = LY._ovr && LY.tile && LY.tile.ovr && zb >= LY.tile.ovr.z0 && zb <= LY.tile.ovr.z1 ? LY.tile.ovr : null;
      for (const [x, y] of tiles(zb)) {
        const it = { op, r: rect(zb, x, y), b: null, z: zb, x, y, L: LY.id };
        if (ov) {
          if (!wait) continue;
          const key = x + '_' + y; if (!ov.sets[zb] || !ov.sets[zb].has(key)) continue;
          const oc = TC.m.get('o|' + tcKey(LY, { x, y, z: zb })); if (oc) { it.b = oc; it.tc = true; items.push(it); continue; }
          const g = (ov.gz && ov.gz[zb]) || ov.g || 8, pr = getPack(ovrUrl(LY, zb, x, y, g));
          items.push(it);
          waits.push((pr.ok || pr.err ? Promise.resolve() : pr.p).then(() => { const bl = pr.ok && pr.tiles.get(key); return bl && !box._done ? ovrDecode(bl, LY.tile.odir === 'o1').then(b => { if (box._done) { b.close && b.close(); } else it.b = b; }, () => {}) : null; }));
        } else { const b = TC.m.get(tcKey(LY, { x, y, z: zb })); if (b) { it.b = b; it.tc = true; items.push(it); } }
      }
    }
  }
  const ops = () => { // [ảnh, vị trí, độ đậm]
    const a = base.sort((p, q) => p.z - q.z).filter(it => it.ok).map(it => [it.im, it.r, 1]);
    // ô bậc thô chỉ vẽ ở chỗ chưa có đủ 4 ô bậc mịn (tránh hai lớp trong suốt chồng nhau làm đậm màu)
    const fine = new Set(items.filter(it => it.b && it.z === lv[lv.length - 1]).map(it => it.L + '/' + it.x + '/' + it.y));
    for (const it of items) if (it.b && !(lv.length > 1 && it.z === lv[0] && [0, 1].every(p => [0, 1].every(q => fine.has(it.L + '/' + (2 * it.x + p) + '/' + (2 * it.y + q)))))) a.push([it.b, it.r, it.op]);
    return a;
  };
  const one = o => { gp.globalAlpha = o[2]; try { gp.drawImage(o[0], ...o[1]); } catch (e) { /* ảnh vừa bị bỏ khỏi bộ nhớ đệm */ } };
  // khoét chỗ khung nhìn (ảnh chụp nét nằm ở đó); chừa mép 1 điểm ảnh cho khỏi hở
  const hole = () => gp.clearRect(1.5 * sz.x * f + 1, 1.5 * sz.y * f + 1, sz.x * f - 2, sz.y * f - 2);
  box._run = function* () { for (const o of ops()) { one(o); yield; } hole(); };
  if (!wait) return box;
  const gen = WARM.gen;
  return Promise.race([Promise.allSettled(waits), new Promise(r => setTimeout(r, 2500))]).then(async () => {
    await new Promise(r => runSliced(box._run(), 5, () => gen === WARM.gen, r, r));   // ghép từng đoạn: đang ghép mà người dùng cuộn/kéo thì bỏ ngay, không làm khựng thao tác
    box._done = true; bdFree(box); base.length = 0; return box;   // ghép xong: bỏ ngay các ảnh đã giải mã (vài chục MB)
  });
}
function bdDrop(box) { if (!box) return; bdFree(box); cvGive(box.firstChild); }   // bỏ hẳn nền rộng: trả ảnh đã giải mã và cất canvas lại
function bdFree(box) { if (box && box._items) for (const it of box._items) if (it.b && !it.tc) { it.b.close && it.b.close(); it.b = null; } }
// dựng sẵn nền rộng khi đã rảnh hẳn (vẽ sẵn xong)
// part: dựng sớm (vẽ sẵn chưa xong, dùng tạm những gì đã có); khi vẽ sẵn xong dựng lại bản đủ
function bdPrebuild(part) {
  if (COARSE || PRE.busy || SNAP.el || CMP || (M3.on && M3.map)) return;
  const gen = WARM.gen, sig = bdSig(); if (preOk() && (part || !PRE.part)) return;
  bdDrop(PRE.box); PRE.box = null; PRE.busy = true;
  const p = snapBackdrop(map.getSize(), true);
  if (!p) { PRE.busy = false; return; }
  p.then(box => { PRE.busy = false; if (gen !== WARM.gen || sig !== bdSig()) { bdDrop(box); return; } const p0 = map.getPixelBounds().min; PRE.box = box; PRE.gen = gen; PRE.sig = sig; PRE.part = !!part; PRE.z = map.getZoom(); PRE.px = p0.x; PRE.py = p0.y; }, () => { PRE.busy = false; });
}
map.on('zoom viewreset', snapPos);
// zoom có hoạt cảnh (nút +/−, nhấp đúp, bàn phím): cũng phóng ảnh chụp thay cho các lớp ô (không áp cho chụm 2 ngón trên điện thoại)
map.on('zoomanim', e => {
  if (map._qhWheel || e.noUpdate) return;
  snapTake(e.zoom > map.getZoom() ? 'in' : 'out'); if (!SNAP.el) return; SNAP.anim = true;
  SNAP.el.getBoundingClientRect(); SNAP.el.classList.add('leaflet-zoom-animated');
  snapXf(map._latLngToNewLayerPoint(SNAP.tl, e.zoom, e.center), map.getZoomScale(e.zoom, SNAP.z0));
});
map.on('zoomend', () => { if (SNAP.anim) { SNAP.anim = false; snapRelease(true); } });
function snapDrop(now) {
  SNAP.hold = null;  clearTimeout(SNAP.tm); for (const p of SNAP.panes) p.style.visibility = ''; SNAP.panes = []; SNAP.live = false; SNAP.drag = false;
  const el = SNAP.el, bk = SNAP.back, cv = SNAP.cv; SNAP.el = null; SNAP.back = null; SNAP.cv = null;
  snapPreSoon(60, 0);
  const rm = () => { el.remove(); cvGive(cv); bdDrop(bk); };
  if (el) { if (now) rm(); else requestAnimationFrame(rm); } else bdDrop(bk);
}
/* Dừng tay: giữ nguyên ảnh chụp trên cùng cho tới khi ô bậc mới vẽ đủ rồi thay một lần — không còn cảnh từng ô nhảy vào, chỗ nét chỗ mờ,
   và trong lúc chờ mỗi khung hình chỉ phải ghép 1 hình. Quá 0,32 s chưa đủ (mạng chậm, nhiều lớp) thì hiện dần như cũ. Cuộn tiếp trong lúc chờ: xem snapTake. */
const SNAP_HOLD = 320;
function snapRelease(hold) {
  if (!SNAP.el || !SNAP.live) return;   // gọi lại lần hai (lúc gần tới đích, rồi lúc trượt xong): chờ tiếp theo tình trạng ô lúc này
  if (!hold || COARSE || SAFE) { snapReveal(); return; }
  const tok = SNAP.hold = {}, now = () => { if (SNAP.hold === tok) snapReveal(); };
  let n = 1; const ok = () => { if (--n <= 0) requestAnimationFrame(now); };
  for (const l of snapGrids(l => l.options.pane === 'plan' && l._noTilesToLoad && !l._noTilesToLoad())) { n++; l.once('load', ok); }
  // nền tải qua mạng: chỉ chờ thêm một chút
  if (!SNAP.drag && baseLayer && baseLayer._loading) { n++; let d = 0; const b = () => { if (!d++) ok(); }; baseLayer.once('load', b); setTimeout(b, 200); }   // lúc kéo lớp nền vẫn hiện bên dưới: không phải đợi
  clearTimeout(SNAP.tm); SNAP.tm = setTimeout(now, SNAP_HOLD); ok();
}
// hiện lại các lớp ô ngay (ô nào vẽ xong hiện ngay, chỗ chưa có thì Leaflet giữ ô bậc cũ phóng tạm),
// ảnh chụp lùi xuống dưới cùng làm nền tạm cho chỗ còn trống; các lớp quy hoạch vẽ xong (tối đa 1,2 s) thì bỏ hẳn
function snapReveal() {
  SNAP.hold = null;
  if (!SNAP.el) return;
  SNAP.live = false; for (const p of SNAP.panes) p.style.visibility = ''; SNAP.panes = [];
  map.getPane('snap').style.zIndex = 150;
  const gl = []; map.eachLayer(l => { if (l instanceof L.GridLayer && l.options.pane === 'plan') gl.push(l); });
  let n = 0; const ok = () => { if (--n <= 0) { clearTimeout(SNAP.tm); SNAP.tm = setTimeout(snapDrop, 30); } };
  for (const l of gl) if (!l._noTilesToLoad || !l._noTilesToLoad()) { n++; l.once('load', ok); }
  clearTimeout(SNAP.tm); SNAP.tm = setTimeout(snapDrop, n ? 1200 : 30);
}
map.on('moveend', () => { const c = map.getCenter(); store.set('view', { c: [+c.lat.toFixed(6), +c.lng.toFixed(6)], z: map.getZoom() }); });

/* ---------- Nền ---------- */
const BASES = [
  { id: 'ghy', name: 'Google vệ tinh + nhãn', short: 'Vệ tinh', url: 'https://mt{s}.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}', sub: '0123', max: 21, attr: '© Google', dark: true },
  { id: 'gsat', name: 'Google vệ tinh (không nhãn)', short: 'Vệ tinh trơn', url: 'https://mt{s}.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}', sub: '0123', max: 21, attr: '© Google', dark: true },
  { id: 'gmap', name: 'Google bản đồ', short: 'Bản đồ', url: 'https://mt{s}.google.com/vt/lyrs=m&hl=vi&x={x}&y={y}&z={z}', sub: '0123', max: 21, attr: '© Google' },
  { id: 'esri', name: 'Esri vệ tinh', short: 'Esri', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19, attr: '© Esri, Maxar, Earthstar Geographics', dark: true },
  { id: 'egray', name: 'Nền xám nhạt (Esri)', short: 'Xám nhạt', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', max: 16, attr: '© Esri, HERE, Garmin, © OpenStreetMap' },
  { id: 'none', name: 'Nền trắng', short: 'Trắng' }
];
if (window.__QH_TESTBASE) BASES[0].url = window.__QH_TESTBASE;   // chỉ dùng khi kiểm tra tự động (máy chủ ô nền giả, có độ trễ)
const OLD_BASE = { carto: 'egray' }; // nền cũ đã bỏ (CARTO nay đòi khóa API) → nền thay thế
let baseLayer = null, baseUnder = null, CUR_BASE = '';
// Ô nền chỉ gắn vào trang cho đúng khung nhìn (gắn thừa một vòng thì ô đang nhìn phải chia đường mạng, hiện chậm hơn);
// ô quanh khung nhìn, ô của bậc zoom kề, ô nơi sắp kéo tới / sắp zoom tới được tải trước vào bộ nhớ đệm trình duyệt (xem BP bên dưới).
// Ô nền hiện dần trong 0,08 s thay vì 0,2 s của Leaflet: ô đã có trong bộ nhớ đệm hiện gần như tức thì.
const BaseTL = L.TileLayer.extend({ _getTiledPixelBounds(center) { return goalBounds(this, center) || L.TileLayer.prototype._getTiledPixelBounds.call(this, center); }, _tileReady(coords, err, tile) { TV++; L.TileLayer.prototype._tileReady.call(this, coords, err, tile); const t = this._tiles[this._tileCoordsToKey(coords)]; if (t && t.loaded) t.loaded -= 120; } });
// ô nền tải hỏng (rớt mạng, máy chủ bận): thử lại 3 lần, mỗi lần đổi máy chủ mt0…mt3 — trước đây để trống cho tới khi kéo đi chỗ khác
function baseRetry(l) {
  l.on('tileerror', ev => { const t = ev.tile, n = t._rt = (t._rt || 0) + 1, u = t.src; if (n > 3 || !/^https?:/.test(u)) return;
    setTimeout(() => { if (t.parentNode && l._map) t.src = u.replace(/\/\/mt(\d)\./, (m, d) => '//mt' + (+d + 1) % 4 + '.'); }, 700 * n * n); });
}
// lớp nền mờ lót dưới: gắn thêm một vòng 512 px quanh khung nhìn (ô lớn, ít ô) để kéo ra mép vẫn có hình
const BaseUnder = BaseTL.extend({ _getTiledPixelBounds(center) { const b = BaseTL.prototype._getTiledPixelBounds.call(this, center); return L.bounds(b.min.subtract([512, 512]), b.max.add([512, 512])); } });
/* BP — tải trước ô nền (ảnh vệ tinh Google…) bằng Image(): trình duyệt giữ ô trong bộ nhớ đệm, lúc Leaflet gắn ô thì lấy ngay, khỏi chờ máy chủ.
   Tối đa 6 ô cùng lúc; hàng đợi mới (nơi sắp kéo/zoom tới) thay hàng đợi cũ. */
const BP = { q: [], act: 0, seen: new Set() };
function bpList(c, z, pad) {
  if (!baseLayer || !baseLayer._map || !c) return [];
  const o = baseLayer.options, zt = Math.max(0, Math.min(Math.round(z), o.maxNativeZoom || o.maxZoom || 21)), sc = 2 ** (zt - z), n = 2 ** zt;
  const sz = map.getSize(), p = map.project(c, zt), hx = sz.x * sc / 2 + pad, hy = sz.y * sc / 2 + pad;
  const x0 = Math.floor((p.x - hx) / 256), x1 = Math.floor((p.x + hx) / 256), y0 = Math.max(0, Math.floor((p.y - hy) / 256)), y1 = Math.min(n - 1, Math.floor((p.y + hy) / 256));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 300) return [];
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const xx = ((x % n) + n) % n, co = { x: xx, y, z: zt }, u = L.Util.template(baseLayer._url, L.Util.extend({ r: '', s: baseLayer._getSubdomain(co), x: xx, y, z: zt }, o));
    if (!BP.seen.has(u)) out.push([(x + 0.5 - p.x / 256) ** 2 + (y + 0.5 - p.y / 256) ** 2, u]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(a => a[1]);
}
function bpGo(urls, front) {
  if (!urls.length) return;
  BP.q = front ? urls : BP.q.concat(urls);
  if (BP.seen.size > 5000) BP.seen.clear();
  while (BP.act < 10 && BP.q.length) {
    const u = BP.q.shift(); if (BP.seen.has(u)) continue; BP.seen.add(u); BP.act++;
    const im = new Image(); im.decoding = 'async';
    im.onload = im.onerror = () => { BP.act--; bpGo([], false); }; im.src = u;
  }
}
// lúc rảnh: một vòng ô quanh khung nhìn, rồi bậc zoom gần hơn (z+1), rồi xa hơn (z−1) — đợi ô nền đang nhìn tải xong mới bắt đầu
function bpIdle(gen) {
  if (!baseLayer || !baseLayer._map) return;
  if (baseLayer.isLoading()) { baseLayer.once('load', () => { if (gen === WARM.gen) setTimeout(() => bpIdle(gen), 60); }); return; }
  const c = map.getCenter(), z = map.getZoom(), pad = MOBILE ? 256 : 384;
  bpGo(bpList(c, z, pad).concat(bpList(c, z + 1, 0), bpList(c, z - 1, 256)), true);
}
// Leaflet bắt đầu gắn ô nền cho khung nhìn mới: bỏ hàng đợi tải trước (ô đang tải dở vẫn chạy tiếp, trình duyệt dùng chung), nhường đường mạng
function bpHook(l) { l.on('loading', () => { if (!(map.dragging && map.dragging.moving())) BP.q = []; }); }
// zoom (con lăn, nút, chụm ngón): biết đích là tải ngay ô nền của đích, trong lúc hoạt cảnh zoom còn chạy
map.on('zoomanim', e => bpGo(bpList(e.center, e.zoom, 0), true));
// đang kéo: tải trước ô nền quanh chỗ đang tới (lúc kéo Leaflet chưa gắn ô mới)
// tải trước cả chỗ sắp tới theo hướng và tốc độ kéo (đón trước khoảng 0,4 s), ô gần tâm khung nhìn hiện tại vẫn tải trước tiên
let bpDragT = 0, bpDragP = null;
map.on('dragstart', () => { bpDragP = null; });
map.on('move', () => {
  if (!(map.dragging && map.dragging.moving())) return; const t = performance.now(); if (t - bpDragT < 100) return;
  const z = map.getZoom(), c = map.getCenter(), p = map.project(c, z), sz = map.getSize();
  let list = bpList(c, z, MOBILE ? 192 : 256); const views = [[c, z, 0, 1]];
  if (bpDragP && t > bpDragT) {
    const k = Math.min(400 / (t - bpDragT), 6), dx = Math.max(-1.5 * sz.x, Math.min(1.5 * sz.x, (p.x - bpDragP.x) * k)), dy = Math.max(-1.5 * sz.y, Math.min(1.5 * sz.y, (p.y - bpDragP.y) * k));
    if (Math.abs(dx) + Math.abs(dy) > 24) { const c2 = map.unproject(p.add([dx, dy]), z); list = list.concat(bpList(c2, z, 128)); views.push([c2, z, 0, 1.6]); }
  }
  bpDragT = t; bpDragP = p; bpGo(list, true);
  aheadGo(views);   // các lớp quy hoạch: luồng phụ vẽ sẵn ô của chỗ đang kéo tới vào bộ nhớ đệm, nhả chuột là có ngay
});
// Màu 7 của CAD (trắng/đen) theo nền như AutoCAD: nền tối (ảnh vệ tinh) → nét trắng; nền sáng → nét đen.
// Ký hiệu có che nền (wipeout) luôn như bản in: nền trắng, nét đen (giống QHTT trình)
let BG = 'dark';
// ảnh nhỏ của nền: một ô bản đồ cố định quanh Hồ Gươm
function baseThumb(b) {
  if (!b.url) return '';
  const sub = (b.sub || 'abc')[0];
  return b.url.replace('{s}', sub).replace('{z}', '14').replace('{x}', '13009').replace('{y}', '7212').replace('{r}', '');
}
function bsPaint(el, b, load) {
  el.classList.toggle('bs-white', !b.url);
  if (b.url && load) el.style.backgroundImage = `url("${baseThumb(b)}")`;
}
function setBase(id, keep = true) {   // keep = false: đổi tạm, không ghi nhớ (vd nền Trắng khi mở 3D)
  id = OLD_BASE[id] || id;
  const b = BASES.find(x => x.id === id) || BASES[0]; CUR_BASE = b.id;
  const bg = b.dark ? 'dark' : 'light';
  if (bg !== BG) { BG = bg; try { for (const LY of layers) if (LY.kind === 'vector' && LY.gl) LY.gl.redraw(); } catch (e) { /* lúc khởi động chưa có lớp */ } }
  if (baseLayer) map.removeLayer(baseLayer); baseLayer = null;
  if (baseUnder) map.removeLayer(baseUnder); baseUnder = null;
  map.getContainer().style.background = b.id === 'none' ? '#ffffff' : '';
  if (b.url) {
    // ô nền gắn ngay trong lúc kéo (mỗi 0,08 s), không đợi dừng tay: ô ảnh nhẹ, phần lớn đã tải sẵn vào bộ nhớ đệm nên hiện tức thì
    baseLayer = new BaseTL(b.url, { subdomains: b.sub || 'abc', maxNativeZoom: b.max, maxZoom: 21, attribution: b.attr, keepBuffer: COARSE || SAFE ? 2 : 4, updateWhenZooming: false, updateWhenIdle: false, updateInterval: 80, className: 'base-tiles' });
    bpHook(baseLayer); baseRetry(baseLayer); baseLayer.addTo(map); baseLayer.bringToBack();
    /* Nền mờ lót dưới: ô thấp hơn 2 bậc phóng 4 lần (mỗi ô phủ 4×4 ô nền, cả khung nhìn chỉ vài ô). Kéo nhanh hoặc mạng chậm,
       chỗ ô nét chưa kịp tải hiện ảnh mờ thay vì để trống; ô nét tải xong che lên. */
    if (!COARSE && !IOS && !SAFE) baseUnder = new BaseUnder(b.url, { subdomains: b.sub || 'abc', tileSize: 1024, zoomOffset: -2, minZoom: 3, maxNativeZoom: b.max, maxZoom: 21, keepBuffer: 2, updateWhenZooming: false, updateWhenIdle: false, updateInterval: 150, zIndex: 0, className: 'base-tiles base-under' });
    if (baseUnder) { baseUnder.addTo(map); baseUnder.bringToBack(); }
  }
  if (keep) store.set('base', b.id);
  const btn = $('#bsBtn'); if (btn) { bsPaint(btn.querySelector('i'), b, true); btn.querySelector('span').textContent = b.short || b.name; btn.title = 'Bản đồ nền: ' + b.name + ' (bấm để đổi)'; }
  document.querySelectorAll('#bsCard .bs-opt').forEach(x => { const on = x.dataset.id === b.id; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
}
function bsBuild() {
  $('#bsCard').innerHTML = BASES.map(b => `<button class="bs-opt" role="option" data-id="${esc(b.id)}" title="${esc(b.name)}"><b><i></i></b>${esc(b.short || b.name)}</button>`).join('');
}
function bsOpen(on) {
  const card = $('#bsCard'), btn = $('#bsBtn'); if (on === undefined) on = !card.classList.contains('on');
  card.classList.toggle('on', on); btn.setAttribute('aria-expanded', on);
  if (on) card.querySelectorAll('.bs-opt').forEach(x => { const i = x.querySelector('i'); if (!i.style.backgroundImage) bsPaint(i, BASES.find(b => b.id === x.dataset.id), true); }); // ảnh nhỏ chỉ tải khi mở
}
bsBuild();
$('#bsBtn').addEventListener('click', e => { e.stopPropagation(); bsOpen(); });
$('#bsCard').addEventListener('click', e => { const o = e.target.closest('.bs-opt'); if (o) { setBase(o.dataset.id); bsOpen(false); } });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#bsw')) bsOpen(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') bsOpen(false); });
if (WEB) { document.body.classList.add('web'); setBase('none'); }
else setBase(store.get('base', 'ghy'));

/* ====================== Vẽ ô lưới (canvas) ====================== */
function tileXform(crs, ox, oy, co) {
  const z = co.z, x = co.x * 256, y = co.y * 256;
  const nw = map.unproject([x, y], z), ne = map.unproject([x + 256, y], z), sw = map.unproject([x, y + 256], z), se = map.unproject([x + 256, y + 256], z);
  const P0 = Geo.fromWGS(crs, nw.lat, nw.lng), P1 = Geo.fromWGS(crs, ne.lat, ne.lng), P2 = Geo.fromWGS(crs, sw.lat, sw.lng), P3 = Geo.fromWGS(crs, se.lat, se.lng);
  const p0x = P0[0] - ox, p0y = P0[1] - oy, ux = P1[0] - P0[0], uy = P1[1] - P0[1], vx = P2[0] - P0[0], vy = P2[1] - P0[1];
  const det = ux * vy - vx * uy;
  const a = 256 * vy / det, c = -256 * vx / det, b = -256 * uy / det, d = 256 * ux / det;
  const e = -(a * p0x + c * p0y), f = -(b * p0x + d * p0y);
  const xs = [P0[0], P1[0], P2[0], P3[0]], ys = [P0[1], P1[1], P2[1], P3[1]];
  return { a, b, c, d, e, f, s: Math.sqrt(Math.abs(a * d - b * c)), bbox: [Math.min(...xs) - ox, Math.min(...ys) - oy, Math.max(...xs) - ox, Math.max(...ys) - oy], z };
}
// phép đổi tọa độ của một ô (4 lần đổi kinh vĩ độ → VN-2000, khá nặng): mỗi lớp nhớ lại — ô nào cũng bị hỏi 2–3 lần (ô trống? thiếu gói nào? vẽ)
function txOf(LY, co) {
  const m = LY._tx || (LY._tx = new Map()), k = (co.z * 4194304 + co.x) * 4194304 + co.y; let T = m.get(k);
  if (!T) { if (m.size > 4000) m.clear(); T = tileXform(LY.crs, LY.vd.ox, LY.vd.oy, co); m.set(k, T); }
  return T;
}
function canvasDash(d, s, mn) {
  let L = 0; for (const v of d) L += Math.abs(v);
  if (L * s < (mn || 4)) return null;
  const out = []; let last = 0; // 1 dash, -1 gap
  for (const v of d) {
    const typ = v < 0 ? -1 : 1; const len = v === 0 ? 0.9 : Math.abs(v) * s;
    if (!out.length && typ === -1) { out.push(0); last = 1; }
    if (typ === last) out[out.length - 1] += len; else { out.push(len); last = typ; }
  }
  if (out.length % 2) out.push(0);
  return out;
}

const MOBILE = matchMedia('(pointer:coarse)').matches, HOVER = matchMedia('(hover:hover)').matches;
/* Kéo bản đồ: các lớp quy hoạch không tạo/vẽ ô mới trong lúc đang kéo (như trên điện thoại — Leaflet trên máy tính mặc định
   cập nhật ô mỗi 0,12 s khi kéo: vẽ ô, tải gói, giải mã ảnh ngay giữa lúc kéo → giật). Bù lại, lúc đứng yên tải sẵn thêm
   một vòng ô quanh khung nhìn (máy tính), kéo ngắn vẫn có hình; kéo xa mà dừng tay giữa chừng thì cập nhật luôn. */
const GRID_PAD = 0;
const Grid = L.GridLayer.extend({
  options: { tileSize: 256, updateWhenZooming: false, updateWhenIdle: true, updateInterval: 120, keepBuffer: MOBILE ? 1 : 2, maxZoom: 22, pane: 'plan' },
  _getTiledPixelBounds(center) { const b = goalBounds(this, center) || L.GridLayer.prototype._getTiledPixelBounds.call(this, center); return GRID_PAD ? L.bounds(b.min.subtract([GRID_PAD, GRID_PAD]), b.max.add([GRID_PAD, GRID_PAD])) : b; },
  /* Ô quy hoạch hiện ngay khi vẽ xong, không mờ dần 0,2 s (đỡ phải ghép lại cả lớp mỗi khung hình trong lúc mờ dần).
     Không mờ dần thì Leaflet dọn ô cũ (_pruneTiles: quét mọi ô của lớp 3 lượt) sau TỪNG ô vẽ xong — đổi bậc zoom vài trăm ô xong dồn dập,
     luồng chính mất vài chục ms đúng lúc bản đồ còn đang trượt. Gom lại: mỗi khung hình dọn một lần, ngay trước khi trình duyệt vẽ. */
  _tileReady(coords, err, tile) {
    TV++; const m = this._map, f = m && m._fadeAnimated; if (m) m._fadeAnimated = false; this._pruneTiles = this._pruneSoon;
    try { return L.GridLayer.prototype._tileReady.call(this, coords, err, tile); } finally { delete this._pruneTiles; if (m) m._fadeAnimated = f; }
  },
  _pruneSoon() { if (!this._prq) this._prq = requestAnimationFrame(() => { this._prq = 0; this._pruneTiles(); }); },
  setOpacity(v) { L.GridLayer.prototype.setOpacity.call(this, v); mergeSoon(); return this; },
  setZIndex(z) { L.GridLayer.prototype.setZIndex.call(this, z); mergeSoon(); return this; },
  // bản vẽ không có gì ở ô này: không tạo thẻ nào — bật vài chục xã, phân khu thì trước đây mỗi lớp vẫn tạo đủ lưới ô rỗng khắp màn hình
  // (hơn 90% số thẻ là rỗng), lần kéo / zoom nào cũng phải dựng, dời, dọn hàng trăm thẻ
  _isValidTile(coords) { return L.GridLayer.prototype._isValidTile.call(this, coords) && !(this._qh && this._qh.kind === 'vector' && blankTile(this._qh, coords)); },
  createTile(coords, done) {
    // ô không có gì để vẽ: thẻ div rỗng thay cho canvas — máy không có tăng tốc đồ họa (phần lớn máy văn phòng) phải tự ghép từng
    // canvas trong suốt mỗi khung hình khi kéo/zoom, ô trống cũng tốn như ô có hình
    if (this._qh && tileEmpty(this._qh, coords)) { const e = document.createElement('div'); e.className = 'qh-tile qh-empty'; setTimeout(() => done(null, e), 0); return e; }
    let t = TPOOL.pop();
    if (t) { t._pool = false; t.className = 'qh-tile'; t.style.cssText = 'width:256px;height:256px'; }   // canvas dùng lại: đã trả ảnh cũ, còn nguyên ngữ cảnh hiển thị
    else { t = document.createElement('canvas'); t.className = 'qh-tile'; t.width = t.height = 256 * DPR; t.style.width = t.style.height = '256px'; }
    const job = { g: this, t, coords, done, dead: false }; t._job = job;
    enqueue(job);
    return t;
  }
});
/* ---------- Điện thoại, máy tính bảng: gộp ô của các lớp quy hoạch ----------
   Bật nhiều xã, phân khu thì một chỗ trên màn hình có hàng chục tấm ảnh chồng nhau, mỗi khung hình lúc kéo, chụm trình duyệt phải ghép lại
   hết. Khi bật từ 3 lớp: mỗi ô gộp các lớp vào MỘT canvas (khung 'merge'); ô riêng của từng lớp vẫn tải, vẽ như thường nhưng ẩn đi.
   Ô gộp chỉ vẽ lại khi các lớp đã đủ ô (hoặc chờ quá lâu thì vẽ phần đã có) nên không nháy. Nghỉ khi đang so sánh (phải cắt riêng từng lớp).
   Chế độ nhẹ vẫn gộp (đỡ phải ghép hàng trăm tấm) nhưng không giữ vòng ô gộp quanh khung. */
const MG = { gl: null, soon: 0, run: 0, wait: 0, pend: new Map(), heard: new WeakSet() };
map.createPane('merge'); Object.assign(map.getPane('merge').style, { zIndex: 350, visibility: 'hidden' });
const mergeSrc = () => snapGrids(l => l.options.pane === 'plan' && l.getContainer()).sort(byStack);
const MergeGrid = Grid.extend({
  options: { pane: 'merge', keepBuffer: SAFE ? 0 : 1 },
  createTile(coords, done) {
    const t = document.createElement('canvas'); t.className = 'qh-tile'; t.width = t.height = 0; t.style.width = t.style.height = '256px';
    MG.pend.set(this._tileCoordsToKey(coords), { t, done, at: performance.now() }); mergeRun();
    return t;
  }
});
function mergeRun() { if (!MG.run) MG.run = requestAnimationFrame(mergeDo); }
// phần ô này đang được ô gộp bậc zoom khác (vừa đổi bậc) che ở bên dưới, 0–1
function mergeUnder(c) {
  let a = 0;
  for (const t of Object.values(MG.gl._tiles)) {
    const o = t.coords, s = 2 ** (c.z - o.z); if (o.z === c.z || !t.loaded) continue;
    if (s > 1) { if (Math.floor(c.x / s) === o.x && Math.floor(c.y / s) === o.y) return 1; }
    else if (Math.floor(o.x * s) === c.x && Math.floor(o.y * s) === c.y) a += s * s;
  }
  return Math.min(1, a);
}
function mergeDo() {
  MG.run = 0; clearTimeout(MG.wait); if (!MG.gl) return;
  const src = mergeSrc(), now = performance.now(), W = 256 * DPR; let left = false;
  for (const [k, p] of MG.pend) {
    const tile = MG.gl._tiles[k]; if (!tile || tile.el !== p.t) { MG.pend.delete(k); continue; }
    // ô bậc zoom khác (đang lót dưới): các lớp đã dọn ô nguồn bậc đó, ghép lại là thành trắng — để nguyên
    if (tile.coords.z !== MG.gl._tileZoom) { if (!p.done) MG.pend.delete(k); continue; }
    let full = true; const ops = [], c = tile.coords;
    for (const l of src) {
      // lớp ảnh (QHTT trình) chỉ có ô trong một khoảng zoom: ngoài khoảng đó Leaflet phóng / thu ô bậc gần nhất, ô gộp cũng lấy đúng các ô ấy
      const o = l.options, lz = Math.max(o.minNativeZoom || 0, Math.min(o.maxNativeZoom || 99, c.z)), s = 2 ** (lz - c.z), n = Math.max(1, s);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const X = Math.floor(c.x * s) + i, Y = Math.floor(c.y * s) + j, x = l._tiles && l._tiles[X + ':' + Y + ':' + lz]; if (!x) continue;
        if (!x.loaded) full = false; else if (x.el.tagName !== 'DIV') ops.push([x.el, o.opacity, (X / s - c.x) * W, (Y / s - c.y) * W, W / s]);
      }
    }
    /* Chưa đủ lớp thì chờ. Ô đã hiện: 0,6 s. Ô mới mà bên dưới còn hình (ô gộp bậc cũ che kín, hoặc khung gộp chưa hiện, đang
       thấy từng lớp): giữ hình đó tới 12 s, thay sớm là lớp chưa vẽ kịp biến mất; che chỉ một góc nhỏ 1,5 s; trống 0,25 s. Chưa có nét
       nào để vẽ mà bên dưới còn hình thì không thay (mạng yếu: cả bản đồ quy hoạch sẽ trắng). */
    if (!full) {
      const under = !p.done ? 0 : map.getPane('merge').style.visibility ? 1 : mergeUnder(c);
      if (now - p.at < (!p.done ? 600 : under >= .25 ? 12000 : under ? 1500 : 250) || (under && !ops.length)) { left = true; continue; }
    }
    const t = p.t;
    if (!ops.length) { if (full) t.width = t.height = 0; }
    else {
      if (t.width !== W) t.width = t.height = W;
      const g = t.getContext('2d'); g.globalAlpha = 1; g.clearRect(0, 0, W, W);
      for (const [el, op, x, y, d] of ops) { g.globalAlpha = op == null ? 1 : op; try { g.drawImage(el, x, y, d, d); } catch (e) { /* ô nguồn vừa gỡ */ } }
    }
    if (full) MG.pend.delete(k); else { left = true; p.at = now; }
    if (p.done) { const done = p.done; p.done = null; done(null, t); }
  }
  if (left) MG.wait = setTimeout(mergeRun, 60);
}
function mergeMark(k) { const tile = MG.gl._tiles[k]; if (tile && !MG.pend.has(k)) MG.pend.set(k, { t: tile.el, done: null, at: performance.now() }); }
function mergeTile(e) {
  if (!MG.gl) return;
  if (e.coords.z !== MG.gl._tileZoom && (e.target.options.maxNativeZoom || e.target.options.minNativeZoom)) mergeAll();   // lớp ảnh đang được phóng / thu
  else { mergeMark(e.coords.x + ':' + e.coords.y + ':' + e.coords.z); mergeRun(); }
}
// lớp vẽ lại mà ở ô nào thành trống thì ở đó không còn gì báo "tải xong": đánh dấu để gộp lại (ô còn vẽ thì tự báo khi xong)
function mergeBlank(l) { if (!MG.gl || !l._map) return; for (const [k, t] of Object.entries(MG.gl._tiles)) if (t.coords.z === MG.gl._tileZoom && !l._tiles[k]) { mergeMark(k); const p = MG.pend.get(k); if (p && !p.done) p.at = performance.now() + 8000; } mergeRun(); }
// thêm / bớt lớp, đổi độ đậm, thứ tự: gộp lại mọi ô đang xem (giữ hình cũ tới khi đủ)
function mergeAll() { if (!MG.gl) return; for (const [k, t] of Object.entries(MG.gl._tiles)) if (t.coords.z === MG.gl._tileZoom) mergeMark(k); mergeRun(); }
function mergeSoon() { if (COARSE && !MG.soon) MG.soon = requestAnimationFrame(mergeCheck); }
function mergeCheck() {
  MG.soon = 0;
  const src = mergeSrc(), want = !CMP && !DBG.nomerge && src.length >= 3;
  for (const l of src) if (!MG.heard.has(l)) { MG.heard.add(l); l.on('tileload', mergeTile); }
  if (want && !MG.gl) {
    if (SNAP.el) snapDrop(true);
    MG.gl = new MergeGrid(); MG.gl.on('tileunload', e => { e.tile.width = e.tile.height = 0; }); MG.gl.once('load', () => { if (!MG.gl) return; map.getPane('merge').style.visibility = ''; map.getPane('plan').style.visibility = 'hidden'; }); MG.gl.addTo(map);
  } else if (!want && MG.gl) {
    map.getPane('plan').style.visibility = ''; map.getPane('merge').style.visibility = 'hidden';
    map.removeLayer(MG.gl); MG.gl = null; MG.pend.clear(); clearTimeout(MG.wait);
  } else mergeAll();
}
map.on('layeradd layerremove', e => { if (e.layer instanceof L.GridLayer && e.layer.options.pane === 'plan') mergeSoon(); });
map.on('zoomend', () => { if (MG.gl) mergeRun(); });
// dọn ngay các ô cũ đang chờ dọn (trước khi chụp ảnh các ô đang hiện: không để ô bậc cũ lẫn vào ảnh chụp)
function pruneFlush() { map.eachLayer(l => { if (l._prq) { cancelAnimationFrame(l._prq); l._prq = 0; l._pruneTiles(); } }); }
function tileEmpty(LY, co) {
  try {
    if (LY.kind === 'vector') {
      const o = LY._ovr && LY.tile && LY.tile.ovr;
      if (o && co.z >= o.z0 && co.z <= o.z1) return !(o.sets[co.z] && o.sets[co.z].has(co.x + '_' + co.y));
      const B = txOf(LY, co).bbox, vd = LY.vd, p = 0.25 * (B[2] - B[0]); // chừa lề cho nét dày, chữ tràn
      const x0 = B[0] - p, y0 = B[1] - p, x1 = B[2] + p, y1 = B[3] + p;
      const F = lfOpt(LY);
      if (F && !F.a) return !vd.idxP.search(x0, y0, x1, y1).some(i => F.k[vd.pLayer[i]]) && !vd.idxL.search(x0, y0, x1, y1).some(i => F.k[vd.lLayer[i]]) && !(vd.idxT && vd.idxT.search(x0, y0, x1, y1).some(i => F.k[vd.texts[i][8]]));
      return !vd.idxP.search(x0, y0, x1, y1).length && !vd.idxL.search(x0, y0, x1, y1).length && !(vd.idxT && vd.idxT.search(x0, y0, x1, y1).length);
    }
    if (LY.xyz && LY.xyz.sets && co.z >= LY.xyz.z0 && co.z <= LY.xyz.z1) return !(LY.xyz.sets[co.z] && LY.xyz.sets[co.z].has(co.x + '_' + co.y));
  } catch (e) { /* không chắc thì cứ vẽ */ }
  return false;
}
// như tileEmpty nhưng nhớ kết quả (mỗi lần kéo, zoom Leaflet hỏi lại cho từng lớp); vẽ lại lớp (redraw) thì bỏ
function blankTile(LY, co) {
  let M = LY._blank; if (!M || M.size > 4000) M = LY._blank = new Map();
  const k = (LY._ovr ? 'o' : '') + co.z + '/' + co.x + '/' + co.y; let v = M.get(k);
  if (v === undefined) M.set(k, v = tileEmpty(LY, co));
  return v;
}
const Q = []; let qBusy = false;
function enqueue(j) { Q.push(j); kick(); }
function kick() { if (!qBusy && Q.length) { qBusy = true; setTimeout(pump, 0); } }
// Ô của lớp CAD được giao cho luồng phụ khi có; luồng chính chỉ ghép ảnh nên không bị khựng khi kéo/zoom
// ô lấy từ ảnh tổng quan dựng sẵn không cần luồng phụ: không bắt nó chờ luồng phụ rảnh (trước đây phóng to phải chờ cả chục giây)
function viaWorker(j) { const LY = j.g._qh; return LY.kind === 'vector' && vwReady(LY) && !(LY._ovr && LY.tile && LY.tile.ovr && j.coords.z <= LY.tile.ovr.z1); }
// khóa bộ nhớ đệm của ô: tính một lần cho mỗi phiên bản hiển thị của lớp (trước đây mỗi lượt xếp hàng lại ghép chuỗi cho mọi ô)
function jobKey(j) { const LY = j.g._qh, v = LY.ver || 0; if (j._kv !== v) { j._kv = v; j._key = tcKey(LY, j.coords); } return j._key; }
// ô không phải chờ luồng phụ rảnh: đã có trong bộ nhớ đệm, hoặc đang được vẽ đón đầu (chỉ việc chờ kết quả)
function jobNow(j) { if (j.g._qh.kind !== 'vector') return false; const k = jobKey(j); return TC.m.has(k) || INFL.has(k); }
// Đang xem 3D: ô của bản đồ phẳng (đang bị che) tạm dừng, khỏi tranh lượt với ô 3D; ô 3D gần tâm khung nhìn vẽ trước, xen đều giữa các lớp
function pump() {
  const t0 = performance.now();
  const z = Math.round(map.getZoom()); const cp = map.project(map.getCenter(), z).divideBy(256);
  const m3 = M3.on && M3.map; let mx = 0, my = 0;
  if (m3) { const c = M3.map.getCenter(); mx = (c.lng + 180) / 360; my = (1 - Math.log(Math.tan(Math.PI / 4 + c.lat * Math.PI / 360)) / Math.PI) / 2; }
  const skip = j => m3 && !j.m3;
  const pri = j => {
    if (!j.m3) return (j.coords.x + 0.5 - cp.x) ** 2 + (j.coords.y + 0.5 - cp.y) ** 2 + (j.coords.z === z ? 0 : 1e6);
    if (!m3) return 1e9; const n = 2 ** j.coords.z; return ((j.coords.x + 0.5) / n - mx) ** 2 + ((j.coords.y + 0.5) / n - my) ** 2;
  };
  // một lượt: bỏ ô đã gỡ, tính độ ưu tiên một lần rồi xếp thứ tự (trước đây lấy ra mỗi ô lại quét cả hàng chờ: vài trăm ô là vài chục nghìn phép so)
  let n = 0; for (const j of Q) if (!j.dead) Q[n++] = j; Q.length = n;
  const cand = []; for (const j of Q) if (!skip(j)) { j._p = pri(j); cand.push(j); }
  cand.sort((a, b) => a._p - b._p);
  for (const j of cand) {
    if (j.dead || (viaWorker(j) && !jobNow(j) && !vwFree())) continue;   // cần luồng phụ mà chưa có luồng rảnh: để lượt sau
    const i = Q.indexOf(j); if (i < 0) continue; Q.splice(i, 1);
    runJob(j);
    if (performance.now() - t0 > 10) break;
  }
  const more = Q.some(j => !j.dead && !skip(j) && (vwFree() || !viaWorker(j) || jobNow(j)));
  if (more) setTimeout(pump, 0); else { qBusy = false; if (!Q.some(j => !j.dead)) warmSoon(250); }
}
const STATS = { n: 0, ms: 0, max: 0, wk: 0, hit: 0 };
// Ô hiển thị bằng ImageBitmap (bitmaprenderer): trình duyệt không phải sao chép lại nội dung canvas mỗi khung hình
/* Lõi Safari (Safari, và mọi trình duyệt trên iPhone, iPad): KHÔNG chuyển ImageBitmap từ luồng phụ sang. Kiểm tra bằng vân tay từng ô
   (12/2026) thấy ảnh chuyển kiểu đó thỉnh thoảng trắng hoặc mang hình của Ô KHÁC → hiện sai quy hoạch. Thay bằng chép điểm ảnh:
   luồng phụ vẽ trên canvas thường (không tăng tốc), gửi mảng điểm ảnh; luồng chính dựng lại thành canvas (vwCanvas) rồi vẽ vào ô. */
const WKIT = IOS || (/AppleWebKit\//.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent));
const BR = !WKIT && typeof OffscreenCanvas !== 'undefined' && typeof ImageBitmapRenderingContext !== 'undefined' && typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function';
const TPOOL_ON = BR && !COARSE && !SAFE && !IOS;
/* ---------- Đưa ảnh ô lên card đồ họa ngay khi ô vừa tới (máy tính có card, Chrome / Edge / Cốc Cốc) ----------
   Ô do luồng phụ vẽ bằng CPU là ảnh nằm trong RAM. Để nguyên thì trình duyệt chỉ nạp ảnh lên card vào đúng khung hình ô HIỆN RA: dừng zoom là
   vài trăm ô hiện một lượt → nạp một lượt (đo: 225 ô = một việc 25–30 ms ở luồng chính, rồi card còn bận thêm vài khung hình — chính là cái khựng
   ngay sau khi dừng tay); ô lấy từ bộ nhớ đệm cũng bị nạp lại mỗi lần zoom; ghép ảnh chụp tạm lại nạp thêm lần nữa.
   Nạp NGAY khi ô vừa tới — từng ô, rải theo thời gian — và giữ trong bộ nhớ đệm ở dạng đã nằm trên card: lúc hiện ra, lúc ghép ảnh chụp không còn gì phải nạp.
   Card bị khởi động lại (trình điều khiển lỗi, máy ngủ dậy) thì ảnh đã nạp mất hiệu lực: bỏ bộ nhớ đệm, vẽ lại các lớp (gpuBack). */
const GPU = { ok: false, lost: false, cv: new Map(), gl: null, t: 0 };
function toGpu(bmp) {
  if (!GPU.ok || GPU.lost || !bmp || !bmp.width || typeof bmp.close !== 'function') return bmp;
  try {
    const w = bmp.width, h = bmp.height, k = w * 8192 + h; let c = GPU.cv.get(k);
    if (!c) { const cv = new OffscreenCanvas(w, h); c = { cv, g: cv.getContext('2d') }; GPU.cv.set(k, c); }
    if (c.g.isContextLost && c.g.isContextLost()) { GPU.cv.delete(k); return bmp; }
    c.g.globalCompositeOperation = 'copy'; c.g.drawImage(bmp, 0, 0); const out = c.cv.transferToImageBitmap(); bmp.close(); STATS.up = (STATS.up || 0) + 1; return out;
  } catch (e) { return bmp; }
}
function gpuBack() {
  clearTimeout(GPU.t); GPU.cv.clear();
  for (const v of TC.m.values()) v.close && v.close(); TC.m.clear(); TC.px = 0;
  try { snapPreDrop(); bdDrop(PRE.box); PRE.box = null; } catch (e) { /* chưa dựng */ }
  for (const LY of layers) if (LY.gl && LY.gl._map) LY.gl.redraw();
}
(() => {
  if (COARSE || SAFE || IOS || !BR || DBG.nogpu || !/Chrom(e|ium)\//.test(navigator.userAgent)) return;
  try {
    // có card thật không: hỏi WebGL (không có, hoặc là bộ dựng hình bằng CPU như SwiftShader / llvmpipe / Basic Render → coi như không)
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const gl = cv.getContext('webgl', { failIfMajorPerformanceCaveat: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    const e = gl && gl.getExtension('WEBGL_debug_renderer_info'), r = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : '';
    if (!DBG.gpu && (!gl || !r || /swiftshader|llvmpipe|softpipe|software|basic render/i.test(r))) return;
    GPU.ok = true; GPU.gl = cv; GPU.name = r;
    cv.addEventListener('webglcontextlost', ev => { ev.preventDefault(); GPU.lost = true; GPU.cv.clear(); clearTimeout(GPU.t); GPU.t = setTimeout(gpuBack, 4000); });   // 4 s chưa thấy card trở lại: vẽ lại bằng ảnh trong RAM
    cv.addEventListener('webglcontextrestored', () => { GPU.lost = false; gpuBack(); });
  } catch (e) { /* không dò được: giữ cách cũ */ }
})();
function showBmp(j, bmp) { if (j.dead) { bmp.close && bmp.close(); return; } if (j.m3 || j.cap) { if (j.bmp && j.bmp.close) j.bmp.close(); j.bmp = bmp; return; } try { j.t.getContext('bitmaprenderer').transferFromImageBitmap(bmp); } catch (e) { /* ô đã gỡ */ } }
/* Ô vừa gỡ khỏi bản đồ: trả bộ nhớ ngay (mỗi ô 1 MB trên điện thoại). Để trình duyệt tự dọn thì Safari giữ rất lâu,
   kéo vài lượt là dồn thêm hàng trăm MB rồi tắt trang. */
/* Máy tính: canvas của ô vừa gỡ (đã trả ảnh) được cất lại dùng cho ô sau — mỗi lần đổi bậc zoom là vài trăm ô, khỏi phải tạo thẻ và
   ngữ cảnh hiển thị mới cho từng ô. Canvas cất đi không còn giữ ảnh nên không tốn bộ nhớ đáng kể. */
const TPOOL = [];
const TFQ = []; let tfBusy = false;
function tileFree(t) {   // đổi bậc zoom một lần gỡ vài trăm ô: gom lại, mỗi lượt làm tối đa 3 ms
  if (!t || t.tagName !== 'CANVAS') return; TFQ.push(t); if (tfBusy) return; tfBusy = true;
  const run = () => { const t0 = performance.now();
    while (TFQ.length && performance.now() - t0 < 3) { const c = TFQ.pop(); let ok = false;
      try { const x = BR && c.getContext('bitmaprenderer'); if (x) { x.transferFromImageBitmap(null); ok = true; } } catch (e) { /* trình duyệt cũ */ }
      if (ok && TPOOL_ON && TPOOL.length < 400 && !c.isConnected && !c._pool) { c._job = null; c._pool = true; TPOOL.push(c); } else if (!c._pool) c.width = c.height = 0; }
    if (TFQ.length) setTimeout(run, COARSE ? 0 : 16); else tfBusy = false; };
  setTimeout(run, COARSE ? 0 : 60);
}
function runJob(j) {
  const LY = j.g._qh; const t0 = performance.now();
  /* Ô đã bị gỡ khỏi bản đồ thì không báo "xong" cho Leaflet nữa: Leaflet tìm ô theo tọa độ, nếu vừa có ô MỚI cùng tọa độ (zoom ra rồi vào lại ngay,
     đổi cách hiển thị) thì ô mới bị coi là vẽ xong trong khi còn trống → lớp báo "đủ ô" sớm, ô bậc cũ bị dọn, hở một mảng trắng chớp lên. */
  const fin = () => { if (j.dead && !j.m3 && !j.cap) return; try { j.done(null, j.t); } catch (e) { /* ô đã bị gỡ */ } };
  // canvas vẽ ở luồng chính chỉ tạo khi thật sự cần (ô do luồng phụ vẽ hoặc ảnh dựng sẵn thì không tạo, đỡ tốn bộ nhớ và thời gian)
  let oc = null, cx = null;
  const getCtx = () => { if (cx) return cx; const o = LY.pyr && LY.pyr.opaque ? { willReadFrequently: true } : undefined; if (BR) { oc = new OffscreenCanvas(256 * DPR, 256 * DPR); cx = oc.getContext('2d', o); } else cx = j.t.getContext('2d', o); return cx; };
  const out = () => { if (oc && !j.dead) { const b = oc.transferToImageBitmap(); showBmp(j, LY.pyr && LY.pyr.opaque && !j.cap ? toGpu(b) : b); } fin(); };
  const again = () => { if (j.dead) return; Q.push(j); kick(); };
  if (LY.kind === 'vector' && LY.tile && LY._ovr && j.coords.z <= LY.tile.ovr.z1) { runOvr(LY, j, fin); return; }
  if (LY.kind === 'vector') {
    // có sẵn trong bộ nhớ đệm thì hiện luôn, khỏi tra chỉ mục xem thiếu gói tọa độ nào (ô trong bộ nhớ đệm đã vẽ đủ)
    const key = jobKey(j), hit = tcGet(key);
    if (hit) {
      STATS.hit++;
      // ảnh trong bộ nhớ đệm không dùng được nữa (card đồ họa vừa khởi động lại…): bỏ nó đi và vẽ lại ô, không để ô trống mà vẫn tính là xong
      if (BR) createImageBitmap(hit).then(c => { showBmp(j, c); fin(); }, () => { if (TC.m.get(key) === hit) { TC.m.delete(key); let s = 0; for (const v of TC.m.values()) s += v.width * v.height; TC.px = s; } again(); });
      else { getCtx().drawImage(hit, 0, 0); fin(); }
      return;
    }
    const fl = INFL.get(key);   // ô này đang được vẽ đón đầu: chờ kết quả rồi lấy từ bộ nhớ đệm, không vẽ lần hai
    if (fl) { STATS.join = (STATS.join || 0) + 1; fl.then(again, again); return; }
    const T = txOf(LY, j.coords);
    if (LY.tile && !j._ck) { j._ck = 1; const B = T.bbox, pd = 8 * (B[2] - B[0]) / 256; const p = ckNeed(LY, B[0] - pd, B[1] - pd, B[2] + pd, B[3] + pd); if (p) { const f0 = LY._ckFail || 0; p.then(() => { j._inc = (LY._ckFail || 0) !== f0; again(); }); return; } }
    if (vwReady(LY)) {
      if (!vwPick(LY.id)) { Q.push(j); kick(); return; }
      STATS.wk++;
      const run = vwRun(LY, T, vecOpt(LY)).then(async bmp => {
        if (bmp) {
          if (BR) { let cp = null; try { cp = await createImageBitmap(bmp); } catch (e) { /* không sao chép được */ } if (cp && !j._inc) tcPut(key, cp); else if (cp) cp.close(); showBmp(j, bmp); }
          else { if (!j.dead) getCtx().drawImage(bmp, 0, 0); if (!j._inc) tcPut(key, bmp); else bmp.close && bmp.close(); }
          fin();
        } else if (!j.dead) { try { LY.render(getCtx(), j.coords, j); } catch (e) { console.error(e); } out(); }
        kick();
      });
      // ghi nhận ô đang vẽ: ô khác cùng tọa độ (ô cũ vừa gỡ, ô vẽ đón đầu) chờ lấy kết quả thay vì vẽ lần hai
      INFL.set(key, run); run.catch(e => console.warn(e)).then(() => { if (INFL.get(key) === run) INFL.delete(key); });
      return;
    }
  }
  if (LY.xyz) { xyzJob(LY, j, fin); return; }
  if (LY.pyr && LY._rw && !LY._rw.dead && LY._rw.ready.has(LY.id)) { rasterViaWorker(LY, j, fin); return; }
  try { const r = LY.render(getCtx(), j.coords, j); const dt = performance.now() - t0; STATS.n++; STATS.ms += dt; if (dt > STATS.max) STATS.max = dt; if (r && r.then) r.then(out, out); else out(); }
  catch (e) { console.error(e); fin(); }
}

/* ---------- Lớp CAD tải theo vùng: chỉ mục nhẹ + gói tọa độ + ảnh tổng quan ---------- */
function tiledData(h, raw) {
  const T = h.tile, nP = h.nP, nL = h.nL, pre = T.pre, al4 = n => (n + 3) & ~3;
  const buf = new ArrayBuffer(pre + h.nC * 8); new Uint8Array(buf).set(raw.subarray(0, pre));
  let o = pre; const take = (Ty, n, sz) => { const v = new Ty(raw.slice(o, o + n * Ty.BYTES_PER_ELEMENT).buffer); o += sz; return v; };
  const pQ = take(Uint16Array, nP * 4, nP * 8), lQ = take(Uint16Array, nL * 4, nL * 8);
  const pCk = take(Uint16Array, nP, al4(nP * 2)), lCk = take(Uint16Array, nL, al4(nL * 2));
  const pRank = take(Uint32Array, nP, nP * 4), lRank = take(Uint32Array, nL, nL * 4);
  const pb = new Float64Array(nP * 4), lb = new Float64Array(nL * 4);
  const deq = (Qa, B, s, e, c) => { const sx = (c[10] - c[8]) / 65535, sy = (c[11] - c[9]) / 65535; for (let i = s; i < e; i++) { B[4 * i] = c[8] + Qa[4 * i] * sx; B[4 * i + 1] = c[9] + Qa[4 * i + 1] * sy; B[4 * i + 2] = c[8] + Qa[4 * i + 2] * sx; B[4 * i + 3] = c[9] + Qa[4 * i + 3] * sy; } };
  for (const c of T.ck) { deq(pQ, pb, c[0], c[1], c); deq(lQ, lb, c[2], c[3], c); }
  return { buf, pb, lb, pCk, lCk, pRank, lRank };
}
function tiledInit(LY, h, d) {
  const vd = LY.vd, T = h.tile;
  Object.assign(vd, { pCk: d.pCk, lCk: d.lCk, pRank: d.pRank, lRank: d.lRank, ckOk: new Uint8Array(T.K), ckW: new Uint8Array(T.K), ckRaw: new Map(), ckWait: new Map() });
  const sets = {}; if (T.ovr) for (const z in T.ovr.tiles) sets[z] = new Set(T.ovr.tiles[z]);
  LY.tile = { ck: T.ck, pext: T.pext, base: LY.tbase || 'data/qhtt_moi', pend: new Map(), ovr: T.ovr ? Object.assign({}, T.ovr, { sets }) : null };
}
function ckDecode(src, C) {
  let o = 0, px = 0, py = 0; const n = C.length;
  for (let i = 0; i < n; i += 2) {
    let z = 0, m = 1, b; do { b = src[o++]; z += (b & 127) * m; m *= 128; } while (b & 128); px += (z % 2 ? -(z + 1) / 2 : z / 2);
    z = 0; m = 1; do { b = src[o++]; z += (b & 127) * m; m *= 128; } while (b & 128); py += (z % 2 ? -(z + 1) / 2 : z / 2);
    C[i] = px / 100; C[i + 1] = py / 100;
  }
}
const ckUrl = (LY, k) => `${LY.tile.base}/c/p${k}_0.${NET ? LY.tile.pext : 'js'}`;
/* Gói tọa độ: tải về rồi gửi nguyên dạng nén varint cho các luồng phụ tự giải (song song, ngoài luồng chính).
   Luồng chính chỉ cần tọa độ để tra cứu điểm bấm: giải lúc rảnh (hoặc ngay khi tra cứu cần), không giải trong lúc kéo/zoom.
   ckW: luồng phụ đã có gói; ckOk: luồng chính đã giải. */
function ckLoad(LY, k) {
  const t = LY.tile, vd = LY.vd; if (vd.ckW[k]) return null; let p = t.pend.get(k); if (p) return p;
  p = (async () => {
    const pr = getPack(ckUrl(LY, k)); await pr.p; if (!pr.ok) throw new Error('không tải được gói ' + k);
    const u = await gunzip(new Uint8Array(await pr.tiles.get(k + '_0').arrayBuffer())); PK.delete(ckUrl(LY, k));   // giải xong thì không giữ bản nén (tệp đã có trong bộ nhớ đệm trên máy)
    const c = t.ck[k], n1 = (c[5] - c[4]) * 2, n = n1 + (c[7] - c[6]) * 2;
    // một luồng phụ giải mã rồi chuyển giao bản đã giải cho luồng chính (không chép); luồng chính chép tiếp cho các luồng phụ còn lại.
    // Tổng cộng chỉ giải mã 1 lần, luồng chính không phải giải (trước đây giải ở luồng chính: khựng khi kéo tới vùng mới)
    const W0 = VW.w.find(W => !W.dead && W.sent && W.sent.has(LY.id));
    vd.ckRaw.set(k, u);
    if (W0) {
      await new Promise(res => {
        const tm = setTimeout(() => { vd.ckWait.delete(k); ckMain(LY, k); ckSpread(LY, k, null); res(); }, 8000); // luồng phụ không trả lời: tự giải
        vd.ckWait.set(k, () => { clearTimeout(tm); res(); });
        W0.w.postMessage({ t: 'ckz', id: LY.id, k, o1: c[4] * 2, o2: c[6] * 2, n1, n, u, back: true });
      });
    } else { ckMain(LY, k); vd.ckW[k] = 1; }
    STATS.ck = (STATS.ck || 0) + 1; STATS.ckB = (STATS.ckB || 0) + u.length;
  })().catch(e => { console.warn(e); ckFail(LY); }).finally(() => t.pend.delete(k));
  t.pend.set(k, p); return p;
}
function ckSpread(LY, k, from) { // gửi gói đã giải (từ mảng tọa độ của luồng chính) cho các luồng phụ chưa có
  const vd = LY.vd, c = LY.tile.ck[k], n1 = (c[5] - c[4]) * 2; let a = null;
  for (const W of VW.w) if (W !== from && !W.dead && W.sent && W.sent.has(LY.id)) {
    if (!a) { a = new Float32Array(n1 + (c[7] - c[6]) * 2); a.set(vd.C.subarray(c[4] * 2, c[5] * 2)); a.set(vd.C.subarray(c[6] * 2, c[7] * 2), n1); }
    W.w.postMessage({ t: 'ck', id: LY.id, k, o1: c[4] * 2, o2: c[6] * 2, n1, a });
  }
  vd.ckW[k] = 1;
}
function ckMain(LY, k) {
  const vd = LY.vd, u = vd.ckRaw.get(k); if (!u || vd.ckOk[k]) return; vd.ckRaw.delete(k);
  const c = LY.tile.ck[k], n1 = (c[5] - c[4]) * 2, a = new Float32Array(n1 + (c[7] - c[6]) * 2); ckDecode(u, a);
  vd.C.set(a.subarray(0, n1), c[4] * 2); vd.C.set(a.subarray(n1), c[6] * 2); vd.ckOk[k] = 1;
}
function ckIdle(LY) {
  if (LY._ckIdle) return; LY._ckIdle = 1;
  const run = dl => { LY._ckIdle = 0; const vd = LY.vd; if (!vd || !vd.ckRaw) return;
    for (const k of [...vd.ckRaw.keys()]) { ckMain(LY, k); if (!dl || !dl.timeRemaining || dl.timeRemaining() < 6) break; }
    if (vd.ckRaw.size) ckIdle(LY); };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 300);
}
// gói tọa độ tải lỗi: vẽ lại lớp sau 1,5 s, 3 s, 6 s… (tối đa 6 lần) để tải lại gói thiếu, khỏi bị mất nửa lớp
function ckFail(LY) {
  freshCheck(false);   // gói không mở được: có thể trang đang mở là bản cũ, lớp đã dựng lại khóa mới
  LY._ckFail = (LY._ckFail || 0) + 1; if (LY._ckRetry || (LY._ckTry || 0) >= 6) return;
  const d = Math.min(15000, 1500 * 2 ** (LY._ckTry || 0)); LY._ckTry = (LY._ckTry || 0) + 1;
  LY._ckRetry = setTimeout(() => { LY._ckRetry = 0; if (LY.gl && LY.visible) LY.gl.redraw(); }, d);
}
// các gói còn thiếu để vẽ (main=false: luồng phụ có là đủ) / tra cứu (main=true: luồng chính phải giải xong) trong khung [x0,y0,x1,y1]
function ckNeed(LY, x0, y0, x1, y1, main) {
  const vd = LY.vd, need = new Set(), hid = vd.hidden; main = main || !VW.w.some(W => !W.dead); const F = main ? vd.ckOk : vd.ckW;
  for (const id of vd.idxP.search(x0, y0, x1, y1)) { const k = vd.pCk[id]; if (!F[k] && !hid[vd.pLayer[id]]) need.add(k); }
  for (const id of vd.idxL.search(x0, y0, x1, y1)) { const k = vd.lCk[id]; if (!F[k] && !hid[vd.lLayer[id]]) need.add(k); }
  if (!need.size) return null;
  if (!main) return Promise.all([...need].map(k => ckLoad(LY, k)));
  const ps = []; for (const k of need) { if (vd.ckW[k]) ckMain(LY, k); else ps.push((ckLoad(LY, k) || Promise.resolve()).then(() => ckMain(LY, k))); }
  return ps.length ? Promise.all(ps) : null;
}
// ảnh tổng quan dựng sẵn đúng kiểu hiển thị mặc định; đổi cách hiển thị thì vẽ trực tiếp
function ovrCheck(LY) {
  const o = LY.tile && LY.tile.ovr && LY.tile.ovr.opt; if (!o || lfOpt(LY)) return (LY._ovr = false);   // đang lọc loại đất: vẽ trực tiếp
  // lớp triện (ký hiệu ô đất) ở zoom ảnh tổng quan (≤ 14) chỉ là chấm nhỏ: bật/tắt triện vẫn dùng ảnh tổng quan cho nhanh
  const h = LY.vd.hidden, tr = LY._trI || (LY._trI = new Set(LY.vd.layers.filter(l => l.n.startsWith('Triện · ')).map(l => l.i)));
  const same = o.hidden.length === h.length && o.hidden.every((v, i) => !!v === !!h[i] || tr.has(i));
  return (LY._ovr = same && (LY.hatchMode || 'cad') === o.mode && Math.abs((LY.fillA || 0) - (o.fillA || 0)) < 1e-6 && !!LY.showText === !!o.text);
}
/* Lúc mở trang: tải luôn các gói ảnh tổng quan của khung nhìn đầu, cùng lúc với chỉ mục lớp (trước đây phải chờ chỉ mục xong mới tải) */
function prefetchOvr(c) {
  const o = c.ovr; if (!o || !NET) return;
  const st = store.get('lay:' + c.id); if (!(st && st.visible != null ? st.visible : c.visible !== false)) return;
  const z = Math.round(map.getZoom()); if (z < o.z0 || z > o.z1) return;
  const b = map.getPixelBounds(), g = (o.gz && o.gz[z]) || o.g || 8, seen = new Set(), has = o.packs && o.packs[z] ? new Set(o.packs[z]) : null;
  if (!has) return;
  for (let x = Math.floor(b.min.x / 256); x <= Math.floor(b.max.x / 256); x++)
    for (let y = Math.floor(b.min.y / 256); y <= Math.floor(b.max.y / 256); y++) {
      const k = Math.floor(x / g) + '_' + Math.floor(y / g); if (seen.has(k) || !has.has(k)) continue; seen.add(k);
      getPack(`${c.dir}/${ovrDir(o)}/${z}/p${k}.${o.pext || 'bin'}`);
    }
}
/* Xem trước: hiện ngay ảnh tổng quan của lớp (gói đã tải trước) trong lúc chỉ mục lớp còn đang tải; lớp thật vẽ xong thì bỏ */
const PREV = new Map();
function previewOvr(c) {
  const o = c.ovr; if (!o || !NET || !o.packs) return;
  const st = store.get('lay:' + c.id); if (!(st && st.visible != null ? st.visible : c.visible !== false)) return;
  const op = st && st.opacity != null ? st.opacity : (c.opacity != null ? c.opacity : 0.85), sets = {};
  for (const z in o.packs) sets[z] = new Set(o.packs[z]);
  const G = L.GridLayer.extend({ createTile(co, done) {
    const img = document.createElement('img'); img.alt = ''; const z = co.z, g = (o.gz && o.gz[z]) || o.g || 8, pk = Math.floor(co.x / g) + '_' + Math.floor(co.y / g);
    if (z < o.z0 || z > o.z1 || !sets[z] || !sets[z].has(pk)) { setTimeout(() => done(null, img)); return img; }
    const pr = getPack(`${c.dir}/${ovrDir(o)}/${z}/p${pk}.${o.pext || 'bin'}`);
    const go = () => { const bl = pr.ok && pr.tiles.get(co.x + '_' + co.y); if (!bl) { done(null, img); return; }
      img.onload = img.onerror = () => { URL.revokeObjectURL(img.src); done(null, img); }; img.src = URL.createObjectURL(bl); };
    if (pr.ok || pr.err) go(); else pr.p.then(go);
    return img;
  } });
  const gl = new G({ tileSize: 256, pane: 'plan', opacity: op, zIndex: c.z || 1, updateWhenZooming: false, updateWhenIdle: true, keepBuffer: 1, maxZoom: 22 }).addTo(map);
  PREV.set(c.id, gl);
}
function dropPreview(id, LY) {
  const gl = PREV.get(id); if (!gl) return; PREV.delete(id);
  const rm = () => { if (map.hasLayer(gl)) map.removeLayer(gl); };
  if (LY && LY.gl && LY.visible) { LY.gl.once('load', () => setTimeout(rm, 60)); setTimeout(rm, 4000); } else rm();
}
/* Ảnh tổng quan (AVIF): giải mã thẳng về đúng cỡ ô màn hình (ảnh gốc 512 px; màn hình thường chỉ cần 256 px — ô nhỏ hơn
   thì trình duyệt ghép nhẹ hơn 4 lần) và giữ bản đã giải trong bộ nhớ đệm ô: zoom ra vào lại không phải giải mã AVIF lần nữa. */
const OVR_W = Math.round(256 * Math.min(DPR, 2));
// màn hình thường (tỉ lệ điểm ảnh ≤ 1,3) dùng bộ ảnh tổng quan 256 px (thư mục o1) nếu lớp có: tải ít hơn ~2,5 lần, giải mã nhanh gấp 4
const OVR_SMALL = DPR <= 1.3;
function ovrDir(o) { return o && o.o1 && OVR_SMALL ? 'o1' : 'o'; }
function ovrUrl(LY, z, x, y, g) { return `${LY.tile.base}/${LY.tile.odir || 'o'}/${z}/p${Math.floor(x / g)}_${Math.floor(y / g)}.${NET ? LY.tile.pext : 'js'}`; }
function ovrDecode(bl, small) { return (OVR_W >= 512 || small ? createImageBitmap(bl) : createImageBitmap(bl, { resizeWidth: OVR_W, resizeHeight: OVR_W, resizeQuality: 'medium' }).catch(() => createImageBitmap(bl))).then(toGpu); }
function runOvr(LY, j, fin) {
  const t = LY.tile.ovr, { x, y, z } = j.coords, key = x + '_' + y;
  if (!t.sets[z] || !t.sets[z].has(key)) { fin(); return; }
  const ck = 'o|' + tcKey(LY, j.coords), hit = tcGet(ck);
  const show = b => { if (BR) showBmp(j, b); else if (!j.dead) { j.t.getContext('2d').drawImage(b, 0, 0, j.t.width, j.t.height); b.close && b.close(); } fin(); };
  if (hit) { STATS.ohit = (STATS.ohit || 0) + 1; createImageBitmap(hit).then(show, () => fin()); return; }
  const fl = INFL.get(ck); if (fl && !j._ow) { j._ow = 1; fl.then(() => { if (!j.dead) runOvr(LY, j, fin); }); return; }   // đang được giải mã sẵn: chờ lấy từ bộ nhớ đệm
  const g = (t.gz && t.gz[z]) || t.g || 8, pr = getPack(ovrUrl(LY, z, x, y, g));
  const go = () => {
    const bl = pr.ok && pr.tiles.get(key); if (!bl || j.dead) { fin(); return; }
    ovrDecode(bl, LY.tile.odir === 'o1').then(async b => { let cp = null; try { cp = await createImageBitmap(b); } catch (e) { /* không chép được */ } if (cp) tcPut(ck, cp); show(b); }, () => fin());
  };
  if (pr.ok || pr.err) go(); else pr.p.then(go);
}

/* ---------- Bộ nhớ đệm ô CAD đã vẽ (zoom ra rồi vào lại hiện ngay, không vẽ lại) ---------- */
// bộ nhớ đệm đủ chứa ô của khung nhìn hiện tại và hai bậc zoom kề (vẽ sẵn lúc rảnh); điện thoại, máy ít RAM thì nhỏ hơn
const MEM = navigator.deviceMemory || (MOBILE ? 4 : 8);
// máy tính RAM ≥ 8 GB: đủ chỗ cho cả các khung nhìn vẽ đón đầu quanh con trỏ (112–224 MB tùy độ nét màn hình; ô đang hiện dùng chung vùng nhớ, không tính hai lần)
const TC = { m: new Map(), px: 0, max: (SAFE ? 4e6 : IOS ? 6e6 : MEM <= 4 ? 8e6 : MOBILE ? 14e6 : MEM < 8 ? 20e6 : 56e6) * Math.min(DPR, 2) / 2 };
function tcKey(LY, co) { return LY.id + '|' + (LY.ver || 0) + '|' + co.z + '/' + co.x + '/' + co.y; }
function tcGet(k) { const v = TC.m.get(k); if (v) { TC.m.delete(k); TC.m.set(k, v); } return v; }
function tcPut(k, bmp) {
  const old = TC.m.get(k); if (old) { TC.m.delete(k); TC.px -= old.width * old.height; old.close && old.close(); }
  TC.m.set(k, bmp); TC.px += bmp.width * bmp.height;
  for (const [kk, v] of TC.m) { if (TC.px <= TC.max) break; TC.m.delete(kk); TC.px -= v.width * v.height; v.close && v.close(); }
}
/* ---------- Vẽ sẵn lúc rảnh, vẽ đón đầu lúc đang cuộn / kéo ----------
   Ô của khung nhìn SẮP TỚI được luồng phụ vẽ trước vào bộ nhớ đệm (không tạo ô trên trang, luồng chính gần như không tốn gì):
   · lúc rảnh: cuộn 1–2 nấc vào/ra QUANH CON TRỎ CHUỘT (cuộn phóng theo chuột, không theo tâm khung), một vòng ô quanh khung để kéo ngắn,
     và hai bậc thấp hơn để dựng nền rộng lúc thu nhỏ;
   · đang cuộn: ngừng tay 45 ms là vẽ luôn khung nhìn đích, chưa cần đợi bản đồ trượt xong; đang kéo: vẽ vùng đang kéo tới.
   Mỗi luồng phụ chỉ nhận 1 ô loại này, luôn nhường ô thật; ô thật trùng với ô đang vẽ đón đầu thì chờ lấy kết quả, không vẽ hai lần. */
const WARM = { gen: 0, anc: 0, t: 0, run: false };
const INFL = new Map();   // ô đang được vẽ / giải mã: khóa bộ nhớ đệm → Promise xong việc
const AHEAD_ON = !COARSE && !SAFE && !IOS;   // theo chuột, đón đầu: chỉ máy tính (điện thoại bộ nhớ đệm nhỏ)
let MXY = null;                              // vị trí chuột trên bản đồ (tọa độ cửa sổ) — tâm phóng của lần cuộn tới
map.on('movestart zoomstart', () => { WARM.gen++; clearTimeout(WARM.t); });
map.on('moveend', () => warmSoon(450));
function warmSoon(ms) { clearTimeout(WARM.t); WARM.t = setTimeout(warmRun, ms || 300); }
const realWait = () => Q.some(j => !j.dead);
const xyzUrl = (X, co) => `${X.dir}/${co.z}/p${Math.floor(co.x / X.g)}_${Math.floor(co.y / X.g)}.${NET ? 'bin' : 'js'}`;
// Các ô mà khung nhìn (tâm c, mức zoom) cần ở từng lớp đang bật — tính như Leaflet; pad: nới thêm (điểm ảnh ở bậc ô), w: hệ số ưu tiên (nhỏ = trước)
function viewTiles(c, zoom, pad, w, out, seen) {
  const sz = map.getSize();
  for (const LY of layers) {
    if (!LY.visible || !LY.gl || !LY.gl._map) continue;
    if (LY.kind === 'vector' ? !(LY.vd && vwReady(LY)) : !(LY.xyz && LY.xyz.sets)) continue;
    const o = LY.gl.options, zr = Math.round(zoom); if (zr > o.maxZoom || zr < o.minZoom) continue;
    const z = LY.gl._clampZoom(zr), sc = map.getZoomScale(zoom, z), pc = map.project(c, z), hx = sz.x / (2 * sc) + pad, hy = sz.y / (2 * sc) + pad;
    const x0 = Math.floor((pc.x - hx) / 256), x1 = Math.ceil((pc.x + hx) / 256) - 1, y0 = Math.max(0, Math.floor((pc.y - hy) / 256)), y1 = Math.min(2 ** z - 1, Math.ceil((pc.y + hy) / 256) - 1);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 600) continue;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      if (LY.kind === 'vector' && blankTile(LY, { x, y, z })) continue;
      const k = LY.id + '/' + z + '/' + x + '/' + y, d = ((x + 0.5 - pc.x / 256) ** 2 + (y + 0.5 - pc.y / 256) ** 2 + 0.5) * w, old = seen.get(k);
      if (old) { if (d < old.d) old.d = d; continue; }
      const it = { LY, co: { x, y, z }, d }; seen.set(k, it); out.push(it);
    }
  }
}
// ô còn phải chuẩn bị: chưa có trong bộ nhớ đệm và không phải ô đang hiện trên bản đồ
function warmNeed(it) {
  const LY = it.LY, co = it.co, kxy = co.x + '_' + co.y;
  if (LY.xyz) { const X = LY.xyz; return !!(X.sets[co.z] && X.sets[co.z].has(kxy)) && !PK.has(xyzUrl(X, co)); }
  const t = LY.gl._tiles && LY.gl._tiles[co.x + ':' + co.y + ':' + co.z]; if (t && t.loaded) return false;
  const ovr = LY._ovr && LY.tile && LY.tile.ovr && co.z <= LY.tile.ovr.z1 ? LY.tile.ovr : null;
  if (ovr) return !!(ovr.sets[co.z] && ovr.sets[co.z].has(kxy)) && !TC.m.has('o|' + tcKey(LY, co));
  return !TC.m.has(tcKey(LY, co));
}
function warmList() {
  const z0 = map.getZoom(), sz = map.getSize(), half = sz.divideBy(2), ctr = map.getCenter(), zs = map.options.zoomSnap || 0.25, zr = Math.round(z0);
  const out = [], seen = new Map(), add = (c, z, pad, w) => viewTiles(c, z, pad, w, out, seen);
  if (AHEAD_ON) {
    // đích của 1–2 nấc cuộn: giữ nguyên điểm dưới con trỏ (như SmoothWheel._center); chuột ngoài bản đồ thì lấy tâm khung
    let A = half; if (MXY) { try { const p = map.mouseEventToContainerPoint({ clientX: MXY[0], clientY: MXY[1] }); if (p.x >= 0 && p.y >= 0 && p.x <= sz.x && p.y <= sz.y) A = p; } catch (e) { /* lấy tâm */ } }
    const anchor = map.containerPointToLatLng(A), dl = A.subtract(half);
    const dest = dz => { const z = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round((z0 + dz) / zs) * zs)); return [map.unproject(map.project(anchor, z).subtract(dl), z), z]; };
    let d = dest(0.55); if (d[1] !== z0) add(d[0], d[1], 0, 1);       // cuộn 1 nấc vào
    add(ctr, z0, 256, 1.5);                                            // kéo một đoạn ngắn
    d = dest(-0.55); if (d[1] !== z0) add(d[0], d[1], 0, 1.5);        // 1 nấc ra
    d = dest(1.1); if (d[1] !== z0) add(d[0], d[1], 0, 2.2);          // 2 nấc vào
    d = dest(-1.1); if (d[1] !== z0) add(d[0], d[1], 0, 2.5);         // 2 nấc ra
  } else {
    add(ctr, z0, 128, 0.5);   // điện thoại: một vòng quanh khung đang xem, kéo tới là có ngay
    if (zr + 1 <= map.getMaxZoom()) add(ctr, zr + 1, 0, 1);
  }
  // hai bậc thấp hơn quanh tâm khung: thu nhỏ hiện ngay, và là nguồn dựng nền rộng (snapBackdrop)
  if (zr - 1 >= map.getMinZoom()) add(ctr, zr - 1, 256, AHEAD_ON ? 3 : 2);
  if (zr - 2 >= map.getMinZoom()) add(ctr, zr - 2, 256, 6);
  return out.filter(warmNeed).sort((a, b) => a.d - b.d);
}
// Chuẩn bị một ô vào bộ nhớ đệm; trả về số điểm ảnh đã thêm. alive(): còn cần không (bản đồ chưa đi chỗ khác)
async function warmOne(LY, co, alive) {
  if (!LY.visible) return 0;
  const kxy = co.x + '_' + co.y;
  if (LY.xyz) { getPack(xyzUrl(LY.xyz, co), LY.xyz.type); return 0; }   // lớp ảnh: tải sẵn gói ảnh (giải mã nhanh, làm lúc hiện)
  if (LY.kind !== 'vector' || !LY.vd) return 0;
  const ovr = LY._ovr && LY.tile && LY.tile.ovr && co.z <= LY.tile.ovr.z1 ? LY.tile.ovr : null;
  if (ovr) {   // bậc dùng ảnh tổng quan dựng sẵn: tải gói, giải mã sẵn
    const ck = 'o|' + tcKey(LY, co); if (TC.m.has(ck) || INFL.has(ck)) return 0;
    let done; INFL.set(ck, new Promise(r => { done = r; }));
    try {
      const pr = getPack(ovrUrl(LY, co.z, co.x, co.y, (ovr.gz && ovr.gz[co.z]) || ovr.g || 8)); if (!pr.ok && !pr.err) await pr.p;
      const bl = alive() && pr.ok && pr.tiles.get(kxy); if (!bl || TC.m.has(ck)) return 0;
      const b = await ovrDecode(bl, LY.tile.odir === 'o1');
      if (LY.visible && !TC.m.has(ck)) { tcPut(ck, b); return b.width * b.height; }
      b.close && b.close(); return 0;
    } catch (e) { return 0; } finally { INFL.delete(ck); done(); }
  }
  const key = tcKey(LY, co); if (TC.m.has(key) || INFL.has(key) || tileEmpty(LY, co)) return 0;
  const T = txOf(LY, co), B = T.bbox;
  if (LY.tile) { const pd = 8 * (B[2] - B[0]) / 256, f0 = LY._ckFail || 0, p = ckNeed(LY, B[0] - pd, B[1] - pd, B[2] + pd, B[3] + pd); if (p) { await p; if ((LY._ckFail || 0) !== f0) return 0; } }
  // chỉ dùng luồng phụ đang rảnh hẳn, luôn nhường ô thật
  while (alive() && !realWait() && !VW.w.some(W => !W.dead && W.ready.has(LY.id) && W.busy === 0)) await new Promise(r => setTimeout(r, 30));
  if (!alive() || realWait() || !LY.visible || !LY.vd || TC.m.has(key) || INFL.has(key)) return 0;
  const ver = LY.ver, run = vwRun(LY, T, vecOpt(LY)); INFL.set(key, run);
  try {
    const bmp = await run; if (!bmp) return 0;
    if (LY.ver === ver && LY.visible) { tcPut(key, bmp); return bmp.width * bmp.height; }
    bmp.close && bmp.close(); return 0;
  } finally { if (INFL.get(key) === run) INFL.delete(key); kick(); }
}
// chạy song song (mỗi luồng phụ một ô); dừng khi alive() sai, có ô thật đang chờ, hoặc đã thêm đủ cap điểm ảnh
function warmGo(list, alive, cap) {
  let px = 0;
  const step = async () => { while (list.length && alive() && !realWait() && px < cap) { const it = list.shift(); try { px += await warmOne(it.LY, it.co, alive); } catch (e) { console.warn(e); } } };
  return Promise.all(VW.w.filter(W => !W.dead).map(step));
}
async function warmRun() {
  if (WARM.run || (M3.on && M3.map)) return;
  if (realWait() || map._qhWheel || (map.dragging && map.dragging.moving())) { warmSoon(400); return; }
  const gen = WARM.gen, anc = WARM.anc, list = warmList(); bpIdle(gen);
  if (!list.length) { setTimeout(() => bdPrebuild(), 200); return; }
  setTimeout(() => { if (gen === WARM.gen) bdPrebuild(true); }, 50);
  WARM.run = true;
  try { await warmGo(list, () => gen === WARM.gen && anc === WARM.anc, TC.max * 0.55); } catch (e) { console.warn(e); }
  WARM.run = false;
  if (gen !== WARM.gen) warmSoon(450); else if (anc !== WARM.anc) warmSoon(60); else setTimeout(() => bdPrebuild(), 200);
}
/* Đón đầu: vẽ ngay các khung nhìn sắp tới (đích của lần cuộn, chỗ đang kéo tới). Gọi lại thì danh sách mới thay danh sách cũ. */
const AHEAD = { tok: 0 };
function aheadStop() { AHEAD.tok++; }
function aheadGo(views) {   // views: [[tâm, mức zoom, lề, hệ số]…]
  if (!AHEAD_ON || (M3.on && M3.map) || !VW.w.length) return;
  const tok = ++AHEAD.tok, out = [], seen = new Map();
  for (const v of views) viewTiles(v[0], v[1], v[2] || 0, v[3] || 1, out, seen);
  const list = out.filter(warmNeed).sort((a, b) => a.d - b.d); if (!list.length) return;
  STATS.ahead = (STATS.ahead || 0) + list.length;
  warmGo(list, () => tok === AHEAD.tok, TC.max * 0.5).catch(e => console.warn(e));
}
if (AHEAD_ON) {   // chuột dừng ở chỗ mới (cách chỗ cũ > 160 px): vẽ sẵn lại theo chỗ đó
  const el = map.getContainer(); let last = null, tm = 0;
  el.addEventListener('mousemove', e => {
    MXY = [e.clientX, e.clientY];
    if (last && Math.abs(MXY[0] - last[0]) + Math.abs(MXY[1] - last[1]) < 160) return;
    clearTimeout(tm); tm = setTimeout(() => { if (!MXY || map._qhWheel || (map.dragging && map.dragging.moving())) return; last = MXY; WARM.anc++; if (!WARM.run) warmSoon(40); }, 180);
  }, { passive: true });
  el.addEventListener('mouseleave', () => { MXY = null; });
}
function tcDrop(id) { for (const [k, v] of TC.m) if (k.startsWith(id + '|')) { TC.m.delete(k); TC.px -= v.width * v.height; v.close && v.close(); } }

/* ---------- Luồng phụ vẽ lớp CAD (Web Worker + OffscreenCanvas) ---------- */
const VW = { w: [], seq: 0, cb: new Map() };
function vwMain() {
  const D = {};
  // dùng lại một khung vẽ cho mọi ô (tạo khung mới cho từng ô thì Safari giữ lại khung cũ rất lâu, dồn hàng trăm MB); đặt lại cỡ là xóa sạch hình và trạng thái vẽ
  let CV = null; const canvas = w => { if (CV) CV.width = CV.height = w; else CV = new OffscreenCanvas(w, w); return CV; };
  const ctx2d = (cv, px) => cv.getContext('2d', px ? { willReadFrequently: true } : undefined);
  self.onmessage = e => {
    const m = e.data;
    if (m.t === 'init') { const v = m.vd; for (const k of ['idxP', 'idxL', 'idxT']) Object.setPrototypeOf(v[k], RIndex.prototype); if (!v.C) v.C = new Float32Array(v.Clen); D[m.id] = v; self.postMessage({ t: 'ready', id: m.id }); }
    else if (m.t === 'hid') { if (D[m.id]) D[m.id].hidden = m.hidden; }
    else if (m.t === 'ckz') { const v = D[m.id]; if (v) { const a = new Float32Array(m.n); ckDecode(m.u, a); v.C.set(a.subarray(0, m.n1), m.o1); v.C.set(a.subarray(m.n1), m.o2); v.ckOk[m.k] = 1; if (m.back) self.postMessage({ t: 'ckd', id: m.id, k: m.k, a }, [a.buffer]); } }
    else if (m.t === 'ck') { const v = D[m.id]; if (v) { v.C.set(m.a.subarray(0, m.n1), m.o1); v.C.set(m.a.subarray(m.n1), m.o2); v.ckOk[m.k] = 1; } }
    else if (m.t === 'drop') delete D[m.id];
    else if (m.t === 'rinit') { D[m.id] = { R: m.R }; if (m.R.max) RB.max = m.R.max; self.postMessage({ t: 'ready', id: m.id }); }
    else if (m.t === 'rjob') {
      // lớp ảnh: giải mã ô ảnh, ghép theo lưới VN-2000 vào ô bản đồ — làm hết ở luồng phụ, luồng chính chỉ nhận ảnh xong
      (async () => {
        let bmp = null, err = null;
        try {
          const R = D[m.id] && D[m.id].R; if (!R) throw new Error('chưa có dữ liệu ảnh');
          const bms = await Promise.all(m.list.map(it => rbGet(it[2], it[3])));
          try { const cv = new OffscreenCanvas(m.W, m.W); drawPyr(cv.getContext('2d', R.opaque ? { willReadFrequently: true } : undefined), R, m.T, m.S, m.list, bms); bmp = cv.transferToImageBitmap(); }
          finally { for (const it of m.list) rbUnpin(it[2]); rbTrim(); }
        } catch (x) { err = String((x && x.message) || x); }
        self.postMessage({ t: 'done', n: m.n, bmp, err }, bmp ? [bmp] : []);
      })();
    }
    else if (m.t === 'warm') { try { const vd = D[m.id]; if (vd) { const cv = canvas(m.W); drawVector(ctx2d(cv, m.px), vd, m.T, m.o); if (!m.px) cv.transferToImageBitmap().close(); } } catch (x) { /* chỉ để làm nóng */ } }
    else if (m.t === 'job') {
      let bmp = null, err = null;
      const t0 = performance.now();
      try { const vd = D[m.id]; if (!vd) throw new Error('chưa có dữ liệu'); const cv = canvas(m.W), c = ctx2d(cv, m.px); drawVector(c, vd, m.T, m.o);
        if (m.px) { const b = c.getImageData(0, 0, m.W, m.W).data.buffer; self.postMessage({ t: 'done', n: m.n, buf: b, W: m.W, dt: performance.now() - t0 }, [b]); return; }
        bmp = cv.transferToImageBitmap(); }
      catch (x) { err = String((x && x.message) || x); }
      self.postMessage({ t: 'done', n: m.n, bmp, err, dt: performance.now() - t0 }, bmp ? [bmp] : []);
    }
  };
}
/* bộ nhớ đệm ảnh đã giải mã trong luồng phụ (lớp ảnh) */
const RB = { m: new Map(), px: 0, max: 16e6 };
function rbGet(k, blob) {
  let r = RB.m.get(k);
  if (r) { RB.m.delete(k); RB.m.set(k, r); r.pin++; return r.p; }
  r = { pin: 1, img: null, px: 0 };
  r.p = createImageBitmap(blob).then(b => { r.img = b; r.px = b.width * b.height; RB.px += r.px; return b; }, () => null);
  RB.m.set(k, r); return r.p;
}
function rbUnpin(k) { const r = RB.m.get(k); if (r && r.pin > 0) r.pin--; }
function rbTrim() {
  for (const [k, r] of RB.m) {
    if (RB.px <= RB.max) break;
    if (r.pin || !r.img) continue;
    RB.m.delete(k); RB.px -= r.px; try { r.img.close(); } catch (e) { /* đã giải phóng */ }
  }
}
function drawPyr(ctx, R, T, S, list, bms) {
  const { a, b, c, d, e, f } = T;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  list.forEach(([i, j], q) => {
    const img = bms[q]; if (!img) return;
    const W = img.width, H = img.height, px = S / W;
    const X = R.x0 + i * S, Y = R.y0 + (j + 1) * S;  // góc trên trái của ô
    const Au = DPR * a * px, Bu = DPR * b * px, Av = -DPR * c * px, Bv = -DPR * d * px;
    ctx.setTransform(Au, Bu, Av, Bv, DPR * (a * X + c * Y + e), DPR * (b * X + d * Y + f));
    const du = 0.6 / (Math.hypot(Au, Bu) || 1), dv = 0.6 / (Math.hypot(Av, Bv) || 1);
    try { ctx.drawImage(img, 0, 0, W, H, -du, -dv, W + 2 * du, H + 2 * dv); } catch (x) { /* ảnh vừa bị giải phóng */ }
  });
  const M = R.mask;
  if (M && M.img) {
    const rx = (M.x1 - M.x0) / M.w, ry = (M.y1 - M.y0) / M.h;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.setTransform(DPR * a * rx, DPR * b * rx, -DPR * c * ry, -DPR * d * ry, DPR * (a * M.x0 + c * M.y1 + e), DPR * (b * M.x0 + d * M.y1 + f));
    ctx.drawImage(M.img, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (R.opaque) whiteToAlpha(ctx);
}
/* Máy tính: luồng phụ vẽ ô bằng CPU (canvas không tăng tốc). Đo trên máy thật (RTX 3060 Ti, 12 luồng CPU, 12/2026): vẽ bằng card đồ họa thì hàng nghìn nét,
   hatch dồn vào đúng chỗ trình duyệt dùng để ghép hình lên màn hình → màn hình đứng 260–660 ms mỗi lần đổi bậc zoom; vẽ bằng CPU còn 20–40 ms, ô ra cũng nhanh hơn. */
const CPUD = !COARSE;
function vwSource() {
  const fns = [ckDecode, hilbert, RIndex, rgba, hex, lum, canvasDash, drawVector, buildSym, patTint, famCanvas, drawPattern, drawPatternLines, lblPick, vongPick, drawTexts, dotOnly, rbGet, rbUnpin, rbTrim, drawPyr, whiteToAlpha];
  return `'use strict';${CPUD ? "{const g=OffscreenCanvas.prototype.getContext;OffscreenCanvas.prototype.getContext=function(t,o){return g.call(this,t,t==='2d'?Object.assign({willReadFrequently:true},o):o)}}" : ''}const DPR=${DPR},PAT_MIN=${PAT_MIN},PAT_LW=${PAT_LW},PATC=new Map(),SANS=${JSON.stringify(SANS)},SERIF=${JSON.stringify(SERIF)};const colCache=new Map(),RB={m:new Map(),px:0,max:16e6};\n` + fns.map(f => f.toString()).join('\n') + `\n(${vwMain.toString()})();`;
}
function vwInit() {
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return;
    const t = new OffscreenCanvas(2, 2).getContext('2d'); if (!t || typeof t.fillText !== 'function' || typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function') return;
    /* Số luồng vẽ theo sức máy người xem: chừa 1 nhân cho luồng chính (kéo, phóng bản đồ), còn lại vẽ ô song song.
       RAM ít thì ít luồng hơn (mỗi luồng giữ một bản tọa độ vùng đã xem). Điện thoại báo "4 GB" (thực tế 4–6 GB) trước chỉ
       1 luồng, nay 2–3 luồng; máy tính nhiều nhân (≥ 12 luồng) được 6 luồng. Mỗi luồng không còn nhận bản chép 40 MB như trước. */
    const cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || (COARSE ? 4 : 8);   // Firefox, Safari không báo RAM
    const cap = SAFE || IOS ? 1 : mem <= 2 ? 1 : mem <= 4 ? 2 : cores >= 12 ? 6 : 4;
    const n = Math.max(1, Math.min(cap, cores - 1));
    const url = URL.createObjectURL(new Blob([vwSource()], { type: 'text/javascript' }));
    for (let i = 0; i < n; i++) {
      const W = { w: new Worker(url), busy: 0, ready: new Set(), dead: false };
      W.w.onmessage = e => vwMsg(W, e.data);
      W.w.onerror = ev => { ev.preventDefault && ev.preventDefault(); vwKill(W); };
      VW.w.push(W);
    }
  } catch (e) { VW.w.forEach(vwKill); VW.w = []; }
}
function vwKill(W) {
  if (W.dead) return; W.dead = true; W.ready.clear(); try { W.w.terminate(); } catch (e) { /* đã dừng */ }
  for (const [n, c] of VW.cb) if (c.W === W) { VW.cb.delete(n); c.res(null); }
  kick();
}
function vwMsg(W, m) {
  if (m.t === 'ready') { W.ready.add(m.id); kick(); vwWarm(W, m.id); return; }
  if (m.t === 'ckd') { // gói tọa độ luồng phụ đã giải hộ: luồng chính nhận, chép cho các luồng phụ khác
    const LY = layers.find(l => l.id === m.id), vd = LY && LY.vd; if (!vd || !vd.ckOk) return;
    if (!vd.ckOk[m.k]) { const c = LY.tile.ck[m.k], n1 = (c[5] - c[4]) * 2; vd.C.set(m.a.subarray(0, n1), c[4] * 2); vd.C.set(m.a.subarray(n1), c[6] * 2); vd.ckOk[m.k] = 1; vd.ckRaw.delete(m.k); }
    ckSpread(LY, m.k, W); const r = vd.ckWait.get(m.k); if (r) { vd.ckWait.delete(m.k); r(); } return;
  }
  if (m.t === 'done') { const c = VW.cb.get(m.n); if (!c) return; VW.cb.delete(m.n); W.busy--; STATS.drawMs = (STATS.drawMs || 0) + (m.dt || 0); if (m.err) console.warn('Luồng phụ:', m.err); c.res(m.buf ? vwCanvas(m.buf, m.W) : m.bmp ? (c.raw ? m.bmp : toGpu(m.bmp)) : null); }
}
// điểm ảnh từ luồng phụ (Safari) → canvas; có close() như ImageBitmap để bộ nhớ đệm trả lại bộ nhớ
function vwCanvas(buf, W) {
  const c = document.createElement('canvas'); c.width = c.height = W;
  c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(new Uint8ClampedArray(buf), W, W), 0, 0);
  c.close = () => { c.width = c.height = 0; }; return c;
}
/* Làm nóng luồng vẽ: luồng mới chạy mã vẽ lần đầu thì chậm gấp 2–3 lần (trình duyệt chưa tối ưu mã). Lúc rảnh cho mỗi luồng
   vẽ thử một ô (bỏ kết quả) để lần phóng to đầu tiên đã vẽ ở tốc độ bình thường. */
function vwWarm(W, id) {
  if (W.warmed || SAFE) return; const LY = layers.find(l => l.id === id); if (!LY || LY.kind !== 'vector' || !LY.vd) return; W.warmed = true;
  const go = () => { try { if (W.dead) return; const z = Math.max(15, Math.round(map.getZoom())), c = map.project(map.getCenter(), z).divideBy(256).floor();
    W.w.postMessage({ t: 'warm', id, px: WKIT, W: 256 * DPR, T: tileXform(LY.crs, LY.vd.ox, LY.vd.oy, { x: c.x, y: c.y, z }), o: vecOpt(LY) }); } catch (e) { /* bỏ qua */ } };
  if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1500);
}
function vwPick(id) { let best = null; for (const W of VW.w) if (!W.dead && W.ready.has(id) && W.busy < 2 && (!best || W.busy < best.busy)) best = W; return best; }
function vwReady(LY) { return VW.w.some(W => !W.dead && W.ready.has(LY.id)); }
function vwFree() { let n = 0; for (const W of VW.w) if (!W.dead && W.ready.size && W.busy < 2) n++; return n; }
function vwRun(LY, T, o) {
  const W = vwPick(LY.id); if (!W) return Promise.resolve(null);
  const n = ++VW.seq; W.busy++;
  const t0 = performance.now();
  return new Promise(res => { VW.cb.set(n, { res: b => { STATS.wkMs = (STATS.wkMs || 0) + performance.now() - t0; res(b); }, W }); W.w.postMessage({ t: 'job', n, id: LY.id, px: WKIT, W: 256 * DPR, T, o }); });
}
function vwAdd(LY) {
  if (!VW.w.length) return; const v = LY.vd;
  // lớp chia gói (QHTT mới nhất ~70 MB tọa độ): không chép cả mảng tọa độ sang từng luồng phụ — luồng phụ tự cấp mảng trống,
  // nhận dần từng gói đã tải (trước đây chép 70 MB × 3–4 luồng ngay lúc mở trang: luồng chính đứng hình, tốn vài trăm MB)
  const tiled = !!(LY.tile && v.ckW);
  // các mảng chỉ mục (ringOff, pLayer, lOff, lColor…) là khung nhìn trên cùng vùng nhớ ~40 MB với mảng tọa độ: gửi khung nhìn
  // là trình duyệt chép cả vùng nhớ đó sang từng luồng phụ (mỗi luồng thêm 40 MB, luồng chính đứng hình lúc mở trang).
  // Lớp chia gói không gửi tọa độ nên tách riêng từng mảng (cả lớp ~2 MB) rồi mới gửi.
  const own = a => (tiled && a && ArrayBuffer.isView(a) && a.buffer.byteLength > a.byteLength + 65536) ? a.slice() : a;
  const vd = { ox: v.ox, oy: v.oy, C: tiled ? null : v.C, Clen: v.C.length, ringOff: own(v.ringOff), pRing: own(v.pRing), pLayer: own(v.pLayer), pColor: own(v.pColor), pPat: own(v.pPat), pBox: own(v.pBox), lOff: own(v.lOff), lBox: own(v.lBox), lColor: own(v.lColor), lW: own(v.lW), lLt: own(v.lLt), lLayer: own(v.lLayer), lZ: own(v.lZ), texts: v.texts, pats: v.pats, lts: v.lts, hidden: v.hidden, idxP: v.idxP, idxL: v.idxL, idxT: v.idxT, ckOk: tiled ? new Uint8Array(v.ckOk.length) : v.ckOk, pCk: own(v.pCk), lCk: own(v.lCk), pRank: own(v.pRank), woL: v.woL, lRank: own(v.lRank) };
  for (const W of VW.w) if (!W.dead) { try { W.w.postMessage({ t: 'init', id: LY.id, vd }); (W.sent || (W.sent = new Set())).add(LY.id); } catch (e) { vwKill(W); } }
  if (tiled) for (let k = 0; k < v.ckW.length; k++) if (v.ckW[k]) { // gói đã tải trước đó: gửi lại
    const c = LY.tile.ck[k], n1 = (c[5] - c[4]) * 2, u = v.ckRaw.get(k);
    if (u && !v.ckOk[k]) ckMain(LY, k);
    { const a = new Float32Array(n1 + (c[7] - c[6]) * 2); a.set(v.C.subarray(c[4] * 2, c[5] * 2)); a.set(v.C.subarray(c[6] * 2, c[7] * 2), n1); vwChunk(LY, k, c, a); }
  }
}
function vwAddRaster(LY) {
  const P = LY.pyr; if (!VW.w.length || !P) return;
  const M = P.mask && P.mask.img;
  if (M && !(typeof ImageBitmap !== 'undefined' && M instanceof ImageBitmap)) return; // mặt nạ không gửi được sang luồng phụ: vẽ ở luồng chính
  const alive = VW.w.filter(W => !W.dead); if (!alive.length) return;
  let h = 0; for (const ch of LY.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const W = alive[h % alive.length];
  const R = { x0: P.x0, y0: P.y0, tm: P.tm, opaque: !!P.opaque, max: BMmax * 0.75, mask: M ? { img: M, x0: P.mask.x0, y0: P.mask.y0, x1: P.mask.x1, y1: P.mask.y1, w: P.mask.w, h: P.mask.h } : null };
  try { W.w.postMessage({ t: 'rinit', id: LY.id, R }); LY._rw = W; } catch (e) { LY._rw = null; }
}
function pyrNeed(LY, co) {
  const P = LY.pyr; const T = tileXform(HN, 0, 0, co); const [x0, y0, x1, y1] = T.bbox;
  const need = 1 / (T.s * DPR);
  let z = need <= P.r0 ? 0 : Math.floor(Math.log2(need / P.r0) + 0.25); z = Math.max(0, Math.min(P.levels.length - 1, z));
  const S = P.tm * 2 ** z, set = P.sets[z], items = [], pend = [];
  const i0 = Math.floor((x0 - P.x0) / S), i1 = Math.floor((x1 - P.x0) / S), j0 = Math.floor((y0 - P.y0) / S), j1 = Math.floor((y1 - P.y0) / S);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const k = i + '_' + j; if (!set.has(k)) continue;
    const pg = (P.gz && P.gz[z]) || P.g, pu = P.pk(z, Math.floor(i / pg), Math.floor(j / pg)), pr = getPack(pu, P.ptype);
    if (!pr.ok && !pr.err) pend.push(pr.p);
    items.push([i, j, k, pu]);
  }
  return { T, S, items, pend };
}
function rasterViaWorker(LY, j, fin) {
  const W = LY._rw, r = pyrNeed(LY, j.coords);
  const go = () => {
    if (j.dead || W.dead) { fin(); kick(); return; }
    const list = [];
    for (const [i, jj, k, pu] of r.items) { const pr = getPack(pu, LY.pyr.ptype); const bl = pr.ok && pr.tiles.get(k); if (bl) list.push([i, jj, pu + '#' + k, bl]); }
    if (!list.length) { fin(); return; }
    const n = ++VW.seq; W.busy++; STATS.wk++;
    VW.cb.set(n, { W, raw: !!j.cap, res: bmp => { if (bmp) showBmp(j, bmp); fin(); kick(); } });
    try { W.w.postMessage({ t: 'rjob', n, id: LY.id, W: 256 * DPR, T: r.T, S: r.S, list }); } catch (e) { VW.cb.delete(n); W.busy--; fin(); }
  };
  if (r.pend.length) Promise.all(r.pend).then(go); else go();
}
function vwChunk(LY, k, c, a) { const n1 = (c[5] - c[4]) * 2; for (const W of VW.w) if (!W.dead) W.w.postMessage({ t: 'ck', id: LY.id, k, o1: c[4] * 2, o2: c[6] * 2, n1, a }); }
function vwSync(LY) { for (const W of VW.w) if (!W.dead) W.w.postMessage({ t: 'hid', id: LY.id, hidden: LY.vd.hidden }); }
function vwDrop(LY) { for (const W of VW.w) if (!W.dead) { W.ready.delete(LY.id); if (W.sent) W.sent.delete(LY.id); W.w.postMessage({ t: 'drop', id: LY.id }); } }

/* ---------- Vẽ lớp vector ---------- */
function vecOpt(LY) { return { fillA: LY.fillA, mode: LY.hatchMode || 'cad', text: !!LY.showText, bg: BG, flt: lfOpt(LY) }; }
function renderVector(LY, ctx, co) { drawVector(ctx, LY.vd, tileXform(LY.crs, LY.vd.ox, LY.vd.oy, co), vecOpt(LY)); }
// Hàm vẽ thuần (không đụng tới DOM/Leaflet) để chạy được cả trong luồng phụ (Web Worker)
function drawVector(ctx, vd, T, o) {
  const RX = o.dpr || DPR; // điểm ảnh thật / điểm ảnh hiển thị (ảnh chú giải dựng nét gấp 3)
  T.dk = Math.min(1, DPR / RX); // ngưỡng bỏ nét đứt / mẫu hatch quá nhỏ tính theo điểm ảnh thật
  const { a, b, c, d, e, f, s } = T; const z = T.z;
  ctx.setTransform(RX, 0, 0, RX, 0, 0);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const [x0, y0, x1, y1] = T.bbox; const pad = 3 / s;
  const C = vd.C, RO = vd.ringOff, PR = vd.pRing, PB = vd.pBox, hid = vd.hidden;
  const fillA = o.fillA, mode = o.mode, tints = new Map();
  // ink7: màu 7 vẽ trắng (nền tối). Riêng ký hiệu có che nền luôn vẽ như bản in (nền trắng, nét đen), giống QHTT trình.
  const dark = o.bg === 'dark'; let ink7 = dark;
  if (vd.woL && !vd.pSym) buildSym(vd);
  const PS = vd.pSym, LS = vd.lSym;
  const c7 = (col, sym) => ink7 && !sym && (col & 0xffffff) === 0x282828 ? (col & 0xff000000) | 0xf2f2f2 : col;
  const CK = vd.ckOk, PCK = vd.pCk, LCK = vd.lCk, PRK = vd.pRank, LRK = vd.lRank;
  const ids = vd.idxP.search(x0 - pad, y0 - pad, x1 + pad, y1 + pad); if (PRK) ids.sort((p, q) => PRK[p] - PRK[q]); else ids.sort((p, q) => p - q);
  const wos = [];
  // lọc loại đất: flt.k[lớp CAD] = 1 là được chọn; phần khác bỏ hẳn (flt.a = 0) hoặc vẽ mờ (độ rõ flt.a)
  const sel = o.flt && o.flt.k, dimA = sel ? o.flt.a : 1; let painted = false;
  const pathPoly = id => {
    ctx.beginPath();
    for (let r = PR[id]; r < PR[id + 1]; r++) {
      const k0 = RO[r], k1 = RO[r + 1];
      let px = a * C[2 * k0] + c * C[2 * k0 + 1] + e, py = b * C[2 * k0] + d * C[2 * k0 + 1] + f;
      ctx.moveTo(px, py);
      for (let k = k0 + 1; k < k1; k++) {
        const X = C[2 * k], Y = C[2 * k + 1];
        const qx = a * X + c * Y + e, qy = b * X + d * Y + f;
        if (Math.abs(qx - px) + Math.abs(qy - py) < 0.5) continue;
        ctx.lineTo(qx, qy); px = qx; py = qy;
      }
      ctx.closePath();
    }
  };
  const drawPoly = (id, keep) => {
    if (hid[vd.pLayer[id]]) return;
    if (CK && !CK[PCK[id]]) return;
    const off = sel && !keep && !sel[vd.pLayer[id]];   // keep: hình bên trong ký hiệu có che nền của mục đang chọn, đi theo ký hiệu
    // ngoài loại đang chọn: ô che nền bỏ hẳn (khỏi khoét lỗ vào loại đang xem); chỉ hiện mà ô này chưa vẽ gì thì không có gì để che
    if (off && (vd.pPat[id] === -2 || (!dimA && !painted))) return;
    const w = (PB[4 * id + 2] - PB[4 * id]) * s, h = (PB[4 * id + 3] - PB[4 * id + 1]) * s;
    if (w < 0.6 && h < 0.6) return;
    pathPoly(id);
    const col = c7(vd.pColor[id], PS && PS[id]), pa = col >>> 24, rgb = col & 0xffffff, pi = vd.pPat[id];
    // hatch vẽ sau che phần hatch vẽ trước nằm dưới nó (không trộn màu, không lộ hatch hiện trạng bên dưới)
    if (!keep) { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fill('evenodd'); ctx.globalCompositeOperation = 'source-over'; }
    if (off) { if (!dimA) return; ctx.globalAlpha = dimA; } else painted = true;   // vùng ngoài loại chọn vẽ sau vẫn che như bản đồ đầy đủ
    if (pi === -2) { ctx.fillStyle = '#fff'; ctx.fill('evenodd'); return true; } // che nền: tô trắng như bản in
    if (pi < 0 || pa) { ctx.fillStyle = rgba(rgb, pa ? Math.min(0.9, pa / 255 + 0.1) : (mode === 'fill' ? fillA : 0.85)); ctx.fill('evenodd'); }
    else if (mode === 'fill') { ctx.fillStyle = rgba(rgb, fillA); ctx.fill('evenodd'); }
    else {
      const defs = vd.pats[pi];
      let tint = tints.get(pi); if (tint === undefined) { tint = patTint(defs, s); tints.set(pi, tint); }
      const al = 1 - (mode === 'mix' ? 0.65 : 1) * (1 - tint);
      if (al > 0.02) { ctx.fillStyle = rgba(rgb, Math.min(0.95, al)); ctx.fill('evenodd'); }
      if (w > 3 || h > 3) drawPattern(ctx, T, vd, defs, id, rgb, mode);
    }
    if (off) ctx.globalAlpha = 1;
  };
  for (const id of ids) if (drawPoly(id) === true && vd.woL) wos.push(id);
  /* đường */
  const lids = vd.idxL.search(x0 - pad, y0 - pad, x1 + pad, y1 + pad); if (LRK) lids.sort((p, q) => LRK[p] - LRK[q]); else lids.sort((p, q) => p - q);
  const LB = vd.lBox; const baseW = z >= 16 ? 1.2 : z >= 14 ? 1 : z >= 12 ? 0.8 : 0.6, pxK = z >= 16 ? 1.5 : z >= 14 ? 1.25 : 1;
  let key = '', open = false;
  const lineOk = id => {
    if (hid[vd.lLayer[id]]) return false;
    if (CK && !CK[LCK[id]]) return false;
    const w = (LB[4 * id + 2] - LB[4 * id]) * s, h = (LB[4 * id + 3] - LB[4 * id + 1]) * s;
    return !(w < 0.8 && h < 0.8);
  };
  const lineStyle = id => {
    const W = vd.lW[id], col = c7(vd.lColor[id], LS && LS[id]), lw = W < 0 ? -W * pxK : W > 0 ? Math.max(baseW, W * s) : baseW, lt = vd.lLt[id]; // W < 0: độ dày tính bằng điểm ảnh (nét đã đổi cho rõ)
    const dash = lt >= 0 ? canvasDash(vd.lts[lt], s, 4 * (T.dk || 1)) : null;
    return [col + '|' + lw.toFixed(2) + '|' + (dash ? lt : -1), col, lw, dash];
  };
  const pathLine = id => {
    const k0 = vd.lOff[id], k1 = vd.lOff[id + 1];
    let px = a * C[2 * k0] + c * C[2 * k0 + 1] + e, py = b * C[2 * k0] + d * C[2 * k0 + 1] + f;
    ctx.moveTo(px, py);
    for (let q = k0 + 1; q < k1; q++) {
      const X = C[2 * q], Y = C[2 * q + 1];
      const qx = a * X + c * Y + e, qy = b * X + d * Y + f;
      if (Math.abs(qx - px) + Math.abs(qy - py) < 0.5 && q < k1 - 1) continue;
      ctx.lineTo(qx, qy); px = qx; py = qy;
    }
    if (vd.lZ[id]) ctx.closePath();
  };
  for (const id of lids) {
    if (!lineOk(id)) continue;
    const off = sel && !sel[vd.lLayer[id]]; if (off && !dimA) continue;
    let [k, col, lw, dash] = lineStyle(id); if (off) k += '|m';
    if (k !== key) {
      if (open) ctx.stroke();
      ctx.beginPath(); open = true; key = k; ctx.globalAlpha = off ? dimA : 1;
      ctx.strokeStyle = rgba(col, z >= 13 ? 1 : 0.85); ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.lineCap = dash ? 'butt' : 'round';
    }
    pathLine(id);
  }
  if (open) ctx.stroke();
  ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.globalAlpha = 1;
  /* che nền (wipeout): che mọi thứ bên dưới, rồi vẽ lại phần của chính ký hiệu (nét, hatch sau wipeout trong cùng khối) lên trên.
     Ký hiệu luôn nằm trên như bản in (thứ tự vẽ DRAWORDER của bản vẽ chưa đọc được). */
  const woBox = [];
  if (wos.length) {
    const WL = vd.woL, PAD = 2 / s;
    ink7 = false; // ký hiệu: màu như bản in
    // theo thứ tự vẽ; che nền lồng trong một ký hiệu đã xử lý (vd vòng trong của ký hiệu hai vòng) thì bỏ qua:
    // lần vẽ lại của ký hiệu ngoài đã tô nó rồi vẽ tiếp phần hình bên trong đúng thứ tự như CAD
    const wsort = wos.map(wid => [PRK ? PRK[wid] : wid, wid]).sort((p, q) => p[0] - q[0]); let wend = -1;
    for (const [wr, wid] of wsort) {
      const W3 = WL.get(wr); if (W3 === undefined || wr < wend) continue;
      const [lm, pe, le] = W3; wend = pe;
      const bx0 = PB[4 * wid] - PAD, by0 = PB[4 * wid + 1] - PAD, bx1 = PB[4 * wid + 2] + PAD, by1 = PB[4 * wid + 3] + PAD;
      woBox.push(PB[4 * wid], PB[4 * wid + 1], PB[4 * wid + 2], PB[4 * wid + 3]);
      // hình vẽ đặt riêng đè lên ô che (không cùng khối): đối tượng cùng lớp CAD, vẽ sau ô che, nằm gọn trong ô che
      const wl = vd.pLayer[wid], tol = Math.max(1.5, 0.08 * (PB[4 * wid + 2] - PB[4 * wid])), LB = vd.lBox;
      const ix0 = PB[4 * wid] - tol, iy0 = PB[4 * wid + 1] - tol, ix1 = PB[4 * wid + 2] + tol, iy1 = PB[4 * wid + 3] + tol;
      const inBox = (b, k) => b[4 * k] >= ix0 && b[4 * k + 1] >= iy0 && b[4 * k + 2] <= ix1 && b[4 * k + 3] <= iy1;
      ctx.save(); pathPoly(wid); ctx.clip('evenodd');
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.setTransform(RX, 0, 0, RX, 0, 0);
      const ps = vd.idxP.search(bx0, by0, bx1, by1).filter(id => { const r = PRK ? PRK[id] : id; return r > wr && (r < pe || (vd.pLayer[id] === wl && inBox(PB, id))); }); ps.sort((p, q) => (PRK ? PRK[p] - PRK[q] : p - q));
      for (const id of ps) drawPoly(id, true); // vẽ chồng như CAD (không xóa phần bên dưới), để giữ nền che và phần tô của ký hiệu
      ctx.restore();
      // nét của ký hiệu vẽ lại cả phần chờm ra ngoài vùng che (viền tròn), để cả viền cùng màu bản in
      const ls = vd.idxL.search(bx0, by0, bx1, by1).filter(id => { const r = LRK ? LRK[id] : id; return r >= lm && (r < le || (vd.lLayer[id] === wl && inBox(LB, id))) && lineOk(id); }); ls.sort((p, q) => (LRK ? LRK[p] - LRK[q] : p - q));
      for (const id of ls) { const [, col, lw, dash] = lineStyle(id); ctx.beginPath(); ctx.strokeStyle = rgba(col, z >= 13 ? 1 : 0.85); ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.lineCap = dash ? 'butt' : 'round'; pathLine(id); ctx.stroke(); }
      ctx.setLineDash([]); ctx.lineCap = 'round';
    }
    ink7 = dark;
  }
  /* chữ */
  if (o.text) drawTexts(ctx, T, vd, z, dark, woBox, false, o.flt);
  else if (woBox.length) drawTexts(ctx, T, vd, z, dark, woBox, true, o.flt); // chữ trong ký hiệu (QG, CV, CT, P, G…) là một phần ký hiệu: luôn vẽ kể cả khi tắt Chữ
}
/* Mật độ phủ của mẫu hatch khi nét quá dày để vẽ từng nét (giống CAD lúc thu nhỏ: nhìn như tô màu) */
const PAT_MIN = 3, PAT_LW = 0.9;
function patTint(defs, s) {
  let keep = 1;
  for (const df of defs) {
    const sp = Math.abs(df[3] * -Math.sin(df[0]) + df[4] * Math.cos(df[0])) * s;
    if (sp >= PAT_MIN || sp <= 0) continue;
    let fr = 1; const dsh = df[5];
    if (dsh && dsh.length) { let L = 0, on = 0; for (const v of dsh) { L += Math.abs(v); on += v > 0 ? v : v === 0 ? 0.9 / s : 0; } if (L > 0) fr = Math.min(1, on / L); }
    keep *= 1 - Math.min(1, PAT_LW / sp) * fr;
  }
  return 1 - keep;
}
/* Mẫu hatch dựng sẵn thành ảnh lặp (CanvasPattern): mỗi họ nét là một ô ảnh nhỏ một hàng nét; phép biến đổi của mẫu
   (có trượt) đặt lưới lặp đúng như CAD: bước dọc nét = chu kỳ nét đứt, bước ngang = vectơ offset của họ nét.
   Tô một lần bằng GPU thay cho vẽ từng nét đứt (nhanh hơn nhiều lần). */
const PATC = new Map();
function famCanvas(df, s, col, al) {
  const [ang, , , ofx, ofy, dashes] = df;
  const perp = ofx * -Math.sin(ang) + ofy * Math.cos(ang), sp = Math.abs(perp) * s;
  if (sp < PAT_MIN) return null;
  let Lp = 0; if (dashes && dashes.length) for (const v of dashes) Lp += Math.abs(v);
  const R = DPR, Hp = Math.max(2, Math.round(sp * R)), Wp = Lp > 0 ? Math.round(Lp * s * R) : 8;
  if (Lp > 0 && Wp < 2) return null;
  if (Wp > 2048 || Hp > 2048) return null;
  const key = df + '|' + Hp + '|' + Wp + '|' + col + '|' + al;
  let r = PATC.get(key); if (r) return r;
  if (PATC.size > 600) PATC.clear();
  const cv = new OffscreenCanvas(Wp, Hp), g = cv.getContext('2d'); g.fillStyle = rgba(col, al);
  const lw = PAT_LW * R, k = Lp > 0 ? Wp / Lp : 0;
  const row = y => {
    if (!Lp) { g.fillRect(0, y - lw / 2, Wp, lw); return; }
    let x = 0;
    for (const v of dashes) {
      const L = Math.abs(v) * k;
      if (v > 0) { g.fillRect(x, y - lw / 2, L, lw); if (x + L > Wp) g.fillRect(x - Wp, y - lw / 2, L, lw); }
      else if (v === 0) { g.fillRect(x - lw / 2, y - lw / 2, lw, lw); if (x < lw) g.fillRect(x + Wp - lw / 2, y - lw / 2, lw, lw); }
      x += L;
    }
  };
  row(0); row(Hp);
  r = { cv, Wp, Hp, Lp }; PATC.set(key, r); return r;
}
function drawPattern(ctx, T, vd, defs, id, col, mode) {
  const { a, b, c, d, e, f, s } = T;
  // mặc định vẽ từng nét như CAD (mẫu lặp CanvasPattern nhanh hơn nhưng làm vỡ, mất đoạn các nét xiên/nét đứt)
  if (!self.__QH_PATFAST || typeof OffscreenCanvas === 'undefined' || !ctx.createPattern) return drawPatternLines(ctx, T, vd, defs, id, col, mode);
  const al = mode === 'cad' ? 1 : 0.9, rest = [];
  for (const df of defs) {
    const P = famCanvas(df, s, col, al);
    if (!P) { if (Math.abs(df[3] * -Math.sin(df[0]) + df[4] * Math.cos(df[0])) * s >= PAT_MIN) rest.push(df); continue; }
    const [ang, bxA, byA, ofx, ofy] = df, ux = Math.cos(ang), uy = Math.sin(ang);
    const Lw = P.Lp > 0 ? P.Lp : P.Wp / (s * DPR);           // mét dọc nét ứng với bề rộng ô mẫu
    const px = ux * Lw / P.Wp, py = uy * Lw / P.Wp, qx = ofx / P.Hp, qy = ofy / P.Hp; // vectơ (mét) của 1 điểm ảnh mẫu theo 2 trục
    const bx = bxA - vd.ox, by = byA - vd.oy;
    const pat = ctx.createPattern(P.cv, 'repeat'); if (!pat) { rest.push(df); continue; }
    const m = { a: a * px + c * py, b: b * px + d * py, c: a * qx + c * qy, d: b * qx + d * qy, e: a * bx + c * by + e, f: b * bx + d * by + f };
    try { pat.setTransform(typeof DOMMatrix !== 'undefined' ? new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]) : m); } catch (x) { rest.push(df); continue; }
    ctx.fillStyle = pat; ctx.fill('evenodd');
  }
  if (rest.length) drawPatternLines(ctx, T, vd, rest, id, col, mode);
}
function drawPatternLines(ctx, T, vd, defs, id, col, mode) {
  const { a, b, c, d, e, f, s } = T; const PB = vd.pBox, PM = PAT_MIN * (T.dk || 1);
  const bx0 = Math.max(PB[4 * id], T.bbox[0]), by0 = Math.max(PB[4 * id + 1], T.bbox[1]), bx1 = Math.min(PB[4 * id + 2], T.bbox[2]), by1 = Math.min(PB[4 * id + 3], T.bbox[3]);
  if (bx0 > bx1 || by0 > by1) return;
  const cx = [bx0, bx1, bx1, bx0], cy = [by0, by0, by1, by1];
  let any = false;
  for (const df of defs) { const perp = Math.abs(df[3] * -Math.sin(df[0]) + df[4] * Math.cos(df[0])); if (perp * s >= PM) { any = true; break; } }
  if (!any) return;
  ctx.save(); ctx.clip('evenodd');
  ctx.strokeStyle = rgba(col, mode === 'cad' ? 1 : 0.9); ctx.lineWidth = PAT_LW;
  for (const [ang, bxA, byA, ofx, ofy, dashes] of defs) {
    const bx = bxA - vd.ox, by = byA - vd.oy;
    const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
    const perp = ofx * nx + ofy * ny;
    if (Math.abs(perp) * s < PM) continue;
    let smin = Infinity, smax = -Infinity;
    for (let i = 0; i < 4; i++) { const sv = (cx[i] - bx) * nx + (cy[i] - by) * ny; if (sv < smin) smin = sv; if (sv > smax) smax = sv; }
    const kA = smin / perp, kB = smax / perp; const kmin = Math.ceil(Math.min(kA, kB)), kmax = Math.floor(Math.max(kA, kB));
    if (kmax - kmin > 1500) continue;
    const dash = dashes && dashes.length ? canvasDash(dashes, s, 4 * (T.dk || 1)) : null;
    let Lp = 0; if (dash) for (const v of dashes) Lp += Math.abs(v);
    ctx.setLineDash(dash || []); ctx.lineCap = dash ? 'butt' : 'round'; ctx.beginPath();
    for (let k = kmin; k <= kmax; k++) {
      const Ox = bx + k * ofx, Oy = by + k * ofy;
      let tmin = Infinity, tmax = -Infinity;
      for (let i = 0; i < 4; i++) { const tv = (cx[i] - Ox) * ux + (cy[i] - Oy) * uy; if (tv < tmin) tmin = tv; if (tv > tmax) tmax = tv; }
      const t0 = dash && Lp > 0 ? Math.floor(tmin / Lp) * Lp : tmin;
      const X0 = Ox + t0 * ux, Y0 = Oy + t0 * uy, X1 = Ox + tmax * ux, Y1 = Oy + tmax * uy;
      ctx.moveTo(a * X0 + c * Y0 + e, b * X0 + d * Y0 + f); ctx.lineTo(a * X1 + c * Y1 + e, b * X1 + d * Y1 + f);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]); ctx.restore();
}
const SANS = 'Arial,"Be Vietnam Pro","Segoe UI",sans-serif', SERIF = '"Times New Roman",Times,serif';
// Đánh dấu một lần cho cả lớp: vùng/đường thuộc ký hiệu có che nền (phần của khối sau ô che, hoặc hình cùng lớp CAD vẽ sau
// nằm gọn trong ô che). Các đối tượng này luôn vẽ màu bản in, ở mọi ô bản đồ, kể cả ô không chứa ô che.
function buildSym(vd) {
  const nP = vd.pLayer.length, nL = vd.lLayer.length, PR = vd.pRank, LR = vd.lRank, PB = vd.pBox, LB = vd.lBox;
  const pS = new Uint8Array(nP), lS = new Uint8Array(nL), pBy = new Int32Array(nP).fill(-1), lBy = new Int32Array(nL).fill(-1);
  for (let i = 0; i < nP; i++) pBy[PR ? PR[i] : i] = i;
  for (let i = 0; i < nL; i++) lBy[LR ? LR[i] : i] = i;
  const CAP = 3000;
  for (const [wr, W3] of vd.woL) {
    const wid = pBy[wr]; if (wid < 0) continue; const [lm, pe, le] = W3; pS[wid] = 1;
    for (let r = wr + 1, e = Math.min(pe, nP, wr + CAP); r < e; r++) if (pBy[r] >= 0) pS[pBy[r]] = 1;
    for (let r = lm, e = Math.min(le, nL, lm + CAP); r < e; r++) if (lBy[r] >= 0) lS[lBy[r]] = 1;
    const wl = vd.pLayer[wid], tol = Math.max(1.5, 0.08 * (PB[4 * wid + 2] - PB[4 * wid]));
    const ix0 = PB[4 * wid] - tol, iy0 = PB[4 * wid + 1] - tol, ix1 = PB[4 * wid + 2] + tol, iy1 = PB[4 * wid + 3] + tol;
    const inBox = (b, k) => b[4 * k] >= ix0 && b[4 * k + 1] >= iy0 && b[4 * k + 2] <= ix1 && b[4 * k + 3] <= iy1;
    for (const k of vd.idxP.search(ix0, iy0, ix1, iy1)) if (!pS[k] && (PR ? PR[k] : k) > wr && vd.pLayer[k] === wl && inBox(PB, k)) pS[k] = 1;
    for (const k of vd.idxL.search(ix0, iy0, ix1, iy1)) if (!lS[k] && (LR ? LR[k] : k) >= lm && vd.lLayer[k] === wl && inBox(LB, k)) lS[k] = 1;
  }
  vd.pSym = pS; vd.lSym = lS;
}
/* Nhãn gọn (cờ 64, như tên xã/phường): cỡ 11–14 px; ở mỗi mức zoom chọn trước MỘT lần cho cả lớp những nhãn không đè nhau
   (nhãn chữ to hơn ưu tiên trước), mọi ô bản đồ dùng chung kết quả nên nhãn ở mép ô không bị nửa có nửa không. */
function lblPick(vd, s) {
  const zk = Math.round(Math.log2(s) * 2) / 2, key = zk + '|' + vd.hidden.join('');
  if (vd._lbl && vd._lbl.k === key) return vd._lbl.set;
  const sc = 2 ** zk, L = [], zm = zk + 17.15, pad = zm < 11.5 ? 22 : zm < 13.5 ? 10 : 4;   // zm ≈ mức zoom bản đồ; zoom xa thì nhãn cách nhau rộng hơn cho thoáng
  for (let i = 0; i < vd.texts.length; i++) {
    const t = vd.texts[i]; if (!(t[7] & 64) || vd.hidden[t[8]] || t[2] <= 0) continue;
    let fpx = t[2] * sc * 1.4; if (fpx < 3.5) continue; fpx = Math.min(14, Math.max(11, fpx));
    const lines = String(t[6]).split('\n'), w = Math.max(...lines.map(x => x.length)) * fpx * 0.62 + pad, h = lines.length * fpx * 1.2 + pad;
    const ha = t[4] % 3, va = Math.floor(t[4] / 3), x = t[0] * sc, y = -t[1] * sc;
    const bx = ha === 0 ? x : ha === 1 ? x - w / 2 : x - w, by = va === 0 ? y : va === 1 ? y - h / 2 : y - h;
    L.push([t[2], i, bx, by, bx + w, by + h]);
  }
  L.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  const set = new Set(), ok = [];
  for (const r of L) { if (ok.some(o => r[2] < o[4] && r[4] > o[2] && r[3] < o[5] && r[5] > o[3])) continue; ok.push(r); set.add(r[1]); }
  vd._lbl = { k: key, set };
  return set;
}
/* Tên dưới vòng số (9 cực: tên cực, tên xã): ở mỗi mức zoom chọn trước cho cả lớp những tên không đè lên nhau và không che vòng số khác
   (tên cực ưu tiên trước); vòng số luôn hiện, tên nào bị chen thì phóng to thêm mới hiện. */
function vongPick(vd, s) {
  const zk = Math.round(Math.log2(s) * 2) / 2, key = zk + '|' + vd.hidden.join('');
  if (vd._vong && vd._vong.k === key) return vd._vong.set;
  const sc = 2 ** zk, C = [], N = [];
  for (let i = 0; i < vd.texts.length; i++) {
    const t = vd.texts[i]; if (!(t[7] & 32) || vd.hidden[t[8]] || t[2] <= 0) continue;
    let fpx = t[2] * sc * 1.4; if (fpx < 3.5) continue;
    const solid = t[7] & 128; if (!solid && zk + 17.15 < 11.5) continue;   // zoom 11 trở xuống: không hiện vòng số, tên xã
    fpx = t[7] & 16 ? Math.min(24, Math.max(13, fpx)) : Math.min(17, Math.max(12, fpx));
    const R = fpx * (solid ? 0.95 : 0.82), x = t[0] * sc, y = -t[1] * sc; C.push([i, x - R, y - R, x + R, y + R, solid ? 1 : 0]);
    const lines = String(t[6]).split('\n'); if (lines.length < 2) continue;
    const nf = solid ? Math.min(16, Math.max(12, fpx * 0.72)) : Math.min(13, Math.max(11, fpx * 0.8));
    const w = Math.max(...lines.slice(1).map(l => l.length)) * nf * 0.6 + 4, h = (lines.length - 1) * nf * 1.15 + 2;
    N.push([solid ? 1 : 0, i, x, y, R, w, h]);
  }
  N.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  const set = new Map(), ok = [], hit = (r, o) => r[0] < o[3] && r[2] > o[1] && r[1] < o[4] && r[3] > o[2];
  const ov = (r, o) => Math.max(0, Math.min(r[2], o[3]) - Math.max(r[0], o[1])) * Math.max(0, Math.min(r[3], o[4]) - Math.max(r[1], o[2]));
  for (const [sol, i, x, y, R, w, h] of N) {   // thử dưới, trên, phải, trái vòng số
    const cand = [['b', x - w / 2, y + R + 1, x + w / 2, y + R + 3 + h], ['t', x - w / 2, y - R - 3 - h, x + w / 2, y - R - 1],
      ['r', x + R + 2, y - h / 2, x + R + 4 + w, y + h / 2], ['l', x - R - 4 - w, y - h / 2, x - R - 2, y + h / 2]];
    let best = null;
    for (const [pos, ...r] of cand) {
      if (ok.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1])) continue;
      if (C.some(c => c[0] !== i && c[5] && hit(r, c))) continue;   // không đè vòng ký hiệu cực khác
      const a = C.reduce((t, c) => t + (c[0] !== i ? ov(r, c) : 0), 0);
      if (!a) { best = [pos, r]; break; }
      if (sol && zk + 17.15 >= 9.5 && (!best || a < best[2])) best = [pos, r, a];   // tên cực luôn ghi (trừ khi thu nhỏ hết cỡ): chỗ nào che ít vòng số nhất
    }
    if (best) { ok.push(best[1]); set.set(i, best[0]); }
  }
  vd._vong = { k: key, set };
  return set;
}
function drawTexts(ctx, T, vd, z, dark, wb, only, flt) {
  const { a, b, c, d, e, f, s } = T; const [x0, y0, x1, y1] = T.bbox;
  const ids = vd.idxT.search(x0, y0, x1, y1);
  /* nhãn tên giữ cỡ chữ cố định trên màn hình nên ở zoom xa rộng hơn kích thước thật: lấy thêm nhãn có gốc nằm ngoài ô một khoảng,
     để nhãn vắt qua mép ô được vẽ đủ ở cả hai ô (trước đây bị cắt cụt, vd "XÃ TÂY PHI") */
  if (vd._hasLbl === undefined) vd._hasLbl = vd.texts.some(t => t[7] & 88);
  if (vd._hasLbl) { const M = 240 / s, seen = new Set(ids); for (const id of vd.idxT.search(x0 - M, y0 - M, x1 + M, y1 + M)) if (!seen.has(id) && vd.texts[id][7] & 88) ids.push(id); }
  ids.sort((p, q) => p - q);
  let pick = null;
  const inWo = (x, y) => { if (wb) for (let i = 0; i < wb.length; i += 4) if (x >= wb[i] && x <= wb[i + 2] && y >= wb[i + 1] && y <= wb[i + 3]) return true; return false; };
  for (const id of ids) {
    const t = vd.texts[id]; if (vd.hidden[t[8]]) continue;
    const iw = inWo(t[0], t[1]); if (only && !iw) continue;
    const mo = flt && !iw && !flt.k[t[8]]; if (mo && !flt.a) continue;   // chữ trong ký hiệu đi theo ký hiệu
    const tc = dark && t[5] === 0x282828 && !iw ? 0xf2f2f2 : t[5]; // chữ trong ký hiệu có che nền: màu bản in
    const fixed = t[2] < 0; if (fixed && z < 14) { if (t[7] & 4) { if (mo) ctx.globalAlpha = flt.a; dotOnly(ctx, a * t[0] + c * t[1] + e, b * t[0] + d * t[1] + f, tc); ctx.globalAlpha = 1; } continue; }
    let fpx = fixed ? -t[2] : t[2] * s * 1.4;
    /* nhãn tên (cờ 8: 12–17 px, cờ 16: 13–24 px): giữ cỡ dễ đọc khi phóng to/thu nhỏ; thu quá nhỏ thì ẩn cho đỡ rối */
    if (t[7] & 64) { if (!pick) pick = lblPick(vd, s); if (!pick.has(id)) continue; fpx = Math.min(14, Math.max(11, fpx)); }
    else if (t[7] & 24) { if (fpx < 3.5) continue; fpx = t[7] & 16 ? Math.min(24, Math.max(13, fpx)) : Math.min(17, Math.max(12, fpx)); }
    if (fpx < 6 || fpx > 600) continue;
    const sx = a * t[0] + c * t[1] + e, sy = b * t[0] + d * t[1] + f;
    const rot = t[3]; const dx = a * Math.cos(rot) + c * Math.sin(rot), dy = b * Math.cos(rot) + d * Math.sin(rot);
    const ang = fixed ? 0 : Math.atan2(dy, dx);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); if (mo) ctx.globalAlpha = flt.a;
    ctx.font = (t[7] & 64 ? '600 ' : t[7] & 2 ? '700 ' : '') + fpx.toFixed(1) + 'px ' + (t[7] & 1 ? SERIF : SANS);
    const al = t[4]; const ha = al % 3, va = Math.floor(al / 3);
    ctx.textAlign = ha === 0 ? 'left' : ha === 1 ? 'center' : 'right';
    ctx.textBaseline = va === 0 ? 'top' : va === 1 ? 'middle' : va === 2 ? 'alphabetic' : 'bottom';
    const lines = String(t[6]).split('\n'); const n = lines.length; const lh = fpx * 1.19 * (t[9] || 1);
    let off = va === 0 ? 0 : va === 1 ? -(n - 1) * lh / 2 : -(n - 1) * lh;
    let ox = 0;
    if (t[7] & 4) { dotOnly(ctx, 0, 0, tc); ox = 7; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; }
    if (t[7] & 32 && !(t[7] & 128) && Math.log2(s) + 17.15 < 11.5) { ctx.restore(); continue; }   // zoom 11 trở xuống: chỉ ký hiệu cực
    if (t[7] & 32) { /* số trong vòng tròn (như sơ đồ 9 cực): nền trắng, viền màu chữ; cờ 128: tô kín màu chữ, số trắng (ký hiệu cực);
                        dòng thứ hai trở đi (tên xã) viết dưới vòng tròn */
      const solid = t[7] & 128, R = fpx * (solid ? 0.95 : 0.82);
      ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fillStyle = solid ? hex(tc) : '#fff'; ctx.fill();
      ctx.lineWidth = solid ? Math.max(2, fpx * 0.12) : Math.max(1.6, fpx * 0.14); ctx.strokeStyle = solid ? '#fff' : hex(tc); ctx.stroke();
      ctx.fillStyle = solid ? '#fff' : hex(tc); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lines[0], 0, fpx * 0.04);
      const vp = n > 1 ? vongPick(vd, s).get(id) : null;
      if (vp) {
        const nf = solid ? Math.min(16, Math.max(12, fpx * 0.72)) : Math.min(13, Math.max(11, fpx * 0.8));
        ctx.font = (solid ? '700 ' : '600 ') + nf.toFixed(1) + 'px ' + SANS; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
        ctx.lineWidth = solid ? 3.5 : 3; ctx.strokeStyle = dark ? 'rgba(0,0,0,.65)' : 'rgba(255,255,255,.92)'; ctx.fillStyle = solid ? hex(tc) : dark ? '#fff' : '#262626';
        if (solid && dark) ctx.strokeStyle = 'rgba(255,255,255,.92)';
        const lh = nf * 1.15, hh = (n - 1) * lh, x0 = vp === 'r' ? R + 3 : vp === 'l' ? -R - 3 : 0, y0 = vp === 'b' ? R + 2 : vp === 't' ? -R - 2 - hh : -hh / 2;
        ctx.textAlign = vp === 'r' ? 'left' : vp === 'l' ? 'right' : 'center';
        for (let i = 1; i < n; i++) { const y = y0 + (i - 1) * lh; ctx.strokeText(lines[i], x0, y); ctx.fillText(lines[i], x0, y); }
      }
      ctx.restore(); continue;
    }
    const light = lum(tc) > 0.72;
    ctx.lineJoin = 'round'; ctx.lineWidth = t[7] & 64 ? 3 : Math.max(2.2, fpx * 0.16); ctx.strokeStyle = light ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.92)';
    ctx.fillStyle = hex(tc);
    for (let i = 0; i < n; i++) { ctx.strokeText(lines[i], ox, off + i * lh); ctx.fillText(lines[i], ox, off + i * lh); }
    ctx.restore();
  }
}
function dotOnly(ctx, x, y, col) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = hex(col); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }

/* ---------- Vẽ lớp ảnh (GroundOverlay) ---------- */
const IMG = new Map();
function getImg(url) {
  let r = IMG.get(url);
  if (r) { IMG.delete(url); IMG.set(url, r); }
  if (!r && IMG.size > 220) { /* giới hạn bộ nhớ ảnh: bỏ ảnh dùng lâu nhất */
    for (const [k, v] of IMG) { if (IMG.size <= 170) break; if (!v.ok && !v.err) continue; IMG.delete(k); const b = blobUrls.get(k); if (b) { URL.revokeObjectURL(b); blobUrls.delete(k); } }
  }
  if (!r) {
    r = { img: new Image(), ok: false };
    r.img.decoding = 'async';
    r.p = new Promise(res => {
      r.img.onload = () => { r.ok = true; res(); }; r.img.onerror = () => { r.err = true; res(); };
      if (ENC && !url.startsWith('blob:')) encUrl(url, 'image/webp').then(u => { r.img.src = u; }, () => { r.err = true; res(); });
      else r.img.src = url;
    });
    IMG.set(url, r);
  }
  return r;
}
/* ---------- Lớp ảnh dạng lưới nhiều cấp (tờ quét) ---------- */
// Gói ô ảnh: mỗi tệp chứa một khối g×g ô (bản web/host), giảm số tệp và số lần tải
const PK = new Map(); let PKTYPE = 'image/avif';
const PKMAX = IOS || SAFE ? 20 : COARSE ? 44 : 96;   // số gói ảnh giữ lại trong bộ nhớ (máy tính: thêm chỗ cho các gói tải sẵn quanh con trỏ, khỏi đẩy mất gói của khung đang xem)
function getPack(url, type) {
  let r = PK.get(url);
  if (r) { PK.delete(url); PK.set(url, r); return r; }
  if (PK.size > PKMAX) {
    for (const [k, v] of PK) {
      if (PK.size <= PKMAX * 0.8) break; if (!v.ok && !v.err) continue;
      PK.delete(k); if (v.tiles) for (const kk of v.tiles.keys()) bmDrop(k + '#' + kk);
    }
  }
  r = { ok: false, tiles: null };
  r.p = (async () => {
    let u;
    if (!NET) { // bản chạy trên máy: gói nằm trong tệp .js (base64)
      const s = document.querySelector(`script[src="${url}"]`); if (s) s.remove();
      await loadScript(url); const st = window.QH_PKS || {}; u = b64ToU8(st[url]); delete st[url];
    } else { u = await fetchBytes(url); if (ENC) u = await decBytes(u, url); }
    // 8 byte đầu là dấu nhận dạng tệp; sau đó: số ô, bảng [i, j, độ dài], dữ liệu WebP nối tiếp
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); const n = dv.getUint32(8, true); let o = 12 + n * 12; const t = new Map();
    for (let q = 0; q < n; q++) {
      const i = dv.getInt32(12 + q * 12, true), j = dv.getInt32(16 + q * 12, true), len = dv.getUint32(20 + q * 12, true);
      t.set(i + '_' + j, new Blob([u.subarray(o, o + len)], { type: type || PKTYPE })); o += len;
    }
    r.tiles = t; r.ok = true;
  })().catch(() => { r.err = true; setTimeout(() => { if (PK.get(url) === r) PK.delete(url); }, 1000); });
  PK.set(url, r); return r;
}
/* Giải mã ô ảnh bằng createImageBitmap: chạy ngoài luồng chính, vẽ ra canvas không phải giải mã lại */
const BM = new Map(); let BMpx = 0; const BMmax = IOS || SAFE ? 8e6 : (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 10e6 : 22e6;   // iPhone không báo RAM: trước đây rơi vào mức của máy tính (88 MB)
const HAS_IB = typeof createImageBitmap === 'function';
function getBmp(key, blob) {
  let r = BM.get(key);
  if (r) { BM.delete(key); BM.set(key, r); return r; }
  r = { ok: false, img: null };
  if (HAS_IB) r.p = createImageBitmap(blob).then(b => { r.img = b; r.w = b.width; r.h = b.height; r.ok = true; BMpx += b.width * b.height; bmTrim(); }, () => fallback());
  else r.p = fallback();
  function fallback() { // trình duyệt cũ: dùng thẻ ảnh như trước
    return new Promise(res => { const im = new Image(); const u = URL.createObjectURL(blob); im.onload = () => { r.img = im; r.w = im.naturalWidth; r.h = im.naturalHeight; r.ok = true; r.u = u; res(); }; im.onerror = () => { r.err = true; URL.revokeObjectURL(u); res(); }; im.src = u; });
  }
  BM.set(key, r); return r;
}
function bmDrop(key) { const r = BM.get(key); if (!r) return; BM.delete(key); if (r.ok) { if (r.img.close) { BMpx -= r.w * r.h; r.img.close(); } if (r.u) URL.revokeObjectURL(r.u); } r.ok = false; }
function bmTrim() { for (const [k, v] of BM) { if (BMpx <= BMmax) break; if (v.ok && !v.pin) bmDrop(k); } }
let AVIF_P = null;
function avifOk() {
  if (!AVIF_P) AVIF_P = new Promise(res => { const i = new Image(); i.onload = () => res(i.width === 2); i.onerror = () => res(false); i.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAKAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAMG1kYXQSAAoIGAA2iAhoNCAyGhlHh4Yhh5555oAAAJBAyRxhQ/3bY9aJUq1g'; });
  return AVIF_P;
}
function whiteToAlpha(ctx) {
  const W = ctx.canvas.width, H = ctx.canvas.height; let id;
  try { id = ctx.getImageData(0, 0, W, H); } catch (e) { return; }
  const d = id.data;
  for (let p = 0; p < d.length; p += 4) {
    const A = d[p + 3]; if (!A) continue;
    const r = d[p], g = d[p + 1], b = d[p + 2];
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b); if (mn <= 220) continue;
    const sat = (r > g ? (r > b ? r : b) : (g > b ? g : b)) - mn; if (sat >= 30) continue;
    const w = (mn >= 242 ? 1 : (mn - 220) / 22) * (sat <= 14 ? 1 : (30 - sat) / 16);
    d[p + 3] = A * (1 - w);
  }
  ctx.putImageData(id, 0, 0);
}
function renderPyramid(LY, ctx, co, job) {
  const P = LY.pyr; const T = tileXform(HN, 0, 0, co); const { a, b, c, d, e, f } = T; const [x0, y0, x1, y1] = T.bbox;
  const need = 1 / (T.s * DPR); // mét trên một điểm ảnh thiết bị
  let z = need <= P.r0 ? 0 : Math.floor(Math.log2(need / P.r0) + 0.25); z = Math.max(0, Math.min(P.levels.length - 1, z));
  const S = P.tm * 2 ** z, set = P.sets[z];
  const i0 = Math.floor((x0 - P.x0) / S), i1 = Math.floor((x1 - P.x0) / S), j0 = Math.floor((y0 - P.y0) / S), j1 = Math.floor((y1 - P.y0) / S);
  const list = [];
  const pend = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const k = i + '_' + j; if (!set.has(k)) continue;
    if (P.g) {
      const pg = (P.gz && P.gz[z]) || P.g, pu = P.pk(z, Math.floor(i / pg), Math.floor(j / pg)), pr = getPack(pu, P.ptype);
      if (!pr.ok) { if (!pr.err) pend.push(pr.p); continue; }
      const bl = pr.tiles.get(k); if (bl) list.push([i, j, getBmp(pu + '#' + k, bl)]);
    } else list.push([i, j, getImg(P.url(z, k))]);
  }
  if (pend.length) return Promise.all(pend).then(() => { if (!(job && job.dead)) return renderPyramid(LY, ctx, co, job); });
  if (!list.length) return;
  const draw = () => {
    if (job && job.dead) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (const [i, j, r] of list) {
      if (!r.ok) continue;
      const W = r.w || r.img.naturalWidth, H = r.h || r.img.naturalHeight; const px = S / W;
      const X = P.x0 + i * S, Y = P.y0 + (j + 1) * S;  // góc trên trái của ô
      const Au = DPR * a * px, Bu = DPR * b * px, Av = -DPR * c * px, Bv = -DPR * d * px;
      ctx.setTransform(Au, Bu, Av, Bv, DPR * (a * X + c * Y + e), DPR * (b * X + d * Y + f));
      const du = 0.6 / (Math.hypot(Au, Bu) || 1), dv = 0.6 / (Math.hypot(Av, Bv) || 1);
      try { ctx.drawImage(r.img, 0, 0, W, H, -du, -dv, W + 2 * du, H + 2 * dv); } catch (e) { /* ảnh vừa bị giải phóng khỏi bộ nhớ đệm */ }
    }
    // cắt bỏ phần nền trắng ngoài ranh giới vùng quy hoạch (khung tờ, chú giải, ngoài địa giới)
    const M = P.mask;
    if (M && M.img && (M.w || M.img.naturalWidth)) {
      const rx = (M.x1 - M.x0) / (M.w || M.img.naturalWidth), ry = (M.y1 - M.y0) / (M.h || M.img.naturalHeight);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.setTransform(DPR * a * rx, DPR * b * rx, -DPR * c * ry, -DPR * d * ry, DPR * (a * M.x0 + c * M.y1 + e), DPR * (b * M.x0 + d * M.y1 + f));
      ctx.drawImage(M.img, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (P.opaque) whiteToAlpha(ctx);
  };
  if (list.every(([, , r]) => r.ok || r.err)) { draw(); return; }
  // giữ chỗ các ảnh đang chờ để không bị bộ nhớ đệm giải phóng trước khi vẽ
  for (const [, , r] of list) r.pin = (r.pin || 0) + 1;
  return Promise.all(list.map(([, , r]) => r.p)).then(draw).finally(() => { for (const [, , r] of list) r.pin--; bmTrim(); });
}
function renderRaster(LY, ctx, co, job) {
  const T = tileXform(HN, 0, 0, co); const { a, b, c, d, e, f } = T; const [x0, y0, x1, y1] = T.bbox;
  const need = [];
  for (const ov of LY.ovs) {
    if (ov.bbox[0] > x1 || ov.bbox[2] < x0 || ov.bbox[1] > y1 || ov.bbox[3] < y0) continue;
    const ux = ov.tr[0] - ov.tl[0], uy = ov.tr[1] - ov.tl[1];
    const sw = Math.hypot(a * ux + c * uy, b * ux + d * uy) * DPR;
    let lv = 0; for (let i = ov.src.length - 1; i >= 0; i--) { if (ov.ws[i] >= sw * 0.8) { lv = i; break; } }
    need.push([ov, ov.src[lv]]);
  }
  if (!need.length) return;
  const recs = need.map(([ov, u]) => getImg(u));
  const draw = () => {
    if (job && job.dead) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    need.forEach(([ov], i) => {
      const r = recs[i]; if (!r.ok) return;
      const W = r.img.naturalWidth, H = r.img.naturalHeight;
      const ux = (ov.tr[0] - ov.tl[0]) / W, uy = (ov.tr[1] - ov.tl[1]) / W, vx = (ov.bl[0] - ov.tl[0]) / H, vy = (ov.bl[1] - ov.tl[1]) / H;
      const Au = DPR * (a * ux + c * uy), Bu = DPR * (b * ux + d * uy), Av = DPR * (a * vx + c * vy), Bv = DPR * (b * vx + d * vy);
      ctx.setTransform(Au, Bu, Av, Bv, DPR * (a * ov.tl[0] + c * ov.tl[1] + e), DPR * (b * ov.tl[0] + d * ov.tl[1] + f));
      const du = 0.8 / (Math.hypot(Au, Bu) || 1), dv = 0.8 / (Math.hypot(Av, Bv) || 1); // chồng mép 0,8 px để không lộ đường nối
      ctx.drawImage(r.img, 0, 0, W, H, -du, -dv, W + 2 * du, H + 2 * dv);
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };
  if (recs.every(r => r.ok || r.err)) { draw(); return; }
  return Promise.all(recs.map(r => r.p)).then(draw);
}

/* ====================== Quản lý lớp ====================== */
const layers = [];
let zTop = 10;
function attachLayer(LY, at) {
  LY.gl = new Grid(Object.assign({ zIndex: LY.z || (zTop += 1) }, LY.xyz ? { maxNativeZoom: LY.xyz.z1, minNativeZoom: LY.xyz.z0 } : {})); LY.gl._qh = LY;
  LY.gl.on('tileunload', ev => { if (ev.tile._job) ev.tile._job.dead = true; tileFree(ev.tile); });
  LY.gl.setOpacity(LY.opacity);
  LY.render = LY.kind === 'vector' ? (ctx, co, j) => renderVector(LY, ctx, co, j) : LY.pyr ? (ctx, co, j) => renderPyramid(LY, ctx, co, j) : (ctx, co, j) => renderRaster(LY, ctx, co, j);
  if (LY.pyr) vwAddRaster(LY);
  if (LY.kind === 'vector') {
    vwAdd(LY);
    // mỗi lần đổi cách hiển thị (lớp CAD bật/tắt, kiểu hatch, chữ): đổi phiên bản để bỏ ô cũ trong bộ nhớ đệm, báo luồng phụ
    const rd = LY.gl.redraw.bind(LY.gl);
        LY.gl.redraw = () => { tcDrop(LY.id); LY.ver = (LY.ver || 0) + 1; LY._blank = null; ovrCheck(LY); vwSync(LY); lfSoon(); const r = rd(); mergeBlank(LY.gl); return r; };
    ovrCheck(LY);
  }
  if (LY.visible) LY.gl.addTo(map);
  if (at != null && at >= 0) layers.splice(at, 1, LY); else layers.push(LY);
  listSoon();   // nhiều lớp đang tải về liên tiếp: dựng lại bảng một lần mỗi khung hình
}
function saveLayerState(LY) {
  const st = { visible: LY.visible, opacity: LY.opacity, name: LY.name, hatchMode: LY.hatchMode, showText: LY.showText };
  // lớp gốc: chỉ ghi tên khi người xem tự đổi (kèm tên gốc lúc đổi); người quản trị đổi tên gốc thì mọi máy theo tên mới
  if (LY.builtIn) { delete st.name; if (LY.cname != null && LY.name !== LY.cname) { st.name = LY.name; st.cn = LY.cname; } }
  if (LY.defSig) st.def = LY.defSig;
  if (LY.vd) st.hidden = LY.vd.layers.filter(l => LY.vd.hidden[l.i]).map(l => l.n);
  if (LY.hidSig) st.hs = LY.hidSig;
  if (LY.builtIn) store.set('lay:' + LY.id, st); else IDB.patch(LY.id, { state: st }).catch(() => {});
}
function applyLayerState(LY, st) {
  if (!st) return;
  const keepDef = LY.defSig && st.def !== LY.defSig;
  if (st.visible != null) LY.visible = st.visible; if (st.opacity != null && !keepDef) LY.opacity = st.opacity;
  if (st.name && (!LY.builtIn || (st.cn != null && st.cn === LY.cname))) LY.name = st.name;
  if (st.hatchMode && !keepDef) LY.hatchMode = st.hatchMode; if (st.showText != null) LY.showText = st.showText;
  if (st.hidden && LY.vd && (st.hs || '') === (LY.hidSig || '')) { const s = new Set(st.hidden); LY.vd.layers.forEach(l => { LY.vd.hidden[l.i] = s.has(l.n) ? 1 : (LY.hidSig ? 0 : LY.vd.hidden[l.i]); }); }
}
/* Lớp CAD đang tắt lúc mở trang chỉ là "lớp chờ" (chưa tải, không tốn bộ nhớ, không gửi sang luồng phụ); bật lên mới tải */
let LOADING = 0;
function stubLayer(c, st) {
  const cname = c.name || c.id;
  return { id: c.id, name: st && st.name && st.cn === cname ? st.name : cname, cname, sub: c.sub || '', kind: 'stub', builtIn: true, visible: false, opacity: c.opacity != null ? c.opacity : 0.85,
    z: c.z, gl: null, cfg: c, group: c.group, parent: c.parent, short: c.short, set: c.set, cuc: c.cuc, legend: c.legend || '', legName: c.legname || '' };
}
// lớp đang bật, kể cả lớp vừa bấm bật còn đang tải, lớp đang chờ tới lượt bật lại (wait)
const layOn = L => L.kind === 'stub' ? !!(L.wait || (L._p && L.want)) : !!L.visible;
// người xem tắt: lớp chờ (đang tải, hoặc tạm chưa bật lại sau khi trang bị tắt) cũng ghi là tắt, không thì lần mở sau nó tự bật
function stubOff(L) {   // true: vừa đổi ghi nhớ (để Hoàn tác trả lại)
  if (L.kind !== 'stub') return false;
  L.want = L.wait = false; const st = store.get('lay:' + L.id);
  if (st ? st.visible === false : L.cfg.visible === false) return false;
  store.set('lay:' + L.id, { ...st, visible: false }); return true;
}
function loadStub(S, quiet) {   // quiet: bật lại lúc mở trang, không hiện dòng đang tải, không đổi lớp đang chỉnh
  S.wait = false; S.want = true; if (S._p) return S._p;
  LOADING++; if (!quiet) busy('Đang tải lớp ' + S.name + '…');
  return S._p = bootCad(S.cfg).then(LY => {
    Object.assign(LY, { group: S.group, parent: S.parent, short: S.short, set: S.set, cuc: S.cuc, visible: S.want, cfg: S.cfg }); setApplyTo(LY);   // bấm tắt trong lúc đang tải: tải xong vẫn tắt
    setStyle(LY);
    attachLayer(LY, layers.indexOf(S)); saveLayerState(LY); if (!LY.visible) unloadSoon(LY); else if (quiet) opbarSoon(); else setAct(LY); if (CMP) cmpUpdate(); cmpFill();
    return LY;
  }, e => { console.error(e); toast('Không mở được lớp ' + S.name + ': ' + e.message, 8000); S._p = null; S.want = false; renderLayerList(); })
    .finally(() => { if (!--LOADING) busy(false); });
}
// bật lại các lớp này lần lượt: lớp trước vẽ xong (hoặc quá 4 giây) mới tải lớp sau, để không dồn bộ nhớ. Trang đang ẩn, đang so sánh thì chờ
async function loadSoft(ids) {
  const at = id => layers.find(l => l.id === id);
  for (const id of ids) { const L = at(id); if (L && L.kind === 'stub' && !L._p) L.wait = true; }
  renderLayerList(); opbarSoon();
  for (const id of ids) {
    for (let n = 0; document.hidden || CMP || (n < 40 && (LOADING || window.__QH.pending())); n++) await sleep(100);
    const L = at(id); if (L && L.kind === 'stub' && L.wait) await loadStub(L, true);
  }
}
// tmp: tắt/bật tạm (lúc so sánh), không ghi nhớ trên máy
function setVisible(LY, v, tmp) { if (LY.kind === 'stub') { if (v) loadStub(LY); else if (tmp) LY.want = false; else stubOff(LY); return; } if (v && LY.warn) toast(LY.warn, 8000); LY.visible = v; if (v) LY.gl.addTo(map); else { map.removeLayer(LY.gl); unloadSoon(LY); } if (!tmp) saveLayerState(LY); if (CMP) cmpUpdate(); if (v) setAct(LY); else opbarSoon(); }

/* Lớp CAD đã tắt một lúc thì trả bộ nhớ (tọa độ, chỉ mục, bản trong luồng vẽ, ô đã vẽ): về lại "lớp chờ", bật lên là mở lại từ bộ nhớ đệm trên máy,
   cách hiển thị đã chỉnh vẫn còn (lưu theo mã lớp). Điện thoại: sau 45 giây; máy tính: sau 5 phút. */
function unloadSoon(LY, ms) { if (!LY.cfg || LY.kind !== 'vector') return; clearTimeout(LY._ul); LY._ul = setTimeout(() => unloadLayer(LY), ms || (IOS || COARSE || SAFE ? 45e3 : 300e3)); }
function unloadLayer(LY) {
  const at = layers.indexOf(LY); if (at < 0 || LY.visible || LY.kind !== 'vector') return;
  // đang so sánh, đang mở danh sách lớp CAD, đang kéo sắp thứ tự, còn gói đang tải: để sau
  if (CMP || (LY.tile && LY.tile.pend.size) || document.querySelector('#layers .cadl.on, #layers .dragging')) { unloadSoon(LY, 30e3); return; }
  const S = stubLayer(LY.cfg, store.get('lay:' + LY.id)); S.name = LY.name; S.opacity = LY.opacity;
  layers.splice(at, 1, S); clearTimeout(LY._ckRetry); vwDrop(LY); tcDrop(LY.id); tcDrop('o|' + LY.id);
  if (LP.LY === LY && !(LP.el && LP.el.classList.contains('on'))) LP.LY = null;
  listSoon();
}

/* ---------- Bảng độ đậm: bấm ô tên lớp ở đầu cột độ đậm. Mỗi lớp đang bật một thanh kéo, kéo thẳng không phải bấm chuyển từng lớp;
   thanh trên cùng chỉnh tất cả. Đang kéo thì bảng mờ đi để thấy bản đồ. Bấm tên lớp: cột dọc chuyển sang chỉnh lớp đó. ---------- */
const OPP = { el: null, keys: '' };
function oppShow(v) {
  $('#opLay').setAttribute('aria-expanded', !!v);
  if (!v) { if (OPP.el) OPP.el.remove(); OPP.el = null; return; }
  const c = $('#opcol').getBoundingClientRect(), el = OPP.el = document.createElement('div'); el.id = 'opp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Độ đậm các lớp đang bật');
  el.style.top = c.top + 'px'; el.style.right = (window.innerWidth - c.left + 8) + 'px'; el.style.width = Math.min(300, c.left - 16) + 'px'; el.style.maxHeight = Math.max(180, window.innerHeight - c.top - 60) + 'px';
  document.body.appendChild(el); OPP.keys = ''; oppSync();
  const val = (h, e) => { const r = h.getBoundingClientRect(); return (e.clientX - r.left - 13) / (r.width - 26); };
  const put = (k, x) => { for (const L of visUnits()) if (k === '*' || unitKey(L) === k) setOpacity(L, x, 'bar'); };
  let D = null;   // chạm rồi kéo ngang mới chỉnh, kéo dọc để cuộn danh sách; chạm vào thanh rồi thả ra: nhảy tới chỗ chạm
  el.addEventListener('pointerdown', e => { const h = e.target.closest('.oph'); if (h) D = { h, k: h.closest('.opr').dataset.k, x: e.clientX, on: false, id: e.pointerId }; });
  el.addEventListener('pointermove', e => {
    if (!D || e.pointerId !== D.id) return;
    if (!D.on && Math.abs(e.clientX - D.x) > 3) { D.on = true; try { D.h.setPointerCapture(e.pointerId); } catch (x) { /* bỏ qua */ } el.classList.add('drag'); D.h.closest('.opr').classList.add('cur'); }
    if (D.on) put(D.k, val(D.h, e));
  });
  const end = e => { if (!D) return; if (!D.on && e.type === 'pointerup' && e.target.closest('.oph') === D.h) put(D.k, val(D.h, e)); D = null; el.classList.remove('drag'); el.querySelectorAll('.cur').forEach(r => r.classList.remove('cur')); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('click', e => { if (e.target.closest('.opx')) { oppShow(false); return; } const n = e.target.closest('.opn'), k = n && n.closest('.opr').dataset.k, L = k && visUnits().find(l => unitKey(l) === k); if (L) setAct(L); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { oppShow(false); return; } const h = e.target.closest('.oph'), d = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key]; if (h && d) { e.preventDefault(); put(h.closest('.opr').dataset.k, +h.getAttribute('aria-valuenow') / 100 + d); } });
}
function oppSync() {
  const el = OPP.el; if (!el) return; const v = visUnits(); if (!v.length) { oppShow(false); return; }
  const keys = v.map(unitKey).join('|');
  if (keys !== OPP.keys) {
    OPP.keys = keys; const row = (k, n) => `<div class="opr" data-k="${esc(k)}"><div class="opt"><button class="opn"${k === '*' ? ' tabindex="-1"' : ` title="Chỉnh lớp này bằng cột bên phải"`}>${esc(n)}</button><b></b></div><div class="oph" role="slider" tabindex="0" aria-label="Độ đậm ${esc(n)}" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>`;
    el.innerHTML = `<header>Độ đậm<button class="opx" aria-label="Đóng">${$('#panelClose').innerHTML}</button></header><div class="opl">${v.length > 1 ? row('*', 'Tất cả lớp') : ''}${v.map(L => row(unitKey(L), unitName(L))).join('')}</div>`;
  }
  const A = actLayer(), ak = A && unitKey(A);
  el.querySelectorAll('.opr').forEach(r => {
    const k = r.dataset.k, L = k !== '*' && v.find(l => unitKey(l) === k), x = L ? L.opacity : v.reduce((t, l) => t + l.opacity, 0) / v.length, pct = Math.round(x * 100);
    r.classList.toggle('act', v.length > 1 && k === ak); r.querySelector('b').textContent = pct + '%'; const h = r.querySelector('.oph'); h.style.setProperty('--v', x); h.setAttribute('aria-valuenow', pct);
  });
}
/* ---------- Cột độ đậm dọc bên phải bản đồ: chỉnh nhanh lớp đang chọn ---------- */
let ACT = store.get('act', null);
const visLayers = () => layers.filter(l => l.visible).sort((p, q) => (q.gl.options.zIndex || 0) - (p.gl.options.zIndex || 0));
// cột độ đậm chuyển theo "đơn vị": cả bộ lớp (QHPK, QHC xã…) là một, không chuyển qua từng phân khu/xã
const visUnits = () => { const out = [], seen = new Set(); for (const L of visLayers()) { const S = setOf(L), k = S ? 'S:' + S.id : L.id; if (!seen.has(k)) { seen.add(k); out.push(L); } } return out; };
const unitKey = L => { const S = setOf(L); return S ? 'S:' + S.id : L && L.id; };
const unitName = L => { const S = setOf(L); return S ? S.name : L.name; };
function actLayer() { const v = visLayers(); let L = v.find(l => l.id === ACT); if (!L && v.length) { L = v[0]; ACT = L.id; } return L || null; }
function setAct(LY) { ACT = LY ? LY.id : null; store.set('act', ACT); opbarSoon(); }
/* Cập nhật bảng lớp, cột độ đậm một lần mỗi khung hình: bật / tắt cả cực, "Tắt hết" gọi setVisible cho từng lớp — trước đây mỗi lớp quét lại
   cả bảng và bắt trình duyệt dàn lại trang một lần */
let OB_RAF = 0;
function opbarSoon() { if (!OB_RAF) OB_RAF = requestAnimationFrame(opbarSync); }
// tên ngắn hiện trên ô lớp: "QHTT trình" → "Trình", "QHTT mới nhất" → "Mới"
// "Ranh giới phân khu (RGPK)" → "RGPK", "Phân chia 9 cực" → "9 cực", "Ranh giới xã, phường" → "Xã"
function shortName(n) {
  n = String(n || '').trim(); const ab = n.match(/\(([^)]{2,7})\)/); if (ab) return ab[1];
  const c = n.match(/\d+\s*cực/i); if (c) return c[0].replace(/\s+/, ' ');
  const w = n.replace(/^\s*(QHTT|Ranh giới|Phân chia)[\s·]*/i, '').split(/[\s,]+/)[0] || n; const t = w.length > 7 ? w.slice(0, 6) + '…' : w; return t.charAt(0).toUpperCase() + t.slice(1);
}
function opShow(v) {
  const pct = Math.round(v * 100), tr = $('#opTrack'), H = tr.clientHeight || 150, pad = 13, y = pad + (1 - v) * (H - 2 * pad);
  $('#opKnob').style.top = y + 'px'; $('#opKnob').textContent = pct; $('#opFill').style.height = Math.max(0, H - pad - y) + 'px';
  tr.setAttribute('aria-valuenow', pct); tr.setAttribute('aria-valuetext', pct + '%');
}
function opbarSync() {
  if (OB_RAF) { cancelAnimationFrame(OB_RAF); OB_RAF = 0; }
  const col = $('#opcol'), L = actLayer(); col.classList.toggle('on', !!L);
  pickSync(); onRender();
  document.querySelectorAll('#lon .lay').forEach(c => c.classList.toggle('act', !!L && (c.dataset.id === L.id || (!!c.dataset.set && c.dataset.set === (setOf(L) || {}).id))));
  oppSync(); lfSoon(); if (!L) return;
  const v = visUnits(), b = $('#opLay'), nm = unitName(L);
  $('#opLayT').textContent = shortName(nm);
  b.title = 'Đang chỉnh: ' + nm + ' — bấm để chỉnh độ đậm từng lớp';
  b.setAttribute('aria-label', b.title);
  opShow(L.opacity);
}
function setOpacity(LY, v, from) {
  v = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
  LY.opacity = v; LY.gl.setOpacity(v);
  if (from !== 'panel') { const r = document.querySelector(`#layers .lay[data-id="${CSS.escape(LY.id)}"] input[data-a=op]`); if (r) { r.value = v; r.nextElementSibling.textContent = Math.round(v * 100) + '%'; } }
  if (LY.id === ACT) opShow(v);
  if (from !== 'set') oppSync();
  clearTimeout(LY._st); LY._st = setTimeout(() => saveLayerState(LY), 400);
  // lớp trong bộ (QHPK, QHC xã…): cả bộ cùng độ đậm, kể cả khi chỉnh bằng cột độ đậm bên phải
  const S = from !== 'set' && setOf(LY);
  if (S) {
    for (const K of setMembers(S)) if (K !== LY && K.kind === 'vector') setOpacity(K, v, 'set');
    const r = document.querySelector(`#layers .lay.set[data-set="${CSS.escape(S.id)}"] input[data-a=sop]`); if (r && from !== 'panel') { r.value = v; r.nextElementSibling.textContent = Math.round(v * 100) + '%'; }
  }
}
(() => {
  const tr = $('#opTrack'), col = $('#opcol');
  const at = e => { const r = tr.getBoundingClientRect(), pad = 13; return 1 - (e.clientY - r.top - pad) / (r.height - 2 * pad); };
  const step = d => { const L = actLayer(); if (L) setOpacity(L, L.opacity + d, 'bar'); };
  tr.addEventListener('pointerdown', e => { const L = actLayer(); if (!L) return; e.preventDefault(); tr.setPointerCapture(e.pointerId); col.classList.add('drag'); setOpacity(L, at(e), 'bar'); });
  tr.addEventListener('pointermove', e => { if (!tr.hasPointerCapture(e.pointerId)) return; const L = actLayer(); if (L) setOpacity(L, at(e), 'bar'); });
  const up = e => { if (tr.hasPointerCapture(e.pointerId)) tr.releasePointerCapture(e.pointerId); col.classList.remove('drag'); };
  tr.addEventListener('pointerup', up); tr.addEventListener('pointercancel', up);
  tr.addEventListener('keydown', e => {
    const k = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
    if (k) { e.preventDefault(); step(k); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const L = actLayer(); if (L) setOpacity(L, e.key === 'End' ? 1 : 0, 'bar'); }
  });
  tr.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); step(e.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
  // nút +/−: bấm giữ để chạy liên tục
  for (const [id, d] of [['#opUp', 0.1], ['#opDn', -0.1]]) {
    const b = $(id); let t1 = 0, t2 = 0;
    const stop = () => { clearTimeout(t1); clearInterval(t2); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); step(d); stop(); t1 = setTimeout(() => { t2 = setInterval(() => step(d / 2), 90); }, 380); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
    b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); step(d); } });
  }
  $('#opLay').addEventListener('click', () => oppShow(!OPP.el));   // mở bảng độ đậm: mỗi lớp đang bật một thanh kéo
  // không để thao tác trên cột lọt xuống bản đồ (kéo, bấm tra cứu, cuộn zoom)
  L.DomEvent.disableClickPropagation(col); L.DomEvent.disableScrollPropagation(col);
  window.addEventListener('resize', () => { const A = actLayer(); if (A) opShow(A.opacity); oppShow(false); });
})();
function zoomTo(LY) {
  if (LY.xyz && !LY.xyz.sets) { LY.xyzLoad().then(() => zoomTo(LY)); return; }
  let pts;
  if (LY.kind === 'vector') { const v = LY.vd.extent(); pts = [[v[0], v[1]], [v[2], v[3]]].map(([x, y]) => Geo.toWGS(LY.crs, x + LY.vd.ox, y + LY.vd.oy)); }
  else if (LY.xyz) { const X = LY.xyz, z = X.z0, n = 2 ** z; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const k of X.sets[z] || []) { const [x, y] = k.split('_').map(Number); if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1; if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1; }
    const lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / n))) * 180 / Math.PI; pts = [[lat(y1), x0 / n * 360 - 180], [lat(y0), x1 / n * 360 - 180]]; }
  else if (LY.pyr) { const P = LY.pyr; let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity; for (const k of P.levels[0]) { const [i, j] = k.split('_').map(Number); if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; } pts = [[P.x0 + i0 * P.tm, P.y0 + j0 * P.tm], [P.x0 + (i1 + 1) * P.tm, P.y0 + (j1 + 1) * P.tm]].map(([x, y]) => Geo.toWGS(HN, x, y)); }
  else { const xs = LY.ovs.flatMap(o => [o.bbox[0], o.bbox[2]]), ys = LY.ovs.flatMap(o => [o.bbox[1], o.bbox[3]]); pts = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]].map(([x, y]) => Geo.toWGS(HN, x, y)); }
  if (pts.some(p => !isFinite(p[0]) || !isFinite(p[1]))) return;
  map.fitBounds(pts, { padding: [30, 30] });
}
/* Thẻ "Đang bật": mỗi lớp (hoặc cả bộ QHPK, QHC xã) một dòng: tay nắm đổi thứ tự – tên – tùy chỉnh – tắt. Độ đậm, hatch, chữ, lớp CAD… nằm trong
   phần tùy chỉnh, chỉ mở một lớp một lúc (TUNE = mã lớp hoặc 'S:'+mã bộ). */
let TUNE = null;
const IC_OFF = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const IC_TUNE = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="16" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="8" cy="17" r="2.6" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>';
const IC_DOTS = '<svg width="14" height="20" viewBox="0 0 14 20" aria-hidden="true"><g fill="currentColor"><circle cx="4" cy="4" r="1.6"/><circle cx="10" cy="4" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="4" cy="16" r="1.6"/><circle cx="10" cy="16" r="1.6"/></g></svg>';
const GRIP = '<span class="grip" data-drag="u" tabindex="0" role="button" aria-label="Kéo để đưa lớp lên trên hoặc xuống dưới (phím mũi tên lên/xuống)" title="Kéo lên/xuống: lớp ở trên vẽ đè lên lớp ở dưới">' + IC_DOTS + '</span>';
/* biểu tượng nhóm lớp, chọn theo tên nhóm */
const GI = d => '<span class="gi"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg></span>';
const groupIcon = g => GI(/tổng thể/i.test(g) ? '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>'
  : /phân khu/i.test(g) ? '<path d="M4 4h16v16H4z"/><path d="M4 11h9M13 4v16M13 14h7"/>'
  : /hiện trạng/i.test(g) ? '<path d="M12 21s-6.500-5.800-6.500-11a6.500 6.500 0 0 1 13 0c0 5.200-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>'
  : /dân số/i.test(g) ? '<circle cx="9" cy="8.500" r="3.200"/><path d="M3 19.500c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500M15.500 5.600a3.200 3.200 0 0 1 0 5.800M17.500 14.400c2.100.7 3.500 2.600 3.500 5.100"/>'
  : /ranh giới|phân vùng/i.test(g) ? '<path d="M5 5l9-1.5L20.500 10 18 19.500 7 20.500 3.500 13z" stroke-dasharray="3.200 3"/>'
  : /xã|phường/i.test(g) ? '<path d="M4 11l8-6.5 8 6.5V20H4z"/><path d="M10 20v-5.5h4V20"/>'
  : '<path d="M12 3.500l9 5-9 5-9-5zM3 13.500l9 5 9-5"/>');
const btnOff = n => `<button class="ib" data-a="off" title="Tắt lớp" aria-label="Tắt ${esc(n)}">${IC_OFF}</button>`;
const btnTune = (k, n) => `<button class="ib" data-a="tune" aria-expanded="${TUNE === k}" title="Tùy chỉnh: độ đậm, hatch, chữ…" aria-label="Tùy chỉnh ${esc(n)}">${IC_TUNE}</button>`;
const kidBtn = (k, w) => `<button class="chip kid${w ? ' ' + w : ''}" data-a="kid" data-k="${esc(k.id)}" aria-pressed="false" title="${esc(k.sub || k.name)}">${esc(k.short || k.name)}</button>`;
const opRow = (v, a) => `<div class="op"><b>Độ đậm</b><input type="range" min="0" max="1" step="0.01" value="${v}" data-a="${a}" aria-label="Độ đậm"><span>${Math.round(v * 100)}%</span></div>`;
const hatchRow = (cur, a) => `<div class="seg" role="group" aria-label="Kiểu hiển thị hatch"><b>Hatch</b>${[['cad', 'Như CAD', 'Như bản vẽ CAD'], ['mix', 'Nhạt + nét', 'Tô nhạt và giữ nét hatch'], ['fill', 'Tô kín', 'Tô kín màu']].map(([m, t, h]) => `<button class="chip ${cur === m ? 'on' : ''}" data-a="${a}" data-m="${m}" aria-pressed="${cur === m}" title="${h}">${t}</button>`).join('')}</div>`;
function layCard(LY, kid) {
  const V = LY.kind === 'vector', wait = LY.kind === 'stub';   // wait: vừa bấm bật, còn đang tải
  return `
    <div class="lay${kid ? ' kem' : ''}${TUNE === LY.id ? ' tune' : ''}" data-id="${esc(LY.id)}">
      <div class="hd">${kid ? '<span class="grip"></span>' : GRIP}<button class="nm" data-a="tune" title="${esc(LY.name + (LY.sub ? ' — ' + LY.sub : ''))}"><span>${esc(LY.name)}</span>${wait ? '<small>Đang tải…</small>' : ''}</button>${btnTune(LY.id, LY.name)}${btnOff(LY.name)}</div>
      <div class="adj">
        ${opRow(LY.opacity, 'op')}
        ${V && LY.vd.h.pats && LY.vd.h.pats.length ? hatchRow(LY.hatchMode || 'cad', 'hm') : ''}
        <div class="acts">
          <button class="chip" data-a="zoom">Phóng tới</button>
          ${LY.legend || LY.legUrl ? `<button class="chip" data-a="leg">Chú giải</button>` : ''}
          ${V ? `<button class="chip ${LY.showText ? 'on' : ''}" data-a="txt" title="Hiện chữ trên bản vẽ">Chữ</button><button class="chip" data-a="cad">Lớp CAD (${LY.vd.layers.length})</button>` : ''}
          <button class="chip" data-a="ren">Đổi tên</button>
          ${LY.builtIn ? '' : `<button class="chip" data-a="del">Xóa</button>`}
        </div>
        ${LY.sub ? `<p class="full">${esc(LY.sub)}</p>` : ''}
        ${V ? `<div class="cadl" data-cad></div>` : ''}
      </div>
    </div>`;
}
/* ---------- Bảng lớp có hai thẻ ----------
   "Chọn lớp" (#lpick): cây cố định theo loại quy hoạch, từ cấp lớn xuống nhỏ; QHPK và QHC xã chia tiếp theo 9 cực rồi tới từng phân khu, xã. Mỗi lớp
   chỉ có MỘT chỗ bật tắt ở đây. Thẻ này không đổi thứ tự theo người xem, chỉ thêm bớt khi danh sách lớp đổi; trạng thái bật, mở nhóm đặt sau (pickSync, pickFold).
   "Đang bật" (#lon): các lớp đang hiện, trên vẽ đè lên dưới: kéo đổi thứ tự, chỉnh độ đậm, hatch…, tắt từng lớp. */
/* "Đơn vị" = một lớp (kèm các lớp con của nó) hoặc cả một bộ lớp (QHPK, QHC xã…). */
const G_ORD = ['Quy hoạch tổng thể', 'Quy hoạch phân khu', 'Quy hoạch chung xã', '', 'Hiện trạng sử dụng đất', 'Ranh giới, phân vùng', 'Lớp đã thêm'];   // '' = nhóm khác (vd nhóm mới ở mục Quản lý)
const G_ABB = {   // chữ tắt để tìm được bằng ô tìm lớp
  'Quy hoạch tổng thể': 'QHTT', 'Quy hoạch phân khu': 'QHPK', 'Quy hoạch chung xã': 'QHC xã' };
const byGroup = (U, f = u => u.g) => { const G = [], by = {}; for (const u of U) { const g = f(u); if (!by[g]) G.push(by[g] = { g, units: [] }); by[g].units.push(u); } return G; };
function layUnits() {
  const ids = new Set(layers.map(l => l.id)), seen = new Set(), U = [];
  layers.slice().reverse().forEach((LY, i) => {
    if (LY.parent && ids.has(LY.parent)) return;
    const S = setOf(LY), key = S ? 'S:' + S.id : LY.id; if (seen.has(key)) return; seen.add(key);
    const g = (S && S.group) || LY.group || (LY.builtIn ? 'Lớp quy hoạch' : 'Lớp đã thêm');
    // lớp người xem tự thêm (CAD, KML, ranh từ bảng tọa độ): mặc định vẽ TRÊN các lớp dựng sẵn — thêm vào là để soi lên quy hoạch, nằm dưới thì bị hatch che
    U.push({ key, g, S, LY, z: S ? Math.max(0, ...setMembers(S).map(m => m.z || 0)) : (LY.z || (LY.builtIn ? 0 : 1000)), i });
  });
  return U.sort((a, b) => (b.z - a.z) || ((a.S && a.S.loai === 'qhc') - (b.S && b.S.loai === 'qhc')) || (a.i - b.i));   // cùng z: QHC xã nằm dưới (phân khu chi tiết hơn, vẽ đè lên)
}
// các nhóm trong thẻ "Chọn lớp" (và trong danh sách chọn của khung so sánh)
function orderGroups() {
  const at = g => { const i = G_ORD.indexOf(g); return i < 0 ? G_ORD.indexOf('') : i; };
  return byGroup(layUnits()).sort((a, b) => at(a.g) - at(b.g));
}
// thứ tự vẽ, trên cùng trước: mặc định theo z trong danh sách lớp, cả nhóm liền nhau (QHC xã ngay dưới QHPK); người xem kéo ở thẻ "Đang bật" thì theo thứ tự đã lưu ('order'.u)
function flatUnits() {
  const U = byGroup(layUnits(), u => u.S && u.S.loai ? '' : u.g).flatMap(x => x.units), O = store.get('order', null);
  if (O && O.u) {   // đơn vị đã có trong thứ tự đã lưu: xếp lại theo đó, đơn vị mới giữ chỗ mặc định
    const pos = new Map(O.u.map((k, i) => [k, i])), known = U.filter(u => pos.has(u.key)).sort((a, b) => pos.get(a.key) - pos.get(b.key));
    let j = 0; for (let i = 0; i < U.length; i++) if (pos.has(U[i].key)) U[i] = known[j++];
  }
  return U;
}
// đặt thứ tự vẽ: đơn vị trên cùng có zIndex lớn nhất, lớp con nằm trên lớp mẹ
function applyOrder(flat = flatUnits()) {
  let z = 10 + flat.length * 3;
  for (const u of flat) {
    for (const M of u.S ? setMembers(u.S) : [u.LY]) {
      if (M.gl && M.gl.options.zIndex !== z) M.gl.setZIndex(z);
      for (const k of layers) if (k.parent === M.id && k.gl && k.gl.options.zIndex !== z + 1) k.gl.setZIndex(z + 1);
    }
    z -= 3;
  }
}
/* Lúc mở trang có ~50 lớp lần lượt vào danh sách: dựng bảng lớp gộp một lần mỗi khung hình thay vì dựng lại cả bảng
   sau từng lớp (trước đây ~50 lần dựng + đo thanh độ đậm, điện thoại mất cả nửa giây) */
let LIST_RAF = 0, LIST_HOLD = false, PICK_H = '', ON_SIG = null;
function listSoon() { if (!LIST_RAF) LIST_RAF = requestAnimationFrame(() => { LIST_RAF = 0; renderLayerList(); }); }
function renderLayerList() {
  if (LIST_HOLD) { listSoon(); return; }
  if (LIST_RAF) { cancelAnimationFrame(LIST_RAF); LIST_RAF = 0; }
  const h = orderGroups().map(grpHtml).join('') + (DS_CFG ? `<div class="grp dsall"><h4><button class="gf" data-a="dsall">${groupIcon('dân số')}<span class="gt">Dân số 9 cực</span><i></i></button></h4></div>` : '');
  if (h !== PICK_H) { PICK_H = h; $('#lpick').innerHTML = h; pickFold(); }   // không đổi lớp nào thì giữ nguyên: không mất chỗ đang bấm, đang cuộn
  applyOrder();
  layFilter();
  opbarSync();
}
const BOX = '<i class="bx"></i>';
const rowBtn = (attr, name, note) => `<button class="rw" role="checkbox" aria-checked="false" ${attr}>${BOX}<span>${esc(name)}</span>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
function grpHtml(x) {
  const unit = x.units.length === 1 && x.units[0].S ? x.units[0].S.unit.toLowerCase() : 'lớp', t = x.g + (G_ABB[x.g] ? ` (${G_ABB[x.g]})` : '');
  return `<div class="grp" data-g="${esc(x.g)}" data-t="${esc(t)}"><h4><button class="gf" data-gf>${groupIcon(x.g)}<span class="gt">${esc(x.g)}</span><small data-u="${esc(unit)}"></small><i></i></button></h4><div class="gb">${x.units.map(u => u.S ? setRows(u.S, x.units.length === 1) : oneRow(u.LY)).join('')}</div></div>`;
}
function oneRow(LY) {
  const kids = layers.filter(k => k.parent === LY.id);
  return rowBtn(`data-a="one" data-k="${esc(LY.id)}" title="${esc(LY.sub || LY.name)}"`, LY.name) + (kids.length ? `<div class="subl kem" role="group" aria-label="Lớp kèm theo ${esc(LY.name)}">${kids.map(k => kidBtn(k)).join('')}</div>` : '');
}
// một bộ lớp: có chia cực (loai) thì dòng bật cả bộ rồi mỗi cực một dòng; không thì cả bộ là một dòng (bộ duy nhất của nhóm thì mở sẵn)
function setRows(S, solo) {
  const u = S.unit.toLowerCase(), M = setMembers(S), line = (c, name, K) => `<div class="cuc" data-l="${esc(S.id)}"${c == null ? '' : ` data-c="${c}"`}${solo && c == null ? ' data-solo' : ''}>
    <div class="hd"><button class="cbx" role="checkbox" aria-checked="false" data-a="grp" aria-label="Bật tắt cả ${K.length} ${esc(u)}: ${esc(name)}">${BOX}</button><button class="cn" data-a="copen" title="Chọn từng ${esc(u)}"><span>${esc(name)}</span><small data-u="${esc(u)}"></small><i></i></button></div>
    <div class="pick">${kidGrid(S, K)}<button class="lk" data-a="czoom">Phóng tới</button></div></div>`;
  if (!S.loai) return line(null, S.name, M);
  return rowBtn(`data-a="grp" data-l="${esc(S.id)}"`, `Cả ${M.length} ${u}`, setNote(S)) + [...CUC, ['', cucName('')]].map(([c, n]) => { const K = cucMem(S, c); return K.length ? line(c, n, K) : ''; }).join('');
}
function kidGrid(S, M) {
  const nm = k => String(k.short || k.name), len = M.map(k => nm(k).length).sort((a, b) => a - b), c4 = len[len.length >> 1] <= 5;   // tên ngắn (C1, SH-1…) xếp 4 cột, tên xã 3 cột
  const w = k => { const n = nm(k).length; return n > (c4 ? 15 : 24) ? 'w4' : n > (c4 ? 8 : 12) ? 'w2' : ''; };
  return `<div class="subl${c4 ? ' c4' : ''}" role="group" aria-label="${esc(S.unit)}">${M.slice().sort((a, b) => w(a).localeCompare(w(b))).map(k => kidBtn(k, w(k))).join('')}</div>`;   // tên dài xuống cuối cho ô thẳng hàng
}
// mở / gập nhóm (nhớ trên máy), cực (nhớ tới khi đóng trang)
const gOpen = () => new Set(store.get('gopen', ['Quy hoạch tổng thể', 'Lớp đã thêm']));
const cucKey = r => r.dataset.l + '/' + (r.dataset.c == null ? '*' : r.dataset.c);
function pickFold() {
  const O = gOpen();
  for (const g of document.querySelectorAll('#lpick .grp[data-g]')) { const o = O.has(g.dataset.g); g.classList.toggle('fold', !o); g.querySelector('.gf').setAttribute('aria-expanded', o); }
  for (const r of document.querySelectorAll('#lpick .cuc')) { const k = cucKey(r), o = SOPEN.has(k) ? SOPEN.get(k) : 'solo' in r.dataset; r.classList.toggle('open', o); r.querySelector('.cn').setAttribute('aria-expanded', o); }
}
const grpMem = r => { const S = SETS.get(r.dataset.l); return !S ? [] : r.dataset.c == null ? setMembers(S) : cucMem(S, r.dataset.c); };
// đánh dấu lớp đang bật, đếm theo cực, theo nhóm
function pickSync() {
  const el = $('#lpick'), on = new Set(layers.filter(layOn).map(l => l.id));
  const note = (m, n, all) => { m.textContent = n ? `${n}/${all}` : `${all} ${m.dataset.u}`; m.classList.toggle('on', n > 0); };
  for (const b of el.querySelectorAll('[data-k]')) { const v = on.has(b.dataset.k); b.classList.toggle('on', v); b.setAttribute(b.dataset.a === 'kid' ? 'aria-pressed' : 'aria-checked', v); }
  for (const r of el.querySelectorAll('[data-l]')) {
    const M = grpMem(r), n = M.filter(l => on.has(l.id)).length, b = r.matches('.cuc') ? r.querySelector('.cbx') : r;
    b.setAttribute('aria-checked', !n ? 'false' : n === M.length ? 'true' : 'mixed'); r.classList.toggle('on', n > 0);
    if (b !== r) note(r.querySelector('.cn small'), n, M.length);
  }
  for (const g of el.querySelectorAll('.grp[data-g]')) note(g.querySelector('.gf small'), g.querySelectorAll('[data-k].on').length, g.querySelectorAll('[data-k]').length);
}
// các dòng của thẻ "Đang bật", trên cùng trước; lớp con đang bật (Giao thông, Đê…) nằm ngay trên lớp mẹ
function onUnits() {
  return flatUnits().flatMap(u => u.S ? (setMembers(u.S).some(layOn) ? [u] : []) : [...layers.filter(k => k.parent === u.LY.id && layOn(k)).map(k => ({ key: k.id, LY: k, kid: true })), ...(layOn(u.LY) ? [u] : [])]);
}
function onRender() {   // chỉ dựng lại khi danh sách đang bật đổi, không thì thanh kéo đang cầm bị mất
  const U = onUnits(), el = $('#lon'), sig = U.map(u => u.S ? u.key + '=' + setMembers(u.S).filter(layOn).map(l => l.id + l.kind[0]).join() : u.key + u.LY.kind[0] + u.LY.name + (u.LY.vd ? '' : '-')).join('|');
  $('#layn').textContent = U.length || ''; $('#layOff').hidden = !U.length; $('#sortHint').hidden = U.filter(u => !u.kid).length < 2;
  if (sig === ON_SIG || el.querySelector('.dragging')) return; ON_SIG = sig;
  const cad = el.querySelector('.cadl.on'), keep = cad && cad.closest('.lay'), kid = keep && keep.dataset.id;   // đang mở danh sách lớp CAD của một lớp: giữ nguyên thẻ đó
  el.innerHTML = U.length ? `<div class="grp">${U.map(u => u.S ? setCard(u.S) : layCard(u.LY, u.kid)).join('')}</div>` : '<div class="none"><p>Chưa bật lớp nào.</p><button class="add" data-tab="pick">Chọn lớp</button></div>';
  const now = kid && el.querySelector(`.lay[data-id="${CSS.escape(kid)}"]`); if (now) now.replaceWith(keep);
}
// đổi thẻ; mỗi thẻ nhớ chỗ cuộn của mình
const TABS = { at: 'pick', y: {} };
function tabShow(t) {
  const sc = $('#panel .scroll'); TABS.y[TABS.at] = sc.scrollTop; TABS.at = t; $('#panel').dataset.tab = t;
  document.querySelectorAll('#ltabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  sc.scrollTop = TABS.y[t] || 0;
}
$('#panel').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b && b.id !== 'panel') tabShow(b.dataset.tab); });
// ô tìm lớp: chỉ còn các dòng khớp; khớp tên xã, phân khu thì mở sẵn cực của nó
function layFilter() {
  const q = norm($('#layq').value), el = $('#lpick'), hit = (...t) => t.some(x => norm(x).includes(q));
  el.classList.toggle('filtering', !!q);
  const show = (x, v) => { x.classList.toggle('nomatch', !v); return v; };
  const kid = (b, all) => { const K = layers.find(l => l.id === b.dataset.k); return show(b, all || (!!K && hit(K.name + ' ' + (K.short || '') + ' ' + (K.sub || '')))); };
  for (const g of el.querySelectorAll('.grp')) {
    const gm = !q || hit(g.dataset.t || 'Dân số 9 cực'); let any = gm;
    for (const b of g.querySelectorAll('.rw[data-l]')) show(b, gm);
    for (const b of g.querySelectorAll('.rw[data-k]')) {
      const nx = b.nextElementSibling, me = kid(b, gm); let k = false;
      if (nx && nx.matches('.subl')) { for (const c of nx.children) k = kid(c, me) || k; show(nx, k); }
      any = any || me || k;
    }
    for (const r of g.querySelectorAll('.cuc')) {
      const S = SETS.get(r.dataset.l), me = gm || hit(r.dataset.c == null ? S.name + ' ' + (S.sub || '') : 'cực ' + cucName(r.dataset.c)); let k = false;
      for (const b of r.querySelectorAll('.kid')) k = kid(b, me) || k;
      r.classList.toggle('qopen', !!q && k && !me); any = show(r, me || k) || any;
    }
    show(g, any);
  }
  $('#layqn').hidden = !q || !!el.querySelector('.grp:not(.nomatch)');
}
// đầu bảng: tắt hết các lớp (có Hoàn tác)
$('#layOff').onclick = () => {
  if (CMP) cmpOff();
  offUndo(layers.filter(layOn), layers);
};
function offUndo(on, all = on) {   // tắt các lớp này, có nút Hoàn tác; all: gồm cả lớp đang tạm chưa bật lại
  const kept = all.filter(stubOff), name = on.length === 1 ? (on[0].short && setOf(on[0]) ? setOf(on[0]).unit + ' ' + on[0].short : on[0].name) : on.length + ' lớp';
  for (const L of on) setVisible(L, false);
  opbarSync(); toastAct(`Đã tắt ${name}.`, 'Hoàn tác', () => { for (const L of kept) store.set('lay:' + L.id, { ...store.get('lay:' + L.id), visible: true }); for (const o of on) { const L = layers.find(l => l.id === o.id); if (L && !layOn(L)) { setStyle(L); setVisible(L, true); } } opbarSync(); }, 8000);
}
$('#layq').addEventListener('input', layFilter);
$('#layq').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.target.value = ''; layFilter(); e.stopPropagation(); } });
// thẻ "Đang bật": kéo tay nắm ⠿ (hoặc phím mũi tên lên/xuống khi tay nắm đang được chọn) để đổi lớp nào vẽ đè lên lớp nào
(() => {
  const el = $('#lon'), sc = () => el.closest('.scroll'), SIB = '.lay:not(.kem)';
  let D = null, raf = 0;
  const keyOf = it => it.dataset.set ? 'S:' + it.dataset.set : it.dataset.id;
  function move(sibs, i, to) {   // đưa dòng i tới trước dòng to (to = số dòng: xuống dưới cùng); lớp đang tắt giữ chỗ của nó
    const u = flatUnits().map(x => x.key), key = keyOf(sibs[i]), next = sibs[to] && keyOf(sibs[to]), last = keyOf(sibs[sibs.length - 1]);
    u.splice(u.indexOf(key), 1); u.splice(next ? u.indexOf(next) : u.indexOf(last) + 1, 0, key);
    store.set('order', { u }); renderLayerList();
    const n = [...el.querySelectorAll(SIB)].find(x => keyOf(x) === key); if (n) n.querySelector('.grip').focus({ preventScroll: true });
  }
  function target(y) {   // vị trí chèn theo toạ độ dọc con trỏ
    let to = D.sibs.length;
    for (let i = 0; i < D.sibs.length; i++) { if (i === D.idx) continue; const r = D.sibs[i].getBoundingClientRect();   // bỏ qua thẻ đang kéo (nó đi theo con trỏ)
      if (y < r.top + r.height / 2) { to = i; break; } }
    return to;
  }
  function mark(to) {
    D.sibs.forEach((x, i) => { x.classList.toggle('drop-b', i === to && x !== D.item && to !== D.idx && to !== D.idx + 1); });
    D.box.classList.toggle('drop-end', to === D.sibs.length && D.idx !== D.sibs.length - 1);
  }
  el.addEventListener('pointerdown', e => {
    const h = e.target.closest('[data-drag]'); if (!h || e.button > 0) return;
    const item = h.closest('.lay'), sibs = [...el.querySelectorAll(SIB)]; if (sibs.length < 2) return;
    e.preventDefault(); h.setPointerCapture(e.pointerId);
    D = { item, box: item.parentElement, sibs, idx: sibs.indexOf(item), y0: e.clientY, s0: sc().scrollTop, y: e.clientY, id: e.pointerId, to: -1 };
    item.classList.add('dragging');
  });
  el.addEventListener('pointermove', e => {
    if (!D || e.pointerId !== D.id) return;
    D.y = e.clientY; D.item.style.transform = `translateY(${D.y - D.y0 + sc().scrollTop - D.s0}px)`;
    D.to = target(D.y); mark(D.to);
    // gần mép khung cuộn: tự cuộn
    const r = sc().getBoundingClientRect(), v = D.y < r.top + 40 ? -8 : D.y > r.bottom - 40 ? 8 : 0;
    cancelAnimationFrame(raf); if (v) { const tick = () => { if (!D) return; sc().scrollTop += v; D.item.style.transform = `translateY(${D.y - D.y0 + sc().scrollTop - D.s0}px)`; D.to = target(D.y); mark(D.to); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  });
  const end = e => {
    if (!D || e.pointerId !== D.id) return; cancelAnimationFrame(raf);
    const d = D; D = null; d.item.classList.remove('dragging'); d.item.style.transform = '';
    d.sibs.forEach(x => x.classList.remove('drop-b')); d.box.classList.remove('drop-end');
    if (e.type === 'pointerup' && d.to >= 0 && d.to !== d.idx && d.to !== d.idx + 1) move(d.sibs, d.idx, d.to); else opbarSync();
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', e => {
    const h = e.target.closest && e.target.closest('[data-drag]'); if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault(); const sibs = [...el.querySelectorAll(SIB)], i = sibs.indexOf(h.closest('.lay')), to = e.key === 'ArrowUp' ? i - 1 : i + 2;
    if (to >= 0 && to <= sibs.length) move(sibs, i, to);
  });
})();
/* ---------- Bộ lớp (QHPK đang xin ý kiến, QHC xã…): mỗi phân khu/xã một lớp CAD riêng, gộp vào MỘT thẻ ----------
   Bật/tắt cả bộ hoặc từng phân khu/xã; độ đậm, kiểu hatch, chữ, triện áp dụng chung cho các lớp trong bộ.
   Triện (ký hiệu ô đất) nằm ở các lớp CAD tên "Triện · …" do công cụ ghép tách sẵn (tools/lib/trien.py). */
let SETS = new Map(), SGOP = new Map(), SOPEN = new Map();
const TRIEN = 'Triện · ';
function setOf(LY) { return LY && LY.set ? SETS.get(SGOP.get(LY.set) || LY.set) : null; }
/* ---------- QHC xã và phân khu xếp theo 9 cực ----------
   Trong danh sách lớp, bộ có trường loai (qhc, qhpk) được gộp theo loại: 7 bộ QHC xã thành một bộ "QHC xã", QHPK một bộ; mỗi bộ chia tiếp theo cực
   (trường cuc của lớp). Độ đậm, hatch, chữ, triện chỉnh chung cho cả bộ. LY.set vẫn là mã bộ gốc (địa chỉ quay video, mục Quản lý dùng mã này). */
const CUC = [['tt', 'Trung tâm'], ['b', 'Phía Bắc'], ['d', 'Phía Đông'], ['n', 'Phía Nam'], ['ntn', 'Nam, Tây Nam'], ['tn', 'Tây Nam'], ['t', 'Phía Tây'], ['tb', 'Tây Bắc'], ['sh', 'Sông Hồng']];
const LOAI = { qhc: { id: 'qhc.xa', name: 'QHC xã', g: 'Quy hoạch chung xã' }, qhpk: { id: 'qhpk_xyk', g: 'Quy hoạch phân khu' } };
function setsLoad(list) {
  SETS = new Map(); SGOP = new Map();
  for (const S of list || []) {
    const o = LOAI[S.loai]; if (!o) { SETS.set(S.id, S); continue; }
    const g = SETS.get(o.id); SGOP.set(S.id, o.id);
    if (S.id !== o.id && !store.get('set:' + o.id, null) && store.get('set:' + S.id, {}).trien === false) store.set('set:' + o.id, { trien: false });   // người xem đã tắt triện ở bộ cũ
    SETS.set(o.id, Object.assign({}, S, { id: o.id, name: o.name || (g || S).name, group: o.g, sub: o.g, members: (g ? g.members : []).concat(S.members) }));
  }
}
const cucName = c => (CUC.find(x => x[0] === c) || ['', 'Chưa xếp cực'])[1];
const setTitle = S => S.name.match(/^(QHPK|QHC xã)\s*(.*)$/) || [0, S.name, ''];   // "QHPK đang xin ý kiến" → "QHPK" và "đang xin ý kiến"
const setNote = S => setTitle(S)[2];
const cucOf = L => CUC.some(x => x[0] === L.cuc) ? L.cuc : '';
const cucMem = (S, c) => setMembers(S).filter(L => cucOf(L) === c);
/* ---------- Dân số theo cực: data/danso.bin (khóa riêng như lớp mới, ghi bằng `qh.py danso`), số theo tờ trình và thuyết minh ----------
   {ngay, ghi, cuc: {mã cực: {ht: [tổng, đô thị, nông thôn, năm], qh: [[năm, tổng, đô thị, nông thôn]], ghi, nguon,
                              ds: [{id: mã lớp (hoặc null), ten, loai: 'xa' | 'pk' | 'kn', ht, qh, ghi}]}}} */
let DS_CFG = null, DS_P = null;
const dsLoad = () => DS_P || (DS_P = fetchBytes(DS_CFG.f).then(u => decBytes(u, DS_CFG.f)).then(b => JSON.parse(new TextDecoder().decode(b))).catch(e => { DS_P = null; throw e; }));
function dsRows(u) {   // hiện trạng rồi từng mốc quy hoạch; số nào văn bản không nêu thì bỏ
  const row = (label, t, dt, nt) => {
    const s = [dt != null && `<span>đô thị ${nf(dt, 0)}</span>`, nt != null && `<span>nông thôn ${nf(nt, 0)}</span>`].filter(Boolean).join('');
    return t == null && !s ? '' : `<dt>${esc(label)}</dt><dd>${t == null ? '' : `<b>${nf(t, 0)}</b>`}${s}</dd>`;
  };
  const h = u.ht || [], r = row('Hiện trạng' + (h[3] ? ' ' + h[3] : ''), h[0], h[1], h[2]) + (u.qh || []).map(q => row(q[0] ? 'Đến ' + q[0] : 'Quy hoạch', q[1], q[2], q[3])).join('');
  return r && `<dl class="dsl">${r}</dl>`;
}
const dsUnit = (u, on) => `<div class="ds-u${on ? ' on' : ''}"><b>${esc(u.ten)}</b>${dsRows(u) || '<p>Văn bản chưa nêu số.</p>'}${u.ghi ? `<p>${esc(u.ghi)}</p>` : ''}</div>`;
async function dsShow(c, id) {   // c: mã cực, '' = bảng cả 9 cực; id: xã/phân khu cần đưa lên trước mắt
  let D; try { D = await dsLoad(); } catch (e) { console.error(e); toast('Không tải được số dân. Kiểm tra mạng rồi bấm lại.', 5000); return; }
  const C = c && D.cuc[c], X = '<button class="x" data-r="x" aria-label="Đóng">×</button>';
  const head = `<div class="ds-h"><h3>${C ? 'Dân số cực ' + esc(cucName(c)) : 'Dân số 9 cực'}</h3>${X}</div><p>Đơn vị: người. ${esc(D.ghi || '')}</p>`;
  let body = '';
  if (!C) body = CUC.map(([k, n]) => D.cuc[k] ? `<button class="ds-u" data-c="${k}"><b>${esc(n)} ›</b>${dsRows(D.cuc[k]) || '<p>Tờ trình chưa nêu tổng số.</p>'}</button>` : '').join('');
  else {
    body = dsUnit(Object.assign({}, C, { ten: 'Cả cực' }));
    for (const [loai, t] of [['xa', 'Xã'], ['pk', 'Phân khu'], ['kn', 'Khu chức năng']]) {
      const U = (C.ds || []).filter(u => u.loai === loai); if (U.length) body += `<h4 class="ds-sec">${t}</h4>` + U.map(u => dsUnit(u, !!id && u.id === id)).join('');
    }
    body += `${C.nguon ? `<p>Nguồn: ${esc(C.nguon)}</p>` : ''}<button class="lk" data-c="">‹ Dân số 9 cực</button>`;
  }
  dialog(head + body, { mount: (box, close) => {
    box.scrollTop = 0;
    box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { close(null); dsShow(b.dataset.c); });
    const on = box.querySelector('.ds-u.on'); if (on) requestAnimationFrame(() => on.scrollIntoView({ block: 'center' }));
  } });
}
function dsFill() {   // ô tra cứu tại điểm: số dân của xã, phân khu vừa bấm
  const els = $('#info').querySelectorAll('.ds[data-ds]'); if (!els.length) return;
  dsLoad().then(D => { for (const el of els) {
    const C = D.cuc[el.dataset.c], u = C && (C.ds || []).find(x => x.id === el.dataset.ds), r = u && dsRows(u);
    if (r) el.innerHTML = `<small>Dân số (người)</small>${r}<button class="lk" data-dsc="${esc(el.dataset.c)}" data-dsid="${esc(u.id)}">Xem cả cực ›</button>`;
  } }).catch(e => console.error(e));
}
function setMembers(S) { return S.members.map(id => layers.find(l => l.id === id)).filter(Boolean); }
function setState(S) { return Object.assign({ trien: true }, store.get('set:' + S.id, {})); }
function setSave(S, patch) { store.set('set:' + S.id, Object.assign(setState(S), patch)); }
// đặt trạng thái triện của bộ cho một lớp thành viên (lúc lớp vừa tải, hoặc lúc bấm nút Triện); trả về true nếu có thay đổi
function setApplyTo(LY) {
  const S = setOf(LY); if (!S || !LY.vd) return false;
  const v = setState(S).trien ? 0 : 1; let ch = false;
  for (const l of LY.vd.layers) if (l.n.startsWith(TRIEN) && LY.vd.hidden[l.i] !== v) { LY.vd.hidden[l.i] = v; ch = true; }
  return ch;
}
// lớp trong bộ sắp hiện: lấy độ đậm, hatch, chữ của lớp đang bật cùng bộ
function setStyle(LY) {
  const S = setOf(LY), F = S && LY.kind === 'vector' && setMembers(S).find(l => l !== LY && l.visible && l.kind === 'vector'); if (!F) return;
  LY.opacity = F.opacity; LY.hatchMode = F.hatchMode; LY.showText = F.showText; if (LY.gl) LY.gl.setOpacity(LY.opacity);
}
// những gì đang bật trong bộ: "Cả 39 phân khu", "Phía Bắc; C1, C3" (đủ cả cực thì ghi tên cực)
function setWhat(S) {
  const M = setMembers(S), on = M.filter(layOn), nm = k => String(k.short || k.name); if (on.length === M.length) return `Cả ${M.length} ${S.unit.toLowerCase()}`;
  if (!S.loai) return on.map(nm).join(', ');
  const full = [], part = [];
  for (const [c, n] of [...CUC, ['', cucName('')]]) { const K = cucMem(S, c), k = K.filter(layOn); if (k.length > 1 && k.length === K.length) full.push('cả ' + n); else part.push(...k.map(nm)); }
  const t = [...full, ...part].join(', '); return t.charAt(0).toUpperCase() + t.slice(1);
}
function setCard(S) {
  const M = setMembers(S), F = M.find(l => layOn(l) && l.kind === 'vector') || null, st = setState(S), key = 'S:' + S.id, what = setWhat(S), n = M.filter(layOn).length;
  const op = F ? F.opacity : (M[0] && M[0].opacity != null ? M[0].opacity : 0.85), hm = F ? (F.hatchMode || 'cad') : 'cad', txt = F ? !!F.showText : true;
  return `
    <div class="lay set${TUNE === key ? ' tune' : ''}" data-set="${esc(S.id)}">
      <div class="hd">${GRIP}<button class="nm" data-a="tune" title="${esc(S.name + ' — ' + what)}"><span>${esc(S.name)}</span><small>${F ? '' : 'Đang tải… '}${n < M.length ? `${n}/${M.length}: ` : ''}${esc(what)}</small></button>${btnTune(key, S.name)}${btnOff(S.name)}</div>
      <div class="adj">
        ${opRow(op, 'sop')}
        ${hatchRow(hm, 'shm')}
        <div class="acts">
          <button class="chip" data-a="szoom">Phóng tới</button>
          ${M.some(l => l.legend || l.legUrl) ? `<button class="chip" data-a="sleg">Chú giải</button>` : ''}
          <button class="chip ${txt ? 'on' : ''}" data-a="stxt" title="Hiện chữ trên bản vẽ">Chữ</button>
          <button class="chip ${st.trien ? 'on' : ''}" data-a="strien" aria-pressed="${st.trien}" title="Ký hiệu ô đất (mã chức năng, chỉ tiêu) trên bản vẽ">Triện</button>
        </div>
        ${what.length > 32 ? `<p class="full">${esc(what)}</p>` : ''}
      </div>
    </div>`;
}
// bật / tắt cả bộ hoặc chỉ các lớp M của bộ (một cực); lớp chưa tải thì tải (song song)
function setShow(S, v, M = setMembers(S)) {
  if (!v) M.forEach(stubOff);
  for (const L of M) if (layOn(L) !== v) { if (v) setStyle(L); setVisible(L, v); }
  opbarSync();
}
// thay đổi chung cho mọi lớp đã tải của bộ (lớp chưa tải sẽ nhận theo lớp đầu tiên lúc bật)
function setEach(S, fn) { for (const L of setMembers(S)) if (L.kind === 'vector') fn(L); }
function setZoom(S, M = setMembers(S)) {
  const V = M.filter(l => l.visible && l.kind === 'vector');
  if (!V.length) { toast(M.some(layOn) ? 'Lớp đang tải, chờ hiện lên rồi bấm lại.' : 'Bật ít nhất một ' + S.unit.toLowerCase() + ' để phóng tới.', 3000); return; }
  let b = null;
  for (const Y of V) { const v = Y.vd.extent(); const pts = [[v[0], v[1]], [v[2], v[3]]].map(([x, y]) => Geo.toWGS(Y.crs, x + Y.vd.ox, y + Y.vd.oy)); const lb = L.latLngBounds(pts); b = b ? b.extend(lb) : lb; }
  if (b && b.isValid()) map.fitBounds(b, { padding: [30, 30] });
}
function setClick(S, a, btn, card) {
  const M = setMembers(S);
  if (a === 'szoom') setZoom(S);
  if (a === 'strien') {
    const on = !setState(S).trien; setSave(S, { trien: on }); btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on);
    for (const L of M) if (L.kind === 'vector' && setApplyTo(L)) { L.gl.redraw(); saveLayerState(L); }
    toast(on ? 'Đã bật triện (ký hiệu ô đất)' : 'Đã tắt triện (ký hiệu ô đất)', 1800);
  }
  if (a === 'stxt') { const on = !btn.classList.contains('on'); btn.classList.toggle('on', on); setEach(S, L => { L.showText = on; if (L.visible) L.gl.redraw(); saveLayerState(L); }); }
  if (a === 'shm') { card.querySelectorAll('[data-a=shm]').forEach(x => { x.classList.toggle('on', x === btn); x.setAttribute('aria-pressed', x === btn); }); setEach(S, L => { L.hatchMode = btn.dataset.m; if (L.visible) L.gl.redraw(); saveLayerState(L); }); }
  if (a === 'sleg') { const L = M.find(l => l.visible && (l.legend || l.legUrl)) || M.find(l => l.kind === 'vector' && (l.legend || l.legUrl)); if (L) showLegend(L); else toast('Bật một ' + S.unit.toLowerCase() + ' để xem chú giải.', 3000); }
}
$('#lon').addEventListener('input', e => {
  const card = e.target.closest('.lay'); if (!card) return;
  if (card.dataset.set) { const S = SETS.get(card.dataset.set); if (S && e.target.dataset.a === 'sop') { const v = +e.target.value; setEach(S, L => setOpacity(L, v, 'set')); e.target.nextElementSibling.textContent = Math.round(v * 100) + '%'; } return; }
  const LY = layers.find(l => l.id === card.dataset.id);
  if (e.target.dataset.a === 'op' && LY.gl) { if (ACT !== LY.id && LY.visible) setAct(LY); setOpacity(LY, +e.target.value, 'panel'); e.target.nextElementSibling.textContent = Math.round(LY.opacity * 100) + '%'; }
  if (e.target.dataset.cadsearch != null) fillCad(LY, card.querySelector('[data-cad]'), e.target.value);
});
$('#lon').addEventListener('change', e => {
  const card = e.target.closest('.lay'), LY = card && layers.find(l => l.id === card.dataset.id); if (!LY) return;
  const a = e.target.dataset.a;
  if (a === 'cl') { LY.vd.hidden[+e.target.dataset.i] = e.target.checked ? 0 : 1; afterCadChange(LY, card); }
  if (a === 'cg') { const g = e.target.dataset.g; LY.vd.layers.forEach(l => { if (groupOf(l.n) === g) LY.vd.hidden[l.i] = e.target.checked ? 0 : 1; }); afterCadChange(LY, card, true); }
});
function afterCadChange(LY, card, refill) { clearTimeout(LY._rd); LY._rd = setTimeout(() => LY.gl.redraw(), 150); saveLayerState(LY); if (refill) { const box = card.querySelector('[data-cad]'); fillCad(LY, box, (box.querySelector('input[type=search]') || {}).value || ''); } }
// thẻ "Chọn lớp": bấm ô vuông để bật tắt (một lớp, một cực, cả bộ); bấm tên nhóm, tên cực để mở ra chọn từng xã, phân khu
$('#lpick').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a, r = b.closest('[data-l]');
  if (a === 'dsall') dsShow('');
  else if (b.dataset.gf != null) { const g = b.closest('.grp').dataset.g, O = gOpen(); O.has(g) ? O.delete(g) : O.add(g); store.set('gopen', [...O]); pickFold(); }
  else if (a === 'copen') { const o = !r.classList.contains('open'); SOPEN.set(cucKey(r), o); pickFold(); if (o) r.scrollIntoView({ block: 'nearest' }); }
  else if (a === 'one' || a === 'kid') { const K = layers.find(l => l.id === b.dataset.k); if (!K) return; if (!layOn(K)) setStyle(K); setVisible(K, !layOn(K)); opbarSync(); }
  else if (a === 'grp') { const M = grpMem(r), on = M.filter(layOn); if (on.length === M.length) offUndo(on); else setShow(SETS.get(r.dataset.l), true, M); }
  else if (a === 'czoom') { $('#panel').classList.remove('open'); setZoom(SETS.get(r.dataset.l), grpMem(r)); }   // điện thoại: đóng bảng để thấy chỗ vừa phóng tới
});
$('#lon').addEventListener('click', e => {
  const btn = e.target.closest('button'), card = btn && btn.closest('.lay'); if (!card) return;
  const LY = layers.find(l => l.id === card.dataset.id), S = card.dataset.set && SETS.get(card.dataset.set), a = btn.dataset.a;
  if (a === 'off') { offUndo(S ? setMembers(S).filter(layOn) : [LY]); return; }
  if (a === 'tune') {   // mở phần tùy chỉnh của lớp này, đóng của lớp khác; cột độ đậm bên phải chuyển sang lớp này
    const k = S ? 'S:' + S.id : LY.id; TUNE = TUNE === k ? null : k;
    document.querySelectorAll('#lon .lay').forEach(c => { const o = !!TUNE && c === card; c.classList.toggle('tune', o); c.querySelector('.ib[data-a=tune]').setAttribute('aria-expanded', o); });
    const A = LY || setMembers(S).find(l => l.visible); if (A && A.visible) setAct(A);
    if (TUNE) card.querySelector('.adj').scrollIntoView({ block: 'nearest' });
    return;
  }
  if (a === 'zoom' || a === 'szoom') $('#panel').classList.remove('open');
  if (S) { setClick(S, a, btn, card); return; }
  if (LY.kind === 'stub') return;   // còn đang tải
  if (a === 'zoom') zoomTo(LY);
  if (a === 'cad') { const box = card.querySelector('[data-cad]'); box.classList.toggle('on'); if (box.classList.contains('on')) { box.innerHTML = `<input type="search" data-cadsearch placeholder="Lọc theo tên lớp hoặc loại đất" aria-label="Lọc lớp CAD"><div data-list></div>`; fillCad(LY, box, ''); } }
  if (a === 'hm') { LY.hatchMode = btn.dataset.m; card.querySelectorAll('[data-a=hm]').forEach(x => { x.classList.toggle('on', x === btn); x.setAttribute('aria-pressed', x === btn); }); LY.gl.redraw(); saveLayerState(LY); }
  if (a === 'txt') { LY.showText = !LY.showText; btn.classList.toggle('on', LY.showText); LY.gl.redraw(); saveLayerState(LY); }
  if (a === 'leg') showLegend(LY);
  if (a === 'ren') renameLayer(LY);
  if (a === 'del') deleteLayer(LY);
  if (a === 'all' || a === 'none') { LY.vd.hidden.fill(a === 'all' ? 0 : 1); afterCadChange(LY, card, true); }
});
function fillCad(LY, box, q) {
  const list = box.querySelector('[data-list]'); const vd = LY.vd; const nq = norm(q);
  const groups = new Map();
  for (const l of vd.layers) {
    if (nq && !norm(l.n + ' ' + l.land).includes(nq)) continue;
    const g = groupOf(l.n); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(l);
  }
  const order = [...groups.keys()].sort((p, q2) => (p === 'Khác') - (q2 === 'Khác') || p.localeCompare(q2));
  let html = `<div class="acts" style="padding:0 0 4px"><button class="chip" data-a="all">Bật tất cả</button><button class="chip" data-a="none">Tắt tất cả</button></div>`;
  for (const g of order) {
    const arr = groups.get(g).sort((p, q2) => (q2.nP - p.nP) || p.n.localeCompare(q2.n));
    const allOn = arr.every(l => !vd.hidden[l.i]);
    const gl = /QHDD$/i.test(g) ? g + ' · đợt đầu' : /QHDH$/i.test(g) ? g + ' · dài hạn' : g;
    html += `<div class="grp"><label class="gh"><input type="checkbox" data-a="cg" data-g="${esc(g)}" ${allOn ? 'checked' : ''}>${esc(gl)} <span class="cnt">${arr.length} lớp</span></label>`;
    html += arr.map(l => `<label class="row"><input type="checkbox" data-a="cl" data-i="${l.i}" ${vd.hidden[l.i] ? '' : 'checked'}><span class="sw" style="background:${hex(l.sw)}"></span><span class="t">${esc(l.land || l.n.replace(/^Phân khu [^·]+? · /, ''))}${l.land ? `<i>${esc(l.n.replace(/^Phân khu [^·]+? · /, ''))}</i>` : ''}<i>${[l.nP && l.nP + ' vùng', l.nL && l.nL + ' đường', l.nT && l.nT + ' chữ'].filter(Boolean).join(' · ')}</i></span></label>`).join('');
    html += `</div>`;
  }
  if (!groups.size) html += `<div class="more">Không có lớp khớp “${esc(q)}”.</div>`;
  list.innerHTML = html;
}

/* ---------- Hộp thoại ---------- */
function dialog(html, onMount) {
  return new Promise(res => {
    const d = $('#dlg'), box = $('#dlgBox'); box.innerHTML = html; d.classList.add('on');
    const close = v => { d.classList.remove('on'); box.innerHTML = ''; d.onclick = null; document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', key);
    d.onclick = e => { if (e.target === d) close(null); const b = e.target.closest('[data-r]'); if (b) close(b.dataset.r === 'ok' ? (onMount && onMount.value ? onMount.value() : true) : null); };
    if (onMount && onMount.mount) onMount.mount(box, close);
    const f = box.querySelector('input,select,button.pri'); if (f) f.focus();
  });
}
async function renameLayer(LY) {
  const v = await dialog(`<h3>Đổi tên lớp</h3><label for="rn">Tên hiển thị</label><input type="text" id="rn" value="${esc(LY.name)}"><div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Lưu</button></div>`,
    { value: () => $('#rn').value.trim(), mount: (box, close) => box.querySelector('#rn').addEventListener('keydown', e => { if (e.key === 'Enter') close($('#rn').value.trim()); }) });
  if (v) { LY.name = v; saveLayerState(LY); renderLayerList(); cmpFill(); }
}
async function deleteLayer(LY) {
  const ok = await dialog(`<h3>Xóa lớp “${esc(LY.name)}”?</h3><p>Lớp sẽ bị gỡ khỏi trang và khỏi bộ nhớ của trình duyệt này. File gốc trên máy không bị ảnh hưởng.</p><div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Xóa lớp</button></div>`);
  if (!ok) return;
  map.removeLayer(LY.gl); layers.splice(layers.indexOf(LY), 1); if (LY.kind === 'vector') { vwDrop(LY); tcDrop(LY.id); }
  if (LY.ovs) LY.ovs.forEach(o => o.src.forEach(u => { if (u.startsWith('blob:')) URL.revokeObjectURL(u); }));
  IDB.del(LY.id).catch(() => {}); renderLayerList(); clearHL(); if (CMP) { if (CMP.l === 'L:' + LY.id || CMP.r === 'L:' + LY.id) cmpOff(); else { cmpFill(); cmpUpdate(); } }
}
/* ---------- Chú giải: bảng nổi cạnh bản đồ (không che bản đồ), phóng to được, lọc nhanh ---------- */
let LEG = null; // chú giải dạng danh sách (ô mẫu cắt từ tờ chú giải gốc)
const LZ = [0.8, 1, 1.2, 1.45, 1.75, 2.1];
const LP = { el: null, LY: null, tab: 'a', z: store.get('legz', 1), col: store.get('legcol', -1), q: '', img: new Map() };
async function legImgSrc(LY, quiet) {
  if (LY && LY.legImg) { // cả bảng chú giải vẽ lại từ CAD: tải + giải mã một lần, giữ thẻ ảnh để mở lại ngay
    if (LP.img.has(LY.legImg)) return LP.img.get(LY.legImg);
    const key = LY.legImg;
    const p = (async () => {
      if (!quiet) busy('Đang mở chú giải…');
      try { const src = await encUrl(LY.legImg, 'image/webp'); const im = new Image(); im.alt = 'Bảng chú giải (vẽ lại từ CAD)'; im.src = src; try { await im.decode(); } catch (e) { /* hiện rồi giải mã */ } return im; }
      catch (e) { console.warn(e); LP.img.delete(key); return ''; } finally { if (!quiet) busy(false); }
    })();
    LP.img.set(LY.legImg, p); return p;
  }
  if (!LY || !LY.legend) return '';
  if (LP.img.has(LY.legend)) return LP.img.get(LY.legend);
  let src = LY.legend;
  if (ENC && LY.builtIn) { busy('Đang mở chú giải…'); try { src = await encUrl(LY.legend.replace(/\.jpg$/, '.bin'), 'image/jpeg'); } catch (e) { console.warn(e); return ''; } finally { busy(false); } }
  LP.img.set(LY.legend, src); return src;
}
function legEl() {
  if (LP.el) return LP.el;
  const el = document.createElement('section'); el.id = 'legp'; el.setAttribute('aria-label', 'Chú giải');
  el.innerHTML = `<div class="lp-h"><button class="lp-grip" data-lp="size" aria-label="Kéo cao hoặc thu thấp bảng chú giải"></button>
    <div class="lp-top"><b class="lp-ttl">Chú giải</b><div class="lp-tools"><button data-lp="zo" aria-label="Thu nhỏ chữ và ô mẫu">A−</button><button data-lp="zi" aria-label="Phóng to chữ và ô mẫu">A+</button><button data-lp="x" aria-label="Đóng chú giải">✕</button></div></div>
    <div class="lp-tabs" role="tablist"></div>
    <div class="lp-colsel" role="group" aria-label="Chọn cột ký hiệu"></div>
    <input class="lp-q" type="search" placeholder="Lọc nhanh: cây xanh, y tế, công nghiệp…" aria-label="Lọc chú giải"></div>
    <div class="lp-b"></div>`;
  document.body.appendChild(el); LP.el = el;
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-lp]');
    if (b) {
      const a = b.dataset.lp;
      if (a === 'x') closeLegend();
      if (a === 'zi' || a === 'zo') { LP.z = Math.max(0, Math.min(LZ.length - 1, LP.z + (a === 'zi' ? 1 : -1))); store.set('legz', LP.z); legRender(); }
      if (a === 'size') el.classList.toggle('tall');
    }
    const t = e.target.closest('[data-tab]'); if (t) { LP.tab = t.dataset.tab; legRender(); }
    const cc = e.target.closest('[data-col]'); if (cc) { LP.col = +cc.dataset.col; store.set('legcol', LP.col); legRender(); }
  });
  el.querySelector('.lp-q').addEventListener('input', e => { LP.q = e.target.value; legRender(); });
  let lastW = 0; new ResizeObserver(() => { const w = el.querySelector('.lp-b').clientWidth; if (el.classList.contains('on') && Math.abs(w - lastW) > 8) { lastW = w; legRender(); } }).observe(el);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el.classList.contains('on') && !$('#dlg').classList.contains('on')) closeLegend(); });
  return el;
}
// chú giải của lớp: lớp CAD có chú giải vẽ lại từ chính bảng chú giải trong CAD (nét) thì dùng; không thì dùng chú giải cắt từ ảnh quét
async function legData(LY, quiet) {
  if (LY && LY.legUrl) {
    if (!LY._legP) LY._legP = (async () => {
      if (!quiet) busy('Đang mở chú giải…');
      try { let u = await decBytes(await fetchBytes(LY.legUrl), LY.legUrl); if (u[0] === 0x1f && u[1] === 0x8b) u = await gunzip(u); LY.leg = await legPrep(JSON.parse(new TextDecoder().decode(u))); }
      catch (e) { console.warn(e); LY._legP = null; } finally { if (!quiet) busy(false); }   // hỏng mạng: lần sau mở tải lại
    })();
    await LY._legP;
    if (LY.leg) return LY.leg;
  }
  if (!LEG) { const L2 = layers.find(l => l.xyz && !l.xyz.sets && l.xyzLoad); if (L2) { try { if (!quiet) busy('Đang mở chú giải…'); await L2.xyzLoad(); } catch (e) { console.error(e); } finally { if (!quiet) busy(false); } } }
  return LEG;
}
// ảnh ô mẫu: đổi data URL → blob URL và giải mã sẵn một lần; giữ lại ảnh đã giải mã để đổi thẻ, mở lại không phải chờ
async function legPrep(G) {
  G._keep = [];
  for (const t of ['a', 'b']) {
    const P = G[t]; if (!P || !P.sprite || !P.sprite.startsWith('data:')) continue;
    const i = P.sprite.indexOf(','), mime = P.sprite.slice(5, P.sprite.indexOf(';')), bin = atob(P.sprite.slice(i + 1)), u = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
    P.sprite = URL.createObjectURL(new Blob([u], { type: mime }));
    const im = new Image(); im.src = P.sprite; try { await im.decode(); } catch (e) { /* trình duyệt cũ: tự giải mã khi hiện */ } G._keep.push(im);
  }
  return G;
}
async function legRender() {
  /* lớp có ảnh chú giải riêng (vd 9 cực), không phải tờ chú giải QHTT dùng chung: chỉ hiện ảnh đó, vừa bề ngang bảng */
  const own = !!(LP.LY && LP.LY.legend && !LP.LY.legUrl && !/qhtt_trinh/.test(LP.LY.legend));
  const G = own ? null : await legData(LP.LY);
  const el = legEl(), body = el.querySelector('.lp-b'), k = LZ[LP.z];
  const hasImg = !!(LP.LY && (LP.LY.legImg || LP.LY.legend));
  const tabs = G ? [['a', G.na || 'Sử dụng đất'], ['b', G.nb || 'Ký hiệu chức năng'], ['img', LP.LY && LP.LY.legImg ? 'Cả bảng' : 'Ảnh gốc']].filter(([k]) => k === 'img' ? hasImg : !!G[k]) : [['img', (LP.LY && LP.LY.legName) || 'Ảnh gốc']];
  if (!tabs.some(t => t[0] === LP.tab)) LP.tab = tabs[0][0];
  el.querySelector('.lp-ttl').textContent = 'Chú giải' + (LP.LY ? ' — ' + LP.LY.name : '');
  el.querySelector('.lp-tabs').innerHTML = tabs.map(([t, n]) => `<button class="chip ${LP.tab === t ? 'on' : ''}" data-tab="${t}" role="tab" aria-selected="${LP.tab === t}">${n}</button>`).join('');
  el.querySelector('.lp-q').hidden = LP.tab === 'img';
  if (LP.tab !== 'a') el.querySelector('.lp-colsel').innerHTML = '';
  el.style.setProperty('--k', k);
  if (LP.tab === 'img') {
    const src = await legImgSrc(LP.LY);
    if (src && typeof src === 'object') { // thẻ ảnh đã giải mã sẵn: gắn lại, không tạo mới
      const w = document.createElement('div'); w.className = 'lp-img'; src.style.width = Math.round(body.clientWidth * 2 * k) + 'px'; w.append(src); body.replaceChildren(w); return;
    }
    body.innerHTML = src ? `<div class="lp-img"><img src="${esc(src)}" alt="Tờ chú giải gốc" style="width:${Math.round((own ? body.clientWidth - 18 : body.clientWidth * 1.4) * k)}px"></div>` : `<div class="lp-none">${hasImg ? 'Không tải được ảnh chú giải. Kiểm tra mạng rồi mở lại.' : 'Lớp này không có chú giải.'}</div>`;
    return;
  }
  const P = G[LP.tab], q = norm(LP.q), ncol = Math.round(P.sw / P.cw), mob = window.innerWidth <= 760;
  const one = LP.tab === 'a' && LP.col >= 0;
  // kích thước ô mẫu làm tròn điểm ảnh để không bị xén mép
  const base = LP.tab === 'a' ? (one ? 1.0 : mob ? 0.52 : 0.6) : (G === LEG ? (mob ? 0.4 : 0.44) : (mob ? 0.52 : 0.58)); // ký hiệu vẽ từ CAD nét: cho to hơn
  let cw = Math.round(P.cw * base * k), ch = Math.round(P.ch * base * k);
  // vừa khung: chữ to thì cột tên hẹp lại, chưa đủ thì thu ô mẫu — không để ô ký hiệu nào bị khuất
  const nc = LP.tab === 'a' ? (one ? 1 : 4) : 1, W = body.clientWidth || 360, GAP = 6, PAD = 26;
  let lw = Math.round((mob ? 132 : 170) * Math.sqrt(k));
  const fits = () => lw + nc * (cw + GAP) + PAD <= W;
  if (!fits()) lw = Math.max(Math.round(W * (nc > 1 ? 0.42 : 0.5)), W - PAD - nc * (cw + GAP));
  if (!fits()) { const c2 = Math.floor((W - PAD - lw) / nc) - GAP; if (c2 >= 30) { ch = Math.round(ch * c2 / cw); cw = c2; } }
  const sp = `background-size:${ncol * cw}px ${Math.round(P.sh / P.ch) * ch}px`;
  body.style.setProperty('--sp', `url("${P.sprite}")`);
  const cell = (i, cap) => i < 0 ? '<i class="e"></i>' : `<i title="${esc(cap || '')}" style="${sp};background-position:${-(i % ncol) * cw}px ${-Math.floor(i / ncol) * ch}px"></i>`;
  const cols = LP.tab === 'a' ? (one ? [LP.col] : [0, 1, 2, 3]) : [0];
  const tpl = LP.tab === 'a' ? `minmax(${lw}px,1fr) repeat(${cols.length},${cw}px)` : `${cw}px minmax(${lw}px,1fr)`;
  let html = '';
  el.querySelector('.lp-colsel').innerHTML = LP.tab !== 'a' ? '' : `${[[-1, 'Cả 4 cột'], [0, 'Quy hoạch'], [1, 'Đợt đầu'], [2, 'Dài hạn'], [3, 'Tuyến xanh']].map(([c, n]) => `<button class="chip ${LP.col === c ? 'on' : ''}" data-col="${c}" aria-pressed="${LP.col === c}">${n}</button>`).join('')}`;
  const minW = lw + cols.length * (cw + 6) + 26;
  html += `<div class="lp-tb${LP.tab === 'a' ? ' lp-a' : ''}" style="--cw:${cw}px;--ch:${ch}px;--tpl:${tpl};min-width:${minW}px">`;
  if (LP.tab === 'a') html += `<div class="lp-row lp-hd"><span class="lp-t">Loại đất</span>${cols.map(c => `<span class="lp-c">${esc(P.cols[c])}</span>`).join('')}</div>`;
  let head = '', n = 0;
  for (const r of P.rows) {
    if (r.h) { head = `<div class="lp-g"><span>${esc(r.h)}</span></div>`; continue; }
    if (q && !norm(r.t + ' ' + (r.n || '')).includes(q)) continue;
    if (one && r.s[LP.col] < 0) continue;
    html += head; head = ''; n++;
    html += LP.tab === 'a'
      ? `<div class="lp-row"><span class="lp-t">${esc(r.t)}${r.n ? `<small>${esc(r.n)}</small>` : ''}</span>${cols.map(c => `<span class="lp-c">${cell(r.s[c], P.cols[c])}</span>`).join('')}</div>`
      : `<div class="lp-row"><span class="lp-c">${cell(r.i, '')}</span><span class="lp-t">${esc(r.t)}${r.n ? `<small>${esc(r.n)}</small>` : ''}</span></div>`;
  }
  html += '</div>';
  if (!n) html += '<div class="lp-none">Không có ký hiệu nào khớp.</div>';
  html += `<div class="lp-src">${esc(G.src || '')}</div>`;
  body.innerHTML = html;
}
function showLegend(LY) {
  lfClose(); LP.LY = LY; const el = legEl(); el.classList.add('on'); document.body.classList.add('legon'); $('#tLeg').classList.add('on');
  if (window.innerWidth <= 760) { $('#panel').classList.remove('open'); const inf = $('#info'); if (inf) inf.classList.remove('on'); }
  legRender().then(() => { if (LY.legImg) legImgSrc(LY, true); });
}
function closeLegend() { if (LP.el) LP.el.classList.remove('on'); document.body.classList.remove('legon'); $('#tLeg').classList.remove('on'); }
// nút Chú giải trên bản đồ: mở chú giải của lớp đang chọn (hoặc lớp đang bật đầu tiên có chú giải); bấm lần nữa để đóng
$('#tLeg').addEventListener('click', () => {
  if (LP.el && LP.el.classList.contains('on')) { closeLegend(); return; }
  const has = l => l && (l.legUrl || l.legend), A = actLayer();
  const L = has(A) ? A : (visLayers().find(has) || layers.find(has));
  if (L) showLegend(L); else toast('Các lớp đang bật chưa có chú giải.', 4000);
});

/* ====================== Lọc bản đồ theo loại đất ====================== */
/* Chọn loại đất (hoặc tên lớp CAD bất kỳ): chỉ hiện chúng, hoặc làm mờ phần còn lại, trên mọi lớp bản vẽ đang bật.
   Lớp không có vùng loại đất nào (ranh giới…) và không chứa mục được chọn thì để nguyên. Không ghi nhớ mục chọn: mở lại trang là bản đồ đầy đủ. */
function lfOpt(LY) {
  if (!LF.sel.size || LY.kind !== 'vector' || !LY.vd) return null;
  if (LY._lfv !== LF.v) {
    const ls = LY.vd.layers, k = new Uint8Array(ls.length); let use = false;
    for (const l of ls) { if (LF.sel.has(l.lk) || LF.sel.has(l.nk)) { k[l.i] = 1; use = true; } else if (l.lk && l.nP) use = true; }
    LY._lfv = LF.v; LY._lf = use ? { k, a: LF.mode === 'dim' ? LF.dim : 0 } : null;
  }
  return LY._lf;
}
function lfApply() {
  LF.v++;
  for (const LY of layers) if (LY.kind === 'vector') { const old = LY._lf; if (!LF.sel.size) LY._lf = null; if (lfOpt(LY) || old) LY.gl.redraw(); }
  lfTag(); lfRender();
}
function lfSoon() { if (!LF.raf && LF.el && LF.el.classList.contains('on')) LF.raf = requestAnimationFrame(() => { LF.raf = 0; lfRender(); }); }
// loại đất và tên lớp CAD có trong các lớp bản vẽ đang bật (bỏ lớp CAD đang tắt)
function lfScan() {
  const types = new Map(), names = new Map(); let maps = 0, raster = false;
  for (const LY of visLayers()) {
    if (LY.kind !== 'vector' || !LY.vd) { raster = true; continue; }
    let typed = false;
    for (const l of LY.vd.layers) {
      if (LY.vd.hidden[l.i] || !(l.nP || l.nL || l.nT)) continue;
      const t = cadShort(l.n);
      let N = names.get(l.nk); if (!N) names.set(l.nk, N = { k: l.nk, t, n: -1, sw: l.sw });
      if (l.nP > N.n) { N.n = l.nP; N.sw = l.sw; }
      if (!l.lk || !(l.nP || l.nL)) continue;
      let T = types.get(l.lk); if (!T) types.set(l.lk, T = { n: -1, sw: l.sw, names: [] });
      if (l.nP > T.n) { T.n = l.nP; T.sw = l.sw; }
      T.names.push(t); if (l.nP) typed = true;
    }
    if (typed) maps++;
  }
  return { types, names, maps, raster };
}
// gõ không dấu: khớp đầu từ của tên; tên lớp CAD hay viết liền (anninh, ditich) nên gõ nhiều từ thì so cả dạng viết liền
function lfMatch(q, label, raws) {
  const qs = q.split(' '), hit = s => { const ws = s.split(/[^a-z0-9]+/); return qs.every(x => ws.some(w => w.startsWith(x))); };
  if (hit(label)) return true;
  const c = qs.length > 1 ? q.replace(/[^a-z0-9]/g, '') : '';
  return raws.some(r => { const n = norm(r); return hit(n) || (c && n.replace(/[^a-z0-9]/g, '').includes(c)); });
}
function lfEl() {
  if (LF.el) return LF.el;
  const el = document.createElement('div'); el.id = 'ftp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Lọc theo loại đất');
  el.innerHTML = `<div class="lp-h"><button class="lp-grip" aria-label="Phóng to, thu nhỏ bảng lọc"></button>
    <div class="lp-top"><b class="lp-ttl">Lọc theo loại đất</b><div class="lp-tools"><button data-f="close" aria-label="Đóng">×</button></div></div>
    <input type="search" class="lp-q" placeholder="Gõ: rừng, di tích, an ninh, trường học…" aria-label="Tìm loại đất hoặc tên lớp" autocomplete="off" style="margin-top:8px">
    <div class="ft-mode"><button class="chip" data-m="only">Chỉ hiện</button><button class="chip" data-m="dim">Làm mờ phần khác</button></div>
    <label class="ft-dim">Độ rõ phần khác <input type="range" min="5" max="60" step="5"><b></b></label>
    <div class="ft-sum"><span></span><button class="chip" data-f="hits">Chọn cả kết quả</button><button class="chip" data-f="clear">Bỏ lọc</button></div></div><div class="lp-b"></div>`;
  document.body.appendChild(el); LF.el = el;
  const q = el.querySelector('.lp-q'), rg = el.querySelector('input[type=range]');
  q.addEventListener('input', () => { LF.q = q.value; lfRender(); el.querySelector('.lp-b').scrollTop = 0; });
  q.addEventListener('focus', () => { if (window.innerWidth <= 760) el.classList.add('tall'); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); if (e.key === 'Escape' && q.value) { q.value = LF.q = ''; lfRender(); e.stopPropagation(); } });
  rg.addEventListener('input', () => { el.querySelector('.ft-dim b').textContent = rg.value + '%'; });
  rg.addEventListener('change', () => { LF.dim = rg.value / 100; store.set('lfd', LF.dim); lfApply(); });
  el.addEventListener('change', e => {
    const c = e.target.closest('input[data-k]'); if (!c) return;
    if (c.checked) { LF.sel.add(c.dataset.k); LF.lbl.set(c.dataset.k, c.dataset.t); } else LF.sel.delete(c.dataset.k);
    el.classList.remove('tall');   // điện thoại: thu bảng lại để thấy bản đồ vừa lọc
    lfApply();
  });
  el.addEventListener('click', e => {
    if (e.target.closest('.lp-grip')) { el.classList.toggle('tall'); return; }
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.m) { LF.mode = b.dataset.m; store.set('lfm', LF.mode); if (LF.sel.size) lfApply(); else lfRender(); return; }
    if (b.dataset.f === 'close') lfClose();
    else if (b.dataset.f === 'clear') { LF.sel.clear(); lfApply(); }
    else if (b.dataset.f === 'hits') { for (const [k, t] of LF.hits) { LF.sel.add(k); LF.lbl.set(k, t); } lfApply(); }
    else if (b.dataset.f === 'all') { LF.all = !LF.all; lfRender(); }
  });
  L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el.classList.contains('on') && !$('#dlg').classList.contains('on')) lfClose(); });
  return el;
}
function lfRender() {
  const el = LF.el; if (!el || !el.classList.contains('on')) return;
  const S = lfScan(), q = norm(LF.q), body = el.querySelector('.lp-b'), top = body.scrollTop;
  const row = (k, sw, t, sub) => `<label class="fr"><input type="checkbox" data-k="${esc(k)}" data-t="${esc(t)}" ${LF.sel.has(k) ? 'checked' : ''}><span class="sw" style="${sw == null ? '' : 'background:' + hex(sw)}"></span><span class="t">${esc(t)}${sub ? `<i>${esc(sub)}</i>` : ''}</span></label>`;
  let types = '', hits = [];
  // gõ từ khóa: ưu tiên khớp tên loại đất; không loại nào khớp mới xét tới tên lớp CAD bên trong (khỏi "rừng" kéo theo đất ở "Dancu_rung")
  const have = LTYPES.filter(([id]) => S.types.has('t:' + id) || LF.sel.has('t:' + id));
  let show = q ? have.filter(([, label, , alias]) => lfMatch(q, norm(label + ' ' + (alias || '')), [])) : have;
  if (q && !show.length) show = have.filter(([id]) => lfMatch(q, '', (S.types.get('t:' + id) || { names: [] }).names));
  for (const [id, label] of show) {
    const k = 't:' + id, T = S.types.get(k);
    hits.push([k, label]);
    types += row(k, T && T.sw, label, !T ? 'Không có trong lớp đang bật' : q ? [...new Set(T.names)].slice(0, 2).join(', ') : '');
  }
  // tên lớp CAD: gõ thì tìm trong mọi tên; chưa gõ thì chỉ hiện tên đã chọn, bấm "Xem tất cả" mới liệt kê
  let names = [...S.names.values()];
  for (const k of LF.sel) if (k.startsWith('n:') && !S.names.has(k)) names.push({ k, t: LF.lbl.get(k), sw: null, gone: true });
  const total = names.length;
  if (q) names = names.filter(N => lfMatch(q, norm(N.t), [])); else if (!LF.all) names = names.filter(N => LF.sel.has(N.k));
  names.sort((p, r) => p.t.localeCompare(r.t, 'vi'));
  if (q && !hits.length) hits = names.map(N => [N.k, N.t]);
  let list = names.slice(0, 200).map(N => row(N.k, N.sw, N.t, N.gone ? 'Không có trong lớp đang bật' : '')).join('');
  if (names.length > 200) list += `<div class="lp-none">… còn ${names.length - 200} tên, gõ thêm để thu hẹp.</div>`;
  let html = '';
  if (!total && !S.types.size) html += '<div class="lp-none">Bật một lớp quy hoạch dạng bản vẽ để lọc.</div>';
  if (S.raster) html += '<div class="ft-note">Lớp ảnh quét (như QHTT trình) không lọc được.</div>';
  if (S.maps > 1 && LF.sel.size) html += `<div class="ft-note">Đang lọc cả ${S.maps} bản đồ đang bật.</div>`;
  if (types) html += `<div class="lp-g"><span>Loại đất</span></div>${types}`;
  if (list) html += `<div class="lp-g"><span>Tên lớp trong bản vẽ</span></div>${list}`;
  if (q && !types && !list && total) html += '<div class="lp-none">Không có loại đất hay tên lớp nào khớp trong các lớp đang bật.</div>';
  if (!q && total) html += `<div class="ft-more"><button class="chip" data-f="all">${LF.all ? 'Thu gọn tên lớp' : `Xem tất cả ${total} tên lớp trong bản vẽ`}</button></div>`;
  const fa = body.contains(document.activeElement) && document.activeElement.dataset, fk = fa && (fa.k || fa.f);
  body.innerHTML = html; body.scrollTop = top;
  if (fk) { const n = [...body.querySelectorAll('[data-k],[data-f]')].find(x => (x.dataset.k || x.dataset.f) === fk); if (n) n.focus({ preventScroll: true }); }
  LF.hits = hits;
  el.querySelectorAll('[data-m]').forEach(b => { b.classList.toggle('on', b.dataset.m === LF.mode); b.setAttribute('aria-pressed', b.dataset.m === LF.mode); });
  el.querySelector('.ft-dim').hidden = LF.mode !== 'dim';
  el.querySelector('.ft-dim input').value = Math.round(LF.dim * 100); el.querySelector('.ft-dim b').textContent = Math.round(LF.dim * 100) + '%';
  const more = !(!q || hits.length < 2 || hits.every(([k]) => LF.sel.has(k)));
  el.querySelector('.ft-sum').hidden = !more && !LF.sel.size;
  el.querySelector('.ft-sum span').textContent = LF.sel.size ? `Đang chọn ${LF.sel.size}` : '';
  el.querySelector('[data-f=hits]').hidden = !more;
  el.querySelector('[data-f=clear]').hidden = !LF.sel.size;
}
// dải nhắc trên bản đồ khi đang lọc
const lfText = max => { const names = [...LF.sel].map(k => LF.lbl.get(k)); return (LF.mode === 'dim' ? 'Làm nổi: ' : 'Chỉ hiện: ') + names.slice(0, max).join(', ') + (names.length > max ? ` +${names.length - max}` : ''); };
function lfTag() {
  const n = LF.sel.size, t = $('#ftag');
  $('#tFlt').classList.toggle('has', !!n); t.hidden = !n; if (n) t.querySelector('.ft-open').textContent = lfText(2);
}
function lfOpen() {
  closeLegend(); const el = lfEl(), mob = window.innerWidth <= 760; el.classList.add('on'); document.body.classList.add('ftpon'); $('#tFlt').classList.add('on');
  if (mob) { $('#panel').classList.remove('open'); panelSync(); }
  if (window.innerWidth < 1180) { $('#info').classList.remove('on'); clearHL(); }   // màn hẹp: thẻ tra cứu sẽ đè lên bảng lọc
  lfRender(); if (!COARSE) el.querySelector('.lp-q').focus();
}
function lfClose() { if (LF.el) LF.el.classList.remove('on', 'tall'); document.body.classList.remove('ftpon'); $('#tFlt').classList.remove('on'); }
$('#tFlt').addEventListener('click', () => { if (LF.el && LF.el.classList.contains('on')) lfClose(); else lfOpen(); });
$('#ftag .ft-open').onclick = lfOpen;
$('#ftag .ft-x').onclick = () => { LF.sel.clear(); lfApply(); };

/* ====================== Tra cứu tại điểm ====================== */
let hlGroup = L.layerGroup([], { pane: 'hl' }).addTo(map);
function clearHL() { hlGroup.clearLayers(); }
function polyLatLngs(LY, id) {
  const vd = LY.vd, C = vd.C, RO = vd.ringOff; const out = [];
  for (let r = vd.pRing[id]; r < vd.pRing[id + 1]; r++) {
    const ring = []; const k0 = RO[r], k1 = RO[r + 1]; const step = Math.max(1, Math.floor((k1 - k0) / 4000));
    for (let k = k0; k < k1; k += step) ring.push(Geo.toWGS(LY.crs, C[2 * k] + vd.ox, C[2 * k + 1] + vd.oy));
    out.push(ring);
  }
  return out;
}
let lastPick = null, idSeq = 0;
function identify(ll) {
  const ps = [], seq = ++idSeq;
  for (const LY of layers) if (LY.visible && LY.tile) { const [X, Y] = Geo.fromWGS(LY.crs, ll.lat, ll.lng); const x = X - LY.vd.ox, y = Y - LY.vd.oy; const p = ckNeed(LY, x, y, x, y, true); if (p) ps.push(p); }
  if (!ps.length) return identifyNow(ll);
  busy('Đang tải dữ liệu tại điểm bấm…'); Promise.all(ps).catch(() => {}).then(() => { if (seq !== idSeq) return; if (!LOADING) busy(false); identifyNow(ll); });
}
function identifyNow(ll) {
  const [E, N] = Geo.fromWGS(HN, ll.lat, ll.lng);
  const blocks = [];
  lastPick = { ll, hits: [] };
  for (const LY of visLayers()) {   // lớp vẽ trên cùng đứng đầu
    if (LY.kind === 'vector') {
      const vd = LY.vd; const [X, Y] = Geo.fromWGS(LY.crs, ll.lat, ll.lng); const x = X - vd.ox, y = Y - vd.oy;
      const RK = vd.pRank; const ids = vd.idxP.search(x, y, x, y).sort((p, q) => RK ? RK[q] - RK[p] : q - p).filter(id => vd.pPat[id] !== -2 && !vd.hidden[vd.pLayer[id]] && (!vd.ckOk || vd.ckOk[vd.pCk[id]]) && vd.pip(id, x, y));
      const rows = ids.slice(0, 12).map(id => {
        const l = vd.layers[vd.pLayer[id]]; const k = lastPick.hits.push({ LY, id }) - 1;
        const attr = vd.pa && vd.pa[id];
        const title = attr && attr[0] ? attr[0] : (l.land || l.n);
        const sub = attr ? (attr[2] ? 'Thư mục: ' + attr[2] : '') : (l.land ? 'Lớp CAD: ' + l.n : 'Lớp CAD');
        return `<div class="hit" data-k="${k}"><span class="sw" style="background:${hex(vd.pColor[id])}"></span><div class="t"><b>${esc(title)}</b><span>${esc(sub)}</span>${attr && attr[1] ? `<div class="desc">${esc(attr[1])}</div>` : ''}</div><div class="ar">${fmtArea(vd.pArea[id])}<small>${vd.pArea[id] >= 10000 ? nf(vd.pArea[id], 0) + ' m²' : 'diện tích ô'}</small></div></div>`;
      });
      // chỉ hiện lớp có vùng (hatch) tại điểm bấm; lớp trong bộ: tên bộ nhỏ phía trên, tên phân khu/xã to
      if (rows.length) { const S = setOf(LY); blocks.push(`<div class="blk"><h4>${S ? `<small>${esc(S.name + (S.loai ? ' · ' + (cucOf(LY) ? 'cực ' : '') + cucName(cucOf(LY)) : ''))}</small>${esc(LY.short || LY.name)}` : esc(LY.name)}</h4>${DS_CFG && LY.cuc ? `<div class="ds" data-ds="${esc(LY.id)}" data-c="${esc(LY.cuc)}"></div>` : ''}${rows.join('')}${ids.length > 12 ? `<div class="none">… và ${ids.length - 12} vùng chồng khác</div>` : ''}</div>`); }
    } else {
      const inside = LY.xyz ? (() => { const X = LY.xyz, n = 2 ** X.z1, la = ll.lat * Math.PI / 180; const tx = Math.floor((ll.lng + 180) / 360 * n), ty = Math.floor((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n); return X.sets && X.sets[X.z1] && X.sets[X.z1].has(tx + '_' + ty); })() : LY.pyr ? LY.pyr.sets[0].has(Math.floor((E - LY.pyr.x0) / LY.pyr.tm) + '_' + Math.floor((N - LY.pyr.y0) / LY.pyr.tm)) : LY.ovs.some(o => E >= o.bbox[0] && E <= o.bbox[2] && N >= o.bbox[1] && N <= o.bbox[3]);
      if (inside) blocks.push(`<div class="blk"><h4>${esc(LY.name)}</h4><div class="none">${inside ? 'Lớp ảnh bản đồ — đọc màu tại điểm theo chú giải.' : 'Điểm nằm ngoài phạm vi lớp ảnh.'}</div>${inside && LY.legend ? `<div class="links" style="padding:6px 0 0"><button class="chip" data-leg="${esc(LY.id)}">Xem chú giải</button></div>` : ''}</div>`);
    }
  }
  const vn = `X ${nf(N, 2)} · Y ${nf(E, 2)}`;
  const g = `https://www.google.com/maps/search/?api=1&query=${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}`;
  const ge = `https://earth.google.com/web/@${ll.lat.toFixed(6)},${ll.lng.toFixed(6)},30a,800d,35y,0h,0t,0r`;
  $('#info').innerHTML = `<div class="ih"><div class="c"><b>${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}</b>VN-2000 (KTT 105°, múi 3°): ${vn}</div><button class="x" id="infoX" aria-label="Đóng">×</button></div>
    ${blocks.join('') || `<div class="blk"><div class="none">${layers.some(l => l.visible) ? 'Không có vùng quy hoạch (hatch) tại điểm này.' : 'Chưa bật lớp quy hoạch nào.'}</div></div>`}
    <div class="links"><button class="chip" id="cpy">Chép tọa độ</button><a class="chip" href="${g}" target="_blank" rel="noopener">Google Maps</a><a class="chip" href="${ge}" target="_blank" rel="noopener">Google Earth</a></div>`;
  $('#info').classList.add('on');
  dsFill();
  clearHL();
  hlGroup.addLayer(L.circleMarker(ll, { radius: 6, color: '#fff', weight: 2, fillColor: '#d6127e', fillOpacity: 1, pane: 'hl' }));
  if (lastPick.hits.length) selectHit(0);
  $('#cpy').onclick = () => { const txt = `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)} | VN-2000 KTT 105° múi 3°: X=${N.toFixed(2)}, Y=${E.toFixed(2)}`; (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Đã chép tọa độ'), () => toast(txt, 8000)); };
}
function selectHit(k) {
  const h = lastPick && lastPick.hits[k]; if (!h) return;
  hlGroup.eachLayer(l => { if (l instanceof L.Polygon) hlGroup.removeLayer(l); });
  hlGroup.addLayer(L.polygon(polyLatLngs(h.LY, h.id), { color: '#d6127e', weight: 3, fill: true, fillOpacity: 0.08, interactive: false, pane: 'hl' }));
  document.querySelectorAll('#info .hit').forEach(el => el.classList.toggle('sel', +el.dataset.k === k));
}
$('#info').addEventListener('click', e => {
  if (e.target.id === 'infoX') { $('#info').classList.remove('on'); clearHL(); return; }
  const hit = e.target.closest('.hit'); if (hit) selectHit(+hit.dataset.k);
  const ds = e.target.closest('[data-dsc]'); if (ds) dsShow(ds.dataset.dsc, ds.dataset.dsid);
  const lg = e.target.closest('[data-leg]'); if (lg) { const LY = layers.find(l => l.id === lg.dataset.leg); if (LY) showLegend(LY); }
});
map.on('click', e => { if (MEAS) return; identify(e.latlng); if (window.innerWidth <= 760) { $('#panel').classList.remove('open'); lfClose(); } });

/* ---------- Thanh trạng thái ---------- */
function showCoord(ll) {
  const [E, N] = Geo.fromWGS(HN, ll.lat, ll.lng);
  $('#sLL').textContent = ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6);
  $('#sVN').textContent = 'X ' + nf(N, 2) + ' · Y ' + nf(E, 2);
}
// tọa độ ở thanh dưới: cập nhật tối đa 1 lần mỗi khung hình, không cập nhật trong lúc kéo bản đồ
let coordQ = null;
function showCoordSoon(ll) { const f = !coordQ; coordQ = ll; if (f) requestAnimationFrame(() => { const v = coordQ; coordQ = null; if (v) showCoord(v); }); }
map.on('mousemove', e => { if (!(map.dragging && map.dragging.moving())) showCoordSoon(e.latlng); });
map.on('move zoomend', () => { $('#sZ').textContent = fmtZ(); if (!HOVER) showCoordSoon(map.getCenter()); });
/* Kéo bản đồ trên máy tính: như lúc zoom, ghép các lớp đang hiện (nền + quy hoạch, cả vòng ô tải sẵn quanh khung) thành MỘT ảnh,
   chỉ dời ảnh đó theo chuột — mỗi khung hình máy chỉ ghép 1 hình. Dừng tay giữa chừng (chưa nhả chuột) hoặc nhả chuột:
   hiện lại các lớp và tải ô vùng mới; kéo tiếp thì chụp lại. */
let dragPause = 0;
const dragSnap = () => !MOBILE && !map._qhWheel;
map.on('dragstart', () => { if (dragSnap()) snapTake('drag', true); });
map.on('move', () => {
  if (!(map.dragging && map.dragging.moving())) return; clearTimeout(dragPause);
  if (dragSnap() && !SNAP.el && !SNAP.wait) snapTake('drag', true);
  dragPause = setTimeout(() => { if (!map.dragging.moving()) return; SNAP.wait = null; if (SNAP.el && SNAP.live) snapDrop(true);
    map.eachLayer(l => { if (l instanceof L.GridLayer && l._map && (l.options.pane === 'plan' || l.options.pane === 'merge' || l.options.pane === 'tilePane')) l._update(); }); }, 220);
});
/* Nhả chuột: ảnh chụp ở lại cho tới khi bản đồ đứng yên hẳn (kể cả đoạn trượt theo đà), lúc đó các lớp mới gọi ô vùng mới — phần lớn đã được
   vẽ đón đầu trong lúc kéo — rồi thay ảnh chụp bằng ô nét một lượt (trước đây nhả chuột là hiện lại lớp ngay, mép trống rồi từng ô nhảy vào). */
map.on('dragend', () => {
  clearTimeout(dragPause);
  // trượt theo đà: biết điểm dừng thì vẽ đón đầu luôn khung nhìn ở đó
  requestAnimationFrame(() => { try { const a = map._panAnim; if (a && a._inProgress && a._newPos) { const off = L.DomUtil.getPosition(map._mapPane).subtract(a._newPos), z = map.getZoom(), c = map.unproject(map.project(map.getCenter(), z).add(off), z); bpGo(bpList(c, z, 128), true); aheadGo([[c, z, 0, 1]]); } } catch (e) { /* bản Leaflet khác: bỏ qua */ } });
});
map.on('moveend', () => {
  if (!(SNAP.drag && SNAP.el && SNAP.live)) return;
  // đợi các lớp ô nhận xong sự kiện này (gọi ô vùng mới) rồi mới tính chuyện thay ảnh chụp
  Promise.resolve().then(() => { if (SNAP.drag && SNAP.el && SNAP.live && !map._qhWheel && !(map.dragging && map.dragging.moving())) snapRelease(true); });
});
$('#sZ').textContent = fmtZ(); showCoord(map.getCenter());

/* ====================== Tìm kiếm ====================== */
function parseCoord(q) {
  let m = q.match(/-?\d+(?:[.,]\d+)?/g); if (!m) return null;
  // chép từ AutoCAD: lệnh ID in "X = 578123.4500  Y = 2325678.9000  Z = 0.0000", bảng thuộc tính cho "X, Y, Z" → bỏ cao độ Z
  if (m.length === 3 && (/\bZ\s*=/i.test(q) || (parseFloat(m[0]) > 1e5 && parseFloat(m[1]) > 1e5 && Math.abs(parseFloat(m[2])) < 1e4))) m = m.slice(0, 2);
  if (m.length !== 2) return null;
  const [p, r] = m.map(v => parseFloat(v.replace(',', '.')));
  if (Math.abs(p) <= 180 && Math.abs(r) <= 180) {
    if (Math.abs(p) <= 90 && Math.abs(r) > 90) return { lat: p, lng: r, k: 'WGS84' };
    if (Math.abs(r) <= 90 && Math.abs(p) > 90) return { lat: r, lng: p, k: 'WGS84' };
    if (Math.abs(p) <= 90) return { lat: p, lng: r, k: 'WGS84' };
    return null;
  }
  if (p > 1e5 && r > 1e5) {
    const N = p > 1e6 ? p : r, E = p > 1e6 ? r : p;
    if (N < 1e6 || E > 1e6) return null;
    const [lat, lng] = Geo.toWGS(HN, E, N); return { lat, lng, k: 'VN-2000' };
  }
  return null;
}
let marker = null;
function goTo(lat, lng, z, label) {
  if (ME) ME.follow = false;
  map.setView([lat, lng], Math.max(map.getZoom(), z || 16));
  if (marker) map.removeLayer(marker);
  marker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#0e5f78', fillOpacity: 1, pane: 'hl' }).addTo(map);
  if (label) marker.bindTooltip(esc(label), { permanent: true, direction: 'right', offset: [10, 0], className: 'mlabel' });
  $('#qres').classList.remove('on');
  if (M3.on) m3Fly(lat, lng, label);
}
let qResults = [], qSeq = 0, qLast = '';
// dán link Google Maps: lấy tọa độ (…/@21.03,105.85,17z, ?q=21.03,105.85, !3d21.03!4d105.85, ll=…)
function parseGmaps(q) {
  if (!/google\.[a-z.]+\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(q)) return null;
  let m = q.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || q.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i);
  return m ? { lat: +m[1], lng: +m[2], k: 'link Google Maps' } : { short: true };
}
function placeLine(p) { // địa chỉ ngắn từ kết quả tìm địa điểm
  const a = [p.housenumber && p.street ? p.housenumber + ' ' + p.street : p.street, p.locality, p.district, p.city || p.county, p.state].filter(Boolean);
  return [...new Set(a)].filter(x => x !== p.name).join(', ');
}
/* Tìm địa điểm (Photon/OpenStreetMap): nhớ kết quả đã tìm, hủy yêu cầu cũ khi gõ tiếp, giữ danh sách cũ trong lúc chờ */
const QC = new Map(); let qAbort = null;
function placeRows(fs) {
  return fs.map(f => { const p = f.properties || {}, [lng, lat] = f.geometry.coordinates; const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || placeLine(p);
    const k = qResults.push({ lat, lng, name }) - 1; return `<button data-k="${k}">${esc(name)}<span>${esc(placeLine(p))}</span></button>`; }).join('');
}
function doSearch(q) {
  const box = $('#qres'); q = q.trim(); $('#sbox').classList.toggle('has', !!q);
  if (qAbort) { qAbort.abort(); qAbort = null; }
  if (!q) { box.classList.remove('on'); return; }
  const seq = ++qSeq; const prevPlaces = $('#qplace'); const keep = prevPlaces && prevPlaces.dataset.rows ? prevPlaces.innerHTML : '';
  qResults = []; qLast = q; let html = '';
  const g = parseGmaps(q), c = g && !g.short ? g : (g ? null : parseCoord(q));
  if (c) { qResults.push({ lat: c.lat, lng: c.lng, name: 'Tọa độ' }); html += `<h4>Tọa độ</h4><button data-k="0">${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}<span>Hiểu là ${c.k}${c.k === 'VN-2000' ? ' (KTT 105°, múi 3°)' : ''}</span></button>`; }
  else if (g && g.short) html += `<div class="empty">Link rút gọn của Google Maps không đọc được tọa độ. Mở link, chép đường dẫn đầy đủ trên thanh địa chỉ rồi dán lại.</div>`;
  const online = !c && !g && q.length >= 2 && !WEB;
  const ck = q.toLowerCase(), hit = online && QC.get(ck);
  if (hit) html += `<h4>Địa điểm</h4>` + (hit.length ? `<div id="qplace" data-rows="1">${placeRows(hit)}</div>` : `<div class="empty" id="qplace">Không thấy địa điểm phù hợp.</div>`);
  else if (online) html += `<h4>Địa điểm</h4><div id="qplace" class="${keep ? 'qwait' : 'empty'}">${keep || 'Đang tìm…'}</div>`;
  box.innerHTML = html; box.classList.add('on');
  if (!online || hit) return;
  if (keep) qResults = []; // danh sách cũ chỉ để nhìn trong lúc chờ, bấm vào chưa được
  const C = map.getCenter(); const ac = qAbort = new AbortController();
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=default&lat=${C.lat.toFixed(3)}&lon=${C.lng.toFixed(3)}&bbox=105.2,20.5,106.1,21.45`;
  fetch(url, { signal: ac.signal }).then(r => r.json()).then(js => {
    const fs = (js.features || []).filter(f => f.geometry && f.geometry.coordinates);
    QC.set(ck, fs); if (QC.size > 80) QC.delete(QC.keys().next().value);
    if (seq !== qSeq) return; const el = $('#qplace'); if (!el) return; qResults = c ? qResults : [];
    if (!fs.length) { el.className = 'empty'; el.removeAttribute('data-rows'); el.textContent = 'Không thấy địa điểm phù hợp.'; return; }
    el.className = ''; el.dataset.rows = '1'; el.innerHTML = placeRows(fs);
  }).catch(e => { if (e.name === 'AbortError' || seq !== qSeq) return; const el = $('#qplace'); if (el) { el.className = 'empty'; el.textContent = 'Không kết nối được dịch vụ tìm địa điểm. Kiểm tra mạng rồi thử lại.'; } });
}
let qT = 0;
// gõ tới đâu tìm tới đó (chờ 0,2 s sau phím cuối); mở sẵn kết nối tới dịch vụ tìm kiếm khi bấm vào ô
$('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => doSearch(e.target.value), 200); });
$('#q').addEventListener('focus', () => { if (window.__qpc) return; window.__qpc = 1; const l = document.createElement('link'); l.rel = 'preconnect'; l.href = 'https://photon.komoot.io'; l.crossOrigin = 'anonymous'; document.head.appendChild(l); }, { once: true });
$('#q').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); const first = $('#qres button[data-k]'); if (first && qLast === e.target.value.trim()) first.click(); else { clearTimeout(qT); doSearch(e.target.value); } }
  if (e.key === 'Escape') { $('#qres').classList.remove('on'); e.target.blur(); }
});
$('#q').addEventListener('focus', e => { if (e.target.value.trim()) $('#qres').classList.add('on'); });
$('#qclr').onclick = () => { $('#q').value = ''; doSearch(''); if (marker) { map.removeLayer(marker); marker = null; } $('#q').focus(); };
$('#qres').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (!b) return; const r = qResults[+b.dataset.k]; goTo(r.lat, r.lng, 16, r.name); });
document.addEventListener('click', e => { if (!e.target.closest('#sbox')) $('#qres').classList.remove('on'); });
document.addEventListener('keydown', e => { if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#q').focus(); } });

/* ====================== Xem 3D: khối nhà dựng nổi, phủ các lớp quy hoạch đang bật ======================
   Thư viện MapLibre chỉ tải khi bấm nút 3D. Lớp quy hoạch được vẽ bằng chính bộ vẽ ô của trang (giao thức qh://),
   nên đổi lớp, độ đậm, kiểu hatch ở bảng lớp là bản 3D đổi theo. Nền 3D theo nền đang chọn:
   nền ảnh (vệ tinh, bản đồ Google…) → trải ảnh nền; "Trắng" → nền sa bàn (OpenFreeMap). */
const M3 = { on: false, map: null, src: new Map(), base: '', timer: 0, spin: false, raf: 0, lbl: true, pop: null, mk: null, empty: null };
const CDN3 = ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'];
function loadJs(paths, i = 0) {
  return new Promise((res, rej) => {
    if (i >= paths.length) return rej(new Error('cdn'));
    const s = document.createElement('script'); s.src = paths[i]; s.crossOrigin = 'anonymous';
    s.onload = () => res(paths[i]); s.onerror = () => { s.remove(); loadJs(paths, i + 1).then(res, rej); };
    document.head.appendChild(s);
  });
}
function loadCss(href) { return new Promise(res => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = l.onerror = res; document.head.appendChild(l); }); }
async function m3Lib() {
  if (window.maplibregl && window.pmtiles) return;
  const [ml] = await Promise.all([loadJs(CDN3.map(c => c + 'maplibre-gl@5.24.1/dist/maplibre-gl.js')), loadJs(CDN3.map(c => c + 'pmtiles@4.5.0/dist/pmtiles.js'))]);
  if (!window.maplibregl || !window.pmtiles) throw new Error('lib');
  await loadCss(ml.replace(/\.js$/, '.css'));
}
async function m3Empty() { if (!M3.empty) { const c = document.createElement('canvas'); c.width = c.height = 1; M3.empty = await new Promise(r => c.toBlob(b => b.arrayBuffer().then(r), 'image/png')); } return M3.empty.slice(0); }
// Ô lớp quy hoạch cho bản 3D: qh://<mã lớp>/<phiên bản>/<z>/<x>/<y> (lưới ô giống Leaflet, 256 px)
async function m3Tile(params, ac) {
  const m = /^qh:\/\/([^/]+)\/[^/]+\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
  const LY = m && layers.find(l => l.id === decodeURIComponent(m[1]));
  if (!LY || !LY.gl) return { data: await m3Empty() };
  const z = +m[2], x = +m[3], y = +m[4];
  if (LY.kind === 'vector' && LY._ovr && LY.tile && z <= LY.tile.ovr.z1) {   // ảnh tổng quan dựng sẵn: trả thẳng ảnh trong gói
    const t = LY.tile.ovr, key = x + '_' + y;
    if (!t.sets[z] || !t.sets[z].has(key)) return { data: await m3Empty() };
    const g = (t.gz && t.gz[z]) || t.g || 8, pr = getPack(ovrUrl(LY, z, x, y, g));
    if (!pr.ok && !pr.err) await pr.p;
    const bl = pr.ok && pr.tiles.get(key);
    return { data: bl ? await bl.arrayBuffer() : await m3Empty() };
  }
  // ảnh vẽ xong đưa thẳng cho MapLibre (ImageBitmap), không nén PNG rồi giải nén lại như trước: nhanh hơn nhiều trên điện thoại
  return new Promise(res => {
    const c = document.createElement('canvas'); c.width = c.height = 256 * DPR; let ok = false, drew = false;
    const gc = c.getContext.bind(c); c.getContext = (t, o) => { drew = true; return gc(t, o); };   // chỉ máy không có OffscreenCanvas mới vẽ lên canvas này
    const empty = () => m3Empty().then(d => res({ data: d }));
    const j = { g: { _qh: LY }, t: c, coords: { x, y, z }, dead: false, m3: true, bmp: null, done: () => {
      if (ok) return; ok = true;
      if (j.dead) { if (j.bmp && j.bmp.close) j.bmp.close(); empty(); return; }
      if (j.bmp) res({ data: j.bmp });
      else if (drew) createImageBitmap(c).then(b => res({ data: b }), empty);
      else empty();
    } };
    if (ac && ac.signal) ac.signal.addEventListener('abort', () => { j.dead = true; if (!ok) { ok = true; m3Empty().then(d => res({ data: d })); } });
    enqueue(j);
  });
}
function m3Style() {
  const VL = 'goog_msft_osm_building_footprints', MPX = 73074, NAME = ['coalesce', ['get', 'name:vi'], ['get', 'name']];
  const H = ['coalesce', ['get', 'render_height'], 5], TALL = ['all', ['!=', ['get', 'hide_3d'], true], ['>=', H, 12]];
  const BC = ['interpolate', ['linear'], H, 12, '#f2f0eb', 40, '#e4e6e7', 80, '#c9d2da', 200, '#aebdca'];
  const AR = ['to-number', ['coalesce', ['get', 'area_in_meters'], 0], 0], VH = ['*', 3.3, ['+', 2, ['%', ['floor', ['*', AR, 71.73]], 4]]];
  const ROADS = ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'pedestrian']]];
  const RWm = m => ['interpolate', ['exponential', 2], ['zoom'], 11, ['*', m, 2048 / MPX], 20, ['*', m, 1048576 / MPX]];
  const WID = ['match', ['get', 'class'], ['motorway', 'trunk'], 22, 'primary', 16, 'secondary', 12, 'tertiary', 9, 'minor', 6.5, ['service', 'track', 'pedestrian'], 4, 0];
  // bóng đổ giả: nền nhà dịch về Đông Bắc (nắng Tây Nam), dài 0,8 lần chiều cao
  const TR = m => { const f = z => m * 0.8 * Math.pow(2, z) / MPX, d = Math.SQRT1_2; return ['interpolate', ['exponential', 2], ['zoom'], 13, ['literal', [f(13) * d, -f(13) * d]], 22, ['literal', [f(22) * d, -f(22) * d]]]; };
  const SHC = 'rgba(30,35,40,0.22)';
  const SH = [{ id: 'sh-v', type: 'fill', source: 'vida', 'source-layer': VL, minzoom: 13, paint: { 'fill-color': SHC, 'fill-translate': TR(11), 'fill-translate-anchor': 'map' } }];
  [[12, 30, 20, 1], [30, 70, 48, 2], [70, 150, 100, 3], [150, 999, 220, 4]].forEach(([a, b, rep, n], i) => {
    for (let k = 1; k <= n; k++) SH.push({ id: 'sh-' + i + '-' + k, type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13, filter: ['all', TALL, ['>=', H, a], ['<', H, b]], paint: { 'fill-color': SHC, 'fill-translate': TR(rep * k / n), 'fill-translate-anchor': 'map' } });
  });
  const LBLP = { 'text-color': '#3d4542', 'text-halo-color': 'rgba(255,255,255,.9)', 'text-halo-width': 1.3 };
  return { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    light: { anchor: 'map', position: [1.5, 225, 38], color: '#fffdf8', intensity: 0.6 },
    sky: { 'sky-color': '#9cc3e6', 'horizon-color': '#e9eef1', 'fog-color': '#e6eaec', 'fog-ground-blend': 0.45, 'horizon-fog-blend': 0.8, 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0 },
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      vida: { type: 'vector', tiles: ['vidaf://{z}/{x}/{y}'], minzoom: 0, maxzoom: 15, attribution: 'Nhà: Google-Microsoft-OSM Open Buildings (VIDA), lọc theo © OpenStreetMap' }   // qua bộ lọc nhà sai vị trí
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#d8d5cb' } },
      { id: 'landuse', type: 'fill', source: 'omt', 'source-layer': 'landuse', paint: { 'fill-color': ['match', ['get', 'class'], ['residential', 'suburb', 'neighbourhood', 'quarter'], '#d4d0c4', ['commercial', 'retail'], '#d9d4c9', ['industrial', 'railway'], '#cfcbc0', ['school', 'university', 'college', 'hospital'], '#d6d1c4', '#d4d0c4'] } },
      { id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland', 'wetland', 'sand']]], paint: { 'fill-color': ['match', ['get', 'class'], 'wood', '#86a96b', 'grass', '#a9c58a', 'farmland', '#c6d3a2', 'wetland', '#a8c6a8', '#d9d0b4'], 'fill-opacity': 0.85 } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': '#98bb76' } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': ['match', ['get', 'class'], 'river', '#5b9ab8', '#5e94aa'] } },
      { id: 'road-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ROADS, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#e7e4dd', 'line-width': RWm(['+', WID, 2]) } },
      { id: 'road', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ROADS, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#80858a', ['secondary', 'tertiary'], '#8e9397', '#9ea2a5'], 'line-width': RWm(WID) } },
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': '#8a7d6b', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 18, 4] } },
      { id: 'vflat', type: 'fill', source: 'vida', 'source-layer': VL, minzoom: 10, maxzoom: 12, paint: { 'fill-color': '#efede8', 'fill-opacity': 0.9 } },
      ...SH,
      { id: 'v-ao', type: 'line', source: 'vida', 'source-layer': VL, minzoom: 15, paint: { 'line-color': 'rgba(25,30,35,.28)', 'line-width': 3, 'line-blur': 3 } },
      { id: 'vw', type: 'fill-extrusion', source: 'vida', 'source-layer': VL, minzoom: 12,   // từ cấp 12: phóng ra và phía xa khi nghiêng vẫn có khối nhà (trước từ 14 nên bị mất)
      paint: { 'fill-extrusion-color': '#f2f1ee', 'fill-extrusion-height': VH } },
      { id: 'b3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, filter: TALL, paint: { 'fill-extrusion-color': BC, 'fill-extrusion-height': H, 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } },
      { id: 'road-lbl', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: LBLP },
      { id: 'water-lbl', type: 'symbol', source: 'omt', 'source-layer': 'water_name', layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 13 }, paint: { 'text-color': '#2f5d73', 'text-halo-color': 'rgba(255,255,255,.85)', 'text-halo-width': 1.2 } }
    ] };
}
/* ---------- Lọc khối nhà sai vị trí (3D) ----------
   Dữ liệu nhà (Google/Microsoft/OSM, nhận dạng từ ảnh vệ tinh) có chỗ nhận nhầm thuyền, sà lan trên sông, xe, dải phân cách,
   mặt cầu thành nhà, hoặc còn nhà cũ đã giải tỏa làm đường. Mỗi ô nhà tải về được đối chiếu với bản đồ OSM hiện trạng cùng chỗ:
   nhà có tâm nằm trên mặt nước, lòng đường (theo bề rộng từng cấp đường), đường sắt, cầu thì bỏ. Làm ở luồng phụ, không khựng. */
const VIDA_URL = 'https://data.source.coop/vida/google-microsoft-osm-open-buildings/pmtiles/goog_msft_osm.pmtiles';
const VF = { w: null, seq: 0, cb: new Map(), pm: null, ot: null, oc: new Map() };
function vfMain() {
  const rdV = (b, p) => { let v = 0, m = 1, c; do { c = b[p.i++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const zz = n => (n % 2 ? -(n + 1) / 2 : n / 2);
  const TD = new TextDecoder();
  // các trường của một bản tin protobuf: số trường, kiểu, vị trí đầu/cuối phần dữ liệu, vị trí đầu trường (để chép nguyên)
  function msg(b, s, e) {
    const out = [], p = { i: s };
    while (p.i < e) {
      const st = p.i, k = rdV(b, p), f = Math.floor(k / 8), t = k & 7; let a = p.i, z, v = 0;
      if (t === 0) { v = rdV(b, p); z = p.i; } else if (t === 2) { const n = rdV(b, p); a = p.i; z = a + n; p.i = z; } else if (t === 1) { p.i += 8; z = p.i; } else if (t === 5) { p.i += 4; z = p.i; } else throw new Error('pbf');
      out.push({ f, t, a, z, st, v });
    }
    return out;
  }
  function packed(b, a, z) { const r = [], p = { i: a }; while (p.i < z) r.push(rdV(b, p)); return r; }
  function val(b, a, z) {
    for (const x of msg(b, a, z)) {
      if (x.f === 1) return TD.decode(b.subarray(x.a, x.z)); if (x.f === 4 || x.f === 5) return x.v; if (x.f === 6) return zz(x.v); if (x.f === 7) return !!x.v;
      if (x.f === 2) return new DataView(b.buffer, b.byteOffset + x.a, 4).getFloat32(0, true); if (x.f === 3) return new DataView(b.buffer, b.byteOffset + x.a, 8).getFloat64(0, true);
    }
    return null;
  }
  function layer(b, L) {
    const fs = msg(b, L.a, L.z), o = { name: '', ext: 4096, keys: [], vals: [], feats: [], fs };
    for (const x of fs) { if (x.f === 1) o.name = TD.decode(b.subarray(x.a, x.z)); else if (x.f === 5) o.ext = x.v; else if (x.f === 3) o.keys.push(TD.decode(b.subarray(x.a, x.z))); else if (x.f === 4) o.vals.push(val(b, x.a, x.z)); else if (x.f === 2) o.feats.push(x); }
    return o;
  }
  function feat(b, F, Li, wantProps) {
    let type = 0, g = null, tags = null;
    for (const x of msg(b, F.a, F.z)) { if (x.f === 3) type = x.v; else if (x.f === 4) g = packed(b, x.a, x.z); else if (x.f === 2 && wantProps) tags = packed(b, x.a, x.z); }
    const props = {}; if (tags) for (let i = 0; i + 1 < tags.length; i += 2) props[Li.keys[tags[i]]] = Li.vals[tags[i + 1]];
    return { type, g, props };
  }
  function rings(c) {   // lệnh vẽ → các vòng [x,y,x,y…]
    const R = []; let x = 0, y = 0, cur = null;
    for (let i = 0; i < c.length;) {
      const ci = c[i++], id = ci & 7, n = Math.floor(ci / 8);
      if (id === 1 || id === 2) for (let k = 0; k < n; k++) { x += zz(c[i++]); y += zz(c[i++]); if (id === 1) { cur = [x, y]; R.push(cur); } else if (cur) cur.push(x, y); }
    }
    return R;
  }
  // nửa bề rộng (m) dải bỏ nhà theo cấp đường OSM (đặt hẹp hơn đường thật để khỏi bỏ nhầm nhà mặt đường);
  // đường nhỏ, ngõ không xét (nhà thật sát ngõ, ngõ trên OSM hay lệch vài mét); cầu thì xét mọi cấp, rộng thêm 3 m
  const HALF = { motorway: 10, trunk: 10, primary: 7, secondary: 5, tertiary: 3.5, rail: 2.5, transit: 2.5 }, ERODE = 3;
  function run(vb, ob, m) {
    const tops = msg(vb, 0, vb.length), dz = m.z - m.oz, sc = 2 ** dz, qx = m.x - (m.x >> dz << dz), qy = m.y - (m.y >> dz << dz);
    let L0 = null, Li = null;
    for (const t of tops) if (t.f === 3) { const li = layer(vb, t); if (li.feats.length && (!Li || li.feats.length > Li.feats.length)) { L0 = t; Li = li; } }
    if (!Li) return null;
    const E = Li.ext, B = E / 16, S = 768, s = S / (E + 2 * B);
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (m.y + 0.5) / 2 ** m.z))), upm = E / (40075016.686 * Math.cos(lat) / 2 ** m.z);
    const cv = new OffscreenCanvas(S, S), g = cv.getContext('2d');
    g.fillStyle = g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round';
    let any = false;
    const OL = msg(ob, 0, ob.length).filter(t => t.f === 3).map(t => layer(ob, t));
    OL.sort((a, b) => (a.name === 'water' ? 0 : 1) - (b.name === 'water' ? 0 : 1));   // mặt nước trước, đường sau
    for (const li of OL) {
      if (li.name !== 'water' && li.name !== 'transportation') continue;
      const k = sc * E / li.ext, X = v => (v * k - qx * E + B) * s, Y = v => (v * k - qy * E + B) * s;
      for (const F of li.feats) {
        const f = feat(ob, F, li, true), p = f.props; if (!f.g) continue;
        let fill = false, w = 0, wat = false;
        if (li.name === 'water') { if (f.type !== 3 || p.class === 'swimming_pool' || p.brunnel === 'tunnel') continue; fill = wat = true; }
        else {
          if (p.brunnel === 'tunnel') continue;
          const br = p.brunnel === 'bridge' && p.class !== 'path' && p.class !== 'track';
          if (f.type === 3 && (p.class === 'bridge' || br)) fill = true;
          else if (f.type === 2 && (HALF[p.class] || br)) w = 2 * ((HALF[p.class] || 3) + (br ? 3 : 0)) * upm * s;
          else continue;
        }
        g.beginPath();
        for (const r of rings(f.g)) { g.moveTo(X(r[0]), Y(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(X(r[i]), Y(r[i + 1])); if (fill) g.closePath(); }
        if (fill) g.fill('evenodd'); else { g.lineWidth = Math.max(1, w); g.stroke(); }
        if (wat) {   // co mép nước vào 3 m: nhà ven hồ, ven sông (mép nước trên OSM vẽ phóng khoáng) không bị bỏ nhầm
          g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2 * ERODE * upm * s; g.stroke(); g.globalCompositeOperation = 'source-over';
        }
        any = true;
      }
    }
    if (!any) return null;
    const im = g.getImageData(0, 0, S, S).data, drop = new Set();
    for (const F of Li.feats) {
      const f = feat(vb, F, Li, false); if (!f.g) continue; const r = rings(f.g)[0]; if (!r || r.length < 6) continue;
      let cx = 0, cy = 0; const n = r.length / 2; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cy += r[i + 1]; }
      const px = Math.floor((cx / n + B) * s), py = Math.floor((cy / n + B) * s);
      if (px >= 0 && py >= 0 && px < S && py < S && im[(py * S + px) * 4 + 3] > 127) drop.add(F);
    }
    if (!drop.size) return { n0: Li.feats.length, n1: Li.feats.length, buf: null };
    // dựng lại ô: chép nguyên các trường, chỉ bỏ các nhà sai vị trí
    const out = [], push = u => { out.push(u); }, vint = n => { const a = []; while (n > 127) { a.push((n & 127) | 128); n = Math.floor(n / 128); } a.push(n); return new Uint8Array(a); };
    let lay = [], ll = 0; for (const x of Li.fs) { if (x.f === 2 && drop.has(x)) continue; const u = vb.subarray(x.st, x.z); lay.push(u); ll += u.length; }
    for (const t of tops) { if (t === L0) { push(new Uint8Array([26])); push(vint(ll)); for (const u of lay) push(u); } else push(vb.subarray(t.st, t.z)); }
    let tot = 0; for (const u of out) tot += u.length; const res = new Uint8Array(tot); let o = 0; for (const u of out) { res.set(u, o); o += u.length; }
    return { n0: Li.feats.length, n1: Li.feats.length - drop.size, buf: res.buffer };
  }
  self.onmessage = e => {
    const m = e.data; let r = null, err = null;
    try { r = run(new Uint8Array(m.v), new Uint8Array(m.o), m); } catch (x) { err = String((x && x.message) || x); }
    const out = r && r.buf ? r.buf : m.v;   // lỗi hoặc không có gì để bỏ: trả lại ô gốc
    self.postMessage({ n: m.n, out, err, n0: r ? r.n0 : 0, n1: r ? r.n1 : 0 }, [out]);
  };
}
function vfWorker() {
  if (VF.w !== null) return VF.w;
  try {
    VF.w = new Worker(URL.createObjectURL(new Blob([`'use strict';(${vfMain.toString()})();`], { type: 'text/javascript' })));
    VF.w.onmessage = e => { const c = VF.cb.get(e.data.n); if (c) { VF.cb.delete(e.data.n); c(e.data); } };
    VF.w.onerror = () => { VF.w = false; for (const c of VF.cb.values()) c({}); VF.cb.clear(); };
  } catch (e) { VF.w = false; }
  return VF.w;
}
function vfRun(v, o, z, x, y, oz) { return new Promise(ok => { const n = ++VF.seq; VF.cb.set(n, ok); VF.w.postMessage({ n, v, o, z, x, y, oz }, [v]); }); }
// ô bản đồ OSM (OpenFreeMap) cùng chỗ; 4 ô nhà cấp 15 dùng chung 1 ô OSM cấp 14
function vfOmt(z, x, y) {
  const k = z + '/' + x + '/' + y; let p = VF.oc.get(k);
  if (p) return p;
  p = (async () => {
    if (!VF.ot) VF.ot = fetch('https://tiles.openfreemap.org/planet').then(r => r.json()).then(j => j.tiles[0]).catch(e => { VF.ot = null; throw e; });
    const r = await fetch((await VF.ot).replace('{z}', z).replace('{x}', x).replace('{y}', y));
    if (r.status === 204 || r.status === 404) return null; if (!r.ok) throw new Error('omt ' + r.status);
    let u = new Uint8Array(await r.arrayBuffer()); if (u[0] === 0x1f && u[1] === 0x8b) u = await gunzip(u);
    return u.length ? u.buffer : null;
  })();
  p.catch(() => VF.oc.delete(k));   // lỗi mạng: lần sau thử lại
  VF.oc.set(k, p); if (VF.oc.size > 48) VF.oc.delete(VF.oc.keys().next().value);
  return p;
}
async function vidaTile(params, ac) {
  const m = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url), z = +m[1], x = +m[2], y = +m[3];
  if (!VF.pm) VF.pm = new pmtiles.PMTiles(VIDA_URL);
  const r = await VF.pm.getZxy(z, x, y, ac && ac.signal);
  if (!r || !r.data || !r.data.byteLength) return { data: new ArrayBuffer(0) };
  if (z < 12 || !vfWorker()) return { data: r.data };   // phóng ra rất xa chỉ vẽ mặt bằng nhà thưa: không cần lọc
  let o = null; try { const oz = Math.min(z, 14), d = z - oz; o = await vfOmt(oz, x >> d, y >> d); } catch (e) { /* không tải được bản đồ OSM: dùng ô gốc */ }
  if (!o) return { data: r.data };
  const res = await vfRun(r.data, o, z, x, y, Math.min(z, 14));
  return { data: res.out || new ArrayBuffer(0) };
}
const M3_VEC = ['landuse', 'landcover', 'park', 'water', 'road-case', 'road', 'rail'];
function m3Vis(id, on) { try { M3.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch (e) { /* lớp chưa có */ } }
// Nền 3D theo nền đang chọn ở trang
function m3Base() {
  const mp = M3.map, b = BASES.find(x => x.id === CUR_BASE) || BASES[0], id = b.url ? b.id : 'none';
  if (id === M3.base) return; M3.base = id;
  if (mp.getLayer('basemap')) mp.removeLayer('basemap'); if (mp.getSource('basemap')) mp.removeSource('basemap');
  if (b.url) {
    const subs = (b.sub || 'abc').split(''), tiles = subs.map(s => b.url.replace('{s}', s));
    mp.addSource('basemap', { type: 'raster', tiles, tileSize: 256, maxzoom: b.max || 19, attribution: b.attr || '' });
    mp.addLayer({ id: 'basemap', type: 'raster', source: 'basemap', paint: { 'raster-fade-duration': 0 } }, 'landuse');
  }
  M3_VEC.forEach(l => m3Vis(l, !b.url));
  m3Vis('road-lbl', !b.url && M3.lbl); m3Vis('water-lbl', !b.url && M3.lbl);
  $('#m3lbl').hidden = !!b.url;
}
// Đồng bộ lớp quy hoạch: lớp nào bật thì phủ lên bản 3D, đúng thứ tự, độ đậm, cách hiển thị.
// Mỗi lớp một nguồn riêng: bật/tắt một lớp không làm các lớp khác tải lại; đổi cách hiển thị thì vẽ lại tại chỗ (ô cũ vẫn hiện tới khi có ô mới)
function m3Sync() {
  if (!M3.on || !M3.map || !M3.ready) return;   // không chờ nền tải xong: mạng chặn nền thì lớp quy hoạch vẫn hiện
  m3Base();
  const want = layers.filter(L => L.visible && L.gl).map((L, i) => [L, i]).sort((a, b) => ((a[0].z || 0) - (b[0].z || 0)) || a[1] - b[1]).map(a => a[0]);
  const mp = M3.map, have = M3.src;
  for (const id of [...have.keys()]) if (!want.some(L => L.id === id)) {
    try { mp.removeLayer('qh-' + id); } catch (e) { /* chưa có */ } try { mp.removeSource('qh-' + id); } catch (e) { /* chưa có */ }
    have.delete(id);
  }
  let added = false;
  for (const L of want) {
    const url = `qh://${encodeURIComponent(L.id)}/${hashStr([BG, L.ver || 0, L.hatchMode || '', L.showText ? 1 : 0, L._ovr ? 1 : 0].join(':'))}/{z}/{x}/{y}`;
    const cur = have.get(L.id), src = cur && mp.getSource('qh-' + L.id);
    if (cur === url && src) continue;
    if (src) src.setTiles([url]);
    else {
      // lớp ảnh dựng sẵn theo cấp (QHTT trình) chỉ có tới cấp gốc: phóng to hơn thì phóng ảnh cấp gốc lên, không bị trống
      const zr = L.xyz ? { minzoom: L.xyz.z0 || 0, maxzoom: L.xyz.z1 || 22 } : { minzoom: 0, maxzoom: 22 };
      mp.addSource('qh-' + L.id, Object.assign({ type: 'raster', tiles: [url], tileSize: 256 }, zr));
      mp.addLayer({ id: 'qh-' + L.id, type: 'raster', source: 'qh-' + L.id, paint: { 'raster-opacity': L.opacity, 'raster-fade-duration': 0 } }, 'vflat');
      added = true;
    }
    have.set(L.id, url);
  }
  if (added || want.length > 1) {   // giữ đúng thứ tự chồng lớp
    const ids = want.map(L => 'qh-' + L.id), now = mp.getLayersOrder().filter(i => i.startsWith('qh-'));
    if (now.join() !== ids.join()) for (const id of ids) mp.moveLayer(id, 'vflat');
  }
  for (const L of want) try { mp.setPaintProperty('qh-' + L.id, 'raster-opacity', L.opacity); } catch (e) { /* đang dựng lại */ }
  const b = mp.getBearing(); $('#m3n svg').style.transform = `rotate(${-b}deg)`;
}
function m3Init() {
  const p = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', p.tile); maplibregl.addProtocol('qh', m3Tile); maplibregl.addProtocol('vidaf', vidaTile);
  // ô lớp quy hoạch vẽ ngay trên máy, không phải tải mạng: cho gửi nhiều yêu cầu một lúc để hàng đợi của trang tự xếp ô gần trước
  try { maplibregl.setMaxParallelImageRequests(256); } catch (e) { /* thư viện cũ */ }
  const mp = M3.map = new maplibregl.Map({ container: 'map3d', style: m3Style(), center: [105.85, 21.03], zoom: 14, pitch: 60, maxPitch: 80, maxZoom: 20,
    attributionControl: false, fadeDuration: 150, refreshExpiredTiles: false, maxTileCacheZoomLevels: 2,   // giữ ít ô ngoài khung nhìn: iPhone đỡ hết bộ nhớ đồ họa (hết thì cả bản 3D bị trắng)
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2), canvasContextAttributes: { antialias: true } });
  mp.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  mp.on('style.load', () => { M3.ready = true; m3Sync(); });
  mp.on('error', e => { if (e && e.sourceId === 'basemap' && !M3.berr) { M3.berr = 1; toast('Ảnh nền không tải được ở chế độ 3D. Thử chọn nền khác, ví dụ Esri hoặc Trắng.', 6000); } });
  mp.on('rotate', () => { $('#m3n svg').style.transform = `rotate(${-mp.getBearing()}deg)`; });
  mp.on('pitch', () => { $('#m3tilt').textContent = mp.getPitch() > 5 ? 'Phẳng' : 'Nghiêng'; });
  mp.on('mousedown', () => m3SetSpin(false)); mp.on('touchstart', () => m3SetSpin(false));
  mp.on('click', e => {   // bấm vào nhà: chiều cao; bấm chỗ khác: tra cứu quy hoạch tại điểm như bản đồ thường
    const t = mp.queryRenderedFeatures(e.point, { layers: ['b3d'] })[0];
    if (t) { const h = Number(t.properties.render_height); m3Pop(e.lngLat, '<b>' + esc(t.properties.name || 'Công trình') + '</b><span>Chiều cao: ' + (isFinite(h) ? Math.round(h) + ' m' : 'chưa có số liệu') + ' (theo OpenStreetMap)</span>'); return; }
    const v = mp.queryRenderedFeatures(e.point, { layers: ['vw'] })[0];
    if (v) { const a = Number(v.properties.area_in_meters); m3Pop(e.lngLat, '<b>Công trình</b><span>Chiều cao: chưa có số liệu (vẽ minh họa 2–5 tầng)</span>' + (isFinite(a) ? '<span>Diện tích nền: ' + Math.round(a) + ' m²</span>' : '')); return; }
    if (M3.pop) { M3.pop.remove(); M3.pop = null; }
    identify({ lat: e.lngLat.lat, lng: e.lngLat.lng });
  });
}
function m3Pop(ll, html) { if (M3.pop) M3.pop.remove(); M3.pop = new maplibregl.Popup({ closeButton: true, maxWidth: '280px' }).setLngLat(ll).setHTML(html).addTo(M3.map); }
function m3SetSpin(v) {
  M3.spin = v; $('#m3spin').classList.toggle('on', v); $('#m3spin').setAttribute('aria-pressed', v); cancelAnimationFrame(M3.raf);
  const tick = () => { if (!M3.spin || !M3.on) return; M3.map.setBearing(M3.map.getBearing() + 0.08); M3.raf = requestAnimationFrame(tick); };
  if (v) M3.raf = requestAnimationFrame(tick);
}
async function m3Open() {
  if (M3.on) return;
  if (!window.WebGLRenderingContext) { toast('Trình duyệt này không hiển thị được 3D.'); return; }
  busy('Đang mở chế độ 3D…');
  try { await m3Lib(); } catch (e) { busy(false); toast('Không tải được thư viện 3D (cần mạng). Thử lại sau.', 5000); return; }
  if (MEAS) measEnd(); if (CMP) cmpOff();
  if (CUR_BASE !== 'none') setBase('none', false);   // mặc định 3D dùng nền Trắng (sa bàn)
  $('#map3d').hidden = false; $('#m3bar').hidden = false; document.body.classList.add('in3d'); $('#b3d').classList.add('on'); $('#b3d').setAttribute('aria-pressed', 'true');
  try { if (!M3.map) m3Init(); } catch (e) { console.error(e); busy(false); m3Close(); toast('Máy này không hiển thị được 3D (WebGL).', 5000); return; }
  M3.on = true;
  const c = map.getCenter(), z = map.getZoom() - 1;   // MapLibre đếm zoom theo ô 512 px: thấp hơn Leaflet 1 bậc
  M3.map.resize();
  M3.map.jumpTo({ center: [c.lng, c.lat], zoom: z, pitch: 0, bearing: 0 });
  M3.map.easeTo({ zoom: Math.max(z, 14.6), pitch: 60, bearing: -17, duration: 1400 });
  m3Sync(); clearInterval(M3.timer); M3.timer = setInterval(m3Sync, 600);
  busy(false);
}
function m3Close() {
  if (M3.map && M3.on) { const c = M3.map.getCenter(); map.setView([c.lat, c.lng], Math.min(21, M3.map.getZoom() + 1), { animate: false }); }
  M3.on = false; m3SetSpin(false); clearInterval(M3.timer); kick();   // vẽ tiếp các ô bản đồ phẳng đã tạm dừng
  // về 2D: mặc định nền vệ tinh và lớp QHTT mới nhất (bật lên, chọn làm lớp đang chỉnh độ đậm); các lớp khác đang bật giữ nguyên
  setBase('ghy');
  const LM = layers.find(l => l.id === 'moi');
  if (LM && LM.gl) { if (LM.visible) setAct(LM); else setVisible(LM, true); renderLayerList(); }
  if (M3.pop) { M3.pop.remove(); M3.pop = null; }
  $('#map3d').hidden = true; $('#m3bar').hidden = true; document.body.classList.remove('in3d'); $('#b3d').classList.remove('on'); $('#b3d').setAttribute('aria-pressed', 'false');
  map.invalidateSize();
}
// tìm kiếm khi đang ở 3D: bay tới chỗ tìm được, cắm dấu
function m3Fly(lat, lng, label) {
  if (!M3.on) return; m3SetSpin(false);
  M3.map.flyTo({ center: [lng, lat], zoom: Math.max(M3.map.getZoom(), 16), pitch: 60, duration: 2000, essential: true });
  if (M3.mk) M3.mk.remove();
  const el = document.createElement('div'); el.className = 'm3mk'; M3.mk = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(M3.map);
  if (label) m3Pop([lng, lat], '<b>' + esc(label) + '</b>');
}
$('#b3d').addEventListener('click', () => { if (M3.on) m3Close(); else m3Open(); });
$('#m3x').addEventListener('click', m3Close);
$('#m3spin').addEventListener('click', () => m3SetSpin(!M3.spin));
$('#m3tilt').addEventListener('click', () => { const flat = M3.map.getPitch() > 5; M3.map.easeTo({ pitch: flat ? 0 : 60, duration: 800 }); });
$('#m3n').addEventListener('click', () => M3.map.easeTo({ bearing: 0, duration: 700 }));
$('#m3lbl').addEventListener('click', () => { M3.lbl = !M3.lbl; $('#m3lbl').classList.toggle('on', M3.lbl); $('#m3lbl').setAttribute('aria-pressed', M3.lbl); m3Vis('road-lbl', M3.lbl); m3Vis('water-lbl', M3.lbl); });

/* ====================== Đo khoảng cách, diện tích ====================== */
let MEAS = null;
function measStart(type) {
  if (MEAS) measEnd(); if (CMP) cmpOff();
  MEAS = { type, pts: [], g: L.layerGroup([], { pane: 'hl' }).addTo(map), shape: null, rub: null };
  map.doubleClickZoom.disable(); map.getContainer().style.cursor = 'crosshair';
  $('#tLine').classList.toggle('on', type === 'line'); $('#tArea').classList.toggle('on', type === 'area');
  $('#mbar').classList.add('on'); $('#mtxt').textContent = type === 'line' ? 'Bấm các điểm để đo; bấm đúp để kết thúc' : 'Bấm các đỉnh vùng; bấm đúp để kết thúc'; $('#mval').textContent = '';
}
function measVal(pts) {
  const P = pts.map(ll => Geo.fromWGS(HN, ll.lat, ll.lng));
  if (MEAS.type === 'line') { let s = 0; for (let i = 1; i < P.length; i++) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return fmtLen(s); }
  if (P.length < 3) return '';
  let a = 0, per = 0; for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; a += P[i][0] * P[j][1] - P[j][0] * P[i][1]; per += Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]); }
  return fmtArea(Math.abs(a / 2)) + ' · chu vi ' + fmtLen(per);
}
function measDraw(extra) {
  const pts = extra ? MEAS.pts.concat([extra]) : MEAS.pts;
  if (MEAS.shape) MEAS.g.removeLayer(MEAS.shape);
  const o = { color: '#d6127e', weight: 3, dashArray: extra ? '6 6' : null, interactive: false, pane: 'hl' };
  MEAS.shape = MEAS.type === 'line' ? L.polyline(pts, o) : L.polygon(pts, Object.assign(o, { fillOpacity: 0.15 }));
  MEAS.g.addLayer(MEAS.shape);
  $('#mval').textContent = measVal(pts);
}
map.on('click', e => { if (!MEAS || MEAS.done) return; MEAS.pts.push(e.latlng); MEAS.g.addLayer(L.circleMarker(e.latlng, { radius: 4, color: '#fff', weight: 2, fillColor: '#d6127e', fillOpacity: 1, pane: 'hl' })); measDraw(); });
map.on('mousemove', e => { if (MEAS && !MEAS.done && MEAS.pts.length) measDraw(e.latlng); });
map.on('dblclick', e => { if (MEAS && !MEAS.done) measFinish(); });
function measFinish() { if (!MEAS) return; MEAS.done = true; MEAS.pts = MEAS.pts.filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 0.01); measDraw(); map.getContainer().style.cursor = ''; $('#mtxt').textContent = MEAS.type === 'line' ? 'Chiều dài' : 'Diện tích'; }
function measEnd() { if (!MEAS) return; map.removeLayer(MEAS.g); MEAS = null; map.doubleClickZoom.enable(); map.getContainer().style.cursor = ''; $('#mbar').classList.remove('on'); $('#tLine').classList.remove('on'); $('#tArea').classList.remove('on'); }
$('#tLine').onclick = () => MEAS && MEAS.type === 'line' ? measEnd() : measStart('line');
$('#tArea').onclick = () => MEAS && MEAS.type === 'area' ? measEnd() : measStart('area');
$('#mdone').onclick = () => { if (MEAS && !MEAS.done) measFinish(); else measEnd(); };
$('#mcancel').onclick = measEnd;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (MEAS) measEnd(); } });

/* ====================== So sánh 2 lớp (thanh trượt) ======================
   Mỗi bên là một "đơn vị" để so: một lớp (khóa 'L:mã'), cả một bộ lớp (QHC xã, QHPK… — 'S:mã bộ'), phần của bộ trong một cực ('C:mã bộ/mã cực') hoặc cả một nhóm trong bảng lớp ('G:tên nhóm').
   Danh sách chọn hiện đủ mọi lớp theo cây nhóm → bộ → lớp con, có ô gõ tên để lọc; lớp chưa tải vẫn chọn được (tải khi chọn). */
let CMP = null;
function cmpUnitLayers(k) {   // các lớp thuộc một bên so sánh (lấy lại theo mã mỗi lần: lớp chờ được thay bằng lớp thật khi tải xong)
  if (!k) return [];
  const t = k[0], v = k.slice(2), withKids = L => [L, ...layers.filter(c => c.parent === L.id)];
  if (t === 'S') { const S = SETS.get(v); return S ? setMembers(S) : []; }
  if (t === 'C') { const [s, c] = v.split('/'), S = SETS.get(s); return S ? cucMem(S, c) : []; }
  if (t === 'G') { const x = orderGroups().find(x => x.g === v); return x ? x.units.flatMap(u => u.S ? setMembers(u.S) : withKids(u.LY)) : []; }
  const L = layers.find(l => l.id === v); return L ? withKids(L) : [];
}
function cmpName(k) {
  if (!k) return '';
  const t = k[0], v = k.slice(2);
  if (t === 'S') { const S = SETS.get(v); return S ? S.name : v; }
  if (t === 'C') { const [s, c] = v.split('/'), S = SETS.get(s); return S ? cucName(c) + ' · ' + setTitle(S)[1] : v; }
  if (t === 'G') return 'Nhóm: ' + v;
  const L = layers.find(l => l.id === v); return L ? L.name : v;
}
// lớp đang hiện của một bên (có ô vẽ trên bản đồ)
const cmpShown = k => cmpUnitLayers(k).filter(L => L.visible && L.gl);
// bật một bên: lớp đơn thì bật lớp đó, một cực thì bật đủ cả cực; bộ/nhóm thì giữ các lớp đang bật, chưa bật lớp nào thì bật cả bộ/nhóm
function cmpTurnOn(k) {
  const M = cmpUnitLayers(k); if (!M.length) return;
  if (k[0] === 'L') { if (!M[0].visible) setVisible(M[0], true); return; }
  if (k[0] === 'C') { setShow(setOf(M[0]), true, M); return; }
  if (M.some(L => L.visible)) return;
  if (k[0] === 'S') { setShow(SETS.get(k.slice(2)), true); return; }
  const done = new Set();
  for (const L of M) { const S = setOf(L); if (S) { if (!done.has(S.id)) { done.add(S.id); setShow(S, true); } } else if (!L.parent) setVisible(L, true); }
}
function cmpFill() {
  for (const s of ['L', 'R']) { const b = $('#cmp' + s); if (!b) continue; const k = CMP && CMP[s.toLowerCase()]; b.querySelector('b').textContent = k ? cmpName(k) : '…'; b.title = k ? cmpName(k) : ''; }
  if ($('#cmpdd').classList.contains('on')) cmpList();
}
function cmpOn() {
  const all = layers.filter(l => !l.parent);
  if (all.length < 2) { toast('Cần ít nhất 2 lớp quy hoạch để so sánh'); return; }
  if (MEAS) measEnd();
  // ưu tiên 2 đơn vị đang bật (bộ lớp tính là một), không đủ thì lấy QHTT trình / QHTT mới nhất
  const on = visUnits().map(L => { const S = setOf(L); return S ? 'S:' + S.id : 'L:' + L.id; });
  const has = id => layers.some(l => l.id === id);
  let a = on[0], b = on[1];
  if (!a) a = has('trinh') ? 'L:trinh' : 'L:' + all[0].id;
  if (!b) { const c = ['L:moi', 'L:trinh'].find(k => k !== a && has(k.slice(2))); b = c || 'L:' + (all.find(l => 'L:' + l.id !== a) || all[0]).id; }
  const [x0, x1] = cmpRange(); CMP = { l: a, r: b, x: (x0 + x1) / 2, hid: [] };
  $('#cmp').classList.add('on'); $('#cmpsel').classList.add('on'); $('#tCmp').classList.add('on'); cmpFill(); mergeSoon();
  cmpTurnOn(CMP.l); cmpTurnOn(CMP.r); cmpSolo();
  renderLayerList(); cmpUpdate();
}
// đang so sánh: tạm tắt các lớp không thuộc hai bên (nhớ mã lớp để bật lại khi thôi so sánh); người dùng vẫn tự bật thêm được trong bảng lớp
function cmpSolo() {
  const keep = new Set([...cmpUnitLayers(CMP.l), ...cmpUnitLayers(CMP.r)].map(L => L.id));
  for (const LY of layers) if (!keep.has(LY.id) && LY.visible && LY.kind !== 'stub') { setVisible(LY, false, true); if (!CMP.hid.includes(LY.id)) CMP.hid.push(LY.id); }
  CMP.hid = CMP.hid.filter(id => !keep.has(id));
}
function cmpOff() {
  if (!CMP) return; cmpClose(); layers.forEach(LY => { const c = LY.gl && LY.gl.getContainer && LY.gl.getContainer(); if (c) c.style.clip = ''; });
  const back = CMP.hid || [];
  CMP = null; $('#cmp').classList.remove('on'); $('#cmpsel').classList.remove('on'); $('#tCmp').classList.remove('on'); mergeSoon();
  for (const id of back) { const LY = layers.find(l => l.id === id); if (LY && !LY.visible) setVisible(LY, true); }
  if (back.length) renderLayerList();
  opbarSync();
}
function cmpUpdate() {
  if (!CMP) return;
  const size = map.getSize(), [x0, x1] = cmpRange(); CMP.x = Math.max(x0, Math.min(x1, CMP.x));
  $('#cmp').style.left = CMP.x + 'px';
  const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size), cx = map.containerPointToLayerPoint([CMP.x, 0]).x;
  layers.forEach(LY => { const c = LY.gl && LY.gl.getContainer && LY.gl.getContainer(); if (c) c.style.clip = ''; });
  const R = new Set(CMP.r === CMP.l ? [] : cmpShown(CMP.r));
  for (const LY of cmpShown(CMP.l)) { if (R.has(LY)) continue; const c = LY.gl.getContainer(); if (c) c.style.clip = `rect(${nw.y}px, ${cx}px, ${se.y}px, ${nw.x}px)`; }
  for (const LY of R) { const c = LY.gl.getContainer(); if (c) c.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${cx}px)`; }
}
// khoảng kéo được của đường so sánh: không chui xuống dưới cột công cụ bên phải, bảng lớp mở cạnh bên, hay mép màn hình
function cmpRange() {
  const mr = map.getContainer().getBoundingClientRect(), pad = 30; let r = mr.width - pad;
  const rail = $('#rail'); if (rail && rail.offsetParent) { const b = rail.getBoundingClientRect(); if (b.width && b.left > mr.left + mr.width / 3) r = Math.min(r, b.left - mr.left - pad); }
  const pn = $('#panel'); if (pn && pn.classList.contains('open')) { const b = pn.getBoundingClientRect(); if (b.width && b.height > mr.height * 0.6 && b.left > mr.left + mr.width / 3) r = Math.min(r, b.left - mr.left - pad); }
  return [pad, Math.max(pad + 40, r)];
}
function cmpPick(side, k) {
  CMP[side] = k; cmpClose(); cmpFill();
  cmpTurnOn(k); cmpSolo(); renderLayerList(); cmpUpdate();
}
// danh sách chọn: cây nhóm → bộ lớp / lớp → lớp con; gõ tên để lọc (không phân biệt dấu)
let CMPDD = null, CMPOPEN = new Set();
function cmpList() {
  const box = $('#cmpdd .cl'), q = norm($('#cmpq').value), side = CMPDD, cur = CMP && CMP[side], oth = CMP && CMP[side === 'l' ? 'r' : 'l'];
  const hit = (...t) => !q || t.some(s => norm(s).includes(q));
  const row = (k, name, sub, lv, extra = '') => `<button class="ci l${lv}${k === cur ? ' cur' : ''}${k === oth ? ' oth' : ''}" data-k="${esc(k)}" role="option" aria-selected="${k === cur}">${extra}<span class="cn">${esc(name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>${k === oth ? `<em>${side === 'l' ? 'bên phải' : 'bên trái'}</em>` : ''}</button>`;
  const stubNote = L => L.visible ? 'đang bật' : '';
  let html = '', n = 0;
  for (const x of orderGroups()) {
    let inner = '';
    for (const u of x.units) {
      if (u.S) {
        const M = setMembers(u.S), kids = M.filter(L => hit(L.name, L.short || '', L.sub || '', u.S.loai ? 'cực ' + cucName(cucOf(L)) : '')), me = hit(u.S.name, u.S.sub || '');
        if (!me && !kids.length) continue;
        const open = q || CMPOPEN.has(u.S.id), on = M.filter(L => L.visible).length;
        inner += row('S:' + u.S.id, u.S.name, `Cả bộ · ${M.length} ${u.S.unit.toLowerCase()}${on ? ` · đang bật ${on}` : ''}`, 1, `<i class="tw" data-tw="${esc(u.S.id)}" role="button" aria-label="${open ? 'Thu gọn' : 'Xem từng'} ${esc(u.S.unit.toLowerCase())}">${open ? '▾' : '▸'}</i>`);
        const list = me && !q ? M : kids;
        if (open && u.S.loai) for (const c of new Set([...CUC.map(x => x[0]), ''])) {
          const K = list.filter(L => cucOf(L) === c); if (!K.length) continue;
          inner += row(`C:${u.S.id}/${c}`, c ? 'Cực ' + cucName(c) : cucName(c), `Cả ${cucMem(u.S, c).length} ${u.S.unit.toLowerCase()} của cực`, 2) + K.map(L => row('L:' + L.id, L.short || L.name, stubNote(L), 3)).join('');
        } else if (open) for (const L of list) inner += row('L:' + L.id, L.short || L.name, stubNote(L), 2);
        n++;
      } else {
        const L = u.LY, kids = layers.filter(c => c.parent === L.id), kh = kids.filter(c => hit(c.name, c.short || '')), me = hit(L.name, L.sub || '');
        if (!me && !kh.length) continue;
        inner += row('L:' + L.id, L.name, stubNote(L), 1);
        for (const c of (q ? kh : kids)) inner += row('L:' + c.id, c.name, stubNote(c), 2);
        n++;
      }
    }
    if (!inner && !hit(x.g)) continue;
    html += (x.units.length === 1 && x.units[0].S ? '' : row('G:' + x.g, x.g, 'Cả nhóm', 0)) + inner;   // nhóm chỉ có một bộ: chọn cả bộ là đủ
  }
  box.innerHTML = html || '<p class="ce">Không có lớp nào khớp.</p>';
}
function cmpOpen(side) {
  const dd = $('#cmpdd'), b = $(side === 'l' ? '#cmpL' : '#cmpR');
  if (CMPDD === side && dd.classList.contains('on')) { cmpClose(); return; }
  CMPDD = side; $('#cmpq').value = ''; cmpList(); dd.classList.add('on');
  $('#cmpL').setAttribute('aria-expanded', side === 'l'); $('#cmpR').setAttribute('aria-expanded', side === 'r');
  dd.querySelector('.hdr').textContent = 'Chọn lớp bên ' + (side === 'l' ? 'trái' : 'phải');
  const cur = dd.querySelector('.ci.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  if (matchMedia('(pointer:fine)').matches) $('#cmpq').focus();
  void b;
}
function cmpClose() { CMPDD = null; const dd = $('#cmpdd'); if (dd) dd.classList.remove('on'); ['#cmpL', '#cmpR'].forEach(s => $(s) && $(s).setAttribute('aria-expanded', 'false')); }
map.on('move zoom resize viewreset zoomend', () => CMP && cmpUpdate());
window.addEventListener('resize', () => CMP && setTimeout(cmpUpdate, 60));
new MutationObserver(() => CMP && setTimeout(cmpUpdate, 260)).observe($('#panel'), { attributes: true, attributeFilter: ['class'] });
$('#tCmp').onclick = () => CMP ? cmpOff() : cmpOn();
$('#cmpX').onclick = cmpOff;
$('#cmpL').onclick = () => cmpOpen('l'); $('#cmpR').onclick = () => cmpOpen('r');
$('#cmpq').addEventListener('input', cmpList);
$('#cmpq').addEventListener('keydown', e => {
  if (e.key === 'Escape') { cmpClose(); e.stopPropagation(); }
  if (e.key === 'Enter') { const f = $('#cmpdd .ci'); if (f) cmpPick(CMPDD, f.dataset.k); }
  if (e.key === 'ArrowDown') { const f = $('#cmpdd .ci'); if (f) { f.focus(); e.preventDefault(); } }
});
$('#cmpdd').addEventListener('keydown', e => {
  const c = e.target.closest('.ci'); if (!c) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const all = [...$('#cmpdd').querySelectorAll('.ci')], i = all.indexOf(c), n = all[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) n.focus(); else if (e.key === 'ArrowUp') $('#cmpq').focus(); e.preventDefault(); }
  if (e.key === 'Escape') cmpClose();
});
$('#cmpdd').addEventListener('click', e => {
  const tw = e.target.closest('[data-tw]');
  if (tw) { const id = tw.dataset.tw; CMPOPEN.has(id) ? CMPOPEN.delete(id) : CMPOPEN.add(id); cmpList(); e.stopPropagation(); return; }
  const c = e.target.closest('.ci'); if (c && CMPDD) cmpPick(CMPDD, c.dataset.k);
});
document.addEventListener('pointerdown', e => { if (CMPDD && !e.target.closest('#cmpdd,#cmpsel')) cmpClose(); });
['pointerdown', 'wheel', 'dblclick', 'touchstart'].forEach(ev => $('#cmpdd').addEventListener(ev, e => e.stopPropagation(), { passive: true }));
{
  const h = $('#cmpH'); let drag = false;
  // kéo bằng tay nắm tròn hoặc bằng chính đường chia (vùng chạm rộng hai bên đường, dễ bấm trên điện thoại)
  for (const el of [h, $('#cmp .bar')]) {
    el.addEventListener('pointerdown', e => { if (!CMP) return; drag = true; el.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation(); $('#cmp').classList.add('drag'); });
    el.addEventListener('pointermove', e => { if (!drag || !CMP) return; const r = map.getContainer().getBoundingClientRect(); CMP.x = e.clientX - r.left; cmpUpdate(); e.preventDefault(); });
    const end = () => { drag = false; $('#cmp').classList.remove('drag'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
    el.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
  }
  h.addEventListener('keydown', e => { if (!CMP) return; if (e.key === 'ArrowLeft') { CMP.x -= 30; cmpUpdate(); } if (e.key === 'ArrowRight') { CMP.x += 30; cmpUpdate(); } });
  L.DomEvent.disableClickPropagation($('#cmp'));
}

/* ====================== Vị trí của tôi ====================== */
/* Bấm nút: hiện chấm vị trí và cập nhật theo bước đi; bấm lại: đưa bản đồ về vị trí, đang ở đúng chỗ thì tắt.
   Hỏi song song hai kiểu: vị trí gần đúng (wifi, trạm sóng — có ngay) và GPS (chính xác, trong nhà có khi 20–30 giây mới có):
   cái nào có trước hiện trước, chính xác hơn thì thay. Trước đây chỉ chờ GPS 15 giây nên hay báo không lấy được. */
let meLayer = null, ME = null;
if (WEB) $('#tLocate').style.display = 'none';
function meStop() {
  if (ME) { clearTimeout(ME.tm); if (ME.id != null) navigator.geolocation.clearWatch(ME.id); } ME = null;
  if (meLayer) map.removeLayer(meLayer); meLayer = null; $('#tLocate').classList.remove('on'); $('#tLocate').setAttribute('aria-pressed', 'false');
}
function meStart() {
  if (!navigator.geolocation) { toast('Trình duyệt này không hỗ trợ định vị.'); return; }
  const me = ME = { fail: 0, acc: Infinity, at: 0, ll: null, follow: true, id: null };
  $('#tLocate').classList.add('on'); $('#tLocate').setAttribute('aria-pressed', 'true'); toast('Đang lấy vị trí…', 30000);
  const ok = p => {
    if (ME !== me) return; const c = p.coords, first = !me.ll;
    if (!first && c.accuracy > me.acc * 2 && Date.now() - me.at < 15e3) return;   // vừa có vị trí chính xác hơn
    const better = c.accuracy < me.acc * 0.6; Object.assign(me, { acc: c.accuracy, at: Date.now(), ll: [c.latitude, c.longitude] }); clearTimeout(me.tm);
    if (!meLayer) { const cir = L.circle(me.ll, { radius: c.accuracy, color: '#0e5f78', weight: 1, fillOpacity: 0.1, pane: 'hl', interactive: false }), dot = L.circleMarker(me.ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, pane: 'hl', interactive: false }); meLayer = L.layerGroup([cir, dot]).addTo(map); me.cir = cir; me.dot = dot; }
    else { me.cir.setLatLng(me.ll).setRadius(c.accuracy); me.dot.setLatLng(me.ll); }
    if (first || (better && me.follow)) {
      map.setView(me.ll, c.accuracy > 400 ? 15 : Math.max(map.getZoom(), 17)); toast(`Vị trí của bạn, sai số khoảng ${c.accuracy < 1000 ? Math.round(c.accuracy) + ' m' : (c.accuracy / 1000).toFixed(1).replace('.', ',') + ' km'}`);
      if (c.accuracy <= 100 && !me.seen) { me.seen = 1; identify(L.latLng(me.ll)); }
    }
    setTimeout(() => { if (ME === me) me.dot.bringToFront(); }, 400);   // chấm xanh nằm trên dấu tra cứu
  };
  const bad = e => { if (ME !== me || me.ll) return; if (e.code === 1) { meStop(); meHelp(true); } else if (++me.fail >= 2) { meStop(); meHelp(false); } };
  navigator.geolocation.getCurrentPosition(ok, bad, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
  me.id = navigator.geolocation.watchPosition(ok, bad, { enableHighAccuracy: true, timeout: 30000, maximumAge: 5000 });
  me.tm = setTimeout(() => { if (ME === me && !me.ll) { meStop(); meHelp(false); } }, 60000);   // có máy không báo gì cả (chưa trả lời câu hỏi cho phép…)
}
// không lấy được: chỉ rõ chỗ bật, theo từng loại máy
function meHelp(denied) {
  $('#toast').classList.remove('on'); const ua = navigator.userAgent, inApp = /Zalo|FBAN|FBAV|Messenger|Instagram|Line\//i.test(ua);
  const st = inApp ? ['Trang đang mở bên trong ứng dụng khác nên bị chặn định vị. Hãy mở trang bằng ' + (IOS ? 'Safari' : 'Chrome') + '.']
    : IOS ? ['Mở <b>Cài đặt</b> → <b>Quyền riêng tư &amp; Bảo mật</b> → <b>Dịch vụ định vị</b>, bật lên.', 'Cũng trong mục đó, chọn <b>Trang web Safari</b> → <b>Khi dùng ứng dụng</b>, bật <b>Vị trí chính xác</b>.', 'Quay lại trang này, bấm nút ở đầu ô địa chỉ → <b>Cài đặt trang web</b> → <b>Vị trí</b> → <b>Cho phép</b>.']
    : /Android/i.test(ua) ? ['Vuốt từ trên màn hình xuống, bật <b>Vị trí</b>.', 'Bấm biểu tượng bên trái địa chỉ trang → <b>Quyền</b> → <b>Vị trí</b> → <b>Cho phép</b>.']
    : ['Bấm biểu tượng bên trái địa chỉ trang, cho phép <b>Vị trí</b>.', 'Trong cài đặt của máy tính, bật dịch vụ vị trí cho trình duyệt.'];
  dialog(`<h3>${denied ? 'Trang chưa được phép lấy vị trí' : 'Chưa lấy được vị trí'}</h3>${denied || inApp ? '' : '<p>Nếu đang ở trong nhà, hãy ra gần cửa sổ hoặc ngoài trời rồi thử lại. Nếu vẫn không được, kiểm tra:</p>'}<ol>${st.map(t => `<li>${t}</li>`).join('')}</ol><div class="row2"><button data-r="x">Đóng</button><button class="pri" data-r="ok">Thử lại</button></div>`).then(v => { if (v) meStart(); });
}
$('#tLocate').onclick = () => {
  if (!ME) { meStart(); return; } if (!ME.ll) { meStop(); toast('Đã dừng lấy vị trí.'); return; }
  const a = map.latLngToContainerPoint(ME.ll), b = map.getSize().divideBy(2);
  if (a.distanceTo(b) > 40) { ME.follow = true; map.setView(ME.ll, Math.max(map.getZoom(), 17)); } else { meStop(); toast('Đã tắt vị trí.'); }
};
map.on('dragstart', () => { if (ME) ME.follow = false; });
// chụm, cuộn, chạm vào bản đồ hay nút +/− cũng là tự di chuyển: vị trí chính xác hơn về sau không kéo bản đồ về nữa
for (const el of [map.getContainer(), ZOOMC.getContainer()]) for (const ev of ['touchstart', 'mousedown', 'wheel']) el.addEventListener(ev, () => { if (ME) ME.follow = false; }, { passive: true, capture: true });

/* ====================== Chụp ảnh nét cao theo vùng chọn (như "Lưu ảnh" của Google Earth) ======================
   Bấm nút máy ảnh → kéo chọn một vùng trên bản đồ (hoặc lấy cả khung đang xem) → chọn mức chi tiết.
   Ảnh được dựng lại từ dữ liệu gốc ở mức zoom sâu hơn màn hình (mỗi bậc nét gấp đôi), không phóng to ảnh màn hình:
   - lớp CAD: tải đủ gói tọa độ của vùng rồi vẽ lại nét, chữ, hatch ở đúng mức zoom đó (bỏ qua ảnh tổng quan nén);
   - nền (Google, Esri…): tải ô ở mức zoom đó; máy chủ nền không cho đọc ảnh (thiếu CORS) thì ảnh chỉ có các lớp quy hoạch;
   - lớp ảnh quét: lấy ô ở mức zoom đó, tối đa bằng độ phân giải gốc của ảnh quét.
   Giữ đúng các lớp đang bật, thứ tự và độ đậm đang chọn. Điện thoại tối đa ~16 triệu điểm ảnh (giới hạn canvas của Safari). */
const SHOT = { busy: false, sel: null };
const shotMax = () => MOBILE ? 16e6 : 40e6;
// ô (x, y) ở bậc zl → khung nguyên điểm ảnh trên ảnh ra (các ô liền nhau không chồng mép)
function shotRect(S, zl, x, y) {
  const f = 256 * 2 ** (S.z - zl), X = v => Math.round(v * f - S.pb.min.x), Y = v => Math.round(v * f - S.pb.min.y);
  const x0 = X(x), y0 = Y(y); return [x0, y0, X(x + 1) - x0, Y(y + 1) - y0];
}
function shotTiles(S, zl) {
  const f = 2 ** (zl - S.z) / 256, n = 2 ** zl, out = [];
  const x0 = Math.floor(S.pb.min.x * f), x1 = Math.floor((S.pb.max.x - 1e-6) * f), y0 = Math.max(0, Math.floor(S.pb.min.y * f)), y1 = Math.min(n - 1, Math.floor((S.pb.max.y - 1e-6) * f));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ x, y, z: zl, d: (x - cx) ** 2 + (y - cy) ** 2 });
  return out.sort((a, b) => a.d - b.d);
}
function shotImg(u) {
  return new Promise(res => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    const t = setTimeout(() => { im.src = ''; res(null); }, 20000);
    im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); }; im.src = u;
  });
}
async function shotPool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }
// nền: trả về số ô vẽ được (0 = máy chủ nền không cho đọc ảnh)
async function shotBase(S, g, b, prog) {
  const o = baseLayer.options, max = o.maxNativeZoom || b.max || 19, n0 = z => 2 ** z;
  const url = (zl, x, y) => { const n = n0(zl), xx = ((x % n) + n) % n; return L.Util.template(baseLayer._url, L.Util.extend({ s: baseLayer._getSubdomain({ x: xx, y }), x: xx, y, z: zl, r: '' }, o)); };
  const zl = Math.min(max, Math.ceil(S.z - 0.05));
  const ts = shotTiles(S, zl); let ok = 0, done = 0;
  await shotPool(ts, 8, async t => {
    const im = await shotImg(url(zl, t.x, t.y)); done++; prog(done / ts.length);
    if (im) { ok++; g.drawImage(im, ...shotRect(S, zl, t.x, t.y)); }
  });
  return ok;
}
// một ô qua hàng đợi vẽ ô sẵn có (lớp ảnh quét…): trả về ảnh (ImageBitmap/canvas) hoặc null
function shotJob(LY, co) {
  return new Promise(res => {
    const c = document.createElement('canvas'); c.width = c.height = 256 * DPR; let drew = false;
    const gc = c.getContext.bind(c); c.getContext = (t, o) => { drew = true; return gc(t, o); };
    const j = { g: { _qh: LY }, t: c, coords: co, dead: false, cap: true, bmp: null, done: () => { if (j.fin) return; j.fin = 1; clearTimeout(tm); res(j.bmp || (drew ? c : null)); } };
    const tm = setTimeout(() => { if (j.fin) return; j.fin = 1; j.dead = true; res(null); }, 60000);
    enqueue(j);
  });
}
// ô của lớp CAD có gì để vẽ không (tra thẳng chỉ mục, không theo ảnh tổng quan)
function shotVecEmpty(LY, B) {
  const vd = LY.vd, p = 0.25 * (B[2] - B[0]), x0 = B[0] - p, y0 = B[1] - p, x1 = B[2] + p, y1 = B[3] + p;
  return !vd.idxP.search(x0, y0, x1, y1).length && !vd.idxL.search(x0, y0, x1, y1).length && !(vd.idxT && vd.idxT.search(x0, y0, x1, y1).length);
}
async function shotLayer(S, g, LY, prog) {
  const op = LY.gl.options.opacity == null ? 1 : LY.gl.options.opacity;
  if (LY.kind === 'vector' && LY.vd) {
    // vẽ lại từ dữ liệu gốc ở đúng mức zoom của ảnh (zr nguyên, phần lẻ bù bằng mật độ điểm ảnh R)
    const zr = Math.round(S.z), R = 2 ** (S.z - zr), sz = Math.ceil(256 * R), ts = [];
    let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
    for (const co of shotTiles(S, zr)) {
      const T = tileXform(LY.crs, LY.vd.ox, LY.vd.oy, co); if (shotVecEmpty(LY, T.bbox)) continue;
      ts.push({ co, T }); X0 = Math.min(X0, T.bbox[0]); Y0 = Math.min(Y0, T.bbox[1]); X1 = Math.max(X1, T.bbox[2]); Y1 = Math.max(Y1, T.bbox[3]);
    }
    if (!ts.length) return;
    if (LY.tile) { // tải đủ gói tọa độ của cả vùng một lần
      S.msg(`Đang tải dữ liệu ${LY.name}…`); const pd = 0.02 * (X1 - X0); const p = ckNeed(LY, X0 - pd, Y0 - pd, X1 + pd, Y1 + pd, true); if (p) await p;
      S.msg(null);
    }
    const oc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(sz, sz) : Object.assign(document.createElement('canvas'), { width: sz, height: sz });
    const ctx = oc.getContext('2d'); let i = 0, t0 = performance.now();
    for (const { co, T } of ts) {
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, sz, sz); ctx.globalAlpha = 1;
        drawVector(ctx, LY.vd, T, Object.assign(vecOpt(LY), { bg: S.bg, dpr: R }));
        const r = shotRect(S, zr, co.x, co.y); g.globalAlpha = op; g.drawImage(oc, 0, 0, 256 * R, 256 * R, r[0], r[1], r[2], r[3]); g.globalAlpha = 1;
      } catch (e) { console.warn('chụp ảnh: ô lỗi', e); }
      prog(++i / ts.length); if (performance.now() - t0 > 40) { await sleep(0); t0 = performance.now(); }
    }
  } else {
    let zl = Math.ceil(S.z - 0.05);
    const mx = LY.gl.options.maxNativeZoom, mn = LY.gl.options.minNativeZoom;
    if (mx != null) zl = Math.min(zl, mx); if (mn != null) zl = Math.max(zl, mn);
    const ts = shotTiles(S, zl).filter(t => !tileEmpty(LY, t)); let i = 0;
    if (ts.length > 4000) { console.warn('chụp ảnh: bỏ lớp', LY.id, 'quá nhiều ô', ts.length); return; }
    await Promise.all(ts.map(co => shotJob(LY, co).then(b => {
      prog(++i / ts.length); if (!b) return;
      try { g.globalAlpha = op; g.drawImage(b, ...shotRect(S, zl, co.x, co.y)); g.globalAlpha = 1; } catch (e) { /* ô hỏng */ }
      if (b.close) b.close();
    })));
  }
  g.globalAlpha = 1;
}
// mét trên một điểm ảnh ở mức zoom z, vĩ độ lat
const shotMpp = (z, lat) => 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** z);
// thước tỉ lệ, mũi tên hướng Bắc, nguồn và thời điểm chụp
function shotDeco(S, g, names, attr, note) {
  const W = S.W, H = S.H, u = Math.max(1, Math.min(4, Math.sqrt(W * H) / 1400)), fs = Math.round(12.5 * u), pad = Math.round(10 * u), FONT = w => `${w} ${fs}px "Be Vietnam Pro","Segoe UI",Arial,sans-serif`;
  const mpp = shotMpp(S.z, S.lat);
  let m = W * 0.16 * mpp; const p10 = 10 ** Math.floor(Math.log10(m)), nice = [5, 2, 1].map(v => v * p10).find(v => v <= m) || p10; m = nice;
  const len = Math.round(m / mpp), lbl = m >= 1000 ? (m / 1000).toLocaleString('vi-VN') + ' km' : m + ' m';
  g.save(); g.font = FONT('600');
  const bw = len + 2 * pad, bh = fs + 3 * pad, bx = pad, by = H - bh - pad;
  g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(bx, by, bw, bh);
  g.fillStyle = '#13242e'; g.textBaseline = 'top'; g.fillText(lbl, bx + pad, by + pad * 0.7);
  const ly = by + bh - pad * 1.3, th = Math.max(2, Math.round(2 * u));
  g.fillRect(bx + pad, ly, len, th); g.fillRect(bx + pad, ly - pad * 0.6, th, pad * 0.6 + th); g.fillRect(bx + pad + len - th, ly - pad * 0.6, th, pad * 0.6 + th);
  const ar = Math.round(18 * u), ax = W - pad - ar, ay = pad + ar * 0.2;
  g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.arc(ax, ay + ar * 1.05, ar * 1.25, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#13242e'; g.beginPath(); g.moveTo(ax, ay + ar * 0.25); g.lineTo(ax + ar * 0.55, ay + ar * 1.75); g.lineTo(ax, ay + ar * 1.4); g.lineTo(ax - ar * 0.55, ay + ar * 1.75); g.closePath(); g.fill();
  g.font = FONT('700'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('B', ax, ay + ar * 2.05 - ar * 0.05);
  const d = new Date(), dd = n => String(n).padStart(2, '0');
  const lines = [note || '', names ? 'Lớp: ' + names : '', [attr, 'Tra cứu quy hoạch Hà Nội', `${dd(d.getDate())}/${dd(d.getMonth() + 1)}/${d.getFullYear()} ${dd(d.getHours())}:${dd(d.getMinutes())}`].filter(Boolean).join(' · ')].filter(Boolean);
  g.font = FONT('400'); g.textAlign = 'right'; g.textBaseline = 'bottom';
  const maxW = W - bw - 4 * pad, cut = s => { if (g.measureText(s).width <= maxW) return s; while (s.length > 4 && g.measureText(s + '…').width > maxW) s = s.slice(0, -1); return s + '…'; };
  const L2 = lines.map(cut), tw = Math.max(...L2.map(s => g.measureText(s).width)), lh = Math.round(fs * 1.35);
  g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(W - tw - 2 * pad - pad, H - lh * L2.length - 2 * pad + pad * 0.4 - pad, tw + 2 * pad, lh * L2.length + pad * 1.2);
  g.fillStyle = '#13242e'; L2.forEach((s, i) => g.fillText(s, W - 2 * pad, H - pad - pad * 0.3 - lh * (L2.length - 1 - i)));
  g.restore();
}
// khung điểm ảnh của vùng chọn ở mức zoom z
function shotPB(bb, z) { const a = map.project(bb.getNorthWest(), z), b = map.project(bb.getSouthEast(), z); return L.bounds(L.point(Math.round(a.x), Math.round(a.y)), L.point(Math.round(b.x), Math.round(b.y))); }
// các mức chi tiết chọn được cho vùng bb: mỗi bậc zoom sâu hơn nét gấp đôi
function shotLevels(bb) {
  const z0 = map.getZoom(), out = [], lat = bb.getCenter().lat;
  for (let n = 0; n <= 8; n++) {
    const z = z0 + n; if (z > 21.5) break;
    const pb = shotPB(bb, z), w = pb.max.x - pb.min.x, h = pb.max.y - pb.min.y;
    if (w < 64 || h < 64) continue; if (w * h > shotMax() || w > 32000 || h > 32000) break;
    out.push({ n, z, w, h, mpp: shotMpp(z, lat) });
  }
  return out;
}
async function shotMake(opt) {
  const bb = opt.bb, S = { z: opt.z, pb: shotPB(bb, opt.z), lat: bb.getCenter().lat };
  S.W = S.pb.max.x - S.pb.min.x; S.H = S.pb.max.y - S.pb.min.y;
  const cv = document.createElement('canvas'); cv.width = S.W; cv.height = S.H;
  const g = cv.getContext('2d'); if (!g || cv.width !== S.W) throw new Error('Trình duyệt không tạo được ảnh lớn như vậy');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const b = BASES.find(x => x.id === CUR_BASE), vis = layers.filter(l => l.visible && l.gl && map.hasLayer(l.gl)).sort((a, c) => (a.gl.options.zIndex || 0) - (c.gl.options.zIndex || 0));
  const steps = 1 + vis.length; let st = 0, msg = null;
  const prog = p => busy(msg || `Đang dựng ảnh ${S.W} × ${S.H}…`, Math.min(1, (st + p) / steps));
  S.msg = m => { msg = m; prog(0); };
  S.bg = BG; let baseOk = true, note = '';
  g.fillStyle = '#fff'; g.fillRect(0, 0, S.W, S.H);
  if (b && b.url && baseLayer && map.hasLayer(baseLayer)) {
    const n = await shotBase(S, g, b, prog);
    if (!n) { baseOk = false; note = `Máy chủ ${b.name} không cho xuất ảnh nền, ảnh chỉ có các lớp quy hoạch.`; if (BG === 'dark') { g.fillStyle = '#26323a'; g.fillRect(0, 0, S.W, S.H); } }
  }
  st = 1;
  for (const LY of vis) { await shotLayer(S, g, LY, prog); st++; }
  if (opt.deco) shotDeco(S, g, vis.map(l => l.name + (l.gl.options.opacity != null && l.gl.options.opacity < 0.99 ? ` (${Math.round(l.gl.options.opacity * 100)}%)` : '')).join(', '), baseOk && b && b.attr ? 'Nền ' + b.attr : '', vis.some(lfOpt) ? lfText(6) : '');
  busy('Đang nén ảnh…', 1);
  const type = opt.f === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise(res => cv.toBlob(res, type, 0.92));
  cv.width = cv.height = 1; // trả bộ nhớ
  if (!blob) throw new Error('Trình duyệt không nén được ảnh');
  return { blob, W: S.W, H: S.H, note, ext: opt.f === 'png' ? 'png' : 'jpg' };
}
function shotSave(r) {
  const d = new Date(), dd = n => String(n).padStart(2, '0');
  const name = `tracuu-qh_${d.getFullYear()}${dd(d.getMonth() + 1)}${dd(d.getDate())}-${dd(d.getHours())}${dd(d.getMinutes())}_${r.W}x${r.H}.${r.ext}`;
  const dl = () => { const a = document.createElement('a'); a.href = r.url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  let file = null; try { file = new File([r.blob], name, { type: r.blob.type }); } catch (e) { /* trình duyệt cũ */ }
  if (MOBILE && file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(e => { if (e && e.name !== 'AbortError') dl(); });
  else dl();
}
/* chọn vùng: kéo chuột (hoặc một ngón tay) vẽ khung trên bản đồ; lăn chuột vẫn phóng to/thu nhỏ được */
function shotSelEnd() {
  const s = SHOT.sel; if (!s) return; SHOT.sel = null;
  s.ov.remove(); $('#sbar').classList.remove('on'); $('#tShot').classList.remove('on');
  document.removeEventListener('keydown', s.key);
}
function shotSelStart() {
  if (MEAS) measEnd();
  const mc = map.getContainer(), ov = document.createElement('div'), box = document.createElement('div');
  ov.className = 'shot-sel'; box.className = 'shot-box'; ov.appendChild(box); mc.appendChild(ov);
  const s = SHOT.sel = { ov, box, p0: null, key: e => { if (e.key === 'Escape') shotSelEnd(); } };
  document.addEventListener('keydown', s.key);
  $('#sbar').classList.add('on'); $('#tShot').classList.add('on');
  const pt = e => { const r = mc.getBoundingClientRect(); return L.point(Math.max(0, Math.min(r.width, e.clientX - r.left)), Math.max(0, Math.min(r.height, e.clientY - r.top))); };
  const draw = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); Object.assign(box.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(a.x - b.x) + 'px', height: Math.abs(a.y - b.y) + 'px' }); };
  ov.addEventListener('pointerdown', e => { if (e.button) return; s.p0 = pt(e); s.p1 = s.p0; ov.setPointerCapture(e.pointerId); draw(s.p0, s.p0); e.preventDefault(); });
  ov.addEventListener('pointermove', e => { if (!s.p0) return; s.p1 = pt(e); draw(s.p0, s.p1); });
  ov.addEventListener('pointerup', () => {
    if (!s.p0) return; const a = s.p0, b = s.p1; s.p0 = null;
    if (Math.abs(a.x - b.x) < 12 || Math.abs(a.y - b.y) < 12) { box.style.display = 'none'; toast('Kéo rộng hơn để chọn vùng cần xuất ảnh'); return; }
    const bb = L.latLngBounds(map.containerPointToLatLng(L.point(Math.min(a.x, b.x), Math.min(a.y, b.y))), map.containerPointToLatLng(L.point(Math.max(a.x, b.x), Math.max(a.y, b.y))));
    shotAsk(bb);
  });
  L.DomEvent.disableClickPropagation(ov);
}
async function shotAsk(bb) {
  const lv = shotLevels(bb), sel = SHOT.sel;
  if (!lv.length) { toast('Vùng chọn quá lớn, thu nhỏ vùng hoặc phóng gần hơn rồi chọn lại.', 5000); if (sel) sel.box.style.display = 'none'; return; }
  // mặc định: mức nét nhất không quá ~25 triệu điểm ảnh (máy tính) / 12 triệu (điện thoại)
  const lim = MOBILE ? 12e6 : 25e6; let def = lv[0]; for (const o of lv) if (o.w * o.h <= lim) def = o;
  const pick = { z: def.z, f: 'jpg', deco: false, bb };
  const fm = m => m >= 1 ? m.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' m' : Math.round(m * 100) + ' cm';
  const km = (() => { const nw = bb.getNorthWest(), w = nw.distanceTo(bb.getNorthEast()), h = nw.distanceTo(bb.getSouthWest()), f = v => v >= 1000 ? (v / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' km' : Math.round(v) + ' m'; return f(w) + ' × ' + f(h); })();
  const chip = o => `<button type="button" class="chip${o === def ? ' on' : ''}" data-z="${o.z}">${o.n ? 'Gấp ' + 2 ** o.n : 'Như màn hình'}<small>${o.w} × ${o.h} · ${fm(o.mpp)}/điểm</small></button>`;
  const ok = await dialog(`<h3>Xuất ảnh vùng đã chọn</h3><p>Vùng ${km}. Ảnh được dựng lại từ dữ liệu gốc ở mức chi tiết đã chọn, gồm bản đồ nền và các lớp quy hoạch đang bật, đúng độ đậm.</p>
    <label>Mức chi tiết</label><div class="shot-o" id="shK">${lv.map(chip).join('')}</div>
    <label>Định dạng</label><div class="shot-o" id="shF"><button type="button" class="chip on" data-f="jpg">JPG<small>nhẹ, hợp chèn văn bản</small></button><button type="button" class="chip" data-f="png">PNG<small>nét nhất, file nặng</small></button></div>
    <label class="ck"><input type="checkbox" id="shD"> Kèm thước tỉ lệ, hướng Bắc và nguồn</label>
    <div class="row2"><button data-r="x">Chọn lại</button><button class="pri" data-r="ok">Xuất ảnh</button></div>`,
    { value: () => Object.assign(pick, { deco: $('#shD').checked }),
      mount: box => box.addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return;
        const grp = c.parentElement; for (const x of grp.children) x.classList.toggle('on', x === c);
        if (c.dataset.z) pick.z = +c.dataset.z; if (c.dataset.f) pick.f = c.dataset.f; }) });
  if (!ok) { if (SHOT.sel) SHOT.sel.box.style.display = 'none'; return; }
  shotSelEnd();
  SHOT.busy = true; $('#tShot').classList.add('busy');
  let r = null;
  try { r = await shotMake(ok); }
  catch (e) { console.warn(e); toast('Không dựng được ảnh: ' + (e && e.message || e) + '. Thử chọn mức chi tiết thấp hơn.', 6000); }
  finally { busy(false); SHOT.busy = false; $('#tShot').classList.remove('busy'); }
  if (!r) return;
  r.url = URL.createObjectURL(r.blob);
  const mb = (r.blob.size / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  await dialog(`<h3>Ảnh đã sẵn sàng</h3><img class="shot-prev" src="${r.url}" alt="Ảnh vừa chụp"><p>${r.W} × ${r.H} điểm ảnh · ${mb} MB${r.note ? '<br>' + esc(r.note) : ''}</p>
    <div class="row2"><button data-r="x">Đóng</button><button class="pri" type="button" id="shSave">Lưu ảnh</button></div>`,
    { mount: (box, close) => box.querySelector('#shSave').addEventListener('click', () => { shotSave(r); setTimeout(() => close(null), 300); }) });
  setTimeout(() => URL.revokeObjectURL(r.url), 60000);
}
$('#tShot').onclick = () => {
  if (SHOT.busy) return;
  if (SHOT.sel) { shotSelEnd(); return; }
  if (CMP) { toast('Tắt so sánh hai lớp trước khi chụp ảnh.'); return; }
  if (M3.on) { toast('Về bản đồ phẳng (2D) để chụp ảnh.'); return; }
  shotSelStart();
};
$('#sAll').onclick = () => { if (SHOT.sel) shotAsk(map.getBounds()); };
$('#sCancel').onclick = shotSelEnd;

/* ====================== Lưu lớp thêm (IndexedDB) ====================== */
const IDB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      let r; try { r = indexedDB.open('tracuu-quyhoach', 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => r.result.createObjectStore('layers', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(this.db); }; r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('layers', mode); const st = t.objectStore('layers'); let out; const rq = fn(st); if (rq) rq.onsuccess = () => { out = rq.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); },
  put(rec) { return this.tx('readwrite', st => st.put(rec)); },
  all() { return this.tx('readonly', st => st.getAll()); },
  del(id) { return this.tx('readwrite', st => st.delete(id)); },
  async patch(id, fields) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('layers', 'readwrite'); const st = t.objectStore('layers'); const g = st.get(id); g.onsuccess = () => { if (g.result) st.put(Object.assign(g.result, fields)); }; t.oncomplete = res; t.onerror = () => rej(t.error); }); }
};

/* ====================== Thêm file ====================== */
// Điện thoại không biết đuôi .dwg, .dxf, .kmz nên lọc theo đuôi là các tệp đó bị làm mờ, không chọn được.
// iPhone, iPad: khai "application/octet-stream" (iOS hiểu là mọi loại tệp) → mở thẳng mục Tệp, không hỏi Thư viện ảnh / Chụp ảnh; bỏ trống thì iOS luôn hỏi.
// Android: bỏ lọc. Chọn nhầm loại tệp thì importFiles báo rõ.
if (IOS) $('#file').setAttribute('accept', 'application/octet-stream'); else if (COARSE) $('#file').removeAttribute('accept');
let PICK = 0;   // đang mở hộp chọn tệp: quay lại trang không được tự tải lại (mất tệp vừa chọn)
$('#btnAdd').onclick = () => { PICK = Date.now(); $('#file').click(); };
$('#file').addEventListener('cancel', () => { PICK = 0; });
$('#file').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; PICK = 0; importFiles(fs); });
{
  let dc = 0; const dz = $('#drop');
  window.addEventListener('dragenter', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) { dc++; dz.classList.add('on'); e.preventDefault(); } });
  window.addEventListener('dragover', e => { if (dz.classList.contains('on')) e.preventDefault(); });
  window.addEventListener('dragleave', () => { dc = Math.max(0, dc - 1); if (!dc) dz.classList.remove('on'); });
  window.addEventListener('drop', e => { e.preventDefault(); dc = 0; dz.classList.remove('on'); const fs = [...(e.dataTransfer.files || [])]; if (fs.length) importFiles(fs); });
}
async function importFiles(files) {
  for (const f of files) {
    let ext = (f.name.split('.').pop() || '').toLowerCase();
    try {
      if (!/^(kmz|kml|dwg|dxf)$/.test(ext)) ext = await sniff(f) || ext;
      if (ext === 'kmz' || ext === 'kml') await importKml(f);
      else if (ext === 'dwg' || ext === 'dxf') await importCad(f);
      else { await dialog(`<h3>Không thêm được “${esc(f.name)}”</h3><p>Trang chỉ đọc được bản vẽ DWG, DXF và tệp KMZ, KML.${/^(zip|rar|7z)$/.test(ext) ? ' Hãy giải nén rồi chọn tệp bên trong.' : ''}</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`); continue; }
      if (window.innerWidth <= 760) { $('#panel').classList.remove('open'); panelSync(); }   // điện thoại: đóng bảng để thấy lớp vừa thêm
    } catch (err) { console.error(err); busy(false); await dialog(`<h3>Không thêm được “${esc(f.name)}”</h3><p>${esc(err.message || err)}</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`); }
  }
  busy(false);
}
// tệp tải từ Zalo, Drive có khi mất đuôi: nhận loại theo mấy byte đầu
async function sniff(f) {
  const t = new TextDecoder('latin1').decode(await f.slice(0, 400).arrayBuffer());
  return /^AC10\d\d/.test(t) ? 'dwg' : /^PK\x03\x04[\s\S]*\.kml/i.test(t) ? 'kmz' : /<kml/i.test(t) ? 'kml' : /^\s*(0|999)\r?\n[\s\S]*SECTION/.test(t) ? 'dxf' : '';
}
const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- Đọc file zip (KMZ) ---------- */
function unzip(buf) {
  const dv = new DataView(buf); let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65600); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('File KMZ không phải file nén hợp lệ.');
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const files = new Map(); const td = new TextDecoder('utf-8');
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = td.decode(new Uint8Array(buf, p + 46, nl)).replace(/\\/g, '/');
    p += 46 + nl + xl + cl;
    const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    files.set(name, { method, csize, ds });
  }
  return {
    names: [...files.keys()],
    find(name) { const low = name.toLowerCase(); for (const k of files.keys()) if (k.toLowerCase() === low) return k; return null; },
    async get(name) { const f = files.get(name); if (!f) return null; const raw = new Uint8Array(buf, f.ds, f.csize); return f.method === 0 ? raw.slice() : await inflateRaw(raw); }
  };
}

/* ---------- KML ---------- */
function kmlColor(s, defc) { if (!s) return defc; s = s.trim(); if (s.length !== 8) return defc; const aa = parseInt(s.slice(0, 2), 16), bb = parseInt(s.slice(2, 4), 16), gg = parseInt(s.slice(4, 6), 16), rr = parseInt(s.slice(6, 8), 16); return { c: (rr << 16) | (gg << 8) | bb, a: aa / 255 }; }
function kids(el, name) { return [...el.children].filter(c => c.localName === name); }
function kid(el, name) { return [...el.children].find(c => c.localName === name) || null; }
function txt(el, name) { const k = el && kid(el, name); return k ? k.textContent.trim() : ''; }
function parseCoords(s) { const out = []; for (const t of s.trim().split(/\s+/)) { const v = t.split(','); if (v.length >= 2) { const lo = +v[0], la = +v[1]; if (isFinite(lo) && isFinite(la)) out.push([lo, la]); } } return out; }
function htmlToText(s) { if (!s) return ''; try { const d = new DOMParser().parseFromString(s, 'text/html'); d.querySelectorAll('br').forEach(b => b.replaceWith('\n')); d.querySelectorAll('tr,p,div,li').forEach(b => b.append('\n')); d.querySelectorAll('td,th').forEach(b => b.append('  ')); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000); } catch (e) { return String(s).slice(0, 3000); } }
function parseKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Nội dung KML bị lỗi, không đọc được.');
  const styles = new Map(), maps = new Map();
  const all = doc.getElementsByTagName('*');
  for (const el of all) {
    if (el.localName === 'Style' && el.getAttribute('id')) styles.set(el.getAttribute('id'), el);
    if (el.localName === 'StyleMap' && el.getAttribute('id')) { const pr = kids(el, 'Pair').find(p => txt(p, 'key') === 'normal'); if (pr) maps.set(el.getAttribute('id'), pr); }
  }
  function styleOf(pm) {
    let st = kid(pm, 'Style');
    const u = txt(pm, 'styleUrl');
    if (!st && u) { const id = u.split('#').pop(); st = styles.get(id) || null; if (!st && maps.has(id)) { const pr = maps.get(id); st = kid(pr, 'Style') || styles.get(txt(pr, 'styleUrl').split('#').pop()) || null; } }
    const ps = st && kid(st, 'PolyStyle'), ls = st && kid(st, 'LineStyle'), ic = st && kid(st, 'IconStyle');
    return { poly: kmlColor(ps && txt(ps, 'color'), { c: 0x3388ff, a: 0.5 }), fill: !(ps && txt(ps, 'fill') === '0'), outline: !(ps && txt(ps, 'outline') === '0'), line: kmlColor(ls && txt(ls, 'color'), { c: 0x1d4ed8, a: 1 }), lw: ls && txt(ls, 'width') ? +txt(ls, 'width') : 1, icon: kmlColor(ic && txt(ic, 'color'), { c: 0xd6127e, a: 1 }) };
  }
  const out = { name: '', overlays: [], pms: [] };
  const dn = doc.getElementsByTagName('Document')[0]; out.name = dn ? txt(dn, 'name') : '';
  function walk(el, path) {
    for (const c of el.children) {
      const ln = c.localName;
      if (ln === 'Folder' || ln === 'Document') walk(c, ln === 'Folder' ? path.concat([txt(c, 'name') || 'Thư mục']) : path);
      else if (ln === 'Placemark') {
        const geoms = []; const st = styleOf(c);
        const g = el2geoms(c, geoms);
        if (geoms.length) out.pms.push({ name: txt(c, 'name'), desc: htmlToText(txt(c, 'description')) + extData(c), path: path.join(' / '), st, geoms });
      } else if (ln === 'GroundOverlay') {
        const icon = kid(c, 'Icon'); const href = icon ? txt(icon, 'href') : '';
        const box = kid(c, 'LatLonBox'); let quad = null;
        for (const q of c.getElementsByTagName('*')) if (q.localName === 'LatLonQuad') quad = parseCoords(txt(q, 'coordinates'));
        if (href && (box || (quad && quad.length >= 4))) out.overlays.push({ name: txt(c, 'name'), href, box: box ? { n: +txt(box, 'north'), s: +txt(box, 'south'), e: +txt(box, 'east'), w: +txt(box, 'west'), r: +txt(box, 'rotation') || 0 } : null, quad, path: path.join(' / ') });
      }
    }
  }
  function extData(pm) {
    const ed = kid(pm, 'ExtendedData'); if (!ed) return '';
    const rows = []; for (const d of ed.getElementsByTagName('*')) { if (d.localName === 'Data') rows.push((d.getAttribute('name') || '') + ': ' + txt(d, 'value')); if (d.localName === 'SimpleData') rows.push((d.getAttribute('name') || '') + ': ' + d.textContent.trim()); }
    return rows.length ? '\n' + rows.join('\n') : '';
  }
  function el2geoms(el, geoms) {
    for (const c of el.children) {
      const ln = c.localName;
      if (ln === 'MultiGeometry') el2geoms(c, geoms);
      else if (ln === 'Polygon') {
        const ob = kid(c, 'outerBoundaryIs'); const outer = ob ? parseCoords(txt(kid(ob, 'LinearRing') || ob, 'coordinates')) : [];
        const inner = kids(c, 'innerBoundaryIs').map(ib => parseCoords(txt(kid(ib, 'LinearRing') || ib, 'coordinates')));
        if (outer.length >= 3) geoms.push({ t: 'poly', rings: [outer, ...inner.filter(r => r.length >= 3)] });
      } else if (ln === 'LineString' || ln === 'LinearRing') { const p = parseCoords(txt(c, 'coordinates')); if (p.length >= 2) geoms.push({ t: 'line', pts: p }); }
      else if (ln === 'Point') { const p = parseCoords(txt(c, 'coordinates')); if (p.length) geoms.push({ t: 'pt', pt: p[0] }); }
    }
  }
  walk(doc.documentElement, []);
  return out;
}
async function importKml(file) {
  busy('Đang đọc ' + file.name + '…');
  const buf = await file.arrayBuffer();
  let kmlText, zip = null, base = '';
  if (/\.kmz$/i.test(file.name) || new Uint8Array(buf, 0, 2)[0] === 0x50) {
    zip = unzip(buf);
    const kn = zip.names.find(n => /(^|\/)doc\.kml$/i.test(n)) || zip.names.find(n => /\.kml$/i.test(n));
    if (!kn) throw new Error('Trong KMZ không có file .kml.');
    base = kn.includes('/') ? kn.slice(0, kn.lastIndexOf('/') + 1) : '';
    kmlText = new TextDecoder('utf-8').decode(await zip.get(kn));
  } else kmlText = new TextDecoder('utf-8').decode(buf);
  const k = parseKml(kmlText);
  const nm = (k.name || file.name.replace(/\.(kmz|kml)$/i, '')).slice(0, 120);
  let added = 0;
  if (k.overlays.length) {
    let rw = true;
    if (k.overlays.length) {
      rw = await dialog(`<h3>${esc(file.name)}</h3><p>File có ${k.overlays.length} ảnh phủ (GroundOverlay).</p><label class="ck"><input type="checkbox" id="rw" checked> Làm trong suốt nền trắng của ảnh (nhìn thấy ảnh vệ tinh bên dưới)</label><div class="row2"><button data-r="x">Bỏ qua ảnh</button><button class="pri" data-r="ok">Thêm lớp ảnh</button></div>`, { value: () => ({ rw: $('#rw').checked }) });
    }
    if (rw) {
      const ovs = [];
      for (let i = 0; i < k.overlays.length; i++) {
        const o = k.overlays[i]; busy(`Đang xử lý ảnh ${i + 1}/${k.overlays.length}…`, i / k.overlays.length);
        let blob = null;
        if (zip) { let href = o.href.replace(/^\.\//, ''); try { href = decodeURIComponent(href); } catch (e) { /* tên tệp có dấu % */ } const nm2 = zip.find(base + href) || zip.find(href); if (nm2) blob = new Blob([await zip.get(nm2)]); }
        if (!blob) continue;
        const corners = ovCorners(o); if (!corners) continue;
        const pr = await processImage(blob, rw.rw);
        if (!pr) continue;
        ovs.push(Object.assign({ n: o.name || ('Ảnh ' + (i + 1)) }, corners, pr));
      }
      if (ovs.length) {
        const rec = { id: uid(), kind: 'raster', name: nm + (k.pms.length ? ' (ảnh)' : ''), src: file.name, created: Date.now(), ovs: ovs.map(o => ({ n: o.n, tl: o.tl, tr: o.tr, bl: o.bl, W: o.W, H: o.H, blobs: o.blobs })) };
        const LY = rasterFromRec(rec); attachLayer(LY); added++;
        for (const o of rec.ovs) o.blobs = await Promise.all(o.blobs.map(async b => ({ type: b.type, buf: await b.arrayBuffer() })));
        IDB.put(rec).catch(() => toast('Trình duyệt không cho lưu lớp; lớp chỉ dùng trong lần mở này.'));
        zoomTo(LY);
      }
    }
  }
  if (k.pms.length) {
    busy('Đang dựng lớp vector…');
    const res = kmlToRes(k);
    const { header, buf: b2 } = CadConv.pack(res, { name: nm, src: file.name, pa: res.pa }, { fit: 'all' });
    const rec = { id: uid(), kind: 'vector', name: nm, src: file.name, created: Date.now(), crs: HN };
    const LY = vectorLayer(rec, header, b2); attachLayer(LY); added++;
    const cp = CadConv.compact(header, b2);
    IDB.put(Object.assign(rec, { header: cp.header, buf: cp.buf })).catch(() => toast('Trình duyệt không cho lưu lớp; lớp chỉ dùng trong lần mở này.'));
    zoomTo(LY);
  }
  busy(false);
  if (!added) toast('Không tìm thấy đối tượng nào để hiển thị trong ' + file.name);
  else toast('Đã thêm ' + file.name);
}
function ovCorners(o) {
  let TL, TR, BL;
  if (o.quad && o.quad.length >= 4) { const q = o.quad; BL = q[0]; TR = q[2]; TL = q[3]; }
  else if (o.box) {
    const { n, s, e, w, r } = o.box; const cx = (e + w) / 2, cy = (n + s) / 2; const rad = r * Math.PI / 180;
    const rot = (x, y) => [cx + (x - cx) * Math.cos(rad) - (y - cy) * Math.sin(rad), cy + (x - cx) * Math.sin(rad) + (y - cy) * Math.cos(rad)];
    TL = rot(w, n); TR = rot(e, n); BL = rot(w, s);
  } else return null;
  const f = p => Geo.fromWGS(HN, p[1], p[0]);
  return { tl: f(TL), tr: f(TR), bl: f(BL) };
}
async function processImage(blob, removeWhite) {
  let bmp; try { bmp = await createImageBitmap(blob); } catch (e) { return null; }
  const W = bmp.width, H = bmp.height;
  const mk = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const toBlob = (cv, type, q) => cv.convertToBlob ? cv.convertToBlob({ type, quality: q }) : new Promise(r => cv.toBlob(r, type, q));
  const cv = mk(W, H); const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0);
  let L0 = blob;
  if (removeWhite && W * H <= 40e6) {
    const id = ctx.getImageData(0, 0, W, H); const p = id.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]; const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      const t = Math.min(1, Math.max(0, (mn - 232) / 18)) * Math.min(1, Math.max(0, (24 - (mx - mn)) / 12));
      if (t > 0) p[i + 3] = Math.round(p[i + 3] * (1 - t));
    }
    ctx.putImageData(id, 0, 0);
    L0 = await toBlob(cv, 'image/webp', 0.85);
  }
  const blobs = [L0];
  for (const dv of [4, 16]) { const w = Math.max(1, Math.round(W / dv)), h = Math.max(1, Math.round(H / dv)); if (w < 64 && dv === 16) break; const c2 = mk(w, h); const x2 = c2.getContext('2d'); x2.imageSmoothingQuality = 'high'; x2.drawImage(cv, 0, 0, w, h); blobs.push(await toBlob(c2, 'image/webp', 0.85)); }
  return { W, H, blobs };
}
function kmlToRes(k) {
  const layersL = [], li = new Map(); const polys = [], lines = [], texts = [], pa = [];
  const lay = (p, c) => { const key = p || 'Gốc'; if (!li.has(key)) { li.set(key, layersL.length); layersL.push({ n: key, c }); } return li.get(key); };
  const P = (lo, la) => Geo.fromWGS(HN, la, lo);
  for (const pm of k.pms) {
    for (const g of pm.geoms) {
      if (g.t === 'poly') {
        const rings = g.rings.map(r => { const a = []; for (const [lo, la] of r) { const q = P(lo, la); a.push(q[0], q[1]); } if (a.length > 4 && a[0] === a[a.length - 2] && a[1] === a[a.length - 1]) a.length -= 2; return a; });
        const l = lay(pm.path, pm.st.fill ? pm.st.poly.c : pm.st.line.c);
        if (pm.st.fill && pm.st.poly.a > 0.02) {
          let area = 0; rings.forEach((r, i) => { area += (i ? -1 : 1) * Math.abs(CadConv.ringArea(r)); });
          polys.push({ l, c: (pm.st.poly.c | (Math.max(1, Math.round(pm.st.poly.a * 255)) << 24)) >>> 0, p: -1, rings, area: Math.abs(area) }); pa.push([pm.name, pm.desc, pm.path]);
        }
        if (pm.st.outline || !pm.st.fill) for (const r of rings) lines.push({ l, c: pm.st.line.c, t: -1, w: 0, z: 1, pts: r.slice() });
      } else if (g.t === 'line') {
        const a = []; for (const [lo, la] of g.pts) { const q = P(lo, la); a.push(q[0], q[1]); }
        lines.push({ l: lay(pm.path, pm.st.line.c), c: pm.st.line.c, t: -1, w: 0, z: 0, pts: a });
      } else if (g.t === 'pt') {
        const q = P(g.pt[0], g.pt[1]); texts.push([q[0], q[1], -13, 0, 3, pm.st.icon.c, pm.name || '•', 4, lay(pm.path, pm.st.icon.c), 1]);
      }
    }
  }
  return { layers: layersL, pats: [], lts: [], polys, lines, texts, pa };
}

/* ====================== Dán bảng tọa độ → vẽ ranh ======================
   Đọc bảng tọa độ chép từ Excel, Word, PDF, quyết định: mỗi dòng một điểm (bảng chia nhiều cột thì một dòng nhiều điểm), có hoặc không
   có số hiệu điểm, X / Y theo thứ tự nào cũng được — tự nhận theo độ lớn: VN-2000 thì số ~2,3 triệu là X (hướng bắc), số vài trăm
   nghìn là Y (hướng đông); kinh vĩ độ (21.0285, 105.8542) cũng đọc được. Số viết kiểu 2326313.44 · 2326313,44 · 2.326.313,44 ·
   2 326 313,44 đều hiểu. Không đọc được dòng nào thì báo dòng đó, không tự đoán. */
// một chuỗi số → các giá trị có thể (588.592 có thể là 588,592 hoặc 588592: để bước ghép cặp chọn theo tọa độ hợp lý)
function ptNum(t) {
  if (!/^[-+]?\d[\d.,]*$/.test(t)) return [];
  const neg = t[0] === '-' ? -1 : 1; t = t.replace(/^[-+]/, '').replace(/[.,]+$/, '');
  const nd = (t.match(/\./g) || []).length, nc = (t.match(/,/g) || []).length, P = v => neg * parseFloat(v);
  if (nd && nc) { const dot = t.lastIndexOf('.') > t.lastIndexOf(','); return [P(dot ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.'))]; }
  if (!nd && !nc) return [P(t)];
  const q = t.split(nd ? '.' : ',');
  if (q.length > 2) return q.slice(1).every(x => x.length === 3) ? [P(q.join(''))] : [];   // 2.326.313
  const dec = P(q[0] + '.' + q[1]);
  return q[1].length === 3 && q[0].length <= 3 ? [dec, P(q[0] + q[1])] : [dec];
}
// tách một dòng thành các thẻ {s: chữ gốc, v: giá trị số có thể}; merge: ghép số viết cách nghìn bằng dấu cách (2 326 313,44)
function ptTokens(line, merge) {
  const out = [], word = w => {
    if (/^[xyen][:=]+$/i.test(w)) return;                                             // "X:" "Y=" đứng riêng
    w = w.replace(/^[([{]+|[)\]};:]+$/g, '');
    const m = /^[A-Za-zÀ-ỹ]{0,4}[:=]+(.+)$/.exec(w); if (m) w = m[1];                // X=2326313.44
    w = w.replace(/(\d)(m|đ|°)$/i, '$1');
    const two = /^([-+]?\d+[.]\d+),([-+]?\d+[.]\d+)$/.exec(w);                        // 21.0285,105.8542 viết liền
    for (let x of two ? [two[1], two[2]] : [w]) { x = x.replace(/[,;]+$/, ''); if (x) out.push({ s: x, v: ptNum(x) }); }
  };
  const grp = /(^|[^\d.,])(\d{1,3}(?: \d{3})+(?:[.,]\d+)?)(?=$|[^\d.,])/g;
  const cells = line.includes('\t') ? line.split('\t') : /[;|]/.test(line) ? line.split(/[;|]/) : null;
  if (cells) for (let c of cells) { c = c.trim(); if (/^[-+]?\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(c)) c = c.replace(/ /g, ''); c.split(/\s+/).forEach(w => w && word(w)); }
  else (merge ? line.replace(grp, (m, a, b) => a + b.replace(/ /g, '')) : line).trim().split(/\s+/).forEach(w => w && word(w));
  return out;
}
const ptIsLabel = t => /^[A-Za-zÀ-ỹ]{0,5}[-._]?\d{0,4}[A-Za-z']{0,2}$/.test(t) && t.length <= 8 && /[A-Za-zÀ-ỹ\d]/.test(t);
const PT_HEAD = /^(stt|tt|số|so|hiệu|hieu|thứ|thu|tự|tu|điểm|diem|tên|ten|mốc|moc|đỉnh|dinh|góc|goc|tọa|toạ|toa|độ|do|x|y|e|n|h|m|cạnh|canh|khoảng|khoang|cách|cach|chiều|chieu|dài|dai|ghi|chú|chu|trang|page|vn|vn-?2000|hệ|he|kinh|tuyến|tuyen|trục|truc|múi|mui|chiếu|chieu|bảng|bang|kê|ke|liệt|liet|ranh|giới|gioi|và|va|của|cua)$/i;
function ptParse(text, noBlank) {
  const rows = String(text || '').replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').replace(/[\u2212\u2013]/g, '-').split(/\r?\n/);
  const vn = v => v > 9e5 && v < 2.7e6 ? 'N' : v >= 1e5 && v <= 9e5 ? 'E' : '';
  const ll = (v, t) => !/[.,]\d/.test(t) ? '' : v >= 7 && v <= 24 ? 'a' : v >= 101 && v <= 110 ? 'o' : '';
  const read = (line, merge) => {
    const tk = ptTokens(line, merge), out = [];
    for (let i = 0; i + 1 < tk.length; i++) {
      const A = tk[i]; let j = i + 1; if (A.v.length && !tk[j].v.length && /^[xyen]$/i.test(tk[j].s) && tk[j + 1]) j++;   // "X 2326313.44 Y 588592.23"
      const B = tk[j]; let hit = null;
      for (const a of A.v) for (const b of B.v) {
        if (hit) break;
        const ka = vn(a), kb = vn(b), wa = ll(a, A.s), wb = ll(b, B.s);
        if (ka && kb && ka !== kb) hit = { sys: 'v', x: ka === 'E' ? a : b, y: ka === 'N' ? a : b };
        else if (wa && wb && wa !== wb) hit = { sys: 'w', x: wa === 'o' ? a : b, y: wa === 'a' ? a : b };
      }
      if (hit) {
        let L = tk[i - 1]; if (L && !L.used && /^[xyen]$/i.test(L.s) && j > i + 1) L = tk[i - 2];   // chữ X đứng trước số: số hiệu là thẻ trước đó
        hit.label = L && !L.used && ptIsLabel(L.s) ? L.s : ''; A.used = B.used = true; out.push(hit); i = j;
      }
    }
    return { pts: out, tk };
  };
  const R = rows.map(line => { let r = read(line, false); if (!r.pts.length) { const m = read(line, true); if (m.pts.length) r = m; } return Object.assign(r, { line }); });
  let nv = 0, nw = 0; for (const r of R) for (const p of r.pts) p.sys === 'v' ? nv++ : nw++;
  const sys = nw > nv ? 'w' : 'v', tol = sys === 'v' ? 0.005 : 5e-8;
  const rings = [], bad = []; let cur = null, pend = '', block = [], lone = 0;
  const same = (a, b) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
  const flush = () => { if (cur) { if (cur.pts.length >= 2) rings.push(cur); else lone += cur.pts.length; } cur = null; };
  const add = p => {
    if (cur && cur.pts.length >= 3 && same(p, cur.pts[0])) { cur.closed = true; flush(); return; }               // lặp lại điểm đầu: khép ranh
    if (cur && cur.pts.length >= 3 && p.label && /^\d+$/.test(p.label) && p.label === cur.pts[0].label) flush();   // số hiệu quay về đầu: sang khu mới
    if (!cur) { cur = { name: pend, pts: [] }; pend = ''; }
    if (cur.pts.length && same(p, cur.pts[cur.pts.length - 1])) return;                                           // trùng điểm liền trước
    cur.pts.push(p);
  };
  const endBlock = () => {
    if (!block.length) return; let seq = block.flat();
    if (block.some(b => b.length > 1)) {   // bảng chia nhiều cột: đọc theo số hiệu nếu đủ và không trùng, không thì hết cột trái rồi tới cột phải
      const num = seq.map(p => /^\d+$/.test(p.label) ? +p.label : NaN);
      if (num.every(v => !isNaN(v)) && new Set(num).size === num.length) seq = seq.slice().sort((a, b) => +a.label - +b.label);
      else { seq = []; const m = Math.max(...block.map(b => b.length)); for (let c = 0; c < m; c++) for (const b of block) if (b[c]) seq.push(b[c]); }
    }
    block = []; seq.forEach(add);
  };
  R.forEach((r, i) => {
    const pts = r.pts.filter(p => p.sys === sys);
    if (pts.length) { block.push(pts); return; }
    if (!r.line.trim()) { if (!noBlank) { endBlock(); flush(); } return; }
    endBlock();
    const words = r.line.trim().split(/[\s,;:()|/]+/).filter(Boolean);
    const coordLike = t => t.v.some(v => sys === 'v' ? !!vn(v) : !!ll(v, t.s));
    if (r.tk.some(coordLike) || r.tk.filter(t => t.v.some(v => Math.abs(v) >= 1e4)).length >= 2) bad.push(i + 1);   // có số giống tọa độ mà không thành điểm: báo, không lặng lẽ bỏ
    else if (words.some(w => /[A-Za-zÀ-ỹ]/.test(w)) && !words.every(w => PT_HEAD.test(w) || !/[A-Za-zÀ-ỹ]/.test(w))) pend = r.line.trim().replace(/\s+/g, ' ').slice(0, 60);   // tên khu cho ranh kế tiếp
  });
  endBlock(); flush();
  const n = rings.reduce((a, g) => a + g.pts.length, 0);
  if (!noBlank && n + lone >= 3 && !rings.some(g => g.pts.length >= 3)) return ptParse(text, true);   // dòng trống xen giữa từng điểm (chép từ PDF): bỏ qua dòng trống
  return { sys, rings, bad, lone, n };
}
// diện tích, chu vi theo tọa độ phẳng (như đo trong CAD); pts: [[x, y]…]
function ptMeasure(pts, closed) {
  const a = []; let per = 0; for (const p of pts) a.push(p[0], p[1]);
  for (let i = 0; i + 1 < pts.length; i++) per += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  if (closed && pts.length >= 3) per += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return { flat: a, area: closed && pts.length >= 3 ? Math.abs(CadConv.ringArea(a)) : 0, per };
}
let PT_SEQ = 0;
async function pasteCoords() {
  const crsOf = () => { const v = $('#ptC').value; return v === 'auto' ? HN : { type: 'vn2000', lon0: +v, k0: +$('#ptZ').value }; };
  let last = null;
  const calc = () => {   // đọc thử, ghi kết quả ngay dưới ô dán
    const P = ptParse($('#ptT').value), info = $('#ptI'), ok = $('#ptOk'), closed = $('#ptCl').checked; last = null;
    if (!$('#ptT').value.trim()) { info.textContent = 'Chưa có dữ liệu.'; info.className = 'ptinfo'; ok.disabled = true; return; }
    if (!P.rings.length) { info.textContent = 'Chưa đọc được điểm nào. Mỗi dòng cần có X và Y (VN-2000, ví dụ 2326313.44  588592.23) hoặc vĩ độ, kinh độ.' + (P.bad.length ? ' Dòng không đọc được: ' + P.bad.slice(0, 8).join(', ') + '.' : ''); info.className = 'ptinfo err'; ok.disabled = true; return; }
    const crs = P.sys === 'w' ? HN : crsOf();
    const G = P.rings.map((g, k) => { const xy = g.pts.map(p => P.sys === 'w' ? Geo.fromWGS(HN, p.y, p.x) : [p.x, p.y]); return Object.assign(ptMeasure(xy, closed), { name: g.name, xy, labels: g.pts.map((p, i) => p.label || String(i + 1)) }); });
    const w = Geo.toWGS(crs, G[0].xy[0][0], G[0].xy[0][1]), out = !(w[0] > 7.5 && w[0] < 24 && w[1] > 101.5 && w[1] < 110.5);
    const area = G.reduce((a, g) => a + g.area, 0), per = G.reduce((a, g) => a + g.per, 0);
    let t = `Đọc được ${P.n} điểm` + (G.length > 1 ? `, ${G.length} khu` : '') + ` · ${P.sys === 'w' ? 'kinh vĩ độ WGS84' : 'VN-2000'}` + (area ? ` · diện tích ${fmtArea(area)}${area >= 10000 ? ' (' + nf(area, 1) + ' m²)' : ''}` : '') + ` · ${closed ? 'chu vi' : 'chiều dài'} ${nf(per, 2)} m.`;
    if (P.bad.length) t += ` Không đọc được dòng ${P.bad.slice(0, 8).join(', ')}${P.bad.length > 8 ? '…' : ''} — kiểm tra lại.`;
    if (P.lone) t += ` Bỏ ${P.lone} điểm lẻ không thành ranh.`;
    if (out) t += ' Điểm đầu nằm ngoài Việt Nam — xem lại hệ tọa độ ở phần Tùy chỉnh.';
    info.textContent = t; info.className = 'ptinfo' + (P.bad.length || out ? ' warn' : ' ok'); ok.disabled = false; last = { G, crs, closed };
    $('#ptSys').hidden = P.sys === 'w';
  };
  const r = await dialog(`<h3>Vẽ ranh từ bảng tọa độ</h3>
    <p>Dán bảng tọa độ điểm góc ranh (chép từ Excel, Word, PDF). Mỗi dòng một điểm: số hiệu (nếu có), X, Y.</p>
    <textarea id="ptT" rows="7" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="1    2326313.44    588592.23&#10;2    2326313.44    588692.23&#10;3    2326413.44    588692.23&#10;4    2326413.44    588592.23"></textarea>
    <div class="ptrow"><button type="button" class="chip" id="ptPaste">Dán từ bộ nhớ tạm</button><button type="button" class="chip" id="ptClr">Xóa</button></div>
    <p class="ptinfo" id="ptI" role="status">Chưa có dữ liệu.</p>
    <label for="ptN">Tên lớp</label><input type="text" id="ptN" value="Ranh tọa độ ${++PT_SEQ}" maxlength="100">
    <details class="ptopt"><summary>Tùy chỉnh</summary>
      <p>Nhiều khu đất: để một dòng trống giữa các khu (hoặc đánh số hiệu lại từ 1); dòng chữ ngay trên mỗi khu là tên khu.</p>
      <div id="ptSys"><label for="ptC">Kinh tuyến trục (VN-2000)</label><select id="ptC"><option value="auto">105°00' — Hà Nội, múi 3°</option>${CRS_LIST.slice(1).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
      <label for="ptZ">Múi chiếu</label><select id="ptZ"><option value="0.9999">Múi 3° (k = 0,9999)</option><option value="0.9996">Múi 6° (k = 0,9996)</option></select></div>
      <label class="ck"><input type="checkbox" id="ptCl" checked> Khép kín thành vùng (tính diện tích)</label>
      <label class="ck"><input type="checkbox" id="ptLb" checked> Ghi số hiệu điểm</label>
    </details>
    <div class="row2 stick"><button data-r="x">Hủy</button><button class="pri" data-r="ok" id="ptOk" disabled>Vẽ ranh</button></div>`,
    { mount: box => {
        box.querySelector('#ptT').addEventListener('input', calc);
        for (const id of ['#ptC', '#ptZ', '#ptCl']) box.querySelector(id).addEventListener('change', calc);
        box.querySelector('#ptClr').onclick = () => { $('#ptT').value = ''; calc(); $('#ptT').focus(); };
        box.querySelector('#ptPaste').onclick = async () => { try { const t = await navigator.clipboard.readText(); if (t) { $('#ptT').value = t; calc(); } } catch (e) { toast('Trình duyệt không cho đọc bộ nhớ tạm — bấm giữ vào ô rồi chọn Dán.', 5000); $('#ptT').focus(); } };
        setTimeout(() => { const t = $('#ptT'); if (t) t.focus(); }, 0);
      },
      value: () => last && Object.assign({ name: ($('#ptN').value || '').trim() || 'Ranh tọa độ', labels: $('#ptLb').checked }, last) });
  if (!r) return;
  addCoordLayer(r);
}
// dựng lớp từ các ranh đã đọc: vùng tô nhạt + viền đỏ + số hiệu điểm; lưu lại như lớp KML tự thêm
function addCoordLayer(o) {
  const col = 0xe6001a, tcol = 0x9b1020, polys = [], lines = [], texts = [], pa = [];
  o.G.forEach((g, k) => {
    const closed = o.closed && g.xy.length >= 3, nm = g.name || (o.G.length > 1 ? 'Khu ' + (k + 1) : o.name);
    if (closed) { polys.push({ l: 0, c: (col | (46 << 24)) >>> 0, p: -1, rings: [g.flat.slice()], area: g.area }); pa.push([nm, `${g.xy.length} điểm · chu vi ${nf(g.per, 2)} m`, 'Ranh từ bảng tọa độ']); }
    lines.push({ l: 0, c: col, t: -1, w: -2.4, z: closed ? 1 : 0, pts: g.flat.slice() });
    if (o.labels) g.xy.forEach((p, i) => texts.push([p[0], p[1], -13, 0, 3, tcol, g.labels[i], 6, 1, 1]));
    if (o.G.length > 1 && closed) { let cx = 0, cy = 0; for (const p of g.xy) { cx += p[0]; cy += p[1]; } texts.push([cx / g.xy.length, cy / g.xy.length, -13, 0, 4, tcol, nm, 2, 0, 1]); }
  });
  const res = { layers: [{ n: 'Ranh', c: col }, { n: 'Số hiệu điểm', c: tcol }], pats: [], lts: [], polys, lines, texts, pa };
  const { header, buf } = CadConv.pack(res, { name: o.name, src: 'Bảng tọa độ', pa }, { fit: 'all' });
  const rec = { id: uid(), kind: 'vector', name: o.name, src: 'Bảng tọa độ', created: Date.now(), crs: o.crs };
  const LY = vectorLayer(rec, header, buf); attachLayer(LY);
  const cp = CadConv.compact(header, buf);
  IDB.put(Object.assign(rec, { header: cp.header, buf: cp.buf })).catch(() => toast('Trình duyệt không cho lưu lớp; lớp chỉ dùng trong lần mở này.'));
  if (window.innerWidth <= 760) { $('#panel').classList.remove('open'); panelSync(); }
  zoomTo(LY);
  const n = o.G.reduce((a, g) => a + g.xy.length, 0), area = o.G.reduce((a, g) => a + g.area, 0);
  toast(`Đã vẽ ranh: ${n} điểm${area ? ', diện tích ' + fmtArea(area) : ''}. Bấm vào ranh để xem lại.`, 5000);
  return LY;
}
$('#btnPaste').onclick = () => pasteCoords();

/* ---------- CAD (DWG/DXF) ---------- */
const CRS_LIST = [['105', "105°00' — Hà Nội"], ['104.5', "104°30'"], ['104.75', "104°45'"], ['105.5', "105°30'"], ['105.75', "105°45'"], ['106', "106°00'"], ['106.25', "106°15'"], ['106.5', "106°30'"], ['107', "107°00'"], ['107.25', "107°15'"], ['107.5', "107°30'"], ['107.75', "107°45'"], ['108', "108°00'"], ['108.25', "108°15'"], ['108.5', "108°30'"], ['103', "103°00'"], ['104', "104°00'"]];
async function askCrs(name, size) {
  return dialog(`<h3>Thêm bản vẽ ${esc(name)}</h3><p>Chọn hệ tọa độ của bản vẽ. Mặc định là VN-2000 Hà Nội.</p>
    <label for="crsS">Kinh tuyến trục</label><select id="crsS">${CRS_LIST.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}<option value="wgs">Tọa độ độ WGS84 (kinh độ, vĩ độ)</option></select>
    <label for="crsZ">Múi chiếu</label><select id="crsZ"><option value="0.9999">Múi 3° (k = 0,9999)</option><option value="0.9996">Múi 6° (k = 0,9996)</option></select>
    <p>${COARSE && size > 10e6 ? `Bản vẽ ${(size / 1e6).toFixed(0)} MB khá nặng với điện thoại, trang có thể bị tắt giữa chừng. Nên thêm trên máy tính.` : COARSE ? 'Bản vẽ vài MB mất khoảng 5–20 giây để đọc.' : 'Bản vẽ lớn (vài chục MB) có thể mất 20–60 giây để đọc.'}</p>
    <div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Đọc bản vẽ</button></div>`,
    { value: () => { const v = $('#crsS').value; return v === 'wgs' ? { type: 'wgs84' } : { type: 'vn2000', lon0: +v, k0: +$('#crsZ').value }; } });
}
/* Bộ đọc CAD biên dịch sẵn xin ngay 1 GB bộ nhớ lúc khởi động: iPhone không cấp → không thêm được bản vẽ nào.
   Sửa số trang bộ nhớ ban đầu trong tệp wasm (mục 5, số LEB128 luôn dài 3 byte) theo cỡ bản vẽ; thiếu thì bộ đọc tự xin thêm (tối đa 4 GB). */
function wasmMem(u8, mb) {
  const leb = i => { let r = 0, sh = 0, c; do { c = u8[i++]; r |= (c & 127) << sh; sh += 7; } while (c > 127); return [r >>> 0, i]; };
  for (let i = 8; i < u8.length;) {
    const id = u8[i], [n, j] = leb(i + 1);
    if (id === 5) { const p = mb * 16; if (n === 8 && u8[j + 2] > 127 && u8[j + 3] > 127) { u8[j + 2] = p & 127 | 128; u8[j + 3] = p >> 7 & 127 | 128; u8[j + 4] = p >> 14 & 127; } return; }
    i = j + n;
  }
}
function workerMain() {
  self.onmessage = async ev => {
    const m = ev.data; const post = (o) => self.postMessage(o);
    try {
      post({ stage: 'Đang khởi động bộ đọc CAD…' });
      let mod = null;
      for (const mb of [Math.min(768, Math.max(64, Math.ceil(m.file.byteLength / 1048576 * 32))), 32]) {   // máy không cấp đủ thì thử lại với mức nhỏ nhất
        wasmMem(m.wasm, mb);
        try { mod = await self.LDWG.createModule({ wasmBinary: m.wasm, locateFile: f => f, print: () => {}, printErr: () => {} }); break; } catch (e) { if (mb === 32) throw new Error('Máy không đủ bộ nhớ để mở bộ đọc CAD. Hãy đóng bớt ứng dụng, tab khác rồi thử lại.'); }
      }
      m.wasm = null;
      let lib = self.LDWG.LibreDwg.createByWasmInstance(mod); self.CadConv.fixWipeout(lib); mod = null;
      post({ stage: 'Đang đọc bản vẽ…' });
      const dwg = lib.dwg_read_data(new Uint8Array(m.file), m.dxf ? self.LDWG.Dwg_File_Type.DXF : self.LDWG.Dwg_File_Type.DWG);
      if (!dwg) throw new Error('Không đọc được bản vẽ (file hỏng hoặc phiên bản chưa hỗ trợ).');
      post({ stage: 'Đang chuyển dữ liệu…' });
      const db = lib.convert(dwg); const sortKeys = self.CadConv.readSortKeys(lib, dwg, db), offLayers = self.CadConv.readLayerFlags(lib, dwg); try { lib.dwg_free(dwg); } catch (e) { /* bỏ qua */ }
      lib = m.file = null;   // trả bộ nhớ bộ đọc trước khi dựng hình
      const res = self.CadConv.convert(db, { sortKeys, offLayers, dxf: !!m.dxf, progress: p => post({ stage: 'Đang dựng hình…', p }) });
      const { header, buf } = self.CadConv.pack(res, { name: m.name, src: m.name }, { fit: 'main' });
      self.postMessage({ done: true, header, buf }, [buf]);
    } catch (e) { post({ error: String(e && e.message || e) }); }
  };
}
const CADV = '?v=2';   // đổi số khi thay bộ đọc trong lib/ (sw.js giữ các tệp có ?v= trên máy người xem)
async function cadWasm() {
  if (NET) return gunzip(await fetchBytes('lib/libredwg.wasm.gz' + CADV));
  if (!self.__LIBREDWG_WASM) await loadScript('lib/libredwg-wasm.js'); return b64ToU8(self.__LIBREDWG_WASM);   // bản chạy từ thư mục trên máy
}
async function importCad(file) {
  const crs = await askCrs(file.name, file.size); if (!crs) return;
  try { sessionStorage.setItem('tcqh:cad', file.name); } catch (e) { /* bỏ qua */ }   // trang bị tắt khi đang đọc thì lần mở lại báo rõ lý do
  try { await readCad(file, crs); } finally { try { sessionStorage.removeItem('tcqh:cad'); } catch (e) { /* bỏ qua */ } }
}
async function readCad(file, crs) {
  busy('Đang tải bộ đọc CAD…');
  if (!self.__LIBREDWG_FACTORY) await loadScript('lib/libredwg.js' + (NET ? CADV : ''));
  const wasm = await cadWasm();
  const buf = await file.arrayBuffer();
  const isDxf = /\.dxf$/i.test(file.name);
  let result;
  const src = '(' + self.__LIBREDWG_FACTORY.toString() + ')();\n' + wasmMem.toString() + '\n' + document.getElementById('cadconv').textContent + '\n(' + workerMain.toString() + ')();';
  let worker = null;
  try { worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); } catch (e) { worker = null; }
  if (worker) {
    result = await new Promise((res, rej) => {
      worker.onmessage = ev => { const m = ev.data; if (m.error) rej(new Error(m.error)); else if (m.done) res(m); else if (m.stage) busy(m.stage, m.p); };
      worker.onerror = e => rej(new Error(e.message || 'Lỗi khi đọc bản vẽ'));
      worker.postMessage({ wasm, file: buf, name: file.name, dxf: isDxf }, [buf, wasm.buffer]);
    }).finally(() => worker.terminate());
  } else {
    busy('Đang đọc bản vẽ (có thể treo trang ít phút)…'); await sleep(50);
    if (!self.LDWG) self.__LIBREDWG_FACTORY();
    wasmMem(wasm, 64); const mod = await self.LDWG.createModule({ wasmBinary: wasm, locateFile: f => f });
    const lib = self.LDWG.LibreDwg.createByWasmInstance(mod); CadConv.fixWipeout(lib);
    const dwg = lib.dwg_read_data(new Uint8Array(buf), isDxf ? self.LDWG.Dwg_File_Type.DXF : self.LDWG.Dwg_File_Type.DWG);
    if (!dwg) throw new Error('Không đọc được bản vẽ.');
    const db = lib.convert(dwg); const sortKeys = CadConv.readSortKeys(lib, dwg, db), offLayers = CadConv.readLayerFlags(lib, dwg); lib.dwg_free(dwg);
    const res = CadConv.convert(db, { sortKeys, offLayers, dxf: isDxf }); result = CadConv.pack(res, { name: file.name, src: file.name }, { fit: 'main' });
  }
  const h = result.header;
  if (!h.nP && !h.nL && !(h.texts || []).length) throw new Error('Bản vẽ không có đối tượng nào ở Model.');
  const ox = h.origin[0], oy = h.origin[1];   // tâm PHẦN CHÍNH của bản vẽ (đã bỏ đối tượng lạc ở gốc 0,0, khung tên, sơ đồ đặt xa…)
  let lost = false;
  if (crs.type === 'vn2000' && Math.abs(ox) <= 180 && Math.abs(oy) <= 90) { crs.type = 'wgs84'; toast('Tọa độ bản vẽ là độ — đã hiểu theo WGS84'); }
  else if (crs.type === 'vn2000' && (ox < 100000 || ox > 900000 || oy < 900000 || oy > 2700000)) lost = true;
  const rec = { id: uid(), kind: 'vector', name: file.name.replace(/\.(dwg|dxf)$/i, ''), src: file.name, created: Date.now(), crs };
  const LY = vectorLayer(rec, h, result.buf); attachLayer(LY);
  if (!lost) zoomTo(LY);   // bản vẽ không gắn tọa độ thật: không kéo bản đồ ra biển / ra xa, để nguyên chỗ đang xem
  busy('Đang lưu lớp vào trình duyệt…');
  const cp = CadConv.compact(h, result.buf);
  try { await IDB.put(Object.assign(rec, { header: cp.header, buf: cp.buf })); } catch (e) { toast('Trình duyệt không cho lưu lớp; lớp chỉ dùng trong lần mở này.'); }
  busy(false);
  if (lost) toast(`Đã thêm ${file.name}, nhưng bản vẽ không có tọa độ VN-2000 (tâm bản vẽ: X ${nf(oy, 0)} · Y ${nf(ox, 0)}) nên lớp không nằm đúng chỗ trên bản đồ. Cần đưa bản vẽ về đúng tọa độ trong CAD rồi thêm lại; nếu bản vẽ dùng kinh tuyến trục khác thì thêm lại và chọn đúng hệ tọa độ.`, 15000);
  else toast('Đã thêm ' + file.name + ': ' + h.nP + ' vùng, ' + h.nL + ' đường');
}

/* ====================== Tạo lớp ====================== */
function vectorLayer(rec, header, buf, pre) {
  const LY = { id: rec.id, name: rec.name, sub: rec.sub || ((rec.src || '') + ' · vector'), kind: 'vector', crs: rec.crs || HN, builtIn: !!rec.builtIn, visible: true, opacity: 0.85, fillA: 0.72, hatchMode: 'cad', showText: true, vd: pre ? new VData(header, buf, pre.pb, pre.lb) : new VData(header, buf) };
  if (!rec.builtIn && !header.fv) refitView(LY.vd, /\.(dwg|dxf)$/i.test(rec.src || ''));
  applyLayerState(LY, rec.state);
  return LY;
}
/* Lớp người dùng thêm từ trước khi có cách tính khung mới (đầu tệp chưa có dấu fv): khung nhìn cũ có thể ôm cả đối tượng lạc ở gốc 0,0
   nên nút "phóng tới" nhảy ra rất xa. Tính lại khung từ khung bao từng đối tượng đã lưu (không đổi dữ liệu đã lưu). */
function refitView(vd, cad) {
  try {
    const X = [], Y = [], ox = vd.ox, oy = vd.oy, T = vd.texts || [];
    const add = (B, n) => { for (let i = 0; i < n; i++) { X.push(B[4 * i] + ox, B[4 * i + 2] + ox); Y.push(B[4 * i + 1] + oy, B[4 * i + 3] + oy); } };
    add(vd.pBox, vd.pBox.length >> 2); add(vd.lBox, vd.lBox.length >> 2); for (const t of T) { X.push(t[0] + ox); Y.push(t[1] + oy); }
    const v = cad ? CadConv.mainView(X, Y) : CadConv.fullView(X, Y);
    if (v) vd.h.view = [v[0] - ox, v[1] - oy, v[2] - ox, v[3] - oy];
  } catch (e) { /* giữ khung cũ */ }
}
function rasterFromRec(rec) {
  const ovs = rec.ovs.map(o => {
    // bản lưu cũ là Blob, bản mới là dãy byte
    const src = o.blobs.map(b => URL.createObjectURL(b instanceof Blob ? b : new Blob([b.buf], { type: b.type })));
    const ws = o.blobs.map((b, i) => i === 0 ? o.W : Math.round(o.W / (i === 1 ? 4 : 16)));
    return mkOv(o.tl, o.tr, o.bl, src, ws);
  });
  const LY = { id: rec.id, name: rec.name, sub: (rec.src || '') + ' · ảnh', kind: 'raster', crs: HN, builtIn: false, visible: true, opacity: 0.85, ovs };
  applyLayerState(LY, rec.state);
  return LY;
}
function mkOv(tl, tr, bl, src, ws) {
  const br = [tr[0] + bl[0] - tl[0], tr[1] + bl[1] - tl[1]];
  const xs = [tl[0], tr[0], bl[0], br[0]], ys = [tl[1], tr[1], bl[1], br[1]];
  return { tl, tr, bl, src, ws, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

/* ====================== Danh sách lớp dựng sẵn ====================== */
// kind: 'raster' (lưới ảnh nhiều cấp, VN-2000) | 'cad' (CAD tải theo vùng). dir: thư mục dữ liệu; CAD có chỉ mục ở dir + '.bin'
const CAT0 = { v: 1, layers: [
  { id: 'trinh', kind: 'raster', dir: 'data/qhtt_trinh', name: 'QHTT trình', sub: 'QH-06B SDĐ GĐ 2065 · 55 tờ quét gốc 150 dpi (~1,7 m/điểm ảnh)', legend: 'data/qhtt_trinh/chu_giai.jpg', z: 5, visible: false, opacity: 0.9 },
  { id: 'moi', kind: 'cad', dir: 'data/qhtt_moi', name: 'QHTT mới nhất', sub: 'QH06 SDĐ — xác nhận 25/09/2026 · CAD', legend: 'data/qhtt_trinh/chu_giai.jpg', z: 6 }
] };
let CAT_SIG = '';   // dấu danh sách lớp lúc mở trang: quay lại trang mà danh sách trên máy chủ khác đi là đã có bản mới
async function loadCatalog() {
  try {
    if (NET) { const r = await fetchSmall('data/layers.json', { cache: 'no-cache' }); if (!r.ok) return null; const t = await r.text(); CAT_SIG = hashStr(t); return JSON.parse(t); }
    await loadScript('data/layers.js'); return (window.QH_DATA && window.QH_DATA.layers) || null;
  } catch (e) { return null; }
}
/* ====================== Tự nhận bản mới của trang ======================
   Điện thoại giữ tab nhiều ngày (mã trang cũ vẫn chạy), hoặc mở lại tab thì trình duyệt lấy trang cũ trong bộ nhớ đệm
   trong khi danh sách lớp tải mới → bảng lớp dựng theo kiểu cũ (liệt kê hết từng lớp), gói dữ liệu khóa mới không mở được.
   - Lúc mở: danh sách lớp ghi mã bản trang mới nhất (page: h = dấu nội dung, t = lúc dựng); trang cũ hơn thì tự tải lại.
   - Quay lại trang (sau ≥ 20 s ẩn, hoặc trình duyệt lấy lại trang từ bộ nhớ): danh sách lớp trên máy chủ khác lúc mở → tải lại.
   - Đang mở trên máy tính: 10 phút xem lại một lần, có bản mới thì báo, bấm để tải lại.
   Vị trí đang xem, lớp bật/tắt, độ đậm, nền đã lưu trên máy nên tải lại vẫn như cũ. */
const BUILD = window.QH_BUILD || null;
function pageNewer(cat) { return !!(BUILD && cat && cat.page && cat.page.h && cat.page.h !== BUILD.h && +cat.page.t > +BUILD.t); }
async function reloadFresh(tag) {
  let n = 0;   // số lần đã thử tải lại cho cùng bản mới (máy chủ GitHub đang cập nhật dở thì có thể còn trả bản cũ: thử 2 lần rồi thôi)
  try { const o = JSON.parse(sessionStorage.getItem('tcqh:rl') || 'null'); if (o && o.tag === tag) n = o.n; sessionStorage.setItem('tcqh:rl', JSON.stringify({ tag, n: n + 1 })); } catch (e) { return false; }
  if (n >= 2) return false;
  busy('Đang tải bản mới của trang…');
  try { await fetch(location.pathname + location.search, { cache: 'reload' }); } catch (e) { /* mạng lỗi: tải lại như thường */ }
  if (n === 0) location.reload();
  else { const u = new URL(location.href); u.searchParams.set('r', tag); location.replace(u.href); }   // lần 2: đổi địa chỉ để chắc chắn không lấy trang cũ
  return true;
}
// đang làm dở (đo, chụp, so sánh, 3D, hộp thoại, gõ chữ, đang tải): không tự tải lại trang
function midWork() { const a = document.activeElement; return !!(Date.now() - PICK < 3e5 || MEAS || SHOT.sel || SHOT.busy || CMP || M3.on || LOADING || $('#dlg').classList.contains('on') || $('#busy').classList.contains('on') || (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'range' && a.value)); }
let FC = { at: 0, busy: false, told: '' };
async function freshCheck(resumed) {
  if (!ENC || !CAT_SIG || !window.__QH || !window.__QH.ready || FC.busy || (!resumed && Date.now() - FC.at < 60e3)) return;
  FC.busy = true; FC.at = Date.now();
  try {
    const r = await fetch('data/layers.json', { cache: 'no-cache' }); if (!r.ok) return;
    const t = await r.text(), sig = hashStr(t); if (sig === CAT_SIG) return;
    try { JSON.parse(t); } catch (e) { return; }   // tệp đang ghi dở
    if (resumed && !midWork()) { reloadFresh('c' + sig); return; }
    if (FC.told === sig && !resumed) return; FC.told = sig;
    toastAct('Trang vừa có bản cập nhật.', 'Tải lại', () => reloadFresh('c' + sig), 20000);
  } catch (e) { /* mất mạng: lần sau xem lại */ } finally { FC.busy = false; }
}
function toastAct(msg, act, fn, ms) {
  const t = $('#toast'); t.textContent = msg + ' ';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'tact'; b.textContent = act; b.onclick = () => { t.classList.remove('on'); fn(); };
  t.appendChild(b); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 8000);
}
let HID_AT = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) { HID_AT = Date.now(); return; } if (HID_AT && Date.now() - HID_AT > 20e3) freshCheck(true); });
window.addEventListener('pageshow', e => { if (e.persisted) freshCheck(true); });
setInterval(() => { if (!document.hidden && Date.now() - FC.at > 10 * 60e3) freshCheck(false); }, 60e3);
(() => { try { const u = new URL(location.href); if (u.searchParams.has('r')) { u.searchParams.delete('r'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch (e) { } })();
function addBases(list) {
  for (const b of list) { if (!b || !b.id || BASES.some(x => x.id === b.id)) continue; BASES.splice(BASES.length - 1, 0, b); }
  if (WEB) return;
  bsBuild(); setBase(store.get('base', 'ghy'));
}
async function bootRaster(c) {
  const dir = c.dir, man = c.man || 'pyr';
  const m = ENC ? JSON.parse(new TextDecoder().decode(await decBytes(await fetchBytes(`${dir}/${man}.bin`), `${dir}/${man}.bin`))) : await loadData(c.id, `${dir}/${man}`);
  const ext = ENC ? 'bin' : 'webp';
  const pyr = Object.assign({}, m, { sets: m.levels.map(a => new Set(a)), opaque: !!c.white, ptype: m.fmt === 'webp' ? 'image/webp' : 'image/avif', url: (z, k) => `${dir}/${z}/${k}.${ext}`, pk: (z, i, j) => `${dir}/${z}/p${i}_${j}.${NET ? (m.pext || 'bin') : 'js'}` });
  if (m.leg && !LEG) LEG = m.leg;
  if (m.mask && m.mask.png) {
    const im = new Image(); pyr.mask = Object.assign({}, m.mask, { img: im }); await new Promise(r => { im.onload = im.onerror = r; im.src = m.mask.png; });
    if (HAS_IB && im.naturalWidth) { try { const b = await createImageBitmap(im); Object.assign(pyr.mask, { img: b, w: b.width, h: b.height }); } catch (e) { /* dùng ảnh thường */ } }
  }
  const LY = { id: c.id, name: c.name || m.name || c.id, sub: c.sub || '', kind: 'raster', crs: HN, builtIn: true, visible: !!c.visible, opacity: c.opacity != null ? c.opacity : 0.9, pyr, ovs: [], legend: c.legend || '', z: c.z };
  if (m.fmt !== 'webp') avifOk().then(ok => { if (!ok) LY.warn = 'Trình duyệt này chưa đọc được ảnh AVIF của lớp ' + LY.name + '. Hãy cập nhật iOS (16.4 trở lên) hoặc Chrome/Edge/Firefox bản mới.'; });
  LY.cname = LY.name; applyLayerState(LY, store.get('lay:' + c.id));
  return LY;
}
// Lớp ảnh đã cắt sẵn thành ô chuẩn web (XYZ): chỉ việc giải mã và hiện, không phải ghép ảnh
async function bootXyz(c) {
  const dir = c.dir;
  const LY = { id: c.id, name: c.name || c.id, sub: c.sub || '', kind: 'raster', crs: HN, builtIn: true, visible: !!c.visible, opacity: c.opacity != null ? c.opacity : 0.9, ovs: [], legend: c.legend || '', z: c.z,
    xyz: { dir, z0: c.z0, z1: c.z1, g: 4, sets: null, type: 'image/avif' } };
  // mục lục ô ảnh: chỉ tải khi lớp được bật (lớp ẩn không tốn gì lúc mở trang); danh sách lớp có sẵn z0/z1 thì không cần chờ
  LY.xyzLoad = () => LY._xl || (LY._xl = (async () => {
    let raw = await decBytes(await fetchBytes(`${dir}/pyr.bin`), `${dir}/pyr.bin`);
    if (raw[0] === 0x1f && raw[1] === 0x8b) raw = await gunzip(raw);
    const m = JSON.parse(new TextDecoder().decode(raw)), X = LY.xyz;
    const sets = {}; for (const z in m.tiles) sets[z] = new Set(m.tiles[z]);
    if (m.leg && !LEG) LEG = m.leg;
    Object.assign(X, { z0: m.z0, z1: m.z1, g: m.g || 4, sets, type: m.fmt === 'webp' ? 'image/webp' : 'image/avif' });
    if (!c.name && m.name) LY.name = m.name;
    if (m.fmt === 'webp') LY.warn = '';
  })().catch(e => { LY._xl = null; throw e; }));   // hỏng mạng: lần sau tải lại
  avifOk().then(ok => { if (!ok && LY.xyz.type === 'image/avif') LY.warn = 'Trình duyệt này chưa đọc được ảnh AVIF của lớp ' + LY.name + '. Hãy cập nhật iOS (16.4 trở lên) hoặc Chrome/Edge/Firefox bản mới.'; });
  LY.cname = LY.name; applyLayerState(LY, store.get('lay:' + c.id));
  if (c.z1 == null) await LY.xyzLoad(); else if (LY.visible) LY.xyzLoad().catch(() => { /* ô bản đồ sẽ gọi tải lại */ });
  return LY;
}
function xyzJob(LY, j, fin) {
  const X = LY.xyz, { x, y, z } = j.coords, key = x + '_' + y;
  if (!X.sets) { LY.xyzLoad().then(() => xyzJob(LY, j, fin), e => { console.warn(e); fin(); if (!LY._xt) LY._xt = setTimeout(() => { LY._xt = 0; if (LY.visible && !X.sets) LY.gl.redraw(); }, 5000); }); return; }
  if (!X.sets[z] || !X.sets[z].has(key)) { fin(); return; }
  const pr = getPack(xyzUrl(X, j.coords), X.type);
  const go = () => {
    const bl = pr.ok && pr.tiles.get(key); if (!bl || j.dead) { fin(); return; }
    createImageBitmap(bl).then(b => { if (BR) showBmp(j, j.cap ? b : toGpu(b)); else if (!j.dead) { j.t.getContext('2d').drawImage(b, 0, 0, j.t.width, j.t.height); b.close && b.close(); } fin(); }, () => fin());
  };
  if (pr.ok || pr.err) go(); else pr.p.then(go);
}
async function bootCad(c) {
  const dir = c.dir, label = 'Đang tải lớp ' + (c.name || c.id);
  let ex;
  if (ENC) {
    const enc = await fetchBytes(dir + '.bin', label);
    const raw = await gunzip(await decBytes(enc, dir + '.bin'));
    const hl = new DataView(raw.buffer, raw.byteOffset, 4).getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hl)));
    ex = CadConv.expand(hdr, raw.slice(4 + hl).buffer);
  } else {
    const d = await loadData(c.id, dir, label);
    const u8 = b64ToU8(d.b64); d.b64 = null; const raw = await gunzip(u8);
    ex = CadConv.expand(d.header, raw.buffer);
  }
  const meta = { id: c.id, name: c.name || c.id, sub: c.sub || '', builtIn: true, crs: c.crs || HN };
  // nhãn gọn (danh sách lớp ghi "gon": [lớp CAD], vd tên xã/phường): cỡ nhỏ, không đậm, nhãn chồng nhau thì bỏ bớt (xem lblPick)
  if (c.gon && ex.header.texts && ex.header.layers) {
    const G = new Set(c.gon), ix = new Set(); ex.header.layers.forEach((l, i) => { if (G.has(l[0])) ix.add(i); });
    for (const t of ex.header.texts) if (ix.has(t[8])) t[7] = (t[7] & ~2) | 8 | 64;
  }
  let LY;
  if (ex.header.tile) { const d = tiledData(ex.header, new Uint8Array(ex.buf)); LY = vectorLayer(meta, ex.header, d.buf, d); LY.tbase = dir; tiledInit(LY, ex.header, d); LY.tile.odir = ovrDir(c.ovr); }
  else LY = vectorLayer(meta, ex.header, ex.buf);
  LY.sub = c.sub || '';
  if (c.visible === false) LY.visible = false;
  if (c.opacity != null) LY.opacity = c.opacity;
  if (c.hatch) LY.hatchMode = c.hatch;
  /* mặc định của lớp (độ đậm, kiểu hatch) đổi thì bỏ giá trị cũ đã lưu trên máy người xem */
  if (c.opacity != null || c.hatch) LY.defSig = (c.opacity != null ? c.opacity : '') + '|' + (c.hatch || '');
  LY.legend = c.legend || ''; LY.legName = c.legname || ''; LY.z = c.z;
  if (c.leg) { LY.legUrl = c.leg; LY.legImg = c.legimg || null; }
  // lớp CAD tắt sẵn (danh sách lớp ghi "hid": [tên lớp CAD], mục Quản lý ghi theo trạng thái lúc đăng). Người xem tự bật/tắt lớp CAD thì theo ý họ
  // (lưu kèm dấu hidSig của mặc định lúc đó); người quản trị đổi mặc định → dấu khác → máy người xem quay về mặc định mới
  if (c.hid && c.hid.length) {
    LY.hidSig = hashStr(c.hid.join('\n')); const st0 = store.get('lay:' + c.id);
    if (!(st0 && st0.hidden && st0.hs === LY.hidSig)) { const hs = new Set(c.hid); LY.vd.layers.forEach(l => { if (hs.has(l.n)) LY.vd.hidden[l.i] = 1; }); }
  }
  LY.cname = LY.name; applyLayerState(LY, store.get('lay:' + c.id));
  return LY;
}

/* ---------- Chế độ quay video: áp tham số địa chỉ, báo sẵn sàng ---------- */
let QUAY_N = 0, QUAY_T = 0;
function quayUi() {
  document.body.classList.toggle('quay', !!QUAY && !QUAY.ui);
  let m = document.getElementById('quayok');
  if (QUAY && !m) { m = document.createElement('div'); m.id = 'quayok'; m.setAttribute('aria-live', 'polite'); document.body.appendChild(m); }
  return m;
}
function quayApply(first) {
  if (!QUAY) return;
  const m = quayUi(); m.textContent = 'QUAY ĐANG TẢI';
  if (!first) {
    if (QUAY.base && QUAY.base !== CUR_BASE) setBase(QUAY.base, false);
    if (QUAY.c) map.setView(QUAY.c.c, QUAY.c.z, { animate: false });
  }
  if (QUAY.want) for (const L of layers.slice()) { if (!L.builtIn) continue; const v = !!quayWant(L.id, L.set); if (v !== !!L.visible || (v && L.kind === 'stub')) setVisible(L, v); }
  renderLayerList();
  quayWait(++QUAY_N);
}
function quayOp() {   // độ đậm theo địa chỉ: mã lớp hoặc mã bộ lớp
  for (const k in QUAY.op) for (const L of layers) if ((L.id === k || L.set === k) && L.gl && L.kind !== 'stub' && Math.abs(L.opacity - QUAY.op[k]) > 0.004) setOpacity(L, QUAY.op[k], 'set');
}
function quayWait(n) {
  clearTimeout(QUAY_T); let ok = 0;
  const tick = () => {
    if (n !== QUAY_N || !QUAY) return;
    quayOp();
    const busyNow = window.__QH.pending() > 0 || layers.some(L => L.kind === 'stub' && (L._p || L.wait)) || document.querySelector('.leaflet-tile-container .leaflet-tile:not(.leaflet-tile-loaded)');
    ok = busyNow ? 0 : ok + 1;
    if (ok >= 3) { $('#quayok').textContent = 'QUAY SẴN SÀNG ' + n; return; }
    QUAY_T = setTimeout(tick, 250);
  };
  QUAY_T = setTimeout(tick, 300);
}
window.addEventListener('hashchange', () => {
  const Q = quayParse(); if (!Q && !QUAY) return;
  if (!Q) { QUAY = null; quayUi(); return; }
  const mem = QUAY && QUAY.mem; QUAY = Q; QUAY.mem = mem || {};
  if (!QUAY.mem || !Object.keys(QUAY.mem).length) for (const L of layers) if (L.set) QUAY.mem[L.id] = L.set;
  if (window.__QH && window.__QH.ready) quayApply(false);
});
quayUi();

/* ====================== Khởi động ====================== */
async function boot() {
  vwInit();
  if (typeof DecompressionStream === 'undefined') { await dialog(`<h3>Trình duyệt quá cũ</h3><p>Hãy mở file bằng Chrome, Edge hoặc Firefox bản mới để dùng đầy đủ.</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`); }
  const catP = loadCatalog();   // tải danh sách lớp cùng lúc với tệp khóa (bớt một lượt chờ mạng)
  if (ENC) {
    const uP = unlock().then(() => null, e => e);
    const c0 = await catP; if (pageNewer(c0) && await reloadFresh('p' + c0.page.h)) return;   // trang trong bộ nhớ đệm cũ hơn bản trên máy chủ
    const err = await uP;
    if (err || !c0) {
      busy(false); const net = !c0 || err instanceof TypeError;
      const again = await dialog(`<h3>Không mở được dữ liệu</h3><p>${net ? 'Không tải được danh sách lớp. Kiểm tra mạng rồi bấm Thử lại.' : esc(err.message)}</p><div class="row2"><button data-r="x">Đóng</button><button class="pri" data-r="ok">Thử lại</button></div>`);
      if (again) location.reload(); return;
    }
  }
  /* Các lớp dựng sẵn: đọc từ danh sách lớp (data/layers.json); không có danh sách thì dùng 2 lớp gốc */
  busy('Đang tải các lớp quy hoạch…');
  const cat = (await catP) || CAT0;
  setsLoad(cat.sets);
  if (QUAY) { QUAY.mem = {}; for (const S of cat.sets || []) for (const m of S.members) QUAY.mem[m] = S.id; }
  if (ENC) await catalogKeys(cat);
  DS_CFG = cat.danso && KMAP.has(cat.danso.f) ? cat.danso : null;
  catalogVersions(cat);
  if (cat.bases && cat.bases.length) addBases(cat.bases);
  const isOn = c => { const st = store.get('lay:' + c.id); return st && st.visible != null ? st.visible : c.visible !== false; };
  // điện thoại mở lại sau khi trang bị tắt mà đang bật nhiều lớp: mở QHTT mới và vài lớp đầu trước, còn lại bật sau (xem CRASHED ở đầu tệp)
  // (vẫn ghi nhớ là đang bật)
  const onCad = (cat.layers || []).filter(c => c.kind === 'cad' && !c.off && isOn(c)), many = onCad.length > 8;
  const held = new Set(CRASHED && many ? onCad.filter(c => c.id !== 'moi').slice(5).map(c => c.id) : []);
  bootMark(many && CRASHED < 2);
  for (const c of cat.layers || []) if (c.kind === 'cad' && !c.off && !held.has(c.id)) { prefetchOvr(c); previewOvr(c); }
  const lazy = c => c.kind === 'cad' && (held.has(c.id) || !isOn(c));
  const jobs = (cat.layers || []).filter(c => !c.off).map(c => lazy(c) ? Promise.resolve(stubLayer(c, store.get('lay:' + c.id))) : (c.kind === 'cad' ? bootCad : c.kind === 'xyz' ? bootXyz : bootRaster)(c).catch(e => { console.error(e); toast('Không mở được lớp ' + (c.name || c.id) + ': ' + e.message + '. Bật lại lớp để thử lại.', 8000); return c.kind === 'cad' ? stubLayer(c, store.get('lay:' + c.id)) : null; }));   // lớp tải hỏng vẫn còn trong bảng để bật lại
  const ids = (cat.layers || []).filter(c => !c.off).map(c => c.id);
  const cfg = Object.fromEntries((cat.layers || []).map(c => [c.id, c]));
  LIST_HOLD = true;
  for (let i = 0; i < jobs.length; i++) { const LY = await jobs[i]; if (LY) { const c = cfg[ids[i]]; Object.assign(LY, { group: c.group, parent: c.parent, short: c.short, set: c.set, cuc: c.cuc }); setApplyTo(LY); setStyle(LY); if (LY.kind === 'stub') { layers.push(LY); renderLayerList(); } else { if (c.kind === 'cad') LY.cfg = c; attachLayer(LY); } } dropPreview(ids[i], LY); }
  LIST_HOLD = false; renderLayerList();
  /* Lớp đã thêm trước đây */
  try {
    const recs = (await IDB.all()) || [];
    recs.sort((p, q) => p.created - q.created);
    for (const rec of recs) {
      try {
        busy('Đang mở lớp đã lưu: ' + rec.name + '…');
        if (rec.kind === 'vector') { const ex = CadConv.expand(rec.header, rec.buf); attachLayer(vectorLayer(rec, ex.header, ex.buf)); }
        else if (rec.kind === 'raster') attachLayer(rasterFromRec(rec));
      } catch (e) { console.error(e); }
    }
  } catch (e) { $('#sNote').textContent = 'Lớp thêm chỉ dùng trong phiên này (trình duyệt chặn bộ nhớ).'; }
  busy(false);
  cmpFill();
  window.__QH.ready = true;
  try { const f = sessionStorage.getItem('tcqh:cad'); if (f) { sessionStorage.removeItem('tcqh:cad'); dialog(`<h3>Chưa thêm được “${esc(f)}”</h3><p>Bản vẽ quá nặng nên trình duyệt đã tắt trang giữa chừng. Hãy thêm trên máy tính, hoặc chuyển bản vẽ sang KMZ rồi thêm trên điện thoại.</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`); } } catch (e) { /* bỏ qua */ }
  let soft = null; if (held.size && CRASHED < 2) soft = loadSoft(held);
  else if (held.size) toastAct(`Máy thiếu bộ nhớ nên còn ${held.size} lớp chưa bật.`, 'Bật lại', () => loadSoft(held), 30000);
  Promise.resolve(soft).then(() => sleep(15e3)).then(() => bootMark(false));   // mở xong, chạy được 15 giây: ổn
  if (QUAY) quayApply(true);
  if (qlWanted()) setTimeout(qlOpen, 50);
  setTimeout(() => { for (const L of layers) if (L.visible && L.legUrl) legData(L, true); }, 4000);
  setTimeout(() => { window.__QH_PRE = null; cachePrune(); }, 20000);
}
// nút Lớp bản đồ (đầu cột công cụ bên phải): bấm để mở/đóng bảng lớp; nút tô màu khi bảng đang mở
function panelShown() { return window.innerWidth <= 760 ? $('#panel').classList.contains('open') : !document.body.classList.contains('nopanel'); }
function panelSync() { $('#btnPanel').setAttribute('aria-expanded', panelShown() ? 'true' : 'false'); }
$('#btnPanel').onclick = () => { oppShow(false); if (window.innerWidth <= 760) { lfClose(); $('#panel').classList.toggle('open'); } else document.body.classList.toggle('nopanel'); panelSync(); };
$('#panelClose').onclick = () => { oppShow(false); if (window.innerWidth <= 760) $('#panel').classList.remove('open'); else document.body.classList.add('nopanel'); panelSync(); };
window.addEventListener('resize', panelSync); panelSync();
(() => {   // điện thoại: vuốt đầu bảng lớp xuống để đóng
  const P = $('#panel'), h = P.querySelector('header'); let y0 = null, dy = 0;
  h.addEventListener('pointerdown', e => { if (window.innerWidth > 760 || e.target.closest('button')) return; y0 = e.clientY; dy = 0; h.setPointerCapture(e.pointerId); P.style.transition = 'none'; });
  h.addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); P.style.transform = `translateY(${dy}px)`; });
  const end = () => { if (y0 == null) return; y0 = null; P.style.transition = P.style.transform = ''; if (dy > 70) { P.classList.remove('open'); panelSync(); } };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
})();
new MutationObserver(panelSync).observe($('#panel'), { attributes: true, attributeFilter: ['class'] });
boot();
/* ====================== Liên kết khung nhìn với AutoCAD đang mở ======================
   Trang web không tự nhìn thấy AutoCAD: cần "cầu nối" chạy trên máy (tệp lienket/QH-LienKet-AutoCAD.bat, bấm đúp là chạy) — một máy chủ
   rất nhỏ chỉ nghe ở 127.0.0.1, hỏi AutoCAD qua COM. Trang hỏi cầu nối khoảng 6 lần/giây:
     · AutoCAD đổi khung nhìn (zoom, pan) → bản đồ đi theo: cùng tâm, cùng tỉ lệ trên màn hình;
     · kéo / zoom bản đồ → AutoCAD đi theo (gửi một lần khi bản đồ dừng).
   Tọa độ hiểu theo VN-2000 kinh tuyến trục 105°, múi 3° (như mọi lớp của trang). Chỉ máy tính Windows (Chrome, Edge, Cốc Cốc);
   lần đầu trình duyệt hỏi quyền cho trang kết nối với ứng dụng trên máy này. Không tệp nào của máy được đọc hay gửi đi. */
const CADL = { on: false, base: '', tm: 0, last: null, shown: null, sent: null, applied: null, webAt: 0, applying: false, fails: 0, st: '', dwg: '', tas: 'loopback', busy: false, pend: false };   // shown: khung nhìn CAD mà bản đồ đang thể hiện
const CAD_PORTS = [37105, 37106, 37107], CAD_FILE = 'lienket/QH-LienKet-AutoCAD.bat';
async function cadGet(base, path, ms) {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms || 1500);
  try {
    for (;;) {
      const opt = { cache: 'no-store', signal: ac.signal }; if (CADL.tas) opt.targetAddressSpace = CADL.tas;   // báo trước cho trình duyệt: đích là chính máy này
      try { return await (await fetch(base + path, opt)).json(); }
      catch (e) { if (CADL.tas && e instanceof TypeError && /targetAddressSpace|enum/i.test(e.message || '')) { CADL.tas = ''; continue; } throw e; }   // trình duyệt cũ chưa biết giá trị này
    }
  } finally { clearTimeout(tm); }
}
const cadNear = (a, b) => a && b && Math.abs(a.x - b.x) < 0.004 * b.h && Math.abs(a.y - b.y) < 0.004 * b.h && Math.abs(a.h / b.h - 1) < 0.004;
const CAD_WHY = { noacad: 'chưa thấy AutoCAD đang chạy', nodoc: 'AutoCAD chưa mở bản vẽ', layout: 'bản vẽ đang ở Layout — chuyển về tab Model', busy: 'AutoCAD đang bận', far: 'bản vẽ không ở tọa độ VN-2000', lost: 'mất kết nối với cầu nối' };
function cadStatus(st, dwg) {
  if (st === CADL.st && dwg === CADL.dwg) return; CADL.st = st; CADL.dwg = dwg || CADL.dwg;
  const el = $('#sCad'), b = $('#tCad'); if (!el || !b) return;
  if (!CADL.on) { el.textContent = ''; el.hidden = true; b.classList.remove('on', 'warn'); b.title = 'Liên kết khung nhìn với AutoCAD đang mở'; return; }
  el.hidden = false; el.textContent = 'AutoCAD: ' + (st === 'ok' ? CADL.dwg : CAD_WHY[st] || st);
  b.classList.add('on'); b.classList.toggle('warn', st !== 'ok'); b.title = 'Đang liên kết với AutoCAD — bấm để ngắt';
}
// khung nhìn của CAD → bản đồ: cùng tâm, cùng tỉ lệ trên màn hình (1 điểm ảnh màn hình ứng với cùng số mét ở hai bên)
function cadApply(v) {
  const ll = Geo.toWGS(HN, v.x, v.y), mpp = v.h / v.sh * (window.devicePixelRatio || 1);   // mét / điểm ảnh CSS cần có trên bản đồ
  let z = Math.log2(156543.03392804097 * Math.cos(ll[0] * Math.PI / 180) / mpp); const sn = map.options.zoomSnap || 0.25;
  z = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round(z / sn) * sn));
  CADL.applying = true;
  try { map.setView(ll, z, { animate: false }); } finally { CADL.applying = false; }
  CADL.applied = { z: map.getZoom(), c: map.getCenter(), h: v.h };
}
// khung nhìn của bản đồ → CAD (khi bản đồ vừa dừng): tâm theo VN-2000; độ cao khung nhìn tính từ tỉ lệ bản đồ, bản đồ chưa đổi mức zoom thì giữ nguyên mức zoom của CAD
async function cadSend() {
  if (!CADL.on || CADL.st !== 'ok' || !CADL.last) return;
  if (CADL.busy) { CADL.pend = true; return; }
  const c = map.getCenter(), z = map.getZoom(), A = CADL.applied, sz = map.getSize();
  if (A && Math.abs(z - A.z) < 0.01 && map.latLngToContainerPoint(A.c).distanceTo(sz.divideBy(2)) < 2) return;   // vẫn là khung nhìn vừa nhận từ CAD
  const [E, N] = Geo.fromWGS(HN, c.lat, c.lng), t = map.containerPointToLatLng([sz.x / 2, 0]), b = map.containerPointToLatLng([sz.x / 2, sz.y]);
  const mpp = (Geo.fromWGS(HN, t.lat, t.lng)[1] - Geo.fromWGS(HN, b.lat, b.lng)[1]) / sz.y;
  const h = A && Math.abs(z - A.z) < 0.01 ? A.h : mpp / (window.devicePixelRatio || 1) * CADL.last.sh;
  const want = { x: E, y: N, h };
  CADL.busy = true;
  try {
    const r = await cadGet(CADL.base, `/z?x=${E.toFixed(3)}&y=${N.toFixed(3)}&h=${h.toFixed(4)}`, 2500);
    if (r && r.ok) { CADL.sent = CADL.shown = want; CADL.sentAt = performance.now(); CADL.applied = { z, c, h }; }
  } catch (e) { /* lượt hỏi kế tiếp sẽ báo mất kết nối */ }
  CADL.busy = false; if (CADL.pend) { CADL.pend = false; cadSend(); }
}
async function cadTick() {
  if (!CADL.on) return;
  let wait = 170;
  if (M3.on && M3.map) wait = 800;   // đang xem 3D: tạm nghỉ
  else if (!document.hidden) try {
    const r = await cadGet(CADL.base, '/v'); if (!CADL.on) return; CADL.fails = 0;
    if (!r.ok) { cadStatus(r.why || 'busy', r.dwg); wait = r.why === 'busy' ? 300 : 700; }
    else if (!(r.x > 1e5 && r.x < 9e5 && r.y > 9e5 && r.y < 2.7e6 && r.h > 0 && r.sh > 0)) { cadStatus('far', r.dwg); wait = 700; }
    else {
      cadStatus('ok', r.dwg);
      const cur = { x: r.x, y: r.y, h: r.h, sh: r.sh, sw: r.sw }, prev = CADL.last, S = CADL.shown; CADL.last = cur;
      if (cadNear(cur, CADL.sent)) CADL.shown = cur;                                     // CAD vừa làm theo lệnh của bản đồ: không phải thay đổi mới
      else if (!cadNear(cur, S)) {
        const zooming = S && Math.abs(cur.h / S.h - 1) >= 0.004 && !(prev && cadNear(cur, prev));   // CAD đang zoom dở (đổi dần từng nhịp): đợi đứng yên một nhịp rồi mới theo, khỏi vẽ các mức zoom trung gian
        const webBusy = S && (performance.now() - CADL.webAt < 450 || map._qhWheel || (map.dragging && map.dragging.moving()));   // người dùng đang thao tác trên bản đồ: bản đồ dẫn, xong mới theo CAD
        const settling = CADL.sent && performance.now() - (CADL.sentAt || 0) < 1200;   // CAD đang đi tới khung nhìn bản đồ vừa gửi (nếu CAD chuyển cảnh từ từ): chưa coi là người dùng đổi khung nhìn trong CAD
        if (!zooming && !webBusy && !settling) { CADL.sent = null; CADL.shown = cur; cadApply(cur); }
      }
    }
  } catch (e) {
    if (!CADL.on) return;
    if (++CADL.fails >= 3) cadStatus('lost');
    if (CADL.fails > 40) { cadOff(); toast('Đã ngắt liên kết AutoCAD: không còn thấy cầu nối trên máy.', 6000); return; }
    wait = CADL.fails >= 3 ? 1500 : 300;
  } else wait = 600;
  CADL.tm = setTimeout(cadTick, wait);
}
function cadOff() {
  CADL.on = false; clearTimeout(CADL.tm); CADL.last = CADL.shown = CADL.sent = CADL.applied = null; CADL.fails = 0; CADL.st = '?'; cadStatus('', ''); store.set('cadlink', 0);
}
// tìm cầu nối trên máy; quiet: lúc mở trang (đã từng liên kết) — không thấy thì thôi, không hỏi
async function cadOn(quiet) {
  if (CADL.on) return true;
  // quyền "kết nối với ứng dụng trên máy này" (Chrome, Edge mới): chưa hỏi lần nào thì lượt thử đầu phải đợi người dùng trả lời hộp hỏi quyền
  let perm = ''; try { perm = (await navigator.permissions.query({ name: 'loopback-network' })).state; } catch (e) { /* trình duyệt chưa có quyền này */ }
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) perm = '';   // trang đang chạy ngay trên máy này (bản thử): không cần xin quyền
  if (quiet && perm && perm !== 'granted') return false;   // lúc mở trang không tự làm hiện hộp hỏi quyền
  const b = $('#tCad'); b.classList.add('busy');
  if (perm === 'prompt') toast('Trình duyệt hỏi quyền kết nối với ứng dụng trên máy này — chọn Cho phép.', 8000);
  let found = '';
  for (const [i, p] of CAD_PORTS.slice(0, quiet ? 1 : 3).entries()) { const base = 'http://127.0.0.1:' + p; try { const r = await cadGet(base, '/v', perm === 'prompt' && !i ? 60000 : 1200); if (r && r.ver) { found = base; break; } } catch (e) { /* cổng này không có */ } }
  b.classList.remove('busy');
  if (found) {
    CADL.on = true; CADL.base = found; CADL.st = '?'; CADL.fails = 0; CADL.last = CADL.shown = CADL.sent = CADL.applied = null; store.set('cadlink', 1); cadStatus('…', ''); cadTick();
    if (!quiet) toast('Đã liên kết với AutoCAD. Zoom, kéo ở bên nào thì bên kia đi theo.', 5000);
    return true;
  }
  if (quiet) return false;
  try { if (perm) perm = (await navigator.permissions.query({ name: 'loopback-network' })).state; } catch (e) { /* như trên */ }
  const again = await dialog(`<h3>Liên kết với AutoCAD đang mở <small style="font-weight:400;color:var(--mute)">(bản thử)</small></h3>
    ${perm === 'denied' ? '<p class="ptinfo warn">Trình duyệt đang chặn trang kết nối với ứng dụng trên máy này. Bấm biểu tượng cạnh địa chỉ trang → Cài đặt trang web → cho phép mục “Thiết bị trên mạng cục bộ / ứng dụng trên thiết bị này”, rồi bấm Thử lại.</p>' : '<p>Chưa thấy cầu nối AutoCAD trên máy này. Trang web không tự nhìn thấy AutoCAD nên cần một tệp nhỏ chạy trên máy làm cầu nối.</p>'}
    <ol><li>Tải tệp cầu nối về máy (chỉ cần tải một lần): <a class="chip" href="${CAD_FILE}" download>Tải QH-LienKet-AutoCAD.bat</a><br><small>Trình duyệt và Windows có thể hỏi lại vì đây là tệp chạy được: chọn Giữ lại / Vẫn chạy.</small></li>
    <li>Mở bản vẽ trong AutoCAD (tab Model, tọa độ VN-2000 kinh tuyến trục 105°).</li>
    <li>Bấm đúp tệp vừa tải, để nguyên cửa sổ đen đang chạy.</li>
    <li>Quay lại đây bấm <b>Thử lại</b>. Trình duyệt hỏi quyền kết nối với ứng dụng trên máy này thì chọn <b>Cho phép</b>.</li></ol>
    <p>Cầu nối chỉ chạy trên máy này và chỉ trao đổi với trang này: vị trí, độ rộng khung nhìn và tên bản vẽ. Không đọc hay gửi tệp nào.</p>
    <p style="margin-top:12px"><b style="color:var(--ink)">Máy không chạy được tệp trên?</b> Vẫn đối chiếu được, không cần cài gì:</p>
    <ul class="cadalt"><li>Trang → AutoCAD: bấm <button type="button" class="chip" id="cadCopy">Chép lệnh zoom</button>, sang AutoCAD bấm vào dòng lệnh rồi nhấn Ctrl+V: AutoCAD tới đúng chỗ đang xem trên trang.</li>
    <li>AutoCAD → trang: gõ lệnh <b>ID</b>, bấm một điểm, chép dòng “X = … Y = …” dán vào ô tìm kiếm của trang.</li></ul>
    <div class="row2"><button data-r="x">Đóng</button><button class="pri" data-r="ok">Thử lại</button></div>`,
    { mount: box => { box.querySelector('#cadCopy').onclick = () => copyText(cadZoomCmd()).then(ok => toast(ok ? 'Đã chép lệnh zoom. Sang AutoCAD, bấm vào dòng lệnh rồi nhấn Ctrl+V.' : 'Trình duyệt không cho chép. Lệnh: ' + cadZoomCmd().trim(), 7000)); } });
  return again ? cadOn(false) : false;
}
// lệnh AutoCAD đưa khung nhìn tới đúng vùng bản đồ đang xem (tâm theo VN-2000, chiều cao khung nhìn tính bằng mét); dấu * = tọa độ gốc WCS,
// dấu ' = chạy được cả khi đang dở lệnh khác, _ = tên lệnh quốc tế (AutoCAD tiếng nào cũng hiểu)
function cadZoomCmd() {
  const c = map.getCenter(), sz = map.getSize(), [E, N] = Geo.fromWGS(HN, c.lat, c.lng), t = map.containerPointToLatLng([sz.x / 2, 0]), b = map.containerPointToLatLng([sz.x / 2, sz.y]);
  const h = Math.max(1, Geo.fromWGS(HN, t.lat, t.lng)[1] - Geo.fromWGS(HN, b.lat, b.lng)[1]);
  return `'_.ZOOM _C *${E.toFixed(2)},${N.toFixed(2)} ${h.toFixed(1)}\n`;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* trình duyệt cũ hoặc chặn: thử cách cũ */ }
  try { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;left:-999px;top:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (e) { return false; }
}
(() => {
  const b = $('#tCad'); if (!b) return;
  const win = /Windows/i.test(navigator.userAgent) || DBG.cad;
  if (!win || COARSE || IOS || WEB) { b.hidden = true; return; }   // chỉ máy tính Windows mới có AutoCAD để liên kết
  b.onclick = () => { if (CADL.on) { cadOff(); toast('Đã ngắt liên kết AutoCAD'); } else cadOn(false); };
  map.on('movestart move', () => { if (CADL.on && !CADL.applying) CADL.webAt = performance.now(); });
  map.on('moveend', () => { if (CADL.on && !CADL.applying) { CADL.webAt = performance.now(); cadSend(); } });
  document.addEventListener('visibilitychange', () => { if (CADL.on && !document.hidden) { clearTimeout(CADL.tm); cadTick(); } });
  if (store.get('cadlink', 0)) setTimeout(() => cadOn(true), 1500);   // lần trước đang liên kết: thử nối lại, không thấy cầu nối thì thôi
})();

/* ====================== Quản lý lớp gốc (chỉ người quản trị) ======================
   Người quản trị tự đăng / thay / sửa / gỡ lớp gốc ngay trên trang, không cần công cụ dựng: mở …/tracuu-qh/#quanly (sau lần đầu kết nối,
   bảng lớp của máy đó có sẵn nút "Quản lý lớp gốc"). Ở đây chỉ là cửa vào; toàn bộ mã nằm ở quanly.js (tools/src/quanly.js) và chỉ tải khi mở,
   người xem thường không tải. */
const QL = { p: null, ver: '/*QL_VER*/' };
const qlWanted = () => /(^|[#&])quanly(=|&|$)/.test(location.hash.replace(/^#/, '')) || /(^|[?&])quanly(=|&|$)/.test(location.search);
async function qlOpen() {
  if (!ENC) { toast('Mục Quản lý chỉ có trên bản đăng GitHub.'); return; }
  if (!(window.__QH && window.__QH.ready)) { toast('Chờ trang tải xong rồi mở mục Quản lý.'); return; }
  busy('Đang mở mục Quản lý…');
  try {
    if (!QL.p) QL.p = loadScript('quanly.js?v=' + encodeURIComponent(QL.ver));
    await QL.p; busy(false);
    window.QHQuanLy.open({ $, esc, dialog, toast, toastAct, busy, sleep, store, IDB, layers, u8b64, b64ToU8, gunzip, unwrapKey, hashStr, HN, BUILD, CadConv, CUC, onState: qlButton });
  } catch (e) { QL.p = null; busy(false); console.error(e); toast('Không mở được mục Quản lý: ' + e.message, 7000); }
}
function qlButton() { const b = $('#btnAdm'); if (b) b.hidden = !(ENC && (store.get('adm', 0) || qlWanted())); }
(() => {
  const b = $('#btnAdm'); if (!b) return;
  b.onclick = qlOpen; qlButton();
  window.addEventListener('hashchange', () => { qlButton(); if (qlWanted() && !document.getElementById('qlBox')) qlOpen(); });
})();

window.__QH = { cad: CADL, map, layers, identify, STATS, warm: WARM, snap: SNAP, pre: PRE, gpu: GPU, qlen: () => Q.length, vw: () => VW.w.map(W => [W.dead ? 'x' : W.busy, [...W.ready].join('+')]),
  // dùng khi kiểm tra tự động (tools/qh.py check)
  pending: () => { let n = LOADING; for (const v of PK.values()) if (!v.ok && !v.err) n++; for (const l of layers) if (l.tile) n += l.tile.pend.size; return n; },
  show: (id, v) => { const LY = layers.find(l => l.id === id); if (LY) { setVisible(LY, v !== false); renderLayerList(); } return !!LY; },
  unload: id => { const LY = layers.find(l => l.id === id); if (LY) unloadLayer(LY); },
  fresh: (resumed, hidAt) => { if (hidAt != null) { HID_AT = hidAt; return; } FC.at = 0; return freshCheck(resumed); },
  view: (lat, lng, z) => { map.setView([lat, lng], z, { animate: false }); }, base: id => setBase(id), m3: () => M3, m3t: u => m3Tile({ url: u }), vf: (v, o, z, x, y, oz) => (vfWorker(), vfRun(v, o, z, x, y, oz)) };
// Công cụ dựng sẵn ảnh tổng quan (chỉ chạy khi build, không dùng khi xem)
if (window.__QH_TILER) window.__QH.tiler = {
  list(id, z) { const LY = layers.find(l => l.id === id), vd = LY.vd, e = vd.extent(); const pts = [[e[0], e[1]], [e[2], e[3]], [e[0], e[3]], [e[2], e[1]]].map(([x, y]) => Geo.toWGS(LY.crs, x + vd.ox, y + vd.oy)); const P = pts.map(([la, ln]) => map.project([la, ln], z).divideBy(256));
    const xs = P.map(p => p.x), ys = P.map(p => p.y), out = [];
    for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) {
      const T = tileXform(LY.crs, vd.ox, vd.oy, { x, y, z }); const [a, b, c, d] = T.bbox; if (vd.idxP.search(a, b, c, d).length || vd.idxL.search(a, b, c, d).length) out.push([x, y]); }
    return out; },
  async render(id, z, x, y, q) { const LY = layers.find(l => l.id === id), vd = LY.vd; const oc = new OffscreenCanvas(256 * DPR, 256 * DPR); drawVector(oc.getContext('2d'), vd, tileXform(LY.crs, vd.ox, vd.oy, { x, y, z }), Object.assign(vecOpt(LY), { bg: window.__QH_TILER_BG || 'dark' }));
    const b = await oc.convertToBlob({ type: q > 1 ? 'image/png' : 'image/webp', quality: q > 1 ? undefined : (q || 0.82) }); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); },
  opt(id) { const LY = layers.find(l => l.id === id); return Object.assign(vecOpt(LY), { hidden: Array.from(LY.vd.hidden) }); },
  ms(id, z, x, y, mode, text) { const LY = layers.find(l => l.id === id), vd = LY.vd; const oc = new OffscreenCanvas(256 * DPR, 256 * DPR), cx = oc.getContext('2d'); const t0 = performance.now(); drawVector(cx, vd, tileXform(LY.crs, vd.ox, vd.oy, { x, y, z }), Object.assign(vecOpt(LY), mode ? { mode } : {}, text === 0 ? { text: false } : {})); cx.getImageData(0, 0, 1, 1); return performance.now() - t0; },
  // vẽ một khung VN-2000 bất kỳ (tọa độ tuyệt đối) ra ảnh PNG W×H (điểm ảnh CSS; ảnh thật nhân DPR) — dùng để dựng chú giải từ CAD
  async box(id, x0, y0, x1, y1, W, H, text, R) { R = R || DPR; const LY = layers.find(l => l.id === id), vd = LY.vd; const X0 = x0 - vd.ox, Y0 = y0 - vd.oy, X1 = x1 - vd.ox, Y1 = y1 - vd.oy;
    const a = W / (X1 - X0), d = -H / (Y1 - Y0), T = { a, b: 0, c: 0, d, e: -a * X0, f: -d * Y1, s: Math.sqrt(Math.abs(a * d)), bbox: [X0, Y0, X1, Y1], z: 18 };
    const oc = new OffscreenCanvas(Math.round(W * R), Math.round(H * R)); drawVector(oc.getContext('2d'), vd, T, Object.assign(vecOpt(LY), { bg: 'light', text: text !== false, mode: 'cad', dpr: R }));
    const b = await oc.convertToBlob({ type: 'image/png' }); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); },
  async loadAll(id) { const LY = layers.find(l => l.id === id); if (!LY.tile) return 0; await Promise.all(LY.tile.ck.map((c, k) => (ckLoad(LY, k) || Promise.resolve()).then(() => ckMain(LY, k)))); return LY.vd.ckOk.reduce((a, b) => a + b, 0); },
};
}
