/* ====================== QUẢN LÝ LỚP GỐC — trang Tra cứu quy hoạch (bản GitHub) ======================
   Tệp này chỉ tải khi người quản trị mở mục Quản lý (…/tracuu-qh/#quanly, hoặc nút "Quản lý lớp gốc" trong bảng lớp
   của máy đã kết nối). Người xem thường không tải tệp này.

   LÀM ĐƯỢC GÌ (không cần công cụ dựng, không cần Claude):
     · sửa thông tin lớp gốc: tên, mô tả, nhóm, bộ lớp, bật sẵn, độ đậm, kiểu hatch, thứ tự vẽ, chú giải, tạm ẩn;
     · gỡ lớp gốc khỏi trang (kèm dữ liệu của lớp trong kho);
     · đăng lớp mới và thay bản vẽ của lớp đang có, lấy từ các lớp đã THÊM THỬ trên máy này (DWG, DXF, KML/KMZ, ranh từ bảng tọa độ);
     · gom nhiều thay đổi rồi "Đăng lên trang" một lần = MỘT lần ghi (commit) vào kho GitHub; hoàn tác được lần ghi gần nhất.

   CÁCH GHI VÀO KHO: gọi thẳng GitHub API (api.github.com) từ trình duyệt bằng mã truy cập (fine-grained token) của chủ kho,
   chỉ cần quyền Contents: Read and write của riêng kho này. Mã nằm trong trình duyệt của máy này, không gửi đi đâu ngoài api.github.com.
     đọc: GET git/ref → git/commits → git/trees?recursive=1 → git/blobs (data/layers.json, data/key.json)
     ghi: POST git/blobs (tệp lớp đã mã hóa) → POST git/trees (thư mục data mới, liệt kê đủ từng mục) → POST git/trees (gốc, base_tree)
          → POST git/commits → PATCH git/refs (không đẩy đè). Kho vừa đổi từ nơi khác thì dừng, tải lại rồi mới cho đăng.

   DỮ LIỆU LỚP: mã hóa ngay trên máy như tools/lib/common.py — khóa AES-GCM 256 riêng từng lớp, bọc bằng khóa công khai trong data/key.json
   (ECDH P-256 + HKDF-SHA256, info 'tracuu-qh-layer'); không cần mật khẩu của trang. Bản vẽ gốc không rời khỏi máy.
   Định dạng lớp đăng từ đây ("một tệp"): <dir>.bin = mã hóa( gzip( u32 độ dài đầu tệp + đầu tệp JSON + dữ liệu CadConv.compact ) ) — đúng thứ
   bootCad của trang đọc (nhánh không chia gói). Khác lớp dựng bằng tools/qh.py cad: không chia gói theo vùng, không có ảnh tổng quan,
   không cắt theo ranh / tách triện / chú giải vẽ từ CAD. Lớp có thiết lập dựng riêng (QHTT mới nhất, ranh giới…) vì vậy không cho thay ở đây. */
(function () {
'use strict';
let A = null;                                   // hàm và biến của trang (app.js đưa vào lúc mở)
const TAG = '[Quản lý]';                        // đầu dòng ghi chú của mọi lần ghi do mục này thực hiện (dùng để nhận ra khi hoàn tác)
const SPECIAL = ['zone', 'hide', 'fix', 'only', 'style', 'tstyle', 'nomask', 'gon', 'leg', 'legk', 'legimg'];   // dấu hiệu lớp dựng bằng công cụ đầy đủ với thiết lập riêng (lọc vùng, dời sơ đồ, đổi kiểu nét, chú giải vẽ từ CAD…)
const BUILD_ONLY = SPECIAL.concat(['skip', 'ovr', 'z0', 'z1']);   // trường chỉ đúng với bản dựng cũ: thay bản vẽ thì bỏ (skip = lớp CAD bị bỏ lúc dựng → chuyển thành lớp CAD tắt sẵn)
const S = { gh: null, head: null, tree: null, cat0: null, raw: null, pub: null, ops: [], tab: 'lop', el: null, recs: [], hist: null, busy: false, openSets: new Set(), deploy: null, seq: 0 };

/* ---------- tiện ích ---------- */
const E = s => A.esc(s);
const te = new TextEncoder(), td = new TextDecoder();
const nf = (n, d) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d == null ? 1 : d, minimumFractionDigits: 0 });
const mb = n => n >= 1e6 ? nf(n / 1e6, n >= 1e7 ? 0 : 1) + ' MB' : n >= 1e3 ? nf(n / 1e3, 0) + ' KB' : n + ' B';
const dmy = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('vi-VN') + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); };
const clone = o => JSON.parse(JSON.stringify(o));
class QErr extends Error { constructor(code, msg) { super(msg); this.code = code; } }
// mã lớp từ tên: chữ thường không dấu, số, gạch dưới (như quy ước của tools/qh.py)
function slug(s) {
  let t = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28).replace(/_+$/, '');
  if (!t || !/^[a-z]/.test(t)) t = 'lop_' + t;
  return t.replace(/_+$/, '') || 'lop';
}

/* ---------- GitHub ---------- */
function ghConf() {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname), seg = location.pathname.split('/').filter(Boolean)[0];
  const c = { api: 'https://api.github.com', owner: m ? m[1] : 'tuongphucthang-hash', repo: m && seg && !/\.html?$/i.test(seg) ? seg : 'tracuu-qh', branch: 'main', token: '' };
  // kiểm tra tự động trên máy dựng: chỉ khi trang chạy ở localhost mới cho trỏ sang máy chủ GitHub giả lập (trang thật không bao giờ gửi mã đi nơi khác)
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && window.__QH_GH) Object.assign(c, window.__QH_GH);
  return c;
}
const tokGet = () => { try { return sessionStorage.getItem('tcqh:ghtok') || A.store.get('ghtok', '') || ''; } catch (e) { return A.store.get('ghtok', '') || ''; } };
function tokSet(t, keep) {
  try { if (t) sessionStorage.setItem('tcqh:ghtok', t); else sessionStorage.removeItem('tcqh:ghtok'); } catch (e) { /* trình duyệt chặn bộ nhớ phiên */ }
  try { if (t && keep) A.store.set('ghtok', t); else localStorage.removeItem('tcqh:ghtok'); } catch (e) { /* như trên */ }
}
function ghErr(status, msg, limited, write) {
  if (status === 401) return new QErr('auth', 'Mã truy cập không đúng hoặc đã hết hạn.');
  if (status === 403 && limited) return new QErr('limit', 'GitHub đang tạm giới hạn số lần gọi. Chờ vài phút rồi thử lại.');
  if (status === 403 || (status === 404 && write)) return new QErr('perm', 'Mã truy cập chưa có quyền ghi vào kho này (cần chọn đúng kho và quyền Contents: Read and write).');
  if (status === 404) return new QErr('notfound', 'Không tìm thấy trên kho GitHub' + (msg ? ' (' + msg + ')' : '') + '.');
  if (status === 409 || status === 422) return new QErr('conflict', 'GitHub từ chối thay đổi' + (msg ? ': ' + msg : '') + '.');
  if (status >= 500) return new QErr('server', 'GitHub đang gặp lỗi (' + status + '). Thử lại sau ít phút.');
  return new QErr('http', 'GitHub trả lỗi ' + status + (msg ? ': ' + msg : '') + '.');
}
const ghUrl = path => S.gh.api + '/repos/' + S.gh.owner + '/' + S.gh.repo + path;
async function gh(method, path, body, raw) {
  const h = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' };
  if (S.gh.token) h.Authorization = 'Bearer ' + S.gh.token;
  if (body) h['Content-Type'] = 'application/json';
  let r;
  // cache: 'no-store' — GitHub cho phép trình duyệt giữ câu trả lời 60 giây; đọc nhánh mà dính bản cũ thì ghi đè nhầm
  try { r = await fetch(ghUrl(path), { method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); }
  catch (e) { throw new QErr('net', 'Không kết nối được tới GitHub. Kiểm tra mạng rồi thử lại.'); }
  if (r.ok) return raw ? new Uint8Array(await r.arrayBuffer()) : r.status === 204 ? null : r.json();
  let msg = ''; try { msg = (await r.json()).message || ''; } catch (e) { /* không có nội dung */ }
  throw ghErr(r.status, msg, r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(msg), method !== 'GET');
}
// tải một tệp lên kho (thành "blob"), có báo tiến độ; trả về mã SHA của tệp
function ghBlob(bytes, onProg) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', ghUrl('/git/blobs'));
    x.setRequestHeader('Accept', 'application/vnd.github+json'); x.setRequestHeader('Authorization', 'Bearer ' + S.gh.token); x.setRequestHeader('Content-Type', 'application/json');
    x.upload.onprogress = e => { if (e.lengthComputable && onProg) onProg(e.loaded / e.total); };
    x.onerror = () => rej(new QErr('net', 'Mất kết nối khi đang tải lên GitHub. Kiểm tra mạng rồi bấm Đăng lại.'));
    x.onload = () => {
      let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* không phải JSON */ }
      if (x.status === 201 && j && j.sha) res(j.sha);
      else rej(ghErr(x.status, (j && j.message) || '', x.getResponseHeader('x-ratelimit-remaining') === '0', true));
    };
    x.send(JSON.stringify({ content: A.u8b64(bytes), encoding: 'base64' }));
  });
}
// mã SHA mà git sẽ tính cho tệp (để đối chiếu với mã GitHub trả về: tải lên có nguyên vẹn không)
async function gitSha(bytes) {
  const head = te.encode('blob ' + bytes.length + '\0'), all = new Uint8Array(head.length + bytes.length); all.set(head); all.set(bytes, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- mã hóa (giống tools/lib/common.py) ---------- */
async function gzip(u8) { const st = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip')); return new Uint8Array(await new Response(st).arrayBuffer()); }
async function aesEnc(rawKey, data) {
  const k = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, data)), o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return o;
}
// bọc khóa lớp bằng khóa công khai của trang: eph_pub(65) + iv(12) + bản mã(48), base64 — app.js (unwrapKey) mở bằng khóa bí mật suy từ mật khẩu
async function wrapKey(rawKey) {
  const p = S.pub; if (!p || !p.x || !p.y) throw new QErr('nokey', 'Tệp khóa của trang (data/key.json) chưa có khóa công khai nên không đăng lớp mới được.');
  const pub = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: p.x, y: p.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const er = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const sh = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256);
  const hk = await crypto.subtle.importKey('raw', sh, 'HKDF', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: er, info: te.encode('tracuu-qh-layer') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawKey));
  const o = new Uint8Array(er.length + 12 + ct.length); o.set(er); o.set(iv, er.length); o.set(ct, er.length + 12); return A.u8b64(o);
}
/* Dựng tệp của một lớp từ bản đã thêm thử trên máy (bản ghi trong bộ nhớ trình duyệt): y nguyên dữ liệu đang xem thử → mọi người thấy đúng như anh đã thấy. */
async function layerFile(rec, LY) {
  const hdr = Object.assign({}, rec.header);
  if (LY && LY.vd && LY.vd.h && LY.vd.h.view) { hdr.view = Array.from(LY.vd.h.view); hdr.fv = 1; }   // khung "phóng tới" đã tính lại (bản thêm từ trước khi sửa lỗi phóng xa)
  const hb = te.encode(JSON.stringify(hdr)), body = new Uint8Array(rec.buf), raw = new Uint8Array(4 + hb.length + body.length);
  new DataView(raw.buffer).setUint32(0, hb.length, true); raw.set(hb, 4); raw.set(body, 4 + hb.length);
  const key = crypto.getRandomValues(new Uint8Array(32)), bytes = await aesEnc(key, await gzip(raw)), wrapped = await wrapKey(key);
  // tự kiểm tra trước khi tải lên: mở lại đúng theo cách trang của người xem sẽ mở (mở bọc khóa bằng khóa của trang → giải mã → giải nén → đọc đầu tệp)
  let checked = false;
  if (A.unwrapKey) {
    const k = await A.unwrapKey(wrapped, '');
    if (k) {
      const back = await A.gunzip(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, k, bytes.subarray(12))));
      const hl = new DataView(back.buffer, back.byteOffset, 4).getUint32(0, true), h2 = JSON.parse(td.decode(back.subarray(4, 4 + hl)));
      const ex = A.CadConv.expand(h2, back.slice(4 + hl).buffer);
      if (h2.nP !== rec.header.nP || h2.nL !== rec.header.nL || h2.nC !== rec.header.nC || ex.buf.byteLength < h2.nC * 8) throw new QErr('selfcheck', 'Tệp lớp vừa dựng đọc lại không khớp bản gốc — dừng, chưa ghi gì lên kho.');
      checked = true;
    }
  }
  return { bytes, wrapped, checked };
}

