# Nhật ký thay đổi (Changelog)

Mỗi lần bổ sung tính năng mới, cải tiến hoặc sửa lỗi, ghi lại vào mục **`[Unreleased]`** bên dưới.
Khi phát hành phiên bản mới lên GitHub, đổi tên thành `## [X.Y.Z] - YYYY-MM-DD` (khớp với `version` trong `package.json`). GitHub Actions (`.github/workflows/release.yml`) sẽ tự động lấy nội dung mục đó đưa vào phần **Release notes** trên GitHub Releases (và hiển thị trong tooltip cập nhật của ứng dụng).

## [Unreleased]

## [1.5.0] - 2026-12-27

### Tính năng mới
- **Thêm text / Đánh mã sản phẩm & brand hàng loạt (trong Gallery):**
  - Thiết lập thành **bộ quy tắc** có sẵn (`Chuẩn dễ tìm`, `Gọn số`, `Brand + Mã`, `Chỉ Brand`) và cho phép **lưu/xoá quy tắc riêng**.
  - Tuỳ chỉnh bật/tắt & sắp xếp thứ tự 6 thành phần (`Ngày`, `Tháng`, `Năm cuối`, `Album`, `STT`, `Brand`), tự gom ngày gọn (`27126`), chọn dấu ngăn cách, đệm số `0` và đánh STT theo nhóm lọc hoặc theo đúng STT gốc album.
  - Chọn phạm vi **Tất cả ảnh** / **Chỉ ảnh có edit text** / **Chỉ ảnh chưa có text** + nút **Xoá hàng loạt** an toàn (mặc định chỉ xoá lớp mã `batch-`, giữ nguyên caption sản phẩm).
  - **Style nhanh tối giản** & **khung xem trước kéo thả trực tiếp trên ảnh gốc** (khớp tỉ lệ thật của ảnh kể cả ảnh đã xoay `90°`/`270°`, cho đặt sát 4 góc `2%–98%`, nhập trực tiếp `X/Y (%)`, tự động lưu vị trí & style ngay lập tức).
- **Quy tắc đặt tên file & Album trong Cài đặt:**
  - Dùng chung logic quy tắc (`27126-A1-01.jpg`) để tự động đổi tên toàn bộ album ngay trong **Gallery Sắp xếp ảnh** (nút ⚙️ mở thẳng cài đặt quy tắc).
  - **Chống trùng mã album:** tự lưu danh sách mã đã dùng, cảnh báo vàng nếu trùng và có nút **✨** tự nhảy sang số Album chưa dùng tiếp theo.

### Cải tiến & Sửa lỗi
- **Tách biệt hoàn toàn lớp mã hàng loạt (`batch-`) khỏi quy tắc thêm text chính:** khi thêm/kéo/sửa mã hàng loạt sẽ không làm ảnh hưởng `lastUsedStyle`, vị trí kế thừa từ List Text (`↓` / `+`), dấu tích xanh trên List Text, bộ lọc **Đã có chữ** trong Tạo video nhanh hay phím tắt `↑` xoá lớp trên cùng.
- Nâng `z-index` của `.modal-backdrop` lên `1800` để modal **Cài đặt** luôn hiển thị phía trên Gallery Sắp xếp ảnh.

## [1.4.2] - 2026-12-27

### Cải tiến
- **Tự động cập nhật ngầm (Silent Auto-Update):** chuyển sang `quitAndInstall(true, true)` kèm `autoRunAppAfterInstall = true`. Từ bản này trở đi, khi bấm **“Cập nhật • Khởi động lại”**, phần mềm sẽ tự đóng, cập nhật ngầm trong vài giây **không cần bấm qua trình cài đặt** rồi tự mở lại ngay bản mới.

## [1.4.1] - 2026-12-27

### Cải tiến & Sửa lỗi
- **Lưu tiến trình Tạo video nhanh theo từng album workspace:** bấm `Esc`, `Quay lại`, mở `Cửa sổ riêng`, đổi album hoặc tải lại app đều tự động khôi phục nguyên thứ tự & thời lượng từng clip, tỉ lệ khung hình, kiểu khớp ảnh, hiệu ứng chuyển cảnh, zoom timeline, playhead, tuỳ chọn xuất video và cả file âm thanh (lưu qua `IndexedDB`, không lo giới hạn 5MB của `localStorage`).

## [1.4.0] - 2026-12-27

