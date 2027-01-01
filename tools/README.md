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
python3 tools/kiem_tra_may_tinh.py           # sửa phần cuộn / kéo, ảnh chụp tạm, vẽ đón đầu, bộ nhớ đệm ô trên máy tính thì chạy thêm (và GPU=1 … cho đường card đồ họa): phải ra "KẾT QUẢ: ỔN"
python3 tools/do_toc_do.py                   # đo độ trễ cuộn / kéo với lớp nặng trên máy tính; chạy trước và sau khi sửa để so
python3 tools/kiem_tra_lien_ket_cad.py       # sửa phần Liên kết AutoCAD (trang hoặc tệp cầu nối) thì chạy: phải ra "KẾT QUẢ: ỔN"
python3 tools/kiem_tra_quan_ly.py            # sửa mục Quản lý lớp gốc (src/quanly.js, cửa vào trong app.js, đoạn tải sẵn ở lib/page.py) thì chạy: phải ra "KẾT QUẢ: ỔN"; không cần mật khẩu
python3 tools/trang_thu.py RA.html           # sửa bảng lớp, giao diện: dựng trang thử một tệp (đúng mã, đúng danh sách lớp, hình giả, không cần mật khẩu); mở với ?kt để tự chạy kiem_tra_bang_lop.js, phải ra "KẾT QUẢ: ỔN" (chạy cả ?kt&cu)
python3 tools/qh.py -h           # đầy đủ
```

Liên kết khung nhìn với AutoCAD đang mở: trang (mục "Liên kết khung nhìn với AutoCAD" trong `src/app.js`) hỏi một cầu nối chạy trên máy người dùng, là tệp `../lienket/QH-LienKet-AutoCAD.bat` (người dùng tải từ hộp hướng dẫn của trang, bấm đúp là chạy; bên trong là PowerShell có sẵn của Windows, nghe ở 127.0.0.1 cổng 37105–37107, gọi AutoCAD qua COM, chỉ trả lời đúng trang này). Tệp phải giữ toàn ký tự ASCII và xuống dòng kiểu Windows (CRLF). Máy dựng không có Windows / AutoCAD nên chỉ thử được bằng AutoCAD giả (`kiem_tra_lien_ket_cad.py`); phần gọi COM thật phải nhờ Thắng thử trên máy.

Mục Quản lý lớp gốc (`src/quanly.js` → `../quanly.js`, mở bằng `…/tracuu-qh/#quanly`): chủ trang tự đăng / thay bản vẽ / sửa / tạm ẩn / gỡ lớp gốc ngay trên trang bằng mã truy cập GitHub của mình; mỗi lần "Đăng lên trang" là một commit có ghi chú bắt đầu bằng `[Quản lý]`, sửa thẳng `data/layers.json` và thêm tệp `data/<mã>.bin` (lớp kiểu "một tệp", không chia gói). **Vì vậy kho có thể đổi mà không qua công cụ: luôn `git fetch` và lấy bản mới nhất trước khi sửa.** Chi tiết, định dạng, phần chưa thử với GitHub thật: xem `QUANLY.md`.

Bảng lớp (01/2027) có hai thẻ. "Chọn lớp": cây cố định theo loại quy hoạch từ cấp lớn xuống nhỏ (thứ tự nhóm: hằng `G_ORD` trong `src/app.js`; nhóm lạ đứng sau QHC xã), mỗi lớp chỉ có một chỗ bật tắt. "Đang bật": các lớp đang hiện, kéo đổi thứ tự vẽ, chỉnh độ đậm, hatch, chữ, lớp CAD, tắt từng lớp. Bộ lớp có trường `loai` (`qhc` hoặc `qhpk`) trong `../data/layers.json` được gộp theo loại (QHC xã, QHPK) rồi chia tiếp theo cực ghi trong trường `cuc` của lớp (`tt b d n ntn tn t tb sh`, tên cực: hằng `CUC`); thiếu `cuc` thì lớp nằm ở dòng "Chưa xếp cực". Dựng bằng `ghep_qhpk.py`: `them … --cuc <mã>` cho từng phân khu, bộ QHC xã ghi sẵn cực trong `<bộ>_parts.json`. Mục Quản lý có ô "Thuộc cực" khi sửa lớp.

Trong hộp Liên kết AutoCAD còn có cách không cần cài: nút "Chép lệnh zoom" (dán vào dòng lệnh AutoCAD: `'_.ZOOM _C *X,Y cao`) và ô tìm kiếm của trang nhận dòng kết quả lệnh ID của AutoCAD ("X = … Y = … Z = …").

Bộ đọc CAD trên trang: `lib/libredwg.js` + `lib/libredwg.wasm.gz` (wasm nén gzip của gói @mlightcad/libredwg-web; `libredwg-wasm.js` là bản base64 cho trang chạy từ thư mục). Thay bộ đọc thì đổi `CADV` trong `src/app.js`.