/* ---------- danh sách lớp (data/layers.json): đọc, ghi đúng kiểu của tools/lib/common.py (mỗi lớp một dòng) ---------- */
function catParse(text) {
  const cat = JSON.parse(text), raw = new Map();
  const m = /^\{"v":\d+,"layers":\[\n([\s\S]*?)\n\]/.exec(text);
  if (m) { const L = m[1].split(',\n'); if (L.length === cat.layers.length) L.forEach((ln, i) => { try { const o = JSON.parse(ln); if (o.id === cat.layers[i].id) raw.set(o.id, { ln, js: JSON.stringify(o) }); } catch (e) { /* dòng lạ: ghi lại theo kiểu mới */ } }); }
  return { cat, raw };
}
function catText(cat, raw) {   // lớp không đổi thì giữ nguyên dòng cũ (lần ghi chỉ khác đúng những dòng đã sửa)
  const ln = c => { const js = JSON.stringify(c), r = raw && raw.get(c.id); return r && r.js === js ? r.ln : js; };
  let t = '{"v":' + (cat.v || 1) + ',"layers":[\n' + cat.layers.map(ln).join(',\n') + '\n]';
  if (cat.bases && cat.bases.length) t += ',"bases":' + JSON.stringify(cat.bases);
  if (cat.sets && cat.sets.length) t += ',"sets":' + JSON.stringify(cat.sets);
  for (const k in cat) if (!['v', 'layers', 'bases', 'sets', 'page'].includes(k)) t += ',' + JSON.stringify(k) + ':' + JSON.stringify(cat[k]);
  if (cat.page) t += ',"page":' + JSON.stringify(cat.page);
  return t + '}\n';
}
function catCheck(cat) {
  const ids = new Set();
  for (const c of cat.layers) {
    if (!c.id || !/^[a-z0-9_]+$/.test(c.id)) throw new QErr('cat', 'Mã lớp không hợp lệ: ' + c.id);
    if (ids.has(c.id)) throw new QErr('cat', 'Trùng mã lớp: ' + c.id); ids.add(c.id);
    if (!c.kind || !c.dir || !c.name) throw new QErr('cat', 'Lớp ' + c.id + ' thiếu thông tin (loại, thư mục hoặc tên).');
    if (c.kind === 'cad' && !c.key) throw new QErr('cat', 'Lớp ' + c.id + ' chưa có khóa.');
  }
  for (const s of cat.sets || []) for (const m of s.members) if (!ids.has(m)) throw new QErr('cat', 'Bộ ' + s.name + ' có lớp không tồn tại: ' + m);
}
const setCount = s => { if (s.sub) s.sub = s.sub.replace(/^\d+(?= )/, String(s.members.length)); };
function setLeave(cat, id, to) { for (const s of cat.sets || []) { const i = s.members.indexOf(id); if (i >= 0) { s.members.splice(i, 1); setCount(s); } } cat.sets = (cat.sets || []).filter(s => s.members.length || s.id === to); if (!cat.sets.length) delete cat.sets; }   // to: bộ sắp chuyển vào (bộ vừa tạo còn trống, đừng bỏ)
function setJoin(cat, c, sid) {
  const s = (cat.sets || []).find(x => x.id === sid); if (!s) { delete c.set; return; }
  if (!s.members.includes(c.id)) { s.members.push(c.id); setCount(s); }
  c.set = sid; c.group = s.group; delete c.parent;
}
// áp một chỉnh sửa vào bản ghi lớp: giá trị null = bỏ trường
function patchLayer(cat, c, p) {
  for (const k in p) { if (k === 'set') continue; if (p[k] == null) delete c[k]; else c[k] = p[k]; }
  if ('set' in p && (p.set || '') !== (c.set || '')) { setLeave(cat, c.id, p.set); delete c.set; if (p.set) setJoin(cat, c, p.set); }
  else if (c.set) { const s = (cat.sets || []).find(x => x.id === c.set); if (s) c.group = s.group; }
}
/* Các thay đổi đang chờ đăng là một danh sách thao tác; danh sách lớp sau khi sửa = danh sách trên kho + lần lượt từng thao tác.
   Kho đổi từ nơi khác thì tải lại rồi áp lại y nguyên (thao tác không còn đúng — vd lớp đã bị gỡ — thì bỏ, có báo). */
const OPS = {
  nset(cat, o) { cat.sets = cat.sets || []; if (cat.sets.some(s => s.id === o.set.id)) throw 0; cat.sets.push(Object.assign(clone(o.set), { members: [] })); },
  add(cat, o) { if (cat.layers.some(c => c.id === o.id)) throw 0; const c = clone(o.entry); const sid = c.set; delete c.set; cat.layers.push(c); if (sid) setJoin(cat, c, sid); },
  rep(cat, o) { const c = cat.layers.find(x => x.id === o.id); if (!c || c.kind !== 'cad') throw 0; for (const k of BUILD_ONLY) delete c[k]; c.ql = clone(o.ql); if (o.hid) c.hid = o.hid.slice(); else delete c.hid; if (o.crs) c.crs = clone(o.crs); else delete c.crs; },
  edit(cat, o) { const c = cat.layers.find(x => x.id === o.id); if (!c) throw 0; patchLayer(cat, c, o.patch); },
  del(cat, o) { const i = cat.layers.findIndex(x => x.id === o.id); if (i < 0) throw 0; cat.layers.splice(i, 1); setLeave(cat, o.id); for (const c of cat.layers) if (c.parent === o.id) delete c.parent; },
  eset(cat, o) { const s = (cat.sets || []).find(x => x.id === o.sid); if (!s) throw 0; Object.assign(s, o.patch); for (const c of cat.layers) if (c.set === s.id) c.group = s.group; },
};
function catNow() {
  S.ops = S.ops.filter(o => o.t !== 'nset' || S.ops.some(x => (x.t === 'add' && x.entry.set === o.set.id) || (x.t === 'edit' && x.patch.set === o.set.id)));   // bộ vừa tạo mà không còn lớp nào vào: bỏ
  const cat = clone(S.cat0), bad = [];
  for (const o of S.ops) { try { OPS[o.t](cat, o); } catch (e) { bad.push(o); } }
  // bộ lớp vừa tạo mà chưa có lớp nào: chưa ghi vào danh sách
  if (cat.sets) { cat.sets = cat.sets.filter(s => s.members.length); if (!cat.sets.length) delete cat.sets; }
  return { cat, bad };
}
const nameOf = (id, cat) => { const c = (cat || S.cat0).layers.find(x => x.id === id) || S.cat0.layers.find(x => x.id === id); return c ? c.name : id; };
function opText(o, cat) {
  if (o.t === 'add') return 'Đăng lớp mới “' + o.entry.name + '”' + (o.ql && o.ql.src ? ' (từ ' + o.ql.src + ')' : '');
  if (o.t === 'rep') return 'Thay bản vẽ lớp “' + nameOf(o.id, cat) + '”' + (o.ql && o.ql.src ? ' (bằng ' + o.ql.src + ')' : '');
  if (o.t === 'del') return 'Gỡ lớp “' + nameOf(o.id) + '”';
  if (o.t === 'edit') return 'Sửa thông tin lớp “' + nameOf(o.id, cat) + '”';
  if (o.t === 'eset') return 'Sửa bộ lớp “' + (o.patch.name || o.sid) + '”';
  if (o.t === 'nset') return 'Tạo bộ lớp “' + o.set.name + '”';
  return o.t;
}
// thêm thao tác, gộp với thao tác trước đó trên cùng lớp cho gọn
function opPush(o) {
  const last = x => { S.ops.splice(S.ops.indexOf(x), 1); S.ops.push(x); };   // đưa về cuối: bộ lớp vừa tạo (nset) phải đứng trước thao tác dùng nó
  if (o.t === 'edit') {
    const a = S.ops.find(x => x.t === 'add' && x.id === o.id);
    if (a) { for (const k in o.patch) { if (o.patch[k] == null) delete a.entry[k]; else a.entry[k] = o.patch[k]; } last(a); return; }
    const e = S.ops.find(x => x.t === 'edit' && x.id === o.id); if (e) { Object.assign(e.patch, o.patch); last(e); return; }
  }
  if (o.t === 'del') { const had = S.ops.some(x => x.t === 'add' && x.id === o.id); S.ops = S.ops.filter(x => x.id !== o.id); if (had) return; }
  if (o.t === 'rep') S.ops = S.ops.filter(x => !(x.t === 'rep' && x.id === o.id));
  if (o.t === 'eset') { const e = S.ops.find(x => x.t === 'eset' && x.sid === o.sid); if (e) { Object.assign(e.patch, o.patch); return; } }
  S.ops.push(o);
}

/* ---------- đọc kho ---------- */
async function load() {
  const my = ++S.seq;
  const ref = await gh('GET', '/git/ref/heads/' + S.gh.branch), sha = ref.object.sha, cm = await gh('GET', '/git/commits/' + sha);
  let tr = await gh('GET', '/git/trees/' + cm.tree.sha + '?recursive=1'), tree = tr.tree, whole = true;
  if (tr.truncated) {   // kho quá nhiều tệp cho một lần liệt kê: chỉ lấy đủ thư mục data
    const root = (await gh('GET', '/git/trees/' + cm.tree.sha)).tree, d = root.find(e => e.path === 'data' && e.type === 'tree');
    const dt = d ? await gh('GET', '/git/trees/' + d.sha + '?recursive=1') : { tree: [] };
    if (dt.truncated) throw new QErr('big', 'Thư mục data của kho quá nhiều tệp, mục Quản lý chưa đọc hết được.');
    tree = root.concat(dt.tree.map(e => Object.assign({}, e, { path: 'data/' + e.path }))); whole = false;
  }
  const blob = async p => { const e = tree.find(x => x.path === p && x.type === 'blob'); if (!e) throw new QErr('notfound', 'Kho thiếu tệp ' + p + '.'); return td.decode(await gh('GET', '/git/blobs/' + e.sha, null, true)); };
  const text = await blob('data/layers.json'), kj = JSON.parse(await blob('data/key.json'));
  if (my !== S.seq) return;
  const { cat, raw } = catParse(text);
  S.head = { sha, tree: cm.tree.sha, msg: cm.message || '', date: cm.committer && cm.committer.date, parents: (cm.parents || []).map(p => p.sha) };
  S.tree = tree; S.whole = whole; S.cat0 = cat; S.raw = raw; S.text0 = text; S.pub = kj.pub || null; S.hist = null; S.verErr = '';
  S.size = {}; S.total = 0;
  for (const e of tree) { if (e.type !== 'blob') continue; S.total += e.size || 0; const m = /^data\/([^/]+?)(\.bin)?(\/|$)/.exec(e.path); if (m) S.size[m[1]] = (S.size[m[1]] || 0) + (e.size || 0); }
  await localRecs();
}
async function localRecs() {
  let recs = []; try { recs = (await A.IDB.all()) || []; } catch (e) { /* trình duyệt chặn bộ nhớ: không có bản ghi để đăng */ }
  const by = new Map(recs.map(r => [r.id, r]));
  S.recs = A.layers.filter(l => !l.builtIn).map(l => ({ LY: l, rec: by.get(l.id) || null }));
}
/* Ghi thử không đổi gì: nhờ GitHub dựng lại Y NGUYÊN thư mục data và thư mục gốc từ danh sách mục hiện có (đúng cách lúc đăng sẽ làm).
   Nội dung không đổi thì mã của cây thư mục phải trùng mã đang có trên kho. Lệch hoặc GitHub từ chối = cách ghi không còn đúng với GitHub
   → dừng trước khi đụng tới trang. Chạy lúc mở mục Quản lý và ngay trước mỗi lần đăng. */
const topOf = d => S.tree.filter(e => d ? e.path.startsWith(d + '/') && !e.path.slice(d.length + 1).includes('/') : !e.path.includes('/')).map(e => ({ path: d ? e.path.slice(d.length + 1) : e.path, mode: e.mode, type: e.type, sha: e.sha }));
async function verify() {
  const dt = S.tree.find(e => e.path === 'data' && e.type === 'tree'); if (!dt) throw new QErr('tree', 'Kho không có thư mục data.');
  const a = await gh('POST', '/git/trees', { tree: topOf('data') });
  if (a.sha !== dt.sha) throw new QErr('verify', 'GitHub dựng lại thư mục data ra mã khác với bản đang có — cách ghi của mục Quản lý không còn khớp với GitHub.');
  const b = await gh('POST', '/git/trees', { tree: topOf('') });
  if (b.sha !== S.head.tree) throw new QErr('verify', 'GitHub dựng lại thư mục gốc ra mã khác với bản đang có — cách ghi của mục Quản lý không còn khớp với GitHub.');
  S.verified = S.head.sha; S.verErr = '';
}
const recOf = id => S.recs.find(r => r.LY.id === id);
const sizeOf = c => S.size[(c.dir || '').replace(/^data\//, '')] || 0;
const isSpecial = c => SPECIAL.some(k => c[k] != null);
const dirOk = c => /^data\/[^/]+$/.test(c.dir || '');

/* ---------- giao diện ---------- */
function css() {
  if (document.getElementById('qlCss')) return;
  const st = document.createElement('style'); st.id = 'qlCss';
  st.textContent = `
#qlBox{position:fixed;inset:0;z-index:2400;background:rgba(19,36,46,.5);display:flex;align-items:center;justify-content:center;padding:16px}
.ql{background:#fff;border-radius:14px;box-shadow:var(--shadow);width:min(920px,100%);height:min(90vh,860px);display:flex;flex-direction:column;overflow:hidden;font-size:14px;color:var(--ink)}
.ql-h{display:flex;align-items:center;gap:10px;padding:14px 18px 12px}
.ql-h h2{margin:0;font-size:18px;flex:1;line-height:1.25}
.ql-sub{padding:8px 18px;color:var(--mute);font-size:12.5px;display:flex;gap:6px 14px;flex-wrap:wrap;align-items:center;border-top:1px solid var(--line);border-bottom:1px solid var(--line);background:#f6f9fa}
.ql-sub b{color:var(--ink);font-weight:600}
.ql-sub .sp{flex:1}
.ql-link{border:0;background:none;color:var(--accent2);font:inherit;font-weight:600;cursor:pointer;padding:4px 0;text-decoration:underline}
.ql-tabs{display:flex;gap:6px;padding:12px 18px 0;flex:none;overflow-x:auto}
.ql-tabs button{border:1px solid var(--line);background:#fff;border-radius:999px;min-height:36px;padding:0 14px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap;color:var(--mute)}
.ql-tabs button.on{background:var(--accent2);border-color:var(--accent2);color:#fff}
.ql-body{flex:1;overflow:auto;padding:4px 18px 18px;-webkit-overflow-scrolling:touch}
.ql-body p{margin:10px 0;color:var(--mute);font-size:13px;line-height:1.5}
.ql-body ol{margin:8px 0 12px;padding-left:22px;line-height:1.55;font-size:13.5px}
.ql-body ol li{margin-bottom:7px}
.ql-g{margin:16px 0 6px;font-size:12px;font-weight:700;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
.ql-row{display:flex;align-items:center;gap:10px;padding:8px 10px 8px 12px;border:1px solid var(--line);border-radius:10px;margin-bottom:6px;background:#fff}
.ql-row.kid{margin-left:24px}
.ql-row.set{background:#f6f9fa}
.ql-row.new{border-color:#86c79d;background:#f1faf4}
.ql-row.chg{border-color:#e3c06f;background:#fffaf0}
.ql-row.del{border-style:dashed;background:#fbf3f2}
.ql-row.del .ql-m b{text-decoration:line-through;color:var(--mute)}
.ql-m{flex:1;min-width:0}
.ql-m b{font-weight:600}
.ql-m small{display:block;color:var(--mute);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
.ql-tag{display:inline-block;font-size:11px;line-height:17px;padding:0 7px;border-radius:999px;background:#e6eef2;color:#35505c;margin-left:6px;font-weight:600;vertical-align:1px}
.ql-tag.g{background:#d8f0e0;color:#14532d}.ql-tag.y{background:#fdeec8;color:#7a4b00}.ql-tag.r{background:#fadbd8;color:#8a1c1c}
.ql-btn{min-height:36px;padding:0 13px;border-radius:8px;border:1px solid var(--line);background:#fff;cursor:pointer;font:inherit;font-weight:600;white-space:nowrap;color:var(--ink);flex:none}
.ql-btn.pri{background:var(--accent2);border-color:var(--accent2);color:#fff}
.ql-btn.red{color:#b42318;border-color:#efc5c0}
.ql-btn:disabled{opacity:.45;cursor:default}
.ql-pend{margin:12px 0 2px;padding:10px 12px;border-radius:10px;background:#fff7e6;border:1px solid #f0d9a3;font-size:13px}
.ql-pend b{display:block;margin-bottom:4px}
.ql-pend div{display:flex;gap:8px;align-items:center;padding:2px 0}
.ql-pend div span{flex:1;min-width:0}
.ql-f{border-top:1px solid var(--line);padding:10px 18px;display:flex;gap:10px;align-items:center;background:#f6f9fa;flex:none}
.ql-f .st{flex:1;min-width:0;font-size:13px;color:var(--mute)}
.ql-note{padding:9px 12px;border-radius:9px;background:#eef5f8;color:#274754;font-size:13px;line-height:1.5;margin:10px 0}
.ql-note.warn{background:#fff4e0;color:#7a4b00}.ql-note.ok{background:#e7f4ec;color:#14532d}.ql-note.err{background:#fdecec;color:#8a1c1c}
.ql-tok{display:flex;gap:8px;margin:6px 0}
.ql-tok input{flex:1;height:42px;border:1px solid var(--line);border-radius:8px;padding:0 10px;font:15px ui-monospace,Menlo,Consolas,monospace;min-width:0}
.ql-ck{display:flex!important;align-items:center;gap:8px;font-weight:500!important;margin:12px 0 4px!important;cursor:pointer}
.ql-ck input{width:18px;height:18px;flex:none}
.ql-2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
.modal input[type=number].qli,.modal input[type=password].qli{width:100%;height:40px;border:1px solid var(--line);border-radius:8px;padding:0 10px;background:#fff;font-size:16px}
.modal details.qld{margin-top:12px;border-top:1px solid var(--line);padding-top:8px}
.modal details.qld summary{cursor:pointer;font-weight:600;font-size:13px;color:var(--accent2);padding:4px 0}
.modal .qlhint{font-size:12px;color:var(--mute);margin:3px 0 0}
.modal .row2 .lft{margin-right:auto}
#dlgBox:has(#qlForm),#dlgBox:has(.ql-pick){width:min(580px,100%)}
.ql-pick{display:flex;gap:10px;align-items:flex-start;padding:9px 10px;border:1px solid var(--line);border-radius:9px;margin:6px 0;cursor:pointer}
.ql-pick input{margin-top:3px;width:17px;height:17px;flex:none}
.ql-pick small{display:block;color:var(--mute);font-size:12px}
.ql-empty{text-align:center;padding:28px 10px;color:var(--mute)}
@media (max-width:760px){
  #qlBox{padding:0}.ql{width:100%;height:100%;border-radius:0}
  .ql-h{padding:12px 14px 10px}.ql-sub,.ql-f{padding-left:14px;padding-right:14px}.ql-tabs{padding:10px 14px 0}.ql-body{padding:4px 14px 16px}
  .ql-row.set{flex-wrap:wrap}.ql-row.set .ql-m{flex-basis:100%}.ql-row.kid{margin-left:12px}.ql-2{grid-template-columns:1fr}
  .ql-btn{min-height:40px}.ql-f{flex-wrap:wrap}.ql-f .st{flex-basis:100%}.ql-tabs button{padding:0 12px;font-size:13.5px}.ql-m small{white-space:normal}
}`;
  document.head.appendChild(st);
}
function shell(body, foot) {
  S.el.innerHTML = `<div class="ql" role="dialog" aria-modal="true" aria-label="Quản lý lớp gốc"><div class="ql-h"><h2>Quản lý lớp gốc</h2><button class="ql-btn" data-q="close">Đóng</button></div>${body}${foot || ''}</div>`;
}
function close() {
  if (S.busy) { A.toast('Đang ghi lên kho, chờ xong rồi đóng.'); return; }
  if (S.el) { S.el.remove(); S.el = null; }
  document.removeEventListener('keydown', onKey);
  if (S.ops.length) A.toast('Còn ' + S.ops.length + ' thay đổi chưa đăng. Mở lại mục Quản lý (chưa tải lại trang) để đăng tiếp.', 6000);
  try { if (/(^|[#&])quanly(=|&|$)/.test(location.hash.replace(/^#/, ''))) history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* giữ nguyên địa chỉ */ }
  if (A.onState) A.onState();
}
function onKey(e) { if (e.key === 'Escape' && S.el && !document.querySelector('#dlg.on')) close(); }
const waitBox = msg => shell(`<div class="ql-body"><div class="ql-empty">${E(msg)}</div></div>`);
function errBox(e) {
  console.error(e);
  shell(`<div class="ql-body"><div class="ql-note err" style="margin-top:16px">${E(e.message || String(e))}</div><p><button class="ql-btn pri" data-q="reload">Thử lại</button> <button class="ql-btn" data-q="forget">Nhập mã truy cập khác</button></p></div>`);
}

/* ---------- màn hình kết nối (nhập mã truy cập GitHub) ---------- */
function tokenUrl() {
  const q = new URLSearchParams({ name: 'Quan ly Tra cuu QH', description: 'Muc Quan ly lop goc cua trang Tra cuu quy hoach (chi kho ' + S.gh.repo + ')', target_name: S.gh.owner, expires_in: '366', contents: 'write' });
  return 'https://github.com/settings/personal-access-tokens/new?' + q.toString();
}
function connectBox(msg) {
  shell(`<div class="ql-body">
    <p style="margin-top:14px">Mục này ghi thay đổi thẳng vào kho GitHub <b>${E(S.gh.owner + '/' + S.gh.repo)}</b> của anh, nên cần một <b>mã truy cập</b> do GitHub cấp riêng cho anh. Chỉ phải làm một lần trên mỗi máy.</p>
    ${msg ? `<div class="ql-note err">${E(msg)}</div>` : ''}
    <ol>
      <li>Bấm <a class="ql-link" href="${E(tokenUrl())}" target="_blank" rel="noopener">Mở trang tạo mã trên GitHub</a> (đăng nhập tài khoản <b>${E(S.gh.owner)}</b> nếu được hỏi). Tên mã, hạn 1 năm và quyền <b>Contents: Read and write</b> đã điền sẵn.</li>
      <li>Ở mục <b>Repository access</b> chọn <b>Only select repositories</b>, rồi chọn kho <b>${E(S.gh.repo)}</b>.</li>
      <li>Kéo xuống cuối bấm <b>Generate token</b>, bấm biểu tượng chép để chép mã (bắt đầu bằng <code>github_pat_</code>).</li>
      <li>Dán mã vào ô dưới rồi bấm Kết nối.</li>
    </ol>
    <div class="ql-tok"><input type="password" id="qlTok" autocomplete="off" spellcheck="false" placeholder="github_pat_…" aria-label="Mã truy cập GitHub"><button class="ql-btn pri" data-q="connect">Kết nối</button></div>
    <label class="ql-ck" style="font-size:13px"><input type="checkbox" id="qlKeep" checked> Ghi nhớ mã trên máy này (máy dùng chung thì bỏ dấu này)</label>
    <div class="ql-note">Mã chỉ nằm trong trình duyệt của máy này và chỉ gửi tới GitHub (api.github.com). Đừng gửi mã cho ai. Lỡ lộ mã hoặc mất máy: vào GitHub → Settings → Developer settings → Fine-grained tokens, xóa mã đó đi rồi tạo mã mới.</div>
  </div>`);
  const i = S.el.querySelector('#qlTok'); if (i) { i.focus(); i.addEventListener('keydown', e => { if (e.key === 'Enter') act('connect', {}); }); }
}
async function connect(token, keep) {
  S.gh.token = token;
  const repo = await gh('GET', '');   // mã sai thì báo 401 ngay ở đây
  if (repo && repo.default_branch && !(window.__QH_GH && window.__QH_GH.branch)) S.gh.branch = repo.default_branch;
  // thử ghi thật: tạo một tệp rời (không thuộc lần ghi nào, không hiện ở đâu, GitHub tự dọn) — chắc chắn mã có quyền ghi vào đúng kho này
  await gh('POST', '/git/blobs', { content: 'kiem tra quyen ghi ' + new Date().toISOString(), encoding: 'utf-8' });
  tokSet(token, keep); A.store.set('adm', 1); if (A.onState) A.onState();
}

/* ---------- màn hình chính ---------- */
function unitsOf(cat) {   // thứ tự như bảng lớp của người xem (chưa tự kéo): z lớn ở trên, cùng z thì lớp ghi sau ở trên
  const ids = new Set(cat.layers.map(c => c.id)), sets = new Map((cat.sets || []).map(s => [s.id, s])), seen = new Set(), U = [];
  cat.layers.slice().reverse().forEach((c, i) => {
    if (c.parent && ids.has(c.parent)) return;
    const s = c.set && sets.get(c.set), key = s ? 'S:' + s.id : c.id; if (seen.has(key)) return; seen.add(key);
    const mem = s ? s.members.map(id => cat.layers.find(x => x.id === id)).filter(Boolean) : null;
    U.push({ key, s, c, mem, g: (s && s.group) || c.group || 'Lớp quy hoạch', z: s ? Math.max(0, ...mem.map(m => m.z || 0)) : (c.z || 0), i });
  });
  U.sort((a, b) => (b.z - a.z) || (a.i - b.i));
  const G = [], by = {}; for (const u of U) { if (!by[u.g]) G.push(by[u.g] = { g: u.g, units: [] }); by[u.g].units.push(u); }
  return G;
}
function rowHtml(c, st, kid) {
  const kind = c.kind === 'cad' ? 'CAD' : 'Ảnh', sz = st === 'new' ? 0 : sizeOf(c);
  const tags = (st === 'new' ? '<span class="ql-tag g">mới, chưa đăng</span>' : '') + (st === 'rep' ? '<span class="ql-tag y">thay bản vẽ, chưa đăng</span>' : '') + (st === 'chg' ? '<span class="ql-tag y">đã sửa, chưa đăng</span>' : '')
    + (st === 'del' ? '<span class="ql-tag r">sẽ gỡ</span>' : '') + (c.off ? '<span class="ql-tag">đang tạm ẩn</span>' : '');
  const info = [kind, c.visible === false ? 'tắt sẵn' : 'bật sẵn', sz ? mb(sz) : '', c.ql && c.ql.t ? 'đăng từ mục Quản lý ' + new Date(c.ql.t * 1000).toLocaleDateString('vi-VN') : ''].filter(Boolean).join(' · ');
  return `<div class="ql-row ${kid ? 'kid ' : ''}${st === 'new' ? 'new' : st === 'del' ? 'del' : st ? 'chg' : ''}" data-id="${E(c.id)}"><div class="ql-m"><b>${E(kid && c.short ? c.short : c.name)}</b>${tags}<small>${E(c.sub ? c.sub + ' · ' : '')}${E(info)}</small></div>
    ${st === 'del' ? `<button class="ql-btn" data-q="undel" data-id="${E(c.id)}">Bỏ gỡ</button>` : `<button class="ql-btn" data-q="edit" data-id="${E(c.id)}">Sửa</button>`}</div>`;
}
function tabLop(cat) {
  const st = id => S.ops.some(o => o.t === 'add' && o.id === id) ? 'new' : S.ops.some(o => o.t === 'rep' && o.id === id) ? 'rep' : S.ops.some(o => o.t === 'edit' && o.id === id) ? 'chg' : '';
  const gone = S.cat0.layers.filter(c => S.ops.some(o => o.t === 'del' && o.id === c.id));
  let h = '';
  for (const G of unitsOf(cat)) {
    h += `<div class="ql-g">${E(G.g)}</div>`;
    for (const u of G.units) {
      if (u.s) {
        const open = S.openSets.has(u.s.id), chg = S.ops.some(o => o.t === 'eset' && o.sid === u.s.id);
        h += `<div class="ql-row set ${chg ? 'chg' : ''}"><div class="ql-m"><b>${E(u.s.name)}</b><span class="ql-tag">bộ ${u.mem.length} lớp</span>${chg ? '<span class="ql-tag y">đã sửa, chưa đăng</span>' : ''}<small>${E(u.s.sub || '')}</small></div>
          <button class="ql-btn" data-q="eset" data-id="${E(u.s.id)}">Sửa bộ</button><button class="ql-btn" data-q="tog" data-id="${E(u.s.id)}" aria-expanded="${open}">${open ? 'Thu gọn' : 'Xem ' + u.mem.length + ' lớp'}</button></div>`;
        if (open) h += u.mem.map(m => rowHtml(m, st(m.id), true)).join('');
      } else {
        h += rowHtml(u.c, st(u.c.id), false);
        h += cat.layers.filter(k => k.parent === u.c.id).map(k => rowHtml(k, st(k.id), true)).join('');
      }
    }
  }
  if (gone.length) h += `<div class="ql-g">Sẽ gỡ khi đăng</div>` + gone.map(c => rowHtml(c, 'del', false)).join('');
  return h;
}
function tabThem() {
  const pubd = A.store.get('qlpub', {}) || {};
  let h = `<p>Lớp đăng lên lấy từ các lớp anh đã <b>thêm thử trên máy này</b> — trên trang hiện đúng như anh đang thấy. Chưa có bản vẽ cần đăng: bấm Đóng, dùng nút <b>Thêm lớp KMZ, KML, DXF, DWG</b> (hoặc Dán bảng tọa độ) để thêm và xem thử, rồi mở lại mục này.</p>`;
  if (!S.recs.length) return h + `<div class="ql-empty">Máy này chưa có lớp thêm nào.</div>`;
  for (const { LY, rec } of S.recs) {
    const vec = LY.kind === 'vector', ok = vec && rec && rec.header && rec.buf, wait = S.ops.find(o => (o.t === 'add' || o.t === 'rep') && o.recId === LY.id), p = pubd[LY.id];
    const info = !vec ? 'Lớp ảnh — chưa đăng được từ đây' : !ok ? 'Trình duyệt chưa lưu được lớp này nên không đăng được' : `${nf(rec.header.nP, 0)} vùng · ${nf(rec.header.nL, 0)} đường · ${nf((rec.header.texts || []).length, 0)} chữ · khoảng ${mb(rec.buf.byteLength * 0.6)}`;
    h += `<div class="ql-row ${wait ? 'new' : ''}"><div class="ql-m"><b>${E(LY.name)}</b>${wait ? `<span class="ql-tag g">${wait.t === 'add' ? 'chờ đăng' : 'chờ thay cho lớp khác'}</span>` : p ? `<span class="ql-tag">đã đăng ${E(new Date(p.t * 1000).toLocaleDateString('vi-VN'))}</span>` : ''}<small>${E((rec && rec.src ? rec.src + ' · ' : '') + info)}</small></div>
      <button class="ql-btn ${ok && !wait ? 'pri' : ''}" data-q="pub" data-id="${E(LY.id)}" ${ok && !wait ? '' : 'disabled'}>Đăng lớp này</button></div>`;
  }
  return h + `<p>Muốn <b>thay bản vẽ</b> của một lớp đang có trên trang: sang thẻ “Lớp trên trang”, bấm Sửa ở lớp đó rồi chọn Thay bản vẽ.</p>`;
}
function tabSu() {
  if (!S.hist) { gh('GET', '/commits?sha=' + encodeURIComponent(S.gh.branch) + '&per_page=12').then(L => { S.hist = L || []; if (S.tab === 'su') render(); }, e => { S.hist = []; A.toast(e.message, 6000); }); return `<div class="ql-empty">Đang đọc lịch sử…</div>`; }
  const mine = S.head.msg.startsWith(TAG), can = mine && S.head.parents.length === 1 && !S.ops.length;
  let h = `<p>Mỗi lần bấm “Đăng lên trang” là một lần ghi vào kho. Lần ghi gần nhất do mục Quản lý thực hiện có thể hoàn tác: trang trở lại đúng như trước lần ghi đó (lớp đã gỡ được khôi phục, lớp vừa đăng biến mất).</p>
    <p><button class="ql-btn ${can ? 'red' : ''}" data-q="undo" ${can ? '' : 'disabled'}>Hoàn tác lần ghi gần nhất</button> ${mine ? (S.ops.length ? '<small>Đăng hoặc bỏ các thay đổi đang chờ trước đã.</small>' : '') : '<small>Lần ghi gần nhất không phải do mục Quản lý thực hiện (dựng bằng công cụ) nên không hoàn tác ở đây.</small>'}</p><div class="ql-g">Các lần ghi gần đây</div>`;
  for (const c of S.hist) { const m = (c.commit && c.commit.message || '').split('\n')[0], who = c.commit && c.commit.committer; h += `<div class="ql-row"><div class="ql-m"><b>${E(m)}</b><small>${E(dmy(who && who.date))}${c.sha === S.head.sha ? ' · đang là bản trên kho' : ''}</small></div></div>`; }
  return h;
}
function render() {
  if (!S.el) return;
  const { cat, bad } = catNow();
  if (bad.length) { S.ops = S.ops.filter(o => !bad.includes(o)); A.toast('Bỏ ' + bad.length + ' thay đổi không còn áp dụng được (lớp đã đổi trên kho).', 6000); }
  const nL = S.recs.filter(r => r.LY.kind === 'vector' && r.rec).length, sc = S.el.querySelector('.ql-body'), top = sc ? sc.scrollTop : 0;
  const dep = S.deploy ? (S.deploy.done ? `<div class="ql-note ok">Trang đã cập nhật xong. <button class="ql-link" data-q="refresh">Tải lại trang để xem</button>${S.deploy.nPut ? '<br>Bản thêm thử vẫn nằm ở nhóm “Lớp đã thêm” trên máy anh; không cần nữa thì bấm Xóa ở lớp đó.' : ''}</div>` : S.deploy.late ? `<div class="ql-note warn">Đã ghi lên kho nhưng trang chưa đổi sau ${S.deploy.min} phút. GitHub đôi khi dựng chậm — lát nữa anh tải lại trang; nếu sau 15 phút vẫn chưa thấy thì báo em.</div>`
    : `<div class="ql-note">Đã ghi lên kho lúc ${E(S.deploy.at)}. GitHub đang dựng lại trang (thường 1–3 phút) — em tự theo dõi và báo ở đây khi xong. Anh có thể làm việc khác.</div>`) : '';
  const ver = S.verErr ? `<div class="ql-note err"><b>Chưa nên đăng.</b> Kiểm tra ghi thử lên kho không đạt: ${E(S.verErr)} Trang không bị ảnh hưởng gì; anh báo lại Claude (dự án Tool) để xem.</div>` : '';
  const pend = S.ops.length ? `<div class="ql-pend"><b>Thay đổi chưa đăng (${S.ops.length})</b>${S.ops.map((o, i) => `<div><span>• ${E(opText(o, cat))}</span>${o.t === 'nset' ? '' : `<button class="ql-link" data-q="unop" data-i="${i}">bỏ</button>`}</div>`).join('')}</div>` : '';
  const body = S.tab === 'them' ? tabThem() : S.tab === 'su' ? tabSu() : tabLop(cat);
  shell(`<div class="ql-sub"><span>Kho <b>${E(S.gh.owner + '/' + S.gh.repo)}</b></span><span>${cat.layers.length} lớp</span>${S.whole ? `<span>Dung lượng trang <b>${mb(S.total)}</b> / 1.000 MB</span>` : ''}<span class="sp"></span><button class="ql-link" data-q="forget">Quên mã trên máy này</button></div>
    <div class="ql-tabs" role="tablist"><button data-q="tab" data-id="lop" class="${S.tab === 'lop' ? 'on' : ''}">Lớp trên trang</button><button data-q="tab" data-id="them" class="${S.tab === 'them' ? 'on' : ''}">Đăng lớp mới${nL ? ' (' + nL + ')' : ''}</button><button data-q="tab" data-id="su" class="${S.tab === 'su' ? 'on' : ''}">Lịch sử</button></div>
    <div class="ql-body">${ver}${dep}${pend}${body}</div>`,
    `<div class="ql-f"><div class="st">${S.ops.length ? 'Các thay đổi chỉ lên trang khi anh bấm Đăng. Nên gom đủ rồi đăng một lần.' : 'Chưa có thay đổi nào chờ đăng.'}</div><button class="ql-btn" data-q="clear" ${S.ops.length ? '' : 'disabled'}>Bỏ hết</button><button class="ql-btn pri" data-q="go" ${S.ops.length ? '' : 'disabled'}>Đăng lên trang${S.ops.length ? ' (' + S.ops.length + ')' : ''}</button></div>`);
  const b2 = S.el.querySelector('.ql-body'); if (b2) b2.scrollTop = top;
}

/* ---------- biểu mẫu sửa / đăng một lớp ---------- */
const HATCH = [['', 'Theo mặc định của trang'], ['cad', 'Như CAD'], ['mix', 'Tô nhạt + nét'], ['fill', 'Tô kín']];
function legends(cat) {   // các chú giải (ảnh tờ chú giải) đang có trên trang, gọi theo tên lớp đầu tiên dùng nó
  const M = new Map(); for (const c of cat.layers) if (c.legend && !M.has(c.legend)) M.set(c.legend, { legend: c.legend, lkey: c.lkey, legname: c.legname, from: c.name });
  return [...M.values()];
}
function hiddenOf(LY) { return LY && LY.vd && LY.vd.layers ? LY.vd.layers.filter(l => LY.vd.hidden[l.i]).map(l => l.n) : null; }
/* mode: 'add' (đăng lớp mới từ bản thêm thử) | 'edit' (lớp đang có). Trả về { entry } / { patch } / { act: 'del' | 'rep' } hoặc null. */
async function layerForm(mode, c, cat, extra) {
  const groups = [...new Set(cat.layers.map(x => x.group).concat((cat.sets || []).map(s => s.group)).filter(Boolean))], sets = cat.sets || [], legs = legends(cat);
  const parents = cat.layers.filter(x => x.id !== c.id && !x.set && !x.parent && x.kind === 'cad');
  const special = mode === 'edit' && isSpecial(c), cad = c.kind === 'cad', op = c.opacity == null ? '' : String(Math.round(c.opacity * 100));
  const live = mode === 'edit' ? A.layers.find(l => l.id === c.id && l.kind === 'vector') : null, liveHid = hiddenOf(live), canHid = cad && !c.ovr && liveHid;
  const hidN = (c.hid || []).length, legCur = legs.findIndex(l => l.legend === c.legend);
  const html = `<div id="qlForm"><h3>${mode === 'add' ? 'Đăng lớp mới' : 'Sửa lớp “' + E(c.name) + '”'}</h3>
    ${mode === 'add' ? `<p>Từ bản thêm thử: <b>${E(extra.src)}</b>. Điền xong bấm Thêm vào danh sách chờ; lớp chỉ lên trang khi anh bấm “Đăng lên trang”.</p>` : ''}
    <label for="qlN">Tên lớp</label><input type="text" id="qlN" value="${E(c.name || '')}" maxlength="80">
    <label for="qlS">Dòng mô tả dưới tên</label><input type="text" id="qlS" value="${E(c.sub || '')}" maxlength="140" placeholder="vd: QH phân khu tỷ lệ 1/2000 · CAD 12/2026">
    <div class="ql-2"><div><label for="qlSet">Thuộc bộ lớp</label><select id="qlSet"><option value="">Lớp riêng (không thuộc bộ)</option>${sets.map(s => `<option value="${E(s.id)}" ${c.set === s.id ? 'selected' : ''}>${E(s.name)}</option>`).join('')}<option value="__new">Tạo bộ mới…</option></select></div>
      <div id="qlGw"><label for="qlG">Nhóm trong bảng lớp</label><select id="qlG">${groups.map(g => `<option ${c.group === g ? 'selected' : ''}>${E(g)}</option>`).join('')}<option value="__new">Nhóm mới…</option></select></div></div>
    <div id="qlNs" hidden><div class="ql-2"><div><label for="qlNsN">Tên bộ mới</label><input type="text" id="qlNsN" maxlength="60" placeholder="vd: QHCT đang xin ý kiến"></div><div><label for="qlNsU">Mỗi lớp trong bộ gọi là</label><input type="text" id="qlNsU" maxlength="20" value="Khu"></div></div>
      <label for="qlNsL">Xếp vào nhóm “Quy hoạch theo cực”</label><select id="qlNsL"><option value="">Không, bộ đứng riêng</option><option value="qhc">Có, là QHC xã</option><option value="qhpk">Có, là phân khu</option></select></div>
    <div id="qlGnw" hidden><label for="qlGn">Tên nhóm mới</label><input type="text" id="qlGn" maxlength="50"></div>
    <div id="qlCw"><label for="qlC">Thuộc cực</label><select id="qlC"><option value="">Chưa xếp cực</option>${A.CUC.map(([k, n]) => `<option value="${k}" ${c.cuc === k ? 'selected' : ''}>${E(n)}</option>`).join('')}</select></div>
    <div id="qlShw"><label for="qlSh">Tên ngắn (hiện trong bộ / dưới lớp mẹ)</label><input type="text" id="qlSh" value="${E(c.short || '')}" maxlength="40"></div>
    <label class="ql-ck"><input type="checkbox" id="qlV" ${c.visible === false ? '' : 'checked'}> Bật sẵn khi người xem mở trang</label>
    ${mode === 'add' && extra.heavy ? `<p class="qlhint">Lớp này khá nặng (${E(extra.heavy)}): bật sẵn sẽ làm mọi người mở trang chậm hơn, nên để tắt sẵn.</p>` : ''}
    <details class="qld"><summary>Tùy chọn khác</summary>
      <div class="ql-2"><div><label for="qlO">Độ đậm mặc định (%)</label><input type="number" class="qli" id="qlO" min="10" max="100" step="5" value="${E(op)}" placeholder="85"></div>
        <div><label for="qlZ">Thứ tự vẽ</label><input type="number" class="qli" id="qlZ" min="1" max="99" step="1" value="${E(c.z == null ? '' : c.z)}"></div></div>
      <p class="qlhint">Thứ tự vẽ: số lớn nằm đè lên trên (QHTT mới nhất là 6, ranh giới xã là 9).</p>
      ${cad ? `<label for="qlH">Kiểu hatch mặc định</label><select id="qlH">${HATCH.map(([v, t]) => `<option value="${v}" ${(c.hatch || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
      <label for="qlL">Chú giải</label><select id="qlL"><option value="-1">Không có</option>${legs.map((l, i) => `<option value="${i}" ${i === legCur ? 'selected' : ''}>Dùng chung chú giải của “${E(l.from)}”</option>`).join('')}</select>
      ${cad ? `<div id="qlPw"><label for="qlP">Là lớp con của</label><select id="qlP"><option value="">Không</option>${parents.map(p => `<option value="${E(p.id)}" ${c.parent === p.id ? 'selected' : ''}>${E(p.name)}</option>`).join('')}</select></div>` : ''}
      ${mode === 'add' ? `<label for="qlId">Mã lớp (chữ thường không dấu, số, gạch dưới)</label><input type="text" id="qlId" value="${E(c.id)}" maxlength="30" autocomplete="off" spellcheck="false">` : ''}
      ${mode === 'add' && extra.hid && extra.hid.length ? `<label class="ql-ck"><input type="checkbox" id="qlHid" checked> Giữ ${extra.hid.length} lớp CAD anh đang tắt ở trạng thái tắt sẵn</label>` : ''}
      ${mode === 'edit' && canHid ? `<label class="ql-ck"><input type="checkbox" id="qlHid"> Lấy trạng thái bật/tắt lớp CAD đang xem trên máy này làm mặc định cho mọi người (${liveHid.length} lớp đang tắt${hidN ? ', hiện mặc định tắt ' + hidN : ''})</label>` : ''}
      ${mode === 'edit' ? `<label class="ql-ck"><input type="checkbox" id="qlOff" ${c.off ? 'checked' : ''}> Tạm ẩn lớp khỏi trang (giữ nguyên dữ liệu, bỏ dấu là hiện lại)</label>` : ''}
    </details>
    <p class="ptinfo err" id="qlE" hidden></p>
    <div class="row2 stick">${mode === 'edit' ? `<button class="lft" data-k="del" style="color:#b42318">Gỡ lớp…</button>${cad ? `<button data-k="rep">Thay bản vẽ…</button>` : ''}` : ''}<button data-r="x">Hủy</button><button class="pri" data-k="ok">${mode === 'add' ? 'Thêm vào danh sách chờ' : 'Lưu'}</button></div></div>`;
  return A.dialog(html, { mount(box0, done) {
    const box = box0.querySelector('#qlForm'), q = s => box.querySelector(s);
    const byCuc = sid => sid === '__new' ? !!q('#qlNsL').value : sets.some(s => s.id === sid && s.loai);
    const sync = e => {
      const sv = q('#qlSet').value, inSet = !!sv, par = q('#qlP') ? q('#qlP').value : '';
      q('#qlNs').hidden = sv !== '__new'; q('#qlGw').style.visibility = inSet && sv !== '__new' ? 'hidden' : ''; q('#qlGnw').hidden = q('#qlG').value !== '__new' || (inSet && sv !== '__new');
      if (q('#qlPw')) q('#qlPw').hidden = inSet; q('#qlShw').hidden = !(inSet || par);
      // bộ QHC xã, QHPK (loai) xếp theo cực: vừa mở hoặc vừa đổi bộ thì chọn sẵn cực (cực cũ của lớp, hoặc cực chung của các lớp trong bộ)
      q('#qlCw').hidden = !byCuc(sv);
      if (!e || e.target.id === 'qlSet') { const m = [...new Set(cat.layers.filter(x => x.set === sv).map(x => x.cuc))]; q('#qlC').value = (sv === c.set && c.cuc) || (m.length === 1 && m[0]) || ''; }
    };
    box.addEventListener('change', sync); sync();
    const fail = m => { const e = q('#qlE'); e.textContent = m; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      if (b.dataset.k !== 'ok') { done({ act: b.dataset.k }); return; }
      const name = q('#qlN').value.trim(), sv = q('#qlSet').value, v = {};
      if (!name) return fail('Chưa có tên lớp.');
      v.name = name; v.sub = q('#qlS').value.trim() || null; v.visible = q('#qlV').checked ? null : false;
      const o = q('#qlO').value.trim(), z = q('#qlZ').value.trim();
      if (o && !(+o >= 10 && +o <= 100)) return fail('Độ đậm từ 10 đến 100.');
      if (z && !(+z >= 1 && +z <= 99 && Number.isInteger(+z))) return fail('Thứ tự vẽ là số nguyên từ 1 đến 99.');
      v.opacity = o ? Math.round(+o) / 100 : null; if (z) v.z = +z;
      if (q('#qlH')) v.hatch = q('#qlH').value || null;
      const li = +q('#qlL').value, lg = li >= 0 ? legs[li] : null;
      if (li !== legCur) { v.legend = lg ? lg.legend : null; v.lkey = lg && lg.lkey ? lg.lkey : null; v.legname = lg && lg.legname ? lg.legname : null; }   // không đổi lựa chọn thì giữ nguyên các trường chú giải của lớp
      let nset = null;
      if (sv === '__new') {
        const sn = q('#qlNsN').value.trim(), su = q('#qlNsU').value.trim() || 'Khu', g = q('#qlG').value === '__new' ? q('#qlGn').value.trim() : q('#qlG').value;
        if (!sn) return fail('Chưa có tên bộ mới.'); if (!g) return fail('Chưa có tên nhóm.');
        let sid = slug(sn); while ((cat.sets || []).some(s => s.id === sid) || cat.layers.some(x => x.id === sid)) sid += '_2';
        nset = { id: sid, name: sn, group: g, unit: su, sub: '1 ' + su.toLowerCase() + ' · CAD' }; if (byCuc(sv)) nset.loai = q('#qlNsL').value; v.set = sid; v.parent = null;
      } else if (sv) { v.set = sv; v.parent = null; }
      else {
        v.set = null; const g = q('#qlG').value === '__new' ? q('#qlGn').value.trim() : q('#qlG').value; if (!g) return fail('Chưa có tên nhóm.'); v.group = g;
        if (q('#qlP')) v.parent = q('#qlP').value || null;
      }
      v.cuc = byCuc(sv) && q('#qlC').value || null;
      const sh = q('#qlSh').value.trim();
      if (v.set || v.parent) { if (!sh) return fail('Lớp trong bộ (hoặc lớp con) cần tên ngắn.'); v.short = sh; } else v.short = null;
      if (q('#qlOff')) v.off = q('#qlOff').checked ? true : null;
      if (q('#qlHid') && q('#qlHid').checked) v.hid = mode === 'add' ? extra.hid.slice() : (liveHid.length ? liveHid.slice() : null);
      if (mode === 'add') {
        const id = q('#qlId').value.trim();
        if (!/^[a-z][a-z0-9_]{1,29}$/.test(id)) return fail('Mã lớp: bắt đầu bằng chữ cái, chỉ gồm chữ thường không dấu, số, gạch dưới (2–30 ký tự).');
        if (cat.layers.some(x => x.id === id) || (cat.sets || []).some(s => s.id === id)) return fail('Mã lớp “' + id + '” đã có, đổi mã khác.');
        if (S.tree.some(e => e.path === 'data/' + id || e.path === 'data/' + id + '.bin')) return fail('Trong kho đã có dữ liệu tên “' + id + '”, đổi mã khác.');
        v.id = id;
      }
      done({ v, nset, special });
    });
  } });
}
async function setForm(s, cat) {
  const groups = [...new Set(cat.layers.map(x => x.group).concat((cat.sets || []).map(x => x.group)).filter(Boolean))];
  return A.dialog(`<h3>Sửa bộ lớp “${E(s.name)}”</h3>
    <label for="qsN">Tên bộ</label><input type="text" id="qsN" value="${E(s.name)}" maxlength="60">
    <label for="qsS">Dòng mô tả</label><input type="text" id="qsS" value="${E(s.sub || '')}" maxlength="120">
    <div class="ql-2"><div${s.loai ? ' hidden' : ''}><label for="qsG">Nhóm trong bảng lớp</label><select id="qsG">${groups.map(g => `<option ${s.group === g ? 'selected' : ''}>${E(g)}</option>`).join('')}</select></div><div><label for="qsU">Mỗi lớp trong bộ gọi là</label><input type="text" id="qsU" value="${E(s.unit || '')}" maxlength="20"></div></div>
    <p class="qlhint">${s.loai ? `Bộ này nằm trong nhóm “Quy hoạch theo cực”${s.loai === 'qhc' ? ', gộp chung vào thẻ “QHC xã”; tên bộ chỉ hiện ở mục Quản lý' : ''}. ` : ''}Thêm lớp vào bộ: đăng lớp mới và chọn bộ này. Bớt lớp: bấm Sửa ở từng lớp rồi Gỡ, hoặc chuyển lớp đó thành lớp riêng.</p>
    <div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Lưu</button></div>`,
    { value: () => ({ name: document.getElementById('qsN').value.trim() || s.name, sub: document.getElementById('qsS').value.trim(), group: document.getElementById('qsG').value || s.group, unit: document.getElementById('qsU').value.trim() || s.unit }) });
}
// chọn bản thêm thử để thay cho bản vẽ của một lớp đang có
async function pickRec(c) {
  const L = S.recs.filter(r => r.LY.kind === 'vector' && r.rec && r.rec.header && r.rec.buf);
  if (!L.length) { await A.dialog(`<h3>Thay bản vẽ lớp “${E(c.name)}”</h3><p>Máy này chưa có bản vẽ thêm thử nào. Bấm Đóng ở mục Quản lý, dùng nút <b>Thêm lớp KMZ, KML, DXF, DWG</b> để thêm bản vẽ mới và xem thử, rồi quay lại đây.</p><div class="row2"><button class="pri" data-r="x">Đã hiểu</button></div>`); return null; }
  return A.dialog(`<h3>Thay bản vẽ lớp “${E(c.name)}”</h3><p>Chọn bản vẽ đã thêm thử trên máy này. Tên, nhóm, bộ, thứ tự, chú giải của lớp giữ nguyên; chỉ thay nội dung bản vẽ.</p>
    ${L.map((r, i) => `<label class="ql-pick"><input type="radio" name="qlR" value="${E(r.LY.id)}" ${i ? '' : 'checked'}><span><b>${E(r.LY.name)}</b><small>${E((r.rec.src || '') + ' · ' + nf(r.rec.header.nP, 0) + ' vùng · ' + nf(r.rec.header.nL, 0) + ' đường')}</small></span></label>`).join('')}
    <div class="ql-note warn">Bản thay là bản vẽ nguyên trạng như anh đang xem thử: không cắt theo ranh, không tách triện, không có ảnh tổng quan (phóng xa tải chậm hơn chút). Lớp CAD anh đang tắt ở bản thử sẽ tắt sẵn trên trang.</div>
    <div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Chọn bản này</button></div>`,
    { value: () => { const r = document.querySelector('#dlgBox input[name=qlR]:checked'); return r ? r.value : null; } });
}
const crsOf = rec => rec.crs && JSON.stringify(rec.crs) !== JSON.stringify(A.HN) ? clone(rec.crs) : null;
const qlMark = rec => ({ t: Math.floor(Date.now() / 1000), src: String(rec.src || rec.name || '').slice(0, 80) });

/* ---------- các thao tác ---------- */
async function doEdit(id) {
  const { cat } = catNow(), c = cat.layers.find(x => x.id === id); if (!c) return;
  const r = await layerForm('edit', c, cat, {}); if (!r) return;
  if (r.act === 'del') return doDel(c, cat);
  if (r.act === 'rep') {
    if (S.ops.some(o => o.t === 'add' && o.id === id)) { A.toast('Lớp này còn chờ đăng. Muốn dùng bản vẽ khác: bỏ thay đổi này rồi đăng bản kia.', 6000); return; }
    return doRep(c);
  }
  const p = {}, v = r.v;
  for (const k in v) {
    const a = v[k] == null ? null : v[k], b = c[k] == null ? null : c[k];
    if (k === 'visible' && (a !== false) === (b !== false)) continue;   // không ghi "visible" = bật sẵn
    if (JSON.stringify(a) !== JSON.stringify(b)) p[k] = a;
  }
  if (v.set) delete p.group;   // nhóm của lớp trong bộ theo nhóm của bộ
  if (r.nset) opPush({ t: 'nset', set: r.nset });
  if (Object.keys(p).length) opPush({ t: 'edit', id, patch: p });
  render();
}
async function doDel(c, cat) {
  const kids = cat.layers.filter(x => x.parent === c.id).length, sp = isSpecial(c) || c.kind !== 'cad';
  const ok = await A.dialog(`<h3>Gỡ lớp “${E(c.name)}”?</h3><p>Lớp và dữ liệu của lớp (${mb(sizeOf(c))}) sẽ bị gỡ khỏi trang của mọi người khi anh bấm “Đăng lên trang”.</p>
    ${sp ? `<div class="ql-note warn">Đây là lớp dựng bằng công cụ đầy đủ (ảnh quét, chú giải vẽ từ CAD, thiết lập riêng…). Gỡ rồi muốn có lại phải dựng lại bằng công cụ, mục Quản lý không tự làm lại được — trừ khi hoàn tác ngay lần ghi đó.</div>` : ''}
    ${kids ? `<p>${kids} lớp con của lớp này sẽ thành lớp riêng.</p>` : ''}<p>Chỉ muốn ẩn tạm: bấm Hủy rồi chọn “Tạm ẩn lớp khỏi trang” trong Tùy chọn khác.</p>
    <div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok" style="background:#b42318;border-color:#b42318">Gỡ lớp</button></div>`);
  if (!ok) return;
  if (!dirOk(c)) { A.toast('Lớp này nằm ở thư mục đặc biệt, mục Quản lý không gỡ được.', 6000); return; }
  opPush({ t: 'del', id: c.id }); render();
}
async function doRep(c) {
  if (isSpecial(c)) { await A.dialog(`<h3>Lớp này chưa thay ở đây được</h3><p>“${E(c.name)}” được dựng bằng công cụ đầy đủ với thiết lập riêng (lọc lớp CAD, dời sơ đồ, đổi kiểu nét, chú giải vẽ từ CAD…). Thay bản vẽ ở đây sẽ mất các xử lý đó nên em khóa lại. Bản CAD mới của lớp này vẫn cần dựng bằng công cụ (nhờ Claude trong dự án Tool).</p><div class="row2"><button class="pri" data-r="x">Đã hiểu</button></div>`); return; }
  if (!dirOk(c)) { A.toast('Lớp này nằm ở thư mục đặc biệt, mục Quản lý không thay được.', 6000); return; }
  await localRecs(); const rid = await pickRec(c); if (!rid) return;
  const r = recOf(rid); if (!r || !r.rec) return;
  // lớp CAD tắt sẵn của bản thay = các lớp anh đang tắt ở bản thử + các lớp mà bản dựng cũ đã bỏ (khung tên, lớp phụ…) nếu bản vẽ mới còn có
  const have = new Set((r.rec.header.layers || []).map(l => l[0])), hid = [...new Set((hiddenOf(r.LY) || []).concat((Array.isArray(c.skip) ? c.skip : []).filter(n => have.has(n))))];
  opPush({ t: 'rep', id: c.id, recId: rid, ql: qlMark(r.rec), hid: hid.length ? hid : null, crs: crsOf(r.rec) }); render();
}
async function doPub(rid) {
  await localRecs(); const r = recOf(rid); if (!r || !r.rec || !r.rec.header) { A.toast('Không đọc được bản thêm thử này.'); return; }
  const { cat } = catNow(); let id = slug(r.LY.name); const taken = x => cat.layers.some(c => c.id === x) || (cat.sets || []).some(s => s.id === x) || S.tree.some(e => e.path === 'data/' + x || e.path === 'data/' + x + '.bin');
  for (let n = 2; taken(id); n++) id = slug(r.LY.name).slice(0, 26) + '_' + n;
  const est = r.rec.buf.byteLength * 0.6, hid = hiddenOf(r.LY) || [];
  const c = { id, kind: 'cad', dir: 'data/' + id, name: r.LY.name, sub: 'CAD · đăng ' + new Date().toLocaleDateString('vi-VN'), z: 7, visible: false, group: 'Lớp quy hoạch', hatch: r.LY.hatchMode && r.LY.hatchMode !== 'cad' ? r.LY.hatchMode : undefined };
  const groups = cat.layers.map(x => x.group).filter(Boolean), lastUse = A.store.get('qllast', {}) || {};
  if (lastUse.group && groups.includes(lastUse.group)) c.group = lastUse.group; else if (groups.length && !groups.includes(c.group)) c.group = groups[0];
  if (lastUse.set && (cat.sets || []).some(s => s.id === lastUse.set)) c.set = lastUse.set;
  const res = await layerForm('add', c, cat, { src: r.rec.src || r.LY.name, hid, heavy: est > 8e6 ? 'khoảng ' + mb(est) : '' }); if (!res || res.act) return;
  const v = res.v, e = { id: v.id, kind: 'cad', dir: 'data/' + v.id, name: v.name };
  for (const k of ['sub', 'legend', 'z', 'visible', 'opacity', 'lkey', 'group', 'parent', 'short', 'hatch', 'legname', 'hid', 'set', 'cuc']) if (v[k] != null) e[k] = v[k];
  if (e.z == null) e.z = 7;
  const crs = crsOf(r.rec); if (crs) e.crs = crs;
  e.ql = qlMark(r.rec);
  A.store.set('qllast', { group: e.group || '', set: e.set || '' });
  if (res.nset) opPush({ t: 'nset', set: res.nset });
  opPush({ t: 'add', id: e.id, recId: rid, entry: e, ql: e.ql }); S.tab = 'lop'; if (e.set) S.openSets.add(e.set); render();
}
async function doSet(sid) {
  const { cat } = catNow(), s = (cat.sets || []).find(x => x.id === sid); if (!s) return;
  const v = await setForm(s, cat); if (!v) return;
  const p = {}; for (const k in v) if ((v[k] || '') !== (s[k] || '')) p[k] = v[k];
  if (Object.keys(p).length) { opPush({ t: 'eset', sid, patch: p }); render(); }
}

/* ---------- đăng lên trang: một lần ghi vào kho ---------- */
function commitMsg(ops, cat) {
  const L = ops.filter(o => o.t !== 'nset').map(o => opText(o, cat)); let first = L[0] || 'Cập nhật danh sách lớp';
  if (L.length > 1) first += ' và ' + (L.length - 1) + ' thay đổi khác';
  return TAG + ' ' + first + (L.length > 1 ? '\n\n' + L.map(x => '- ' + x).join('\n') : '') + '\n';
}
async function publish() {
  if (S.busy || !S.ops.length) return;
  await localRecs();
  const { cat } = catNow(), ops = S.ops.slice(), puts = ops.filter(o => o.t === 'add' || o.t === 'rep');
  let written = false;
  for (const o of puts) { const r = recOf(o.recId); if (!r || !r.rec || !r.rec.header) { A.toast('Bản thêm thử của “' + nameOf(o.id, cat) + '” không còn trên máy (đã xóa?). Bỏ thay đổi đó rồi đăng lại.', 8000); return; } }
  if (!puts.length && catText(cat, S.raw) === S.text0) { S.ops = []; render(); A.toast('Các thay đổi đó không làm khác gì so với bản đang có trên kho nên không cần đăng.', 6000); return; }
  const big = puts.map(o => recOf(o.recId)).filter(r => r.rec.buf.byteLength * 0.6 > 25e6);
  const ok = await A.dialog(`<h3>Đăng ${ops.length} thay đổi lên trang?</h3><ul style="margin:8px 0 10px;padding-left:20px;line-height:1.55;font-size:13.5px">${ops.map(o => `<li>${E(opText(o, cat))}</li>`).join('')}</ul>
    ${big.length ? `<div class="ql-note warn">Có lớp khá nặng (${big.map(r => E(r.LY.name) + ' khoảng ' + mb(r.rec.buf.byteLength * 0.6)).join('; ')}): tải lên sẽ lâu, người xem bật lớp cũng phải tải cả tệp. Bản vẽ cỡ QHTT toàn thành phố nên dựng bằng công cụ (chia gói theo vùng).</div>` : ''}
    <p>Mọi người dùng trang sẽ thấy thay đổi sau khoảng 1–3 phút. Lỡ đăng nhầm thì vào thẻ “Lịch sử” bấm Hoàn tác để quay lại bản trước.</p>
    <div class="row2"><button data-r="x">Chưa đăng</button><button class="pri" data-r="ok">Đăng lên trang</button></div>`);
  if (!ok) return;
  S.busy = true;
  try {
    A.busy('Đang kiểm tra kho…');
    const ref = await gh('GET', '/git/ref/heads/' + S.gh.branch);
    if (ref.object.sha !== S.head.sha) {   // kho vừa đổi từ nơi khác: đọc lại, áp lại các thay đổi đang chờ, để anh xem rồi mới đăng
      await load(); S.busy = false; A.busy(false); render();
      await A.dialog(`<h3>Kho vừa có thay đổi từ nơi khác</h3><p>Có lần ghi mới vào kho (từ máy khác hoặc từ công cụ dựng) sau khi anh mở mục Quản lý. Em đã đọc lại danh sách lớp mới nhất và giữ các thay đổi đang chờ của anh. Anh xem lại rồi bấm “Đăng lên trang” lần nữa.</p><div class="row2"><button class="pri" data-r="x">Đã hiểu</button></div>`);
      return;
    }
    await verify();   // ghi thử (không đổi gì) — không đạt thì dừng ngay, chưa đụng tới trang
    // 1. dựng, mã hóa, tải lên tệp của từng lớp mới / lớp thay bản vẽ
    const up = [];
    for (const [i, o] of puts.entries()) {
      const c = cat.layers.find(x => x.id === o.id), r = recOf(o.recId);
      A.busy(`Đang mã hóa lớp ${c.name}…`);
      const f = await layerFile(r.rec, r.LY);
      if (f.bytes.length > 95e6) throw new QErr('big', 'Lớp “' + c.name + '” nặng ' + mb(f.bytes.length) + ', quá giới hạn 100 MB một tệp của GitHub. Lớp cỡ này cần dựng bằng công cụ (chia gói theo vùng).');
      c.key = f.wrapped;
      const lab = `Đang tải lên ${c.name} (${mb(f.bytes.length)})` + (puts.length > 1 ? ` — ${i + 1}/${puts.length}` : '');
      A.busy(lab, 0);
      const sha = await ghBlob(f.bytes, p => A.busy(lab, p));
      if (sha !== await gitSha(f.bytes)) throw new QErr('sha', 'Tệp của lớp “' + c.name + '” lên kho không nguyên vẹn — đã dừng, chưa đổi gì trên trang. Bấm Đăng lại.');
      up.push({ name: c.dir.replace(/^data\//, '') + '.bin', sha });
    }
    A.busy('Đang ghi danh sách lớp…');
    catCheck(cat);
    const text = catText(cat, S.raw); JSON.parse(text);
    // 2. thư mục data mới: liệt kê đủ từng mục (giữ nguyên mục cũ theo mã của nó), bỏ dữ liệu của lớp đã gỡ / đã thay, thêm tệp mới
    const drop = new Set(), refs = d => cat.layers.some(c => [c.legend, c.leg, c.legimg].some(p => p && p.startsWith('data/' + d + '/')));   // lớp còn lại có dùng tệp nằm trong thư mục này không
    for (const c0 of S.cat0.layers) {
      const still = cat.layers.find(c => c.id === c0.id), rep = puts.some(o => o.t === 'rep' && o.id === c0.id);
      if ((still && !rep) || !dirOk(c0)) continue;
      if (cat.layers.some(c => c.id !== c0.id && c.dir === c0.dir)) continue;   // lớp khác dùng chung thư mục: để nguyên
      const d = c0.dir.slice(5);
      drop.add(d + '.bin');           // (thay bản vẽ: tệp .bin mới được thêm lại ở dưới)
      if (!refs(d)) drop.add(d);      // thư mục gói tọa độ, ảnh tổng quan của bản dựng cũ
    }
    const ent = topOf('data').filter(e => !drop.has(e.path) && e.path !== 'layers.json' && !up.some(u => u.name === e.path));
    for (const u of up) ent.push({ path: u.name, mode: '100644', type: 'blob', sha: u.sha });
    const tb = te.encode(text), tsha = await ghBlob(tb);
    if (tsha !== await gitSha(tb)) throw new QErr('sha', 'Danh sách lớp lên kho không nguyên vẹn — đã dừng, chưa đổi gì trên trang. Bấm Đăng lại.');
    ent.push({ path: 'layers.json', mode: '100644', type: 'blob', sha: tsha });
    if (!ent.some(e => e.path === 'key.json')) throw new QErr('tree', 'Không thấy tệp khóa trong thư mục data — dừng để an toàn.');
    const dt = await gh('POST', '/git/trees', { tree: ent });
    // thư mục gốc của kho: giữ nguyên mọi mục, chỉ thay mục data bằng cây vừa tạo
    const root = topOf('').map(e => e.path === 'data' ? Object.assign(e, { sha: dt.sha }) : e);
    if (!root.some(e => e.path === 'data') || !root.some(e => e.path === 'index.html')) throw new QErr('tree', 'Không đọc đủ thư mục gốc của kho — dừng để an toàn.');
    const rt = await gh('POST', '/git/trees', { tree: root });
    const cm = await gh('POST', '/git/commits', { message: commitMsg(ops, cat), tree: rt.sha, parents: [S.head.sha] });
    A.busy('Đang đưa lên trang…');
    await gh('PATCH', '/git/refs/heads/' + S.gh.branch, { sha: cm.sha, force: false });
    written = true;
    // 3. xong: ghi nhớ bản thử nào đã đăng, đọc lại kho, theo dõi lúc trang cập nhật
    const pubd = A.store.get('qlpub', {}) || {}; for (const o of puts) pubd[o.recId] = { id: o.id, t: Math.floor(Date.now() / 1000) }; A.store.set('qlpub', pubd);
    S.ops = []; S.tab = 'lop'; watch(text, puts.length);
    A.toast('Đã ghi lên kho. Trang sẽ cập nhật sau 1–3 phút.', 6000);
    await load();
  } catch (e) {
    console.error(e);
    if (written) { S.busy = false; A.busy(false); errBox(new QErr(e.code, 'Đã ghi xong lên kho, nhưng chưa đọc lại được danh sách lớp (' + (e.message || e) + '). Bấm Thử lại.')); return; }
    if (e.code === 'conflict') { try { await load(); } catch (e2) { /* báo lỗi gốc */ } }
    A.busy(false);
    await A.dialog(`<h3>Chưa đăng được</h3><p>${E(e.message || String(e))}</p><p>Trang của mọi người chưa bị thay đổi gì. Các thay đổi của anh vẫn còn trong danh sách chờ.</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`);
    if (e.code === 'auth') { tokSet('', false); S.busy = false; connectBox(e.message); return; }
  } finally { S.busy = false; A.busy(false); }
  render();
}
// theo dõi lúc GitHub dựng xong trang (tệp danh sách lớp trên trang trùng với bản vừa ghi)
function watch(text, nPut) {
  const d = S.deploy = { at: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), t0: Date.now(), done: false, late: false, min: 0, nPut: nPut || 0 };
  const tick = async () => {
    if (S.deploy !== d) return;
    try { const r = await fetch('data/layers.json', { cache: 'no-store' }); if (r.ok && (await r.text()) === text) { d.done = true; if (S.el) render(); else A.toastAct('Trang đã cập nhật xong.', 'Tải lại', () => location.reload(), 20000); return; } } catch (e) { /* mất mạng: thử lại sau */ }
    d.min = Math.round((Date.now() - d.t0) / 60000);
    if (Date.now() - d.t0 > 8 * 60e3 && !d.late) { d.late = true; if (S.el) render(); }
    if (Date.now() - d.t0 < 30 * 60e3) setTimeout(tick, Date.now() - d.t0 < 4 * 60e3 ? 6000 : 20000);
  };
  setTimeout(tick, 4000);
}
async function undo() {
  if (S.busy) return;
  if (!S.head.msg.startsWith(TAG) || S.head.parents.length !== 1 || S.ops.length) return;
  const ok = await A.dialog(`<h3>Hoàn tác lần ghi gần nhất?</h3><p><b>${E(S.head.msg.split('\n')[0])}</b><br>${E(dmy(S.head.date))}</p><p>Trang sẽ trở lại đúng như trước lần ghi này. Việc hoàn tác cũng là một lần ghi mới (có thể hoàn tác tiếp để làm lại).</p><div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Hoàn tác</button></div>`);
  if (!ok) return;
  S.busy = true; A.busy('Đang hoàn tác…');
  try {
    const ref = await gh('GET', '/git/ref/heads/' + S.gh.branch);
    if (ref.object.sha !== S.head.sha) { await load(); throw new QErr('moved', 'Kho vừa có thay đổi từ nơi khác nên em chưa hoàn tác. Anh xem lại lịch sử rồi thử lại.'); }
    const par = await gh('GET', '/git/commits/' + S.head.parents[0]);
    const cm = await gh('POST', '/git/commits', { message: TAG + ' Hoàn tác: ' + S.head.msg.split('\n')[0].replace(TAG, '').trim() + '\n', tree: par.tree.sha, parents: [S.head.sha] });
    await gh('PATCH', '/git/refs/heads/' + S.gh.branch, { sha: cm.sha, force: false });
    await load();
    watch(S.text0); A.toast('Đã hoàn tác trên kho. Trang sẽ cập nhật sau 1–3 phút.', 6000);
    try { A.store.set('qlpub', {}); } catch (e2) { /* không quan trọng */ }
  } catch (e) { console.error(e); A.busy(false); await A.dialog(`<h3>Chưa hoàn tác được</h3><p>${E(e.message || String(e))}</p><div class="row2"><button class="pri" data-r="x">Đóng</button></div>`); }
  finally { S.busy = false; A.busy(false); }
  render();
}

/* ---------- điều khiển ---------- */
async function start() {
  waitBox('Đang đọc danh sách lớp trên kho GitHub…');
  try { await load(); render(); }
  catch (e) { if (e.code === 'auth') { tokSet('', false); S.gh.token = ''; connectBox(e.message); } else errBox(e); return; }
  const at = S.head.sha;
  if (S.verified !== at) verify().catch(e => { if (S.head && S.head.sha === at) { S.verErr = e.message || String(e); console.error(e); render(); } });
}
async function act(q, d) {
  if (S.busy && q !== 'close') return;
  try {
    if (q === 'close') close();
    else if (q === 'tab') { S.tab = d.id; if (d.id === 'them') await localRecs(); render(); }
    else if (q === 'tog') { if (S.openSets.has(d.id)) S.openSets.delete(d.id); else S.openSets.add(d.id); render(); }
    else if (q === 'edit') await doEdit(d.id);
    else if (q === 'eset') await doSet(d.id);
    else if (q === 'undel') { S.ops = S.ops.filter(o => !(o.t === 'del' && o.id === d.id)); render(); }
    else if (q === 'unop') { S.ops.splice(+d.i, 1); render(); }
    else if (q === 'clear') { if (await A.dialog(`<h3>Bỏ hết ${S.ops.length} thay đổi chưa đăng?</h3><div class="row2"><button data-r="x">Không</button><button class="pri" data-r="ok">Bỏ hết</button></div>`)) { S.ops = []; render(); } }
    else if (q === 'pub') await doPub(d.id);
    else if (q === 'go') await publish();
    else if (q === 'undo') await undo();
    else if (q === 'refresh') location.reload();
    else if (q === 'reload') await start();
    else if (q === 'forget') {
      if (S.ops.length && !(await A.dialog(`<h3>Quên mã truy cập?</h3><p>Các thay đổi chưa đăng sẽ mất.</p><div class="row2"><button data-r="x">Hủy</button><button class="pri" data-r="ok">Quên mã</button></div>`))) return;
      tokSet('', false); S.gh.token = ''; S.ops = []; A.store.set('adm', 0); connectBox('');
    }
    else if (q === 'connect') {
      const t = (S.el.querySelector('#qlTok').value || '').trim(), keep = S.el.querySelector('#qlKeep').checked;
      if (!t) { A.toast('Dán mã truy cập vào ô trước đã.'); return; }
      waitBox('Đang kiểm tra mã truy cập…');
      try { await connect(t, keep); } catch (e) { S.gh.token = ''; connectBox(e.message); return; }
      await start();
    }
  } catch (e) { console.error(e); A.busy(false); A.toast(e.message || String(e), 7000); }
}
async function open(api) {
  A = api;
  if (S.el) return;
  css();
  if (!S.gh) S.gh = ghConf();
  S.gh.token = tokGet();
  S.el = document.createElement('div'); S.el.id = 'qlBox'; document.body.appendChild(S.el);
  S.el.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b && !b.disabled) act(b.dataset.q, b.dataset); });
  document.addEventListener('keydown', onKey);
  if (!S.gh.token) { connectBox(''); return; }
  if (S.cat0 && S.ops.length) { await localRecs(); render(); return; }   // mở lại khi còn thay đổi đang chờ: giữ nguyên
  await start();
}
window.QHQuanLy = { open, close, state: S, _t: { slug, catParse, catText, catNow, opPush, layerFile, gitSha, unitsOf, load, ghConf } };
})();
