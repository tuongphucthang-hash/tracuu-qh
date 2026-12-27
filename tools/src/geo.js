/* geo.js — chuyển đổi tọa độ VN-2000 (TM, múi 3°/6°) ↔ WGS84, không cần thư viện ngoài.
   Tham số chuyển đổi VN-2000 → WGS84 theo QĐ 05/2007/QĐ-BTNMT (7 tham số, quy ước Position Vector như proj4). */
(function (G) {
  'use strict';
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), b = a * (1 - f), ep2 = e2 / (1 - e2);
  const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n;
  const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64);
  const al = [0, n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440, 61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280];
  const be = [0, n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440, 17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
  const de = [0, 2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45, 7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45, 56 * n3 / 15 - 136 * n4 / 35, 4279 * n4 / 630];
  const e = Math.sqrt(e2);
  const D2R = Math.PI / 180, S2R = Math.PI / (180 * 3600);
  const TW = [-191.90441429, -39.30318279, -111.45032835, -0.00928836 * S2R, 0.01975479 * S2R, -0.00427372 * S2R, 1 + 0.252906278e-6];

  function tmFwd(lat, lon, lon0, k0, FE) {
    const phi = lat * D2R, lam = (lon - lon0) * D2R;
    const s = Math.sin(phi);
    const t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
    const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let xi = xi1, eta = eta1;
    for (let j = 1; j <= 4; j++) { xi += al[j] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta += al[j] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
    return [FE + k0 * A * eta, k0 * A * xi];
  }
  function tmInv(E, N, lon0, k0, FE) {
    const xi = N / (k0 * A), eta = (E - FE) / (k0 * A);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 4; j++) { xi1 -= be[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); eta1 -= be[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
    let phi = chi; for (let j = 1; j <= 4; j++) phi += de[j] * Math.sin(2 * j * chi);
    return [phi / D2R, lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) / D2R];
  }
  function geo2ecef(lat, lon, h) {
    const p = lat * D2R, l = lon * D2R, sp = Math.sin(p), N = a / Math.sqrt(1 - e2 * sp * sp);
    return [(N + h) * Math.cos(p) * Math.cos(l), (N + h) * Math.cos(p) * Math.sin(l), (N * (1 - e2) + h) * sp];
  }
  function ecef2geo(x, y, z) {
    const p = Math.hypot(x, y), th = Math.atan2(z * a, p * b);
    const lat = Math.atan2(z + ep2 * b * Math.pow(Math.sin(th), 3), p - e2 * a * Math.pow(Math.cos(th), 3));
    return [lat / D2R, Math.atan2(y, x) / D2R];
  }
  function vn2wgsECEF(x, y, z) {
    const [dx, dy, dz, rx, ry, rz, m] = TW;
    return [m * (x - rz * y + ry * z) + dx, m * (rz * x + y - rx * z) + dy, m * (-ry * x + rx * y + z) + dz];
  }
  function wgs2vnECEF(x, y, z) {
    const [dx, dy, dz, rx, ry, rz, m] = TW;
    const xt = (x - dx) / m, yt = (y - dy) / m, zt = (z - dz) / m;
    return [xt + rz * yt - ry * zt, -rz * xt + yt + rx * zt, ry * xt - rx * yt + zt];
  }
  /* crs: {type:'vn2000', lon0:105, k0:0.9999} | {type:'wgs84'} */
  function toWGS(crs, E, N) {
    if (!crs || crs.type === 'wgs84') return [N, E];
    const [la, lo] = tmInv(E, N, crs.lon0, crs.k0, 500000);
    const c = geo2ecef(la, lo, 0); const w = vn2wgsECEF(c[0], c[1], c[2]);
    return ecef2geo(w[0], w[1], w[2]);
  }
  function fromWGS(crs, lat, lon) {
    if (!crs || crs.type === 'wgs84') return [lon, lat];
    const c = geo2ecef(lat, lon, 0); const v = wgs2vnECEF(c[0], c[1], c[2]); const g = ecef2geo(v[0], v[1], v[2]);
    return tmFwd(g[0], g[1], crs.lon0, crs.k0, 500000);
  }
  const HN = { type: 'vn2000', lon0: 105, k0: 0.9999 };
  G.Geo = { toWGS, fromWGS, tmFwd, tmInv, HN };
  if (typeof module !== 'undefined' && module.exports) module.exports = G.Geo;
})(typeof globalThis !== 'undefined' ? globalThis : this);
