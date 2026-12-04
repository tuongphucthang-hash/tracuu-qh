# Chuyển tọa độ VN-2000 (TM, kinh tuyến trục 105°, k0 0,9999 — Hà Nội) ↔ WGS84.
# Chép đúng công thức của src/geo.js để ảnh dựng sẵn khớp với trang. Nhận mảng numpy.
import numpy as np

a = 6378137.0; f = 1 / 298.257223563; e2 = f * (2 - f); b = a * (1 - f); ep2 = e2 / (1 - e2)
n = f / (2 - f); n2 = n * n; n3 = n2 * n; n4 = n3 * n
A = a / (1 + n) * (1 + n2 / 4 + n4 / 64)
al = [0, n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440, 61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280]
be = [0, n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440, 17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280]
de = [0, 2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45, 7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45, 56 * n3 / 15 - 136 * n4 / 35, 4279 * n4 / 630]
e = np.sqrt(e2); D2R = np.pi / 180; S2R = np.pi / (180 * 3600)
TW = [-191.90441429, -39.30318279, -111.45032835, -0.00928836 * S2R, 0.01975479 * S2R, -0.00427372 * S2R, 1 + 0.252906278e-6]
LON0, K0, FE = 105.0, 0.9999, 500000.0


def tm_fwd(lat, lon, lon0=LON0, k0=K0):
    phi = lat * D2R; lam = (lon - lon0) * D2R; s = np.sin(phi)
    t = np.sinh(np.arctanh(s) - e * np.arctanh(e * s))
    xi1 = np.arctan2(t, np.cos(lam)); eta1 = np.arctanh(np.sin(lam) / np.sqrt(1 + t * t)); xi = xi1; eta = eta1
    for j in range(1, 5):
        xi = xi + al[j] * np.sin(2 * j * xi1) * np.cosh(2 * j * eta1); eta = eta + al[j] * np.cos(2 * j * xi1) * np.sinh(2 * j * eta1)
    return FE + k0 * A * eta, k0 * A * xi


def tm_inv(E, N, lon0=LON0, k0=K0):
    xi = N / (k0 * A); eta = (E - FE) / (k0 * A); xi1 = xi; eta1 = eta
    for j in range(1, 5):
        xi1 = xi1 - be[j] * np.sin(2 * j * xi) * np.cosh(2 * j * eta); eta1 = eta1 - be[j] * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    chi = np.arcsin(np.sin(xi1) / np.cosh(eta1)); phi = chi
    for j in range(1, 5): phi = phi + de[j] * np.sin(2 * j * chi)
    return phi / D2R, lon0 + np.arctan2(np.sinh(eta1), np.cos(xi1)) / D2R


def _g2e(lat, lon):
    p = lat * D2R; l = lon * D2R; sp = np.sin(p); N = a / np.sqrt(1 - e2 * sp * sp)
    return N * np.cos(p) * np.cos(l), N * np.cos(p) * np.sin(l), N * (1 - e2) * sp


def _e2g(x, y, z):
    p = np.hypot(x, y); th = np.arctan2(z * a, p * b)
    lat = np.arctan2(z + ep2 * b * np.sin(th) ** 3, p - e2 * a * np.cos(th) ** 3)
    return lat / D2R, np.arctan2(y, x) / D2R


def vn2wgs(E, N):
    """VN-2000 (m) → (lat, lon) WGS84"""
    E = np.asarray(E, float); N = np.asarray(N, float)
    la, lo = tm_inv(E, N); x, y, z = _g2e(la, lo)
    dx, dy, dz, rx, ry, rz, m = TW
    return _e2g(m * (x - rz * y + ry * z) + dx, m * (rz * x + y - rx * z) + dy, m * (-ry * x + rx * y + z) + dz)


def wgs2vn(lat, lon):
    """(lat, lon) WGS84 → VN-2000 (E, N) m"""
    lat = np.asarray(lat, float); lon = np.asarray(lon, float)
    x, y, z = _g2e(lat, lon); dx, dy, dz, rx, ry, rz, m = TW
    xt = (x - dx) / m; yt = (y - dy) / m; zt = (z - dz) / m
    la, lo = _e2g(xt + rz * yt - ry * zt, -rz * xt + yt + rx * zt, ry * xt - rx * yt + zt)
    return tm_fwd(la, lo)