### Tính năng mới
- **Trang Gallery Sắp xếp ảnh:** mở ngay trong app hoặc tách thành **cửa sổ riêng độc lập** (đồng bộ realtime, đồng nhất header Windows & chặn phím `Alt` bật menu). Hỗ trợ xem **Lưới (Nhỏ/Vừa/Lớn)** & **Danh sách**, kéo thả mượt (Pointer Events + FLIP animation), sắp xếp nhanh **A–Z / Đảo ngược**, **xoay nhanh 90°** ngay trên thẻ ảnh, phím **`Ctrl + S`** áp dụng sắp xếp kèm overlay loading tối giản, và **tự động gắn/cập nhật tiền tố STT** an toàn (2 pha qua file tạm, tự gỡ tiền tố số cũ).
- **Trình Tạo video nhanh kiểu CapCut:** mở ngay trong app hoặc tách **cửa sổ riêng độc lập**. Hỗ trợ lọc ảnh **Đã có chữ**, kéo thả **âm thanh & ảnh từ bên ngoài** thẳng vào kho media hoặc timeline, xem trước có hiệu ứng **Mờ dần / Zoom nhẹ / Nền mờ vừa khung**, chỉnh thời lượng tất cả ảnh **`0.2s–15s`** kèm nút **Vừa bài nhạc**, timeline đa track có **thanh cuộn ngang custom**, kéo giãn 3 panel (trái/phải/dưới), menu chuột phải đầy đủ, và **hộp thoại xuất video** chọn định dạng (`MP4 (H.264)`, `WebM VP9`, `WebM VP8`), chất lượng (`720p` / `1080p` / `1080p Cao` chuẩn TikTok & Reels), `30/60 fps` và tỉ lệ **`9:16` / `1:1` / `16:9` / `Gốc`**.
- **Save As (Lưu toàn bộ album sang thư mục khác):** thay nút **Lưu & Tiếp** trên header, hỗ trợ copy nguyên bản cho ảnh chưa chỉnh và xuất đầy đủ ảnh đã chỉnh sang thư mục mới.
- **Kéo thả thêm ảnh vào album & xoá ảnh:** kéo thả 1 hoặc nhiều ảnh từ bên ngoài thẳng vào thanh Filmstrip; bấm **`Delete`** hoặc chuột phải trên ảnh thu nhỏ để **Bỏ khỏi album** hoặc **Xoá file ảnh** (vào Thùng rác Windows trên bản app).
- **Menu chuột phải trên khung ảnh:** chuột phải vào lớp chữ (Sửa / Sao chép / Dán / Nhân bản / Thứ tự lớp / Xoá) hoặc vùng ảnh trống (Thêm chữ nhanh / Chèn dòng List Text tiếp / Dán / **Lưu ảnh này**).
- **Thước đo căn chỉnh `px` & mốc `100px`:** khi kéo chữ sẽ hiện đường gióng nét đứt, khoảng cách `px` tới mép trên/dưới/trái/phải và 2 đường bắt dính cố định cách **`Top 100px` / `Bottom 100px`**.

### Cải tiến & Sửa lỗi
- Tinh gọn bộ phím tắt (bỏ `Ctrl + Space`, `Ctrl + Enter`, `Ctrl + D`, `Ctrl + ←/→`, `PageUp/PageDown`, `Ctrl + Alt trái`, `C`, `Backspace`, `Space + kéo`, `Ctrl + cuộn`; giữ `Delete` xoá chữ/ảnh và `Ctrl + S` trong Gallery).
- Thiết kế lại bảng **Phím tắt thao tác nhanh (`F1`)** theo 4 nhóm dễ đọc hơn.
- Chuyển nút ẩn/hiện thanh ảnh thu nhỏ lên header, gỡ cụm `Ảnh X/Y` thừa bên phải Filmstrip, và đưa `Đã dùng: X/Y` + `Ẩn đã dùng` xuống cùng ô tìm kiếm List Text.
- Chỉnh sửa lỗi sửa chữ nhanh trong Gallery (double-click nút xoay 90° không còn làm thoát trang Gallery) và lỗi đổi tên ảnh hàng loạt trên bản Web (`webFallback.ts` đọc toàn bộ bytes vào RAM và kiểm tra dung lượng trước khi xoá tên cũ).
- Nâng cấp thanh tiêu đề cửa sổ phụ & chặn phím `Alt` bật menu hệ thống trên cả `mainWindow`, `galleryWindow`, `videoWindow`.

## [1.3.0] - 2026-12-27

### Tính năng mới
- **Cột số thứ tự (STT) trong ô nhập List Text:** hiển thị STT (`01`, `02`, …) bên trái từng dòng khớp với danh sách kéo thả bên dưới (không đánh số dòng trống), tự động đồng bộ khi cuộn hoặc dòng tự xuống hàng, và tô màu xanh lá cho các dòng đã được sử dụng trên ảnh.

### Cải tiến
- **Tự động ghi Release notes khi phát hành trên GitHub:** quy trình GitHub Actions tự động trích nội dung thay đổi từ `CHANGELOG.md` (hoặc lịch sử commit nếu chưa ghi) để hiển thị trên GitHub Releases và tooltip cập nhật của ứng dụng.

## [1.2.0] - 2026-12-26

### Tính năng mới
- Phát hành **Hado Album Caption v1.2.0** cho Windows (hỗ trợ thêm chữ nhanh cho album 50–100 ảnh, kéo thả List Text, WYSIWYG đầy đủ, phím tắt liền mạch, lưu ảnh atomic an toàn).
- Tích hợp **tự động cập nhật (Auto-Update)** qua GitHub Releases bằng `electron-updater` và quy trình build tự động bằng GitHub Actions.
