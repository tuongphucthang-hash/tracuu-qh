// Đọc bản vẽ DWG/DXF bằng libredwg-web + cadconv.js (cùng bộ chuyển của trang) → JSON {header, b64}
// Dùng: node dwg2vd.mjs <vào.dwg|dxf> <ra.json> "<tên lớp>"
import fs from 'fs'; import zlib from 'zlib'; import path from 'path'; import { createRequire } from 'module'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { Dwg_File_Type, LibreDwg } = await import(path.join(here, 'node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js'));
const require = createRequire(import.meta.url);
const CadConv = require(path.join(here, '../src/cadconv.js'));
const [,, inp, out, name] = process.argv;
if (!inp || !out) { console.error('Dùng: node dwg2vd.mjs <vào.dwg|dxf> <ra.json> "<tên lớp>"'); process.exit(2); }
const t0 = Date.now();
const lib = await LibreDwg.create(path.join(here, 'node_modules/@mlightcad/libredwg-web/wasm/'));
const isDxf = /\.dxf$/i.test(inp);
CadConv.fixWipeout(lib);
const dwg = lib.dwg_read_data(fs.readFileSync(inp), isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
if (!dwg) { console.error('Không đọc được bản vẽ'); process.exit(1); }
const db = lib.convert(dwg);
const sortKeys = CadConv.readSortKeys(lib, dwg, db), offLayers = CadConv.readLayerFlags(lib, dwg);
lib.dwg_free(dwg);
console.log('đọc xong', ((Date.now() - t0) / 1000).toFixed(0) + 's; bảng thứ tự vẽ: ' + (sortKeys.tables || 0) + '; lớp CAD đang tắt:', [...offLayers].join(' ; ') || '(không)');
// QH_ON: các lớp CAD đang tắt nhưng vẫn lấy (mỗi tên một dòng; '*' = lấy tất cả lớp đang tắt)
const on = (process.env.QH_ON || '').split('\n').map(s => s.trim()).filter(Boolean);
if (on.length) { for (const n of [...offLayers]) if (on.includes('*') || on.includes(n)) offLayers.delete(n); console.log('lấy cả lớp đang tắt:', on.join(' ; ')); }
// QH_SKIP: các lớp CAD bỏ theo yêu cầu (mỗi tên một dòng), coi như đang tắt
const skip = (process.env.QH_SKIP || '').split('\n').map(s => s.trim()).filter(Boolean);
if (skip.length) {
  const have = new Set((db.tables && db.tables.LAYER && db.tables.LAYER.entries || []).map(l => l.name));
  for (const s of skip) offLayers.add(s);
  console.log('bỏ theo yêu cầu:', skip.map(s => have.size && !have.has(s) ? s + ' (không có trong bản vẽ)' : s).join(' ; '));
}
// QH_ONLY: chỉ lấy các lớp CAD này (mỗi tên một dòng), các lớp khác coi như đang tắt
const only = (process.env.QH_ONLY || '').split('\n').map(s => s.trim()).filter(Boolean);
if (only.length) {
  const keep = new Set(only), all = (db.tables && db.tables.LAYER && db.tables.LAYER.entries || []).map(l => l.name);
  for (const n of all) if (!keep.has(n)) offLayers.add(n);
  console.log('chỉ lấy lớp:', only.map(s => all.length && !all.includes(s) ? s + ' (không có trong bản vẽ)' : s).join(' ; '));
}
const diag = { rings: 0, open: 0 };
// QH_ZONE: lọc theo vùng / dời lớp — JSON {drop:[[x0,y0,x1,y1]...], keep:[...], out:[[...]...], shift:[dx,dy]} (tọa độ bản vẽ gốc)
let zone = null; try { if (process.env.QH_ZONE) zone = JSON.parse(process.env.QH_ZONE); } catch (e) { console.error('QH_ZONE sai:', e.message); process.exit(2); }
const res = CadConv.convert(db, { diag, sortKeys, offLayers, dxf: isDxf, zone });
if (zone) console.log('lọc theo vùng: bỏ', res.zoneDropped, 'đối tượng' + (zone.shift ? `; dời lớp ${zone.shift[0]}, ${zone.shift[1]} m` : ''));
// đối tượng có tọa độ hỏng (vô hạn hoặc rất lớn) làm bước nén chạy mãi: bỏ
const hong = o => JSON.stringify(o, (k, v) => typeof v === 'number' && !(Math.abs(v) < 1e8) ? '#HONG' : v).includes('#HONG');
for (const k of ['polys', 'lines', 'texts']) { const n = res[k].length; res[k] = res[k].filter(o => !hong(o)); if (res[k].length < n) console.log('bỏ', n - res[k].length, 'đối tượng tọa độ hỏng ở', k); }
console.log('che nền (wipeout)', res.polys.filter(p => p.p === -2).length, '· vùng', res.polys.length, '· đường', res.lines.length, '· chữ', res.texts.length, '· lớp CAD', res.layers.length);
if (diag.badHatch && diag.badHatch.length) console.log('hatch lỗi', JSON.stringify(diag.badHatch).slice(0, 500));
const { header, buf } = CadConv.pack(res, { name: name || path.basename(inp), src: path.basename(inp), crs: 'VN2000_105', grp: 1 });   // grp: kèm số khối (INSERT) của từng đối tượng
delete header.grp;
if (!header.nP && !header.nL) { console.error('Bản vẽ không có đối tượng nào ở Model'); process.exit(1); }
const o = header.origin || [0, 0];
if (o[0] < 100000 || o[0] > 900000 || o[1] < 900000 || o[1] > 2700000) console.log('CẢNH BÁO: tọa độ không giống VN-2000 tại Việt Nam:', o);
const cp = CadConv.compact(header, buf);
const gz = zlib.gzipSync(Buffer.from(cp.buf), { level: 9 });
fs.writeFileSync(out, JSON.stringify({ header: cp.header, b64: gz.toString('base64') }));
console.log('xong', ((Date.now() - t0) / 1000).toFixed(0) + 's;', (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
