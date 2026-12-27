/* cadconv.js — chuyển dữ liệu DWG/DXF (đã đọc bằng libredwg-web) thành dữ liệu vector gọn để vẽ trên bản đồ.
   Dùng chung cho bước xử lý sẵn (Node) và khi Thắng thêm file CAD trong trang (trình duyệt). */
(function (G) {
  'use strict';

  /* ---------- Bảng màu ACI ---------- */
  const ACI = (function () {
    const t = new Array(256);
    const base = [[255,0,0],[255,63,0],[255,127,0],[255,191,0],[255,255,0],[191,255,0],[127,255,0],[63,255,0],[0,255,0],[0,255,63],[0,255,127],[0,255,191],[0,255,255],[0,191,255],[0,127,255],[0,63,255],[0,0,255],[63,0,255],[127,0,255],[191,0,255],[255,0,255],[255,0,191],[255,0,127],[255,0,63]];
    const lev = [1, 0.8, 0.6, 0.5, 0.3];
    base.forEach((b, h) => {
      const p = b.map(v => v + (255 - v) / 2);
      for (let k = 0; k < 5; k++) {
        t[10 + h * 10 + k * 2] = b.map(v => Math.round(v * lev[k]));
        t[10 + h * 10 + k * 2 + 1] = p.map(v => Math.round(Math.floor(v) * lev[k]));
      }
    });
    t[0] = [0, 0, 0]; t[1] = [255, 0, 0]; t[2] = [255, 255, 0]; t[3] = [0, 255, 0]; t[4] = [0, 255, 255]; t[5] = [0, 0, 255]; t[6] = [255, 0, 255];
    t[7] = [40, 40, 40]; t[8] = [128, 128, 128]; t[9] = [192, 192, 192];
    [51, 80, 105, 130, 190, 255].forEach((g, i) => t[250 + i] = [g, g, g]);
    return t.map(c => (c[0] << 16) | (c[1] << 8) | c[2]);
  })();

  /* ---------- TCVN3 (ABC) → Unicode ---------- */
  const TCVN3 = {};
  ('A1Ă A2Â A3Ê A4Ô A5Ơ A6Ư A7Đ A8ă A9â AAê ABô ACơ ADư AEđ B5à B6ả B7ã B8á B9ạ BBằ BCẳ BDẵ BEắ C6ặ C7ầ C8ẩ C9ẫ CAấ CBậ CCè CEẻ CFẽ D0é D1ẹ D2ề D3ể D4ễ D5ế D6ệ D7ì D8ỉ DCĩ DDí DEị DFò E1ỏ E2õ E3ó E4ọ E5ồ E6ổ E7ỗ E8ố E9ộ EAờ EBở ECỡ EDớ EEợ EFù F1ủ F2ũ F3ú F4ụ F5ừ F6ử F7ữ F8ứ F9ự FAỳ FBỷ FCỹ FDý FEỵ')
    .split(' ').forEach(s => { TCVN3[String.fromCharCode(parseInt(s.slice(0, 2), 16))] = s.slice(2); });
  const VN_UNI = new Set('ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúý'.split(''));
  const TCVN3_ONLY = new Set(Object.keys(TCVN3).filter(c => !VN_UNI.has(c)));
  function isTcvnFont(f) { if (!f) return false; f = String(f).replace(/^.*[\\/]/, ''); return /^\.?vn(?!i)/i.test(f) || /^vh/i.test(f); }
  function isHFont(f) { if (!f) return false; f = String(f).replace(/^.*[\\/]/, '').replace(/\.(ttf|shx)$/i, ''); return /^vh/i.test(f) || (/^\.?vn(?!i)/i.test(f) && /h(b|n|i)?$/i.test(f)); }
  function tcvnConv(s, force, upper) {
    let need = force;
    /* Phông Unicode: "Ð" (Eth, mã 0xD0 của bảng 1258) gõ thay cho "Đ" — chỉ coi là TCVN3 khi chuỗi có thêm ký tự TCVN3 khác */
    if (!need) for (const ch of s) if (TCVN3_ONLY.has(ch) && ch !== 'Ð') { need = true; break; }
    if (!need) return s.replace(/Ð/g, 'Đ').replace(/ð/g, 'đ');
    let o = '';
    for (const ch of s) o += TCVN3[ch] || ch;
    return upper ? o.toUpperCase() : o;
  }

  /* Sửa chữ UTF-8 bị đọc nhầm thành mã 1252 (thường gặp với DXF) */
  const CP = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  const TD = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: true }) : null;
  function fixMojibake(s) {
    if (!TD || !/[Â-ô][\u0080-¿Œ-™]/.test(s)) return s;
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 0x100) b[i] = c; else if (CP[c]) b[i] = CP[c]; else return s; }
    try { const o = TD.decode(b); return /[^\x00-\x7f]/.test(o) ? o : s; } catch (e) { return s; }
  }

  /* ---------- Chữ MTEXT ---------- */
  function decodeU(s) { return s.replace(/\\U\+([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\M\+[0-9a-fA-F]{5}/g, ''); }
  function plainText(s, styleFont) {
    s = fixMojibake(decodeU(String(s || '')));
    s = s.replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[cC]/g, 'Ø').replace(/%%[uUoOkK]/g, '').replace(/%%%/g, '%');
    return tcvnConv(s, isTcvnFont(styleFont), isHFont(styleFont));
  }
  function mtextPlain(s, styleFont) {
    s = fixMojibake(decodeU(String(s || '')));
    const runs = []; let cur = ''; const stack = []; let font = styleFont;
    const flush = () => { if (cur) { runs.push([cur, font]); cur = ''; } };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{') { flush(); stack.push(font); continue; }
      if (c === '}') { flush(); if (stack.length) font = stack.pop(); continue; }
      if (c === '\\' && i + 1 < s.length) {
        const d = s[i + 1];
        if (d === 'P' || d === 'X') { cur += '\n'; i++; continue; }
        if (d === '~') { cur += ' '; i++; continue; }
        if (d === '\\' || d === '{' || d === '}') { cur += d; i++; continue; }
        if ('LlOoKkN'.includes(d)) { i++; continue; }
        if (d === 'S') { const j = s.indexOf(';', i); const st = s.slice(i + 2, j < 0 ? s.length : j); cur += st.replace(/[\^#]/g, '/'); i = j < 0 ? s.length : j; continue; }
        if (d === 'f' || d === 'F') { const j = s.indexOf(';', i); const fn = s.slice(i + 2, j < 0 ? s.length : j).split('|')[0]; flush(); font = fn || styleFont; i = j < 0 ? s.length : j; continue; }
        if ('HWQTCcApa'.includes(d)) { const j = s.indexOf(';', i); i = j < 0 ? s.length : j; continue; }
        i++; continue;
      }
      cur += c;
    }
    flush();
    return runs.map(([t, f]) => tcvnConv(t, isTcvnFont(f), isHFont(f))).join('').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[cC]/g, 'Ø');
  }

  /* ---------- Hình học ---------- */
  const TAU = Math.PI * 2;
  function arcPts(out, cx, cy, r, a0, a1, ccw, tol) {
    let sweep = ccw ? a1 - a0 : a0 - a1;
    while (sweep < 0) sweep += TAU;
    if (sweep === 0) sweep = TAU;
    if (sweep > TAU) sweep = TAU;
    const step = Math.min(r > tol ? 2 * Math.acos(1 - tol / r) : Math.PI / 4, Math.PI / 12);
    const n = Math.max(2, Math.min(720, Math.ceil(sweep / step)));
    const dir = ccw ? 1 : -1;
    for (let i = 0; i <= n; i++) { const a = a0 + dir * sweep * i / n; out.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  }
  function bulgePts(out, x1, y1, x2, y2, b, tol) {
    const th = 4 * Math.atan(b), dx = x2 - x1, dy = y2 - y1, c = Math.hypot(dx, dy);
    if (c < 1e-9 || Math.abs(b) < 1e-9) { out.push(x2, y2); return; }
    const r = c / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const h = Math.sqrt(Math.max(0, r * r - c * c / 4)) * (Math.abs(th) > Math.PI ? -1 : 1);
    const nx = -dy / c, ny = dx / c, sg = b > 0 ? 1 : -1;
    const cx = mx + sg * h * nx, cy = my + sg * h * ny;
    const a0 = Math.atan2(y1 - cy, x1 - cx), a1 = Math.atan2(y2 - cy, x2 - cx);
    const tmp = []; arcPts(tmp, cx, cy, r, a0, a1, b > 0, tol);
    for (let i = 2; i < tmp.length; i++) out.push(tmp[i]);
  }
  function polyBulge(verts, closed, tol) {
    const out = [];
    const n = verts.length; if (!n) return out;
    out.push(verts[0].x, verts[0].y);
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      if (a.bulge) bulgePts(out, a.x, a.y, b.x, b.y, a.bulge, tol); else out.push(b.x, b.y);
    }
    return out;
  }
  function ellPts(out, cx, cy, mx, my, ratio, t0, t1, ccw, tol) {
    const r = Math.hypot(mx, my); const nx = -my * ratio, ny = mx * ratio;
    let sweep = ccw ? t1 - t0 : t0 - t1; while (sweep <= 0) sweep += TAU; if (sweep > TAU + 1e-9) sweep = TAU;
    const step = Math.min(r > tol ? 2 * Math.acos(1 - tol / r) : Math.PI / 4, Math.PI / 12);
    const n = Math.max(4, Math.min(720, Math.ceil(sweep / step)));
    const dir = ccw ? 1 : -1;
    for (let i = 0; i <= n; i++) { const t = t0 + dir * sweep * i / n; out.push(cx + mx * Math.cos(t) + nx * Math.sin(t), cy + my * Math.cos(t) + ny * Math.sin(t)); }
  }
  function splinePts(deg, knots, cps, weights, fit) {
    const out = [];
    if ((!cps || cps.length < 2) && fit && fit.length) { for (const p of fit) out.push(p.x, p.y); return out; }
    if (!cps || !cps.length) return out;
    const n = cps.length;
    if (!knots || knots.length !== n + deg + 1) { for (const p of cps) out.push(p.x, p.y); return out; }
    const w = weights && weights.length === n && weights.some(v => v > 0) ? weights : null;
    const lo = knots[deg], hi = knots[n];
    const samples = Math.min(1000, Math.max(16, n * 10));
    for (let s = 0; s <= samples; s++) {
      let u = lo + (hi - lo) * s / samples; if (s === samples) u = hi - 1e-10 * (hi - lo || 1);
      let k = deg; while (k < n - 1 && u >= knots[k + 1]) k++;
      const dx = [], dy = [], dw = [];
      for (let j = 0; j <= deg; j++) { const p = cps[k - deg + j]; const ww = w ? w[k - deg + j] : 1; dx[j] = p.x * ww; dy[j] = p.y * ww; dw[j] = ww; }
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const i = k - deg + j; const den = knots[i + deg - r + 1] - knots[i]; const a = den ? (u - knots[i]) / den : 0;
        dx[j] = (1 - a) * dx[j - 1] + a * dx[j]; dy[j] = (1 - a) * dy[j - 1] + a * dy[j]; dw[j] = (1 - a) * dw[j - 1] + a * dw[j];
      }
      out.push(dx[deg] / dw[deg], dy[deg] / dw[deg]);
    }
    return out;
  }
  function ringArea(a) { let s = 0; const n = a.length; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; s += a[i] * a[j + 1] - a[j] * a[i + 1]; } return s / 2; }
  function pip(x, y, a) { let ins = false; const n = a.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const yi = a[i + 1], yj = a[j + 1]; if ((yi > y) !== (yj > y) && x < (a[j] - a[i]) * (y - yi) / (yj - yi) + a[i]) ins = !ins; } return ins; }

  function dpSimplify(a, tol, closed) {
    const n = a.length / 2; if (n < 3 || !tol) return a;
    const keep = new Uint8Array(n); keep[0] = 1; keep[n - 1] = 1;
    const st = [0, n - 1];
    while (st.length) {
      const j = st.pop(), i = st.pop();
      let md = 0, mi = -1; const x1 = a[2 * i], y1 = a[2 * i + 1], dx = a[2 * j] - x1, dy = a[2 * j + 1] - y1, L = Math.hypot(dx, dy);
      for (let k = i + 1; k < j; k++) { const d = L > 1e-9 ? Math.abs((a[2 * k] - x1) * dy - (a[2 * k + 1] - y1) * dx) / L : Math.hypot(a[2 * k] - x1, a[2 * k + 1] - y1); if (d > md) { md = d; mi = k; } }
      if (md > tol) { keep[mi] = 1; st.push(i, mi, mi, j); }
    }
    const o = []; for (let k = 0; k < n; k++) if (keep[k]) o.push(a[2 * k], a[2 * k + 1]);
    return (closed && o.length < 6) ? a : o;
  }

  /* ---------- Ma trận 2D [a,b,c,d,e,f]: x'=a x + c y + e, y'= b x + d y + f ---------- */
  const I2 = [1, 0, 0, 1, 0, 0];
  function mul(m, n) { return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; }
  function tf(m, arr) { if (m === I2) return arr; for (let i = 0; i < arr.length; i += 2) { const x = arr[i], y = arr[i + 1]; arr[i] = m[0] * x + m[2] * y + m[4]; arr[i + 1] = m[1] * x + m[3] * y + m[5]; } return arr; }
  function mScale(m) { return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }
  function mRot(m) { return Math.atan2(m[1], m[0]); }

  /* ---------- Chuyển đổi chính ---------- */
  function convert(db, opt) {
    opt = opt || {};
    const tol = opt.tol || 0.1;
    const progress = opt.progress || (() => {});
    const layerList = []; const layerIdx = new Map();
    const LT = new Map(); const ltypes = (db.tables && db.tables.LTYPE && db.tables.LTYPE.entries) || [];
    for (const l of ltypes) LT.set(String(l.name).toUpperCase(), l);
    const LAY = new Map();
    for (const l of ((db.tables && db.tables.LAYER && db.tables.LAYER.entries) || [])) LAY.set(l.name, l);
    const styleFont = new Map();
    for (const s of ((db.tables && db.tables.STYLE && db.tables.STYLE.entries) || [])) styleFont.set(s.name, s.font || s.fontFile || '');
    const blocks = new Map();
    for (const b of ((db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || [])) blocks.set(b.name, b);
    const ltscale = (db.header && db.header.LTSCALE) || 1;

    function layerOf(name) {
      let i = layerIdx.get(name);
      if (i === undefined) {
        const L = LAY.get(name);
        const ci = L ? Math.abs(L.colorIndex || 7) : 7;
        const off = (opt.offLayers && opt.offLayers.has(name)) || (L ? (L.off || L.frozen || (L.colorIndex < 0)) : false);
        i = layerList.length; layerIdx.set(name, i);
        layerList.push({ n: name, c: ACI[ci] ?? ACI[7], off: !!off, lt: L ? L.lineType : '' });
      }
      return i;
    }
    function colorOf(e, li, ctx) {
      const ci = e.colorIndex;
      if (typeof e.color === 'number' && ci !== 256 && ci !== 0 && e.color >= 0) return e.color & 0xffffff;
      if (ci === 0) return ctx.color != null ? ctx.color : ACI[7];
      if (ci === 256 || ci === undefined || ci === null) return layerList[li].c;
      return ACI[Math.abs(ci)] ?? ACI[7];
    }

    const pats = []; const patKey = new Map();
    function patId(h, m) {
      if (h.solidFill || !h.definitionLines || !h.definitionLines.length) return -1;
      const s = mScale(m), r = mRot(m);
      const mir = (m[0] * m[3] - m[1] * m[2]) < 0;
      const defs = h.definitionLines.map(d => {
        let a = d.angle || 0; let bx = d.base ? d.base.x : 0, by = d.base ? d.base.y : 0, ox = d.offset ? d.offset.x : 0, oy = d.offset ? d.offset.y : 0;
        if (m !== I2) { const B = tf(m, [bx, by]); bx = B[0]; by = B[1]; const O = [m[0] * ox + m[2] * oy, m[1] * ox + m[3] * oy]; ox = O[0]; oy = O[1]; a = mir ? -a + r : a + r; }
        const dash = (d.dashLengths || d.dashes || []).map(v => +(v * s).toFixed(3));
        return [+a.toFixed(5), +bx.toFixed(2), +by.toFixed(2), +ox.toFixed(3), +oy.toFixed(3), dash];
      }).filter(d => Math.abs(d[3]) + Math.abs(d[4]) > 1e-6);
      if (!defs.length) return -1;
      const k = JSON.stringify(defs);
      let i = patKey.get(k); if (i === undefined) { i = pats.length; pats.push(defs); patKey.set(k, i); }
      return i;
    }
    const lts = []; const ltKey = new Map();
    function ltId(e, li, ctx, s) {
      let name = e.lineType || '';
      if (!name || /^bylayer$/i.test(name)) name = layerList[li].lt || '';
      if (/^byblock$/i.test(name)) name = ctx.lt || '';
      const L = LT.get(String(name).toUpperCase());
      if (!L || !L.pattern || !L.pattern.length) return -1;
      const sc = ltscale * (e.lineTypeScale || 1) * s;
      const d = L.pattern.map(p => +((p.elementLength || 0) * sc).toFixed(3));
      if (!d.some(v => v < 0)) return -1;
      const k = d.join(',');
      let i = ltKey.get(k); if (i === undefined) { i = lts.length; lts.push(d); ltKey.set(k, i); }
      return i;
    }

    const polys = []; // {l,c,p,rings:[Float64Array...], area}
    const lines = []; // {l,c,t,w,closed,pts}
    const texts = [];
    // số thứ tự khối (INSERT) cấp ngoài cùng chứa đối tượng (0 = không nằm trong khối): công cụ tách triện dùng để lấy trọn một khối ký hiệu
    let curG = 0, nG = 0;
    /* Lọc theo vùng (tọa độ bản vẽ gốc): zone.drop = bỏ đối tượng nằm gọn trong các khung; zone.keep = chỉ giữ đối tượng nằm
       gọn trong khung, trừ các khung zone.out và khung viền (rộng gần bằng cả khung giữ). zone.shift = dời cả lớp (ma trận gốc). */
    const Z = opt.zone || null, ZS = Z && Z.shift ? Z.shift : [0, 0];
    const ROOT = ZS[0] || ZS[1] ? [1, 0, 0, 1, ZS[0], ZS[1]] : I2;
    const zb = b => [b[0] + ZS[0], b[1] + ZS[1], b[2] + ZS[0], b[3] + ZS[1]];
    const ZD = Z && Z.drop ? Z.drop.map(zb) : [], ZK = Z && Z.keep ? zb(Z.keep) : null, ZO = Z && Z.out ? Z.out.map(zb) : [];
    const inB = (q, b) => q[0] >= b[0] && q[1] >= b[1] && q[2] <= b[2] && q[3] <= b[3];
    let zoneDropped = 0;
    function zoneOk(...arrs) {
      if (!Z) return true;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const a of arrs) for (let i = 0; i < a.length; i += 2) { const x = a[i], y = a[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const q = [x0, y0, x1, y1]; let ok = true;
      if (ZD.length && ZD.some(b => inB(q, b))) ok = false;
      if (ok && ZK) ok = inB(q, ZK) && !ZO.some(b => inB(q, b)) && (x1 - x0) < 0.8 * (ZK[2] - ZK[0]);
      if (!ok) zoneDropped++;
      return ok;
    }

    function addLine(li, c, lt, w, closed, pts, m) {
      if (pts.length < 4) return;
      tf(m, pts); if (!zoneOk(pts)) return;
      lines.push({ l: li, c, t: lt, w, z: closed ? 1 : 0, pts, g: curG });
    }
    function ocsX(e, pts) { if (e.extrusionDirection && e.extrusionDirection.z < 0) for (let i = 0; i < pts.length; i += 2) pts[i] = -pts[i]; return pts; }

    // Biên hatch: mỗi đường biên là một chuỗi cạnh. Đường biên AutoCAD đánh dấu "chưa khép" (cờ 32, tạo khi
    // vẽ hatch có dung sai hở) được nối với nhau theo đầu mút gần nhất để thành vùng kín như trong CAD.
    const GAP_TOL = 0.05, GAP_MAX = 150, MAX_LOOPS = opt.maxLoops || 500;
    const revPts = q => { const r = []; for (let i = q.length - 2; i >= 0; i -= 2) r.push(q[i], q[i + 1]); return r; };
    function edgePts(ed) {
      let q = [];
      if (ed.type === 1) q = [ed.start.x, ed.start.y, ed.end.x, ed.end.y];
      else if (ed.type === 2) {
        if (ed.isCCW) arcPts(q, ed.center.x, ed.center.y, ed.radius, ed.startAngle, ed.endAngle, true, tol);
        else if (opt.arcMode === 1) arcPts(q, ed.center.x, ed.center.y, ed.radius, ed.startAngle, ed.endAngle, false, tol);
        else if (opt.arcMode === 2) arcPts(q, ed.center.x, ed.center.y, ed.radius, ed.startAngle, ed.endAngle, true, tol);
        else arcPts(q, ed.center.x, ed.center.y, ed.radius, -ed.startAngle, -ed.endAngle, false, tol);
      } else if (ed.type === 3) {
        const mx = ed.end.x, my = ed.end.y, ratio = ed.lengthOfMinorAxis || 1;
        if (ed.isCCW) ellPts(q, ed.center.x, ed.center.y, mx, my, ratio, ed.startAngle, ed.endAngle, true, tol);
        else ellPts(q, ed.center.x, ed.center.y, mx, my, ratio, -ed.startAngle, -ed.endAngle, false, tol);
      } else if (ed.type === 4) {
        q = splinePts(ed.degree, ed.knots, ed.controlPoints, ed.isRational ? ed.controlPoints.map(c => c.w) : null, ed.fitDatum);
      }
      return q;
    }
    function hatchRings(h) {
      const rings = [], open = [];
      let pi = -1;
      for (const p of (h.boundaryPaths || [])) {
        pi++; const notClosed = ((p.boundaryPathTypeFlag || 0) & 32) !== 0;
        if (p.vertices) {
          const pts = p.hasBulge ? polyBulge(p.vertices, !notClosed, tol) : (() => { const o = []; for (const v of p.vertices) o.push(v.x, v.y); return o; })();
          if (pts.length >= 4) { if (notClosed) open.push({ p: pts, path: pi, seq: 0 }); else rings.push(pts); }
          continue;
        }
        if (!p.edges) continue;
        const qs = p.edges.map(edgePts).filter(q => q.length >= 4);
        if (!qs.length) continue;
        // cạnh đầu: lật nếu điểm đầu của nó mới là chỗ nối với cạnh thứ hai
        if (qs.length > 1) {
          const a = qs[0], b = qs[1], n = a.length;
          const dEnd = Math.min(Math.hypot(b[0] - a[n - 2], b[1] - a[n - 1]), Math.hypot(b[b.length - 2] - a[n - 2], b[b.length - 1] - a[n - 1]));
          const dSt = Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(b[b.length - 2] - a[0], b[b.length - 1] - a[1]));
          if (dSt + 1e-9 < dEnd && dEnd > GAP_TOL) qs[0] = revPts(a);
        }
        const chains = []; let pts = qs[0].slice();
        for (let k = 1; k < qs.length; k++) {
          let q = qs[k];
          const ex = pts[pts.length - 2], ey = pts[pts.length - 1];
          const d0 = Math.hypot(q[0] - ex, q[1] - ey), d1 = Math.hypot(q[q.length - 2] - ex, q[q.length - 1] - ey);
          if (d1 < d0) q = revPts(q);
          if (Math.min(d0, d1) > Math.max(GAP_TOL, 0.5)) { chains.push(pts); pts = q.slice(); continue; } // đứt đoạn trong cùng đường biên
          const s0 = Math.min(d0, d1) < 1e-6 ? 2 : 0;
          for (let i = s0; i < q.length; i++) pts.push(q[i]);
        }
        chains.push(pts);
        const n = pts.length, c0 = chains[0];
        const gap = Math.hypot(c0[0] - pts[n - 2], c0[1] - pts[n - 1]);
        if (opt.diag) { opt.diag.rings++; if (gap > 0.5 || chains.length > 1) opt.diag.open++; }
        if (chains.length === 1 && gap <= 0.5 && !notClosed) rings.push(pts);
        else chains.forEach((c, k) => open.push({ p: c, path: pi, seq: k }));
      }
      // nối các chuỗi hở theo đầu mút gần nhất (≤ GAP_MAX); không có thì nối tiếp đoạn sau của chính đường biên đó
      if (open.length) {
        const used = new Uint8Array(open.length);
        for (let s0 = 0; s0 < open.length; s0++) {
          if (used[s0]) continue; used[s0] = 1; const cur = open[s0].p.slice(); let last = open[s0];
          for (;;) {
            const ex = cur[cur.length - 2], ey = cur[cur.length - 1], dSelf = Math.hypot(cur[0] - ex, cur[1] - ey);
            let best = -1, bd = Infinity, rev = false;
            for (let k = 0; k < open.length; k++) {
              if (used[k]) continue; const c = open[k].p;
              const d0 = Math.hypot(c[0] - ex, c[1] - ey), d1 = Math.hypot(c[c.length - 2] - ex, c[c.length - 1] - ey);
              if (d0 < bd) { bd = d0; best = k; rev = false; } if (d1 < bd) { bd = d1; best = k; rev = true; }
            }
            if (best < 0 || bd >= dSelf || bd > GAP_MAX) {
              const nx = open.findIndex((o, k) => !used[k] && o.path === last.path && o.seq === last.seq + 1);
              if (nx < 0 || dSelf <= GAP_MAX) break;
              best = nx; rev = false; bd = Infinity;
            }
            used[best] = 1; last = open[best]; const c = rev ? revPts(last.p) : last.p;
            const s1 = bd < 1e-6 ? 2 : 0; for (let i = s1; i < c.length; i++) cur.push(c[i]);
            if (opt.diag) opt.diag.stitched = (opt.diag.stitched || 0) + 1;
          }
          rings.push(cur);
        }
      }
      const out = [];
      for (const pts of rings) {
        const n = pts.length;
        if (n >= 6 && Math.abs(pts[0] - pts[n - 2]) < 1e-6 && Math.abs(pts[1] - pts[n - 1]) < 1e-6) pts.length = n - 2;
        if (pts.length >= 6) out.push(ocsX(h, pts));
      }
      return out;
    }

    function textHAlignTEXT(h) { return h === 1 || h === 4 ? 1 : h === 2 ? 2 : 0; }
    function emit(e, m, ctx, depth) {
      if (e.isVisible === false) return;
      const lname = (e.layer === '0' && ctx.layer) ? ctx.layer : (e.layer || '0');
      const li = layerOf(lname);
      if (layerList[li].off) return;
      const c = colorOf(e, li, ctx);
      const s = mScale(m);
      switch (e.type) {
        case 'HATCH': {
          if ((e.boundaryPaths || []).length > MAX_LOOPS) { if (opt.diag) (opt.diag.badHatch = opt.diag.badHatch || []).push(e.handle + ' ' + e.layer + ' ' + e.boundaryPaths.length); return; }
          let rings = hatchRings(e); if (!rings.length) return;
          for (const r of rings) tf(m, r);
          /* độ sâu lồng nhau của từng vòng biên (đảo) — để theo đúng kiểu đảo của hatch trong CAD */
          const nR = rings.length, bb = rings.map(r => { let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity; for (let k = 0; k < r.length; k += 2) { if (r[k] < a0) a0 = r[k]; if (r[k] > a1) a1 = r[k]; if (r[k + 1] < b0) b0 = r[k + 1]; if (r[k + 1] > b1) b1 = r[k + 1]; } return [a0, b0, a1, b1]; });
          const depth = new Array(nR).fill(0);
          if (nR > 1) for (let i = 0; i < nR; i++) {
            const x = rings[i][0], y = rings[i][1];
            for (let j = 0; j < nR; j++) { if (j === i) continue; const b = bb[j]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, rings[j])) depth[i]++; }
          }
          const st = e.hatchStyle || 0; // 0 thường (chẵn lẻ), 1 chỉ vùng ngoài cùng, 2 bỏ qua đảo
          const keep = depth.map(dd => st === 1 ? dd <= 1 : st === 2 ? dd === 0 : true);
          const kept = [], kd = [];
          rings.forEach((r, i) => { if (keep[i]) { kept.push(r); kd.push(depth[i]); } });
          rings = kept; if (!rings.length) return;
          let area = 0;
          rings.forEach((r, i) => { const a = Math.abs(ringArea(r)); area += kd[i] % 2 ? -a : a; });
          if (!zoneOk(...rings)) return;
          polys.push({ l: li, c, p: patId(e, m), rings, area: Math.abs(area), h: e.handle, g: curG });
          break;
        }
        case 'SOLID': case 'TRACE': {
          const P = [e.corner1 || e.points?.[0], e.corner2 || e.points?.[1], e.corner4 || e.points?.[3], e.corner3 || e.points?.[2]].filter(Boolean);
          if (P.length >= 3) { const r = []; for (const p of P) r.push(p.x, p.y); tf(m, r); if (zoneOk(r)) polys.push({ l: li, c, p: -1, rings: [r], area: Math.abs(ringArea(r)), g: curG }); }
          break;
        }
        case 'WIPEOUT': {
          /* Che nền (wipeout): vùng tô màu nền giấy, che mọi thứ vẽ trước nó (hatch, đường) — như khi in.
             Đường biên cắt tính theo điểm ảnh, gốc 0/0 ở góc trên trái (như ezdxf). */
          const u = e.uPixel, v = e.vPixel, P0 = e.position, sz = e.imageSize || { x: 1, y: 1 };
          if (!u || !v || !P0) break;
          let cp = (e.clippingBoundaryPath || []).filter(q => q && isFinite(q.x) && isFinite(q.y));
          if (!e.clipping || cp.length < 2) cp = [{ x: -0.5, y: -0.5 }, { x: sz.x - 0.5, y: sz.y - 0.5 }];
          if (cp.length === 2) { const A = cp[0], Bq = cp[1]; cp = [{ x: A.x, y: A.y }, { x: Bq.x, y: A.y }, { x: Bq.x, y: Bq.y }, { x: A.x, y: Bq.y }]; }
          const r = [];
          for (const q of cp) { const px = q.x + 0.5, py = sz.y - q.y - 0.5; r.push(P0.x + u.x * px + v.x * py, P0.y + u.y * px + v.y * py); }
          if (r.length >= 6) { tf(m, r); if (zoneOk(r)) polys.push({ l: li, c, p: -2, rings: [r], area: 0, wl: lines.length, g: curG }); }
          break;
        }
        case 'LWPOLYLINE': {
          // cờ của libredwg (DWG): 512 = khép kín (1 là cờ hướng pháp tuyến); DXF đọc qua libredwg dùng 1
          const closed = !!(e.flag & 512) || (!!opt.dxf && !!(e.flag & 1));
          const pts = ocsX(e, polyBulge(e.vertices || [], closed, tol));
          addLine(li, c, ltId(e, li, ctx, s), (e.constantWidth || 0) * s, closed, pts, m);
          break;
        }
        case 'POLYLINE2D': case 'POLYLINE3D': {
          const vs = (e.vertices || []).filter(v => !(v.flag & 16) || e.type !== 'POLYLINE2D' || true);
          const closed = !!(e.flag & 1);
          const pts = e.type === 'POLYLINE2D' ? ocsX(e, polyBulge(vs, closed, tol)) : (() => { const o = []; for (const v of vs) o.push(v.x, v.y); if (closed && vs.length) o.push(vs[0].x, vs[0].y); return o; })();
          addLine(li, c, ltId(e, li, ctx, s), (e.startWidth || 0) * s, closed, pts, m);
          break;
        }
        case 'LINE': addLine(li, c, ltId(e, li, ctx, s), 0, false, [e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y], m); break;
        case 'ARC': { const q = []; arcPts(q, e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle, true, tol); addLine(li, c, ltId(e, li, ctx, s), 0, false, ocsX(e, q), m); break; }
        case 'CIRCLE': { const q = []; arcPts(q, e.center.x, e.center.y, e.radius, 0, TAU, true, tol); addLine(li, c, ltId(e, li, ctx, s), 0, true, ocsX(e, q), m); break; }
        case 'ELLIPSE': {
          const q = []; const M = e.majorAxisEndPoint || { x: 1, y: 0 };
          let t0 = e.startAngle || 0, t1 = e.endAngle; if (t1 === undefined || t1 === null) t1 = TAU;
          ellPts(q, e.center.x, e.center.y, M.x, M.y, e.axisRatio || 1, t0, t1, true, tol);
          addLine(li, c, ltId(e, li, ctx, s), 0, false, ocsX(e, q), m); break;
        }
        case 'SPLINE': { const q = splinePts(e.degree, e.knots, e.controlPoints, e.weights, e.fitPoints); addLine(li, c, ltId(e, li, ctx, s), 0, !!(e.flag & 1), q, m); break; }
        case 'LEADER': { const q = []; for (const v of (e.vertices || [])) q.push(v.x, v.y); addLine(li, c, ltId(e, li, ctx, s), 0, false, q, m); break; }
        case 'TEXT': case 'ATTRIB': case 'ATTDEF': {
          const t = e.type === 'TEXT' ? e : e.text; if (!t) return;
          if (e.type === 'ATTDEF') return;
          if (e.type === 'ATTRIB' && (e.flags & 1)) return;
          const str = plainText(t.text, styleFont.get(t.styleName)); if (!str.trim()) return;
          const ha = t.halign || 0, va = t.valign || 0;
          const useEnd = (ha || va) && t.endPoint && (t.endPoint.x || t.endPoint.y) && ha !== 3 && ha !== 5;
          const P = useEnd ? t.endPoint : t.startPoint;
          const pp = tf(m, [ocsSign(t) * P.x, P.y]);
          let rot = (t.rotation || 0); if (ocsSign(t) < 0) rot = Math.PI - rot;
          rot += mRot(m);
          const vmap = va === 3 ? 0 : va === 2 ? 1 : va === 1 ? 3 : 2; // 0 top,1 middle,2 baseline,3 bottom
          if (!zoneOk(pp)) return;
          texts.push([pp[0], pp[1], (t.textHeight || 1) * s, rot, ha === 4 ? 4 : textHAlignTEXT(ha) + vmap * 3, c, str, fontFlags(styleFont.get(t.styleName), t.styleName), li, 1, curG]);
          break;
        }
        case 'MTEXT': {
          const str = mtextPlain(e.text, styleFont.get(e.styleName)).replace(/\s+$/, ''); if (!str.trim()) return;
          const pp = tf(m, [e.insertionPoint.x, e.insertionPoint.y]);
          let rot = (e.direction && (e.direction.x || e.direction.y)) ? Math.atan2(e.direction.y, e.direction.x) : (e.rotation || 0);
          rot += mRot(m);
          const ap = (e.attachmentPoint || 1) - 1; const hA = ap % 3, vA = Math.floor(ap / 3); // v: 0 top 1 mid 2 bottom
          if (!zoneOk(pp)) return;
          texts.push([pp[0], pp[1], (e.textHeight || 1) * s, rot, hA + (vA === 0 ? 0 : vA === 1 ? 1 : 3) * 3, c, str, fontFlags(styleFont.get(e.styleName), e.styleName), li, e.lineSpacing || 1, curG]);
          break;
        }
        case 'INSERT': {
          if (depth > 8) return;
          const B = blocks.get(e.name); if (!B || !B.entities || !B.entities.length) break;
          const bp = B.basePoint || { x: 0, y: 0 };
          const cols = Math.max(1, e.columnCount || 1), rows = Math.max(1, e.rowCount || 1);
          const rot = e.rotation || 0, xs = e.xScale || 1, ys = e.yScale || 1;
          const sgn = (e.extrusionDirection && e.extrusionDirection.z < 0) ? -1 : 1;
          const nctx = { layer: lname, color: c, lt: e.lineType || ctx.lt };
          const saveG = curG; if (!depth) curG = ++nG;
          for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
            const ox = k * (e.columnSpacing || 0), oy = r * (e.rowSpacing || 0);
            const ca = Math.cos(rot), sa = Math.sin(rot);
            let M = [ca * xs, sa * xs, -sa * ys, ca * ys, e.insertionPoint.x, e.insertionPoint.y];
            M = mul(M, [1, 0, 0, 1, ox - bp.x, oy - bp.y]);
            if (sgn < 0) M = mul([-1, 0, 0, 1, 0, 0], M);
            const MM = mul(m, M), p0 = polys.length, l0 = lines.length;
            for (const be of blockEnts(B)) emit(be, MM, nctx, depth + 1);
            // che nền trong khối: phần của chính ký hiệu = các đối tượng sau wipeout tới hết khối (vẽ đè lên nền che).
            // Che nền nằm trong khối con mà hình vẽ ở khối ngoài: khối ngoài cỡ ký hiệu (ít đối tượng) thì kéo phạm vi tới hết khối ngoài
            const small = (polys.length - p0) + (lines.length - l0) <= 400;
            for (let q = p0; q < polys.length; q++) { const P = polys[q]; if (P.p === -2 && (P.we === undefined || small)) { P.we = polys.length; P.le = lines.length; } }
          }
          if (e.attribs) for (const a of e.attribs) emit(a, m, ctx, depth + 1);
          curG = saveG;
          break;
        }
        default: break;
      }
    }
    function ocsSign(t) { return t.extrusionDirection && t.extrusionDirection.z < 0 ? -1 : 1; }
    function fontFlags(f, sname) {
      f = String(f || '') + ' ' + String(sname || '');
      let fl = 0;
      if (/times|vntime|roman/i.test(f)) fl |= 1;
      if (/(b|bd|bold|black)\.(ttf|shx)|bold|beo|black/i.test(f)) fl |= 2;
      return fl;
    }

    /* thứ tự vẽ theo bảng DRAWORDER (SORTENTSTABLE), cho Model và cho đối tượng trong từng khối
       (vd ký hiệu có che nền đưa xuống dưới cùng: nét của ký hiệu phải nằm trên nền che) */
    const SK = opt.sortKeys && opt.sortKeys.size ? opt.sortKeys : null;
    const sortEnts = arr => { if (!SK) return arr; const key = e => { const k = SK.get(String(e.handle).toUpperCase()); return k !== undefined ? k : parseInt(e.handle, 16) || 0; };
      return arr.map((e, i) => [key(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]); };
    function blockEnts(B) { return B._sorted || (B._sorted = sortEnts(B.entities)); }
    let ents = sortEnts(db.entities || []);
    const N = ents.length;
    for (let i = 0; i < N; i++) {
      try { emit(ents[i], ROOT, { layer: null, color: null, lt: '' }, 0); } catch (err) { /* bỏ qua đối tượng lỗi */ }
      if ((i & 4095) === 0) progress(i / N);
    }
    progress(1);
    const st = opt.simplify === undefined ? 0.05 : opt.simplify;
    if (st) { for (const p of polys) p.rings = p.rings.map(r => dpSimplify(r, st, true)); for (const l of lines) l.pts = dpSimplify(l.pts, st, !!l.z); }
    return { layers: layerList, pats, lts, polys, lines, texts, zoneDropped };
  }

  /* ---------- Khung của PHẦN CHÍNH bản vẽ (bản vẽ người dùng tự thêm trong trang) ----------
     Bản vẽ hay có đối tượng lạc: nét, khối, khung tên nằm ở gốc 0,0; sơ đồ vị trí đặt cách xa hàng chục km. Lấy khung bao tất cả thì
     bản đồ bị phóng ra tới mức thấy cả Đông Nam Á, và gốc tọa độ nội bộ rơi vào giữa đường tới chỗ lạc làm tọa độ (float32) mất chính
     xác cỡ 10 cm. Cách làm: lấy hạt giống là trung vị các điểm có tọa độ kiểu VN-2000 tại Việt Nam (không có thì trung vị mọi điểm),
     rồi nới khung theo từng trục chừng nào khoảng hở tới điểm kế tiếp còn nhỏ: ≤ 10 km, hoặc ≤ nửa bề rộng khung đang có.
     Đối tượng nằm ngoài khung vẫn được giữ và vẽ bình thường — chỉ không tính vào khung nhìn và gốc tọa độ.
     X, Y: tọa độ các điểm mẫu (cùng chỉ số). Trả về [x0, y0, x1, y1] hoặc null. */
  function mainView(X, Y) {
    const n = X.length; if (!n) return null;
    let big = 0; for (let i = 0; i < n; i++) { const a = Math.abs(X[i]), b = Math.abs(Y[i]); if (a > big) big = a; if (b > big) big = b; }
    const G0 = big <= 360 ? 0.1 : 10000, F = 0.5;   // bản vẽ theo độ (kinh, vĩ độ): 0,1°; theo mét: 10 km
    const all = new Array(n); for (let i = 0; i < n; i++) all[i] = i;
    let seedSet = all.filter(i => X[i] > 1e5 && X[i] < 9e5 && Y[i] > 9e5 && Y[i] < 2.7e6);
    if (seedSet.length < Math.max(3, n * 0.02)) seedSet = all;
    const sorted = (A, idx) => { const v = new Float64Array(idx.length); for (let k = 0; k < idx.length; k++) v[k] = A[idx[k]]; return v.sort(); };
    const median = (A, idx) => { const v = sorted(A, idx); return v[v.length >> 1]; };
    // cụm chứa hạt giống trên trục A, chỉ xét các điểm trong idx
    const grow = (A, idx, seed) => {
      const v = sorted(A, idx); let lo = 0, hi = v.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < seed) lo = m + 1; else hi = m; }
      if (lo > 0 && seed - v[lo - 1] < v[lo] - seed) lo--;
      let a = lo, b = lo;
      for (;;) {
        const lim = Math.max(G0, F * (v[b] - v[a])), ga = a > 0 ? v[a] - v[a - 1] : Infinity, gb = b < v.length - 1 ? v[b + 1] - v[b] : Infinity;
        if (ga <= gb && ga <= lim) a--; else if (gb <= lim) b++; else if (ga <= lim) a--; else break;
      }
      return [v[a], v[b]];
    };
    const within = (idx, A, r) => idx.filter(i => A[i] >= r[0] && A[i] <= r[1]);
    const seedIn = idx => { const s = seedSet === all ? idx : idx.filter(i => X[i] > 1e5 && X[i] < 9e5 && Y[i] > 9e5 && Y[i] < 2.7e6); return s.length ? s : idx; };
    // hai lượt x → y → x → y: lượt sau chỉ xét điểm đã lọt dải của trục kia, điểm lạc trùng một trục bị loại dần
    let rx = grow(X, all, median(X, seedSet));
    let inX = within(all, X, rx), ry = grow(Y, inX, median(Y, seedIn(inX)));
    const inY = within(all, Y, ry); rx = grow(X, inY, median(X, seedIn(within(inY, X, rx))));
    inX = within(all, X, rx); ry = grow(Y, inX, median(Y, seedIn(within(inX, Y, ry))));
    return padView([rx[0], ry[0], rx[1], ry[1]], G0);
  }
  // khung bao mọi điểm (lớp KML, ranh dán từ bảng tọa độ: tọa độ thật, không có đối tượng lạc)
  function fullView(X, Y) {
    if (!X.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, big = 0;
    for (let i = 0; i < X.length; i++) { const x = X[i], y = Y[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; big = Math.max(big, Math.abs(x), Math.abs(y)); }
    return padView([x0, y0, x1, y1], big <= 360 ? 0.1 : 10000);
  }
  // khung chỉ là một điểm hay một đường thẳng đứng/ngang: nới ra tối thiểu 20 m (0,0002°) để còn phóng tới được
  function padView(v, G0) { const m = G0 * 0.002; if (v[2] - v[0] < m) { v[0] -= m / 2; v[2] += m / 2; } if (v[3] - v[1] < m) { v[1] -= m / 2; v[3] += m / 2; } return v; }

  /* ---------- Đóng gói nhị phân ---------- */
  // opt.fit (chỉ dùng cho lớp người dùng thêm trong trang): 'main' = khung của phần chính bản vẽ (mainView), 'all' = khung bao tất cả.
  // Không truyền opt: cách cũ của bước dựng sẵn (cắt 0,2 % hai đầu) — giữ nguyên để các lớp dựng sẵn không đổi.
  function pack(res, meta, opt) {
    const { polys, lines, texts } = res; const fit = opt && opt.fit;
    // khung bao chắc chắn (bỏ đối tượng lạc xa)
    const xs = [], ys = [];
    let nV = 0; if (fit) { for (const p of polys) nV += p.rings[0].length >> 1; for (const l of lines) nV += l.pts.length >> 1; }
    const dense = fit && nV <= 300000;   // bản vẽ vừa và nhỏ: lấy mọi đỉnh, khung khít tới từng đỉnh
    const sample = (a) => { for (let i = 0; i < a.length; i += dense ? 2 : Math.max(2, (a.length >> 3) & ~1)) { xs.push(a[i]); ys.push(a[i + 1]); } };
    for (const p of polys) sample(p.rings[0]);
    for (const l of lines) sample(l.pts);
    let view = null;
    if (fit) { for (const t of texts) { xs.push(t[0]); ys.push(t[1]); } view = fit === 'main' ? mainView(xs, ys) : fullView(xs, ys); }
    else {
      xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
      const q = (arr, f) => arr.length ? arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * f)))] : 0;
      if (xs.length) view = [q(xs, 0.002), q(ys, 0.002), q(xs, 0.998), q(ys, 0.998)];
    }
    if (!view) view = [0, 0, 1, 1];
    const ox = Math.round((view[0] + view[2]) / 2), oy = Math.round((view[1] + view[3]) / 2);
    let nRings = 0, nC = 0;
    for (const p of polys) { nRings += p.rings.length; for (const r of p.rings) nC += r.length / 2; }
    for (const l of lines) nC += l.pts.length / 2;
    const nP = polys.length, nL = lines.length;
    const al = n => (n + 3) & ~3;
    const sizes = [al(nP * 2), nP * 4, al(nP * 2), nP * 4, (nP + 1) * 4, (nRings + 1) * 4, al(nL * 2), nL * 4, al(nL * 2), nL * 4, al(nL), (nL + 1) * 4, nC * 8];
    const total = sizes.reduce((a, b) => a + b, 0);
    const buf = new ArrayBuffer(total);
    let off = 0; const views = [];
    const mk = (T, n, sz) => { const v = new T(buf, off, n); off += sz; return v; };
    const pLayer = mk(Uint16Array, nP, sizes[0]), pColor = mk(Uint32Array, nP, sizes[1]), pPat = mk(Int16Array, nP, sizes[2]), pArea = mk(Float32Array, nP, sizes[3]), pRing = mk(Uint32Array, nP + 1, sizes[4]), ringOff = mk(Uint32Array, nRings + 1, sizes[5]);
    const lLayer = mk(Uint16Array, nL, sizes[6]), lColor = mk(Uint32Array, nL, sizes[7]), lLt = mk(Int16Array, nL, sizes[8]), lW = mk(Float32Array, nL, sizes[9]), lZ = mk(Uint8Array, nL, sizes[10]), lOff = mk(Uint32Array, nL + 1, sizes[11]);
    const C = mk(Float32Array, nC * 2, sizes[12]);
    let ci = 0, ri = 0;
    polys.forEach((p, i) => {
      pLayer[i] = p.l; pColor[i] = p.c; pPat[i] = p.p; pArea[i] = p.area; pRing[i] = ri;
      for (const r of p.rings) { ringOff[ri++] = ci; for (let k = 0; k < r.length; k += 2) { C[ci * 2] = r[k] - ox; C[ci * 2 + 1] = r[k + 1] - oy; ci++; } }
    });
    pRing[nP] = ri; ringOff[ri] = ci;
    lines.forEach((l, i) => {
      lLayer[i] = l.l; lColor[i] = l.c; lLt[i] = l.t; lW[i] = l.w; lZ[i] = l.z; lOff[i] = ci;
      for (let k = 0; k < l.pts.length; k += 2) { C[ci * 2] = l.pts[k] - ox; C[ci * 2 + 1] = l.pts[k + 1] - oy; ci++; }
    });
    lOff[nL] = ci;
    const wo = []; polys.forEach((p, i) => { if (p.p === -2) wo.push([i, p.wl, p.we === undefined ? i + 1 : p.we, p.le === undefined ? p.wl : p.le]); });
    const header = Object.assign({ v: 1, origin: [ox, oy], view: [view[0] - ox, view[1] - oy, view[2] - ox, view[3] - oy], layers: res.layers.map(l => [l.n, l.c]), pats: res.pats, lts: res.lts, nP, nL, nRings, nC,
      texts: texts.map(t => [+(t[0] - ox).toFixed(2), +(t[1] - oy).toFixed(2), +t[2].toFixed(3), +t[3].toFixed(4), t[4], t[5], t[6], t[7], t[8], t[9]].concat(meta && meta.grp ? [t[10] || 0] : [])) }, wo.length ? { wo } : {}, meta && meta.grp ? { pG: polys.map(p => p.g || 0), lG: lines.map(l => l.g || 0) } : {}, fit ? { fv: 1 } : {}, meta || {});
    return { header, buf };
  }
  function unpack(h, buf) {
    const nP = h.nP, nL = h.nL, nRings = h.nRings, nC = h.nC; const al = n => (n + 3) & ~3;
    let off = 0; const mk = (T, n, sz) => { const v = new T(buf, off, n); off += sz; return v; };
    const d = {};
    d.pLayer = mk(Uint16Array, nP, al(nP * 2)); d.pColor = mk(Uint32Array, nP, nP * 4); d.pPat = mk(Int16Array, nP, al(nP * 2)); d.pArea = mk(Float32Array, nP, nP * 4); d.pRing = mk(Uint32Array, nP + 1, (nP + 1) * 4); d.ringOff = mk(Uint32Array, nRings + 1, (nRings + 1) * 4);
    d.lLayer = mk(Uint16Array, nL, al(nL * 2)); d.lColor = mk(Uint32Array, nL, nL * 4); d.lLt = mk(Int16Array, nL, al(nL * 2)); d.lW = mk(Float32Array, nL, nL * 4); d.lZ = mk(Uint8Array, nL, al(nL)); d.lOff = mk(Uint32Array, nL + 1, (nL + 1) * 4);
    d.C = mk(Float32Array, nC * 2, nC * 8);
    return d;
  }

  /* Nén tọa độ: delta theo cm, zigzag varint (phần tọa độ là khối cuối của buf) */
  function compact(h, buf) {
    const cBytes = h.nC * 8; const pre = buf.byteLength - cBytes;
    const C = new Float32Array(buf, pre, h.nC * 2);
    const out = new Uint8Array(pre + h.nC * 2 * 5 + 16); out.set(new Uint8Array(buf, 0, pre)); let o = pre;
    let px = 0, py = 0;
    for (let i = 0; i < C.length; i += 2) {
      const x = Math.round(C[i] * 100), y = Math.round(C[i + 1] * 100);
      for (let v of [x - px, y - py]) { let z = v >= 0 ? v * 2 : -v * 2 - 1; while (z >= 128) { out[o++] = (z & 127) | 128; z = Math.floor(z / 128); } out[o++] = z; }
      px = x; py = y;
    }
    return { header: Object.assign({}, h, { enc: 'vd1', pre }), buf: out.buffer.slice(0, o) };
  }
  function expand(h, buf) {
    if (h.enc !== 'vd1') return { header: h, buf };
    const pre = h.pre; const src = new Uint8Array(buf);
    const out = new ArrayBuffer(pre + h.nC * 8); new Uint8Array(out).set(src.subarray(0, pre));
    const C = new Float32Array(out, pre, h.nC * 2);
    let o = pre, px = 0, py = 0;
    for (let i = 0; i < C.length; i += 2) {
      let z = 0, m = 1, b; do { b = src[o++]; z += (b & 127) * m; m *= 128; } while (b & 128); px += (z % 2 ? -(z + 1) / 2 : z / 2);
      z = 0; m = 1; do { b = src[o++]; z += (b & 127) * m; m *= 128; } while (b & 128); py += (z % 2 ? -(z + 1) / 2 : z / 2);
      C[i] = px / 100; C[i + 1] = py / 100;
    }
    const nh = Object.assign({}, h); delete nh.enc; delete nh.pre;
    return { header: nh, buf: out };
  }

  /* libredwg-web 0.9: số loại của WIPEOUT trong wasm lệch 1 so với bảng của thư viện (731 ↔ 730) nên convert() bỏ qua
     mọi wipeout. Gọi một lần sau khi tạo lib, trước convert(). */
  function fixWipeout(lib) {
    try {
      const W = lib.wasmInstance; if (!W || W.__qhWo) return;
      const f0 = W.dwg_object_get_fixedtype.bind(W);
      W.dwg_object_get_fixedtype = o => { const t = f0(o); if (t === 731) { try { if (W.dwg_object_get_dxfname(o) === 'WIPEOUT') return 730; } catch (e) { /* bỏ qua */ } } return t; };
      W.__qhWo = 1;
    } catch (e) { /* không vá được: wipeout bị bỏ như trước */ }
  }

  /* Đọc bảng thứ tự vẽ (DRAWORDER) của Model từ dữ liệu DWG thô (libredwg-web) */
  // Thứ tự vẽ (DRAWORDER): đọc mọi bảng SORTENTSTABLE — của Model và của từng khối (block) — vào một bảng
  // handle → khóa sắp xếp (handle là duy nhất trong cả bản vẽ). out.tables = số bảng đọc được.
  function readSortKeys(lib, dwg, db) {
    const out = new Map(); out.tables = 0;
    try {
      const W = lib.wasmInstance;
      const n = W.dwg_get_num_objects(dwg);
      for (let i = 0; i < n; i++) {
        const obj = W.dwg_get_object(dwg, i); if (!obj) continue;
        let nm; try { nm = W.dwg_object_get_dxfname(obj); } catch (e) { continue; }
        if (nm !== 'SORTENTSTABLE') continue;
        const tio = W.dwg_object_to_object_tio(obj);
        const ne = lib.dwg_dynapi_entity_data(tio, 'num_ents'); if (!ne) continue;
        const se = lib.dwg_ptr_to_object_ref_ptr_array(lib.dwg_dynapi_entity_data(tio, 'sort_ents'), ne);
        const en = lib.dwg_ptr_to_object_ref_ptr_array(lib.dwg_dynapi_entity_data(tio, 'ents'), ne);
        for (let k = 0; k < ne; k++) { try { const h = String(lib.dwg_ref_get_id(en[k])).toUpperCase(); const v = parseInt(lib.dwg_ref_get_id(se[k]), 16); if (h && isFinite(v)) out.set(h, v); } catch (e) { /* bỏ qua */ } }
        out.tables++;
      }
    } catch (e) { /* không đọc được bảng thứ tự vẽ */ }
    return out;
  }

  // Layer đang tắt/đóng băng trong DWG: đọc thẳng cờ của bảng LAYER (bit 1 đóng băng, bit 2 tắt)
  function readLayerFlags(lib, dwg) {
    const off = new Set();
    try {
      for (const it of lib.dwg_getall_LAYER(dwg)) {
        let nm, fl; try { nm = lib.dwg_dynapi_entity_data(it, 'name'); fl = lib.dwg_dynapi_entity_data(it, 'flag'); } catch (e) { continue; }
        if (typeof nm === 'string' && typeof fl === 'number' && (fl & 3)) off.add(nm);
      }
    } catch (e) { /* không đọc được cờ layer */ }
    return off;
  }

  const CadConv = { convert, fixWipeout, pack, unpack, compact, expand, dpSimplify, readSortKeys, readLayerFlags, ACI, tcvnConv, mtextPlain, plainText, ringArea, pip, mainView, fullView };
  if (typeof module !== 'undefined' && module.exports) module.exports = CadConv; else G.CadConv = CadConv;
})(typeof globalThis !== 'undefined' ? globalThis : this);
