#!/usr/bin/env python3
# Dựng lại bộ ảnh tổng quan 256 px (thư mục o1) của lớp CAD từ bộ 512 px sẵn có — xem tools/lib/ovr_nho.py.
#   python3 tools/ovr_nho.py <mã lớp> [...]   (cần khóa lớp trong phiên: lớp vừa dựng, hoặc có mật khẩu)
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
from ovr_nho import run  # noqa: E402
from common import die  # noqa: E402

if __name__ == '__main__':
    if len(sys.argv) < 2: die('cách dùng: ovr_nho.py <mã lớp> [...]')
    for lid in sys.argv[1:]: run(lid)
