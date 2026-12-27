# Mục Quản lý lớp gốc (quanly.js) — tài liệu bàn giao

Cho phép chủ trang (anh Thắng) tự **đăng, thay bản vẽ, sửa thông tin, tạm ẩn, gỡ** lớp gốc ngay trên trang, không cần công cụ dựng và không cần Claude.

- Mở: `https://tuongphucthang-hash.github.io/tracuu-qh/#quanly`. Sau lần kết nối đầu, bảng lớp của máy đó có nút **Quản lý lớp gốc**.
- Mã nguồn: `tools/src/quanly.js` (một tệp, có chú thích từng khối). `tools/qh.py page` chép ra `quanly.js` ở gốc kho. Tệp chỉ tải khi mở mục Quản lý; người xem thường không tải.
- Cửa vào trong `tools/src/app.js`: khối "Quản lý lớp gốc" (`qlOpen`, `qlButton`), nút `#btnAdm` trong `index.tpl.html`.

## Cách hoạt động

1. **Mã truy cập**: fine-grained token của chủ kho, chỉ kho `tracuu-qh`, quyền *Contents: Read and write*. Màn hình kết nối có đường dẫn điền sẵn tên, hạn 366 ngày, quyền. Mã lưu ở `localStorage` (`tcqh:ghtok`, nếu chọn ghi nhớ) và `sessionStorage`; chỉ gửi tới `api.github.com`. Lúc kết nối có thử ghi thật một tệp rời (blob) để chắc mã ghi được.
2. **Đọc kho** (`load`): `git/ref` → `git/commits` → `git/trees?recursive=1` → `git/blobs` (`data/layers.json`, `data/key.json`). Mọi lệnh đọc dùng `cache: 'no-store'` (GitHub cho giữ 60 giây).
3. **Thay đổi chờ đăng** là danh sách thao tác (`add`, `rep`, `edit`, `del`, `eset`, `nset`); danh sách lớp sau khi sửa = bản trên kho + lần lượt từng thao tác (`catNow`). Kho đổi từ nơi khác thì đọc lại rồi áp lại.
4. **Đăng** (`publish`) = một commit:
   - ghi thử (`verify`): nhờ GitHub dựng lại y nguyên thư mục `data` và thư mục gốc từ danh sách mục hiện có; mã cây phải trùng bản đang có, không thì dừng;
   - mỗi lớp mới / lớp thay: dựng tệp, mã hóa, tự mở lại kiểm tra, tải lên (`git/blobs`), đối chiếu SHA;
   - `data/layers.json` tải lên thành blob, đối chiếu SHA;
   - cây `data` mới và cây gốc mới đều liệt kê đủ từng mục (không dùng `base_tree`, không dùng `sha: null`);
   - `git/commits` (ghi chú bắt đầu bằng `[Quản lý]`) → `PATCH git/refs/heads/<nhánh>` với `force: false`.
5. **Hoàn tác**: chỉ khi commit mới nhất là của mục Quản lý; tạo commit mới có cây thư mục của commit cha.
6. **Theo dõi trang dựng xong**: hỏi lại `data/layers.json` trên trang cho tới khi trùng bản vừa ghi.

## Định dạng lớp đăng từ đây ("một tệp")

`<dir>.bin` = mã hóa( gzip( u32 độ dài đầu tệp + đầu tệp JSON + dữ liệu `CadConv.compact` ) ) — lấy y nguyên bản ghi của lớp **thêm thử** trong trình duyệt (IndexedDB), nên trên trang hiện đúng như lúc xem thử. `bootCad` đọc bằng nhánh không chia gói. Khóa: AES-GCM 256 riêng từng lớp, bọc bằng khóa công khai trong `data/key.json` (giống `tools/lib/common.py: wrap`) — không cần mật khẩu trang.

Khác lớp dựng bằng `tools/qh.py cad`: không chia gói theo vùng, không ảnh tổng quan, không cắt theo ranh / tách triện / chú giải vẽ từ CAD. Hợp với bản vẽ cỡ QHPK, QHC xã, QHCT (tệp vài MB). Bản cỡ QHTT toàn thành phố vẫn dựng bằng công cụ.

Trường mới trong `data/layers.json`:
- `ql: {t, src}` — lớp đăng / thay từ mục Quản lý (thời điểm, tên tệp gốc);
- `hid: [tên lớp CAD]` — lớp CAD tắt sẵn. `bootCad` áp dụng khi người xem chưa tự chỉnh (dấu `hs` trong trạng thái lưu = `hidSig` của mặc định lúc đó; mặc định đổi thì máy người xem theo mặc định mới);
- `crs` — hệ tọa độ khi khác VN-2000 KTT 105° múi 3° (ranh từ bảng tọa độ ở kinh tuyến khác).

