# Công cụ cập nhật trang

Mã nguồn trang (`src/`) và công cụ dựng dữ liệu (`qh.py`). Dữ liệu quy hoạch trong `data/` được mã hóa; mật khẩu không nằm trong kho.

```
python3 tools/qh.py setup        # cài thư viện, kiểm tra mật khẩu (/tmp/qh_pw.txt hoặc biến QH_PW)
python3 tools/qh.py list         # danh sách lớp
python3 tools/qh.py cad BAN_VE.dwg --id moi                 # thay lớp QHTT mới nhất
python3 tools/qh.py raster BAN_DO.kmz --id ten --name "…"   # thêm lớp ảnh
python3 tools/qh.py page         # dựng lại index.html sau khi sửa src/
python3 tools/qh.py check --view 21.03,105.85,13 --shot /tmp/kt.png
python3 tools/qh.py -h           # đầy đủ
```
