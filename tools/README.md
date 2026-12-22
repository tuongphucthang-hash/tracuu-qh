# Công cụ cập nhật trang

Mã nguồn trang (`src/`) và công cụ dựng dữ liệu (`qh.py`). Dữ liệu quy hoạch trong `data/` được mã hóa; mật khẩu không nằm trong kho.

```
python3 tools/qh.py setup        # cài thư viện, kiểm tra mật khẩu (/tmp/qh_pw.txt hoặc biến QH_PW)
python3 tools/qh.py list         # danh sách lớp
python3 tools/qh.py cad BAN_VE.dwg --id moi                 # thay lớp QHTT mới nhất
python3 tools/qh.py raster BAN_DO.kmz --id ten --name "…"   # thêm lớp ảnh
python3 tools/qh.py page         # dựng lại index.html sau khi sửa src/
python3 tools/qh.py check --view 21.03,105.85,13 --shot /tmp/kt.png
ENG=webkit N=6 python3 tools/kiem_tra_o.py   # sửa phần vẽ ô thì chạy thêm: lõi Safari phải ra "ô sai hình 0 lần"
python3 tools/qh.py -h           # đầy đủ
```

Bộ đọc CAD trên trang: `lib/libredwg.js` + `lib/libredwg.wasm.gz` (wasm nén gzip của gói @mlightcad/libredwg-web; `libredwg-wasm.js` là bản base64 cho trang chạy từ thư mục). Thay bộ đọc thì đổi `CADV` trong `src/app.js`.