Thay bản vẽ thì bỏ các trường chỉ đúng với bản dựng cũ (`ovr`, `skip`, `zone`, `hide`, `fix`, `only`, `style`, `tstyle`, `nomask`, `gon`, `leg`, `legk`, `legimg`, `z0`, `z1`); `skip` chuyển thành `hid`. Lớp có thiết lập dựng riêng (mọi trường trên trừ `skip`, `ovr`) bị **khóa không cho thay** ở đây: `moi`, `rgpk`, `rgxa`, `cuc9`.

## Thay đổi kèm theo ở phần còn lại của trang

- **Tên lớp gốc**: tên trong danh sách lớp là chính. Trạng thái lưu trên máy người xem chỉ ghi tên khi họ tự đổi, kèm `cn` = tên gốc lúc đổi; tên gốc đổi thì bỏ tên tự đặt (`saveLayerState`, `applyLayerState`, `stubLayer`, `LY.cname`). Trước đây máy đã lưu trạng thái sẽ không thấy tên mới.
- **Tải sẵn lúc mở trang** (`tools/lib/page.py`): danh sách chỉ mục ghi sẵn trong `index.html` được đối chiếu với `data/layers.json` thật khi tệp này về tới; yêu cầu thừa bị hủy, yêu cầu thiếu được gửi. Nhờ vậy mục Quản lý không phải dựng lại `index.html` (mã bản trang `page.h` giữ nguyên, người đang xem nhận thay đổi qua `freshCheck`).
- `tools/qh.py list / edit / remove / cad` vẫn dùng được với lớp đăng từ mục Quản lý (`cad --id <mã>` dựng lại lớp đó thành bản chia gói).

## Kiểm tra

```
python3 tools/kiem_tra_quan_ly.py     # phải ra "KẾT QUẢ: ỔN" (20 mục); không cần mật khẩu, không đụng GitHub thật
```
Bài này dựng một trang thử có khóa riêng trong thư mục tạm thành kho git thật; `tools/lib/ghmock.py` đóng vai GitHub API (ghi vào kho đó bằng lệnh git, có mã đúng / mã chỉ đọc / mã sai, lỗi giả lập, "nơi khác vừa ghi") và phục vụ trang từ kho đó.

Đã thử thêm trong phiên làm việc 27/12/2026 (với bản sao trang thật 49 lớp và DWG thật): 49 + 21 mục ở Chromium, 7 mục mỗi loại ở cỡ điện thoại Android, lõi Safari, Firefox — lớp đăng lên vẽ giống hệt bản thêm thử khi so từng điểm ảnh.

## Chưa thử với GitHub thật

Máy dựng không gọi được lệnh ghi của GitHub API (cần mã của chủ kho), nên phần ghi mới chỉ chạy với kho giả lập. Đã đối chiếu với GitHub thật: dạng các câu trả lời đọc (ref, commit, cây thư mục đệ quy, blob thô, danh sách commit), tiêu đề CORS của lệnh đọc, và việc liệt kê đủ mục thì dựng lại đúng mã cây của kho thật (bằng `git mktree`). Lần dùng thật đầu tiên: bước ghi thử (`verify`) chạy ngay khi mở mục Quản lý; không đạt thì có dòng đỏ "Chưa nên đăng" và không có gì bị đổi.

## Việc còn lại / ý tưởng

- Lớp ảnh (KMZ ảnh phủ) chưa đăng được từ đây.
- Chưa sắp lại thứ tự lớp trong bộ (lớp mới vào cuối bộ).
- Bản vẽ rất nặng: muốn tự đăng được thì phải viết phần chia gói theo vùng (tile v2 của `tools/lib/cad.py`) bằng JavaScript.
- Lịch sử kho đã dọn ngày 27/12/2026 theo yêu cầu của anh Thắng: bỏ hết các bản cũ, bắt đầu lại từ bản hôm đó (trang ~290 MB). Mỗi lần đăng lớp, lịch sử thêm vài MB; dọn lần nữa vẫn cần anh Thắng đồng ý rõ ràng ngay trong phiên (xem kỹ năng cap-nhat-tra-cuu-qh). Sau mỗi lần dọn, bản sao kho ở nơi khác phải lấy lại từ đầu: clone mới, hoặc `git fetch origin` rồi `git reset --hard origin/main` — không gộp, không đẩy đè bản cũ lên.
