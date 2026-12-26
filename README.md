# Hado Album Caption (Windows)

Phần mềm desktop chạy trên Windows giúp **thêm chữ nhanh và liên tục cho từng album 50–100 ảnh**, giao diện hiện đại bằng **Electron + React + TypeScript**.

- Kho mã nguồn & phát hành: https://github.com/dreamboyhdd/hado-album-caption

## Tính năng chính

- **Tối ưu tốc độ cho album 50–100 ảnh**
  - Mở thư mục hoặc kéo thả trực tiếp thư mục/ảnh vào cửa sổ (hỗ trợ `JPG`, `JPEG`, `PNG`, `WEBP`).
  - Thanh ảnh thu nhỏ (Filmstrip) có bộ lọc: **Tất cả / Chưa chỉnh / Chưa lưu / Đã lưu** và thanh tiến độ.
  - Tự động **nhớ kiểu chữ, hiệu ứng và vị trí** khi thêm chữ sang ảnh tiếp theo.
  - Phím tắt liền mạch: `T` (thêm chữ & focus ngay) → gõ nội dung → `Ctrl + Enter` (lưu trực tiếp & sang ảnh kế tiếp).
- **Trình chỉnh sửa chữ đầy đủ (WYSIWYG 100%)**
  - Nhiều lớp chữ trên cùng 1 ảnh, hỗ trợ gõ nhiều dòng tiếng Việt có dấu.
  - Kéo thả vị trí tự do (có đường căn giữa tự bắt dính — Snap Guides).
  - Kéo 4 góc để phóng to/thu nhỏ tỉ lệ đồng đều (cả viền, đổ bóng và hộp nền đều co giãn theo).
  - Núm xoay góc trực quan (giữ `Shift` để bắt góc từng `15°`).
  - Double-click hoặc nhấn `Enter` để sửa chữ trực tiếp ngay trên ảnh.
  - Đọc toàn bộ **phông chữ Windows** đã cài trên máy, có ô tìm kiếm và xem trước tiếng Việt.
  - Đầy đủ định dạng: **Đậm, Nghiêng, Gạch chân, Căn lề, Giãn dòng, Giãn chữ, Giới hạn chiều rộng, Độ mờ**.
  - Hiệu ứng: **Viền chữ (Stroke)**, **Đổ bóng (Shadow)**, **Hộp nền bo góc (Background Box)**.
  - 6 mẫu thiết kế nhanh (Presets) + nút **Đặt mặc định** cho cả album.
- **Lưu ảnh trực tiếp & an toàn**
  - Ghi đè **nguyên độ phân giải gốc** của ảnh (ghi qua file tạm atomic để tránh hỏng file nếu mất điện).
  - Hỗ trợ `Undo / Redo` riêng cho từng ảnh (`Ctrl + Z` / `Ctrl + Y`).
  - Trong cùng phiên làm việc, phần mềm tự động lưu tạm bản gốc trong thư mục temp của Windows để nếu bạn quay lại sửa lỗi chính tả trên ảnh đã lưu thì chữ **không bị chồng nét**, đồng thời có nút **Khôi phục ảnh gốc**. Bản tạm sẽ tự dọn khi tắt phần mềm.
  - Cảnh báo lưu tất cả ảnh chưa lưu trước khi thoát hoặc đổi album.

## Phím tắt nhanh

| Phím tắt | Tác dụng |
|---|---|
| `Ctrl + Space` *(hoặc `Ctrl + Enter`)* | Lưu trực tiếp ảnh hiện tại & chuyển sang ảnh tiếp theo |
| `Ctrl + Alt trái` | Trở lại ảnh trước |
| `Ctrl + S` | Lưu trực tiếp ảnh hiện tại |
| `Ctrl + Shift + S` | Lưu tất cả ảnh chưa lưu |
| `↓` hoặc `C` | Chèn nhanh dòng chữ chưa dùng (chưa có tích xanh) tiếp theo trong List Text |
| `↑` hoặc `Delete` | Xoá lớp chữ đang chọn (hoặc lớp trên cùng) |
| `T` | Thêm hộp chữ mới (kế thừa style ảnh gần nhất) |
| `Enter` | Sửa nội dung chữ trực tiếp trên ảnh |
| `Esc` | Thoát chế độ gõ chữ / bỏ chọn |
| `←` / `→` (hoặc `PageUp` / `PageDown`) | Ảnh trước / Ảnh tiếp theo |
| `Ctrl + ←` / `Ctrl + →` | Chuyển ảnh ngay cả khi đang gõ chữ |
| `Ctrl + Z` / `Ctrl + Y` | Hoàn tác / Làm lại |
| `Ctrl + C` / `Ctrl + V` | Sao chép / Dán lớp chữ sang ảnh khác |
| `Ctrl + D` | Nhân bản lớp chữ |
| `Shift + phím mũi tên` | Di chuyển tinh chỉnh vị trí chữ |
| `Delete` | Xoá lớp chữ đang chọn |
| `Space + kéo chuột` | Di chuyển vùng nhìn (Pan) |
| `Ctrl + cuộn chuột` | Phóng to / Thu nhỏ |
| `F1` | Mở bảng phím tắt |

## Cách chạy & đóng gói trên Windows

### 1. Cài đặt thư viện
```powershell
npm install
```

### 2. Chạy thử chế độ phát triển (Dev)
```powershell
npm run dev
```

### 3. Build và chạy bản hoàn chỉnh
```powershell
npm start
```

### 4. Đóng gói file cài đặt `.exe` / Portable cho Windows
```powershell
# Tạo bản cài đặt NSIS (.exe) hỗ trợ Auto-Update
npm run dist:nsis

# Tạo cả bản cài đặt NSIS (.exe) và bản chạy ngay (Portable .exe)
npm run dist:win

# Hoặc chỉ tạo file Portable (.exe)
npm run dist:portable
```
File thành phẩm sẽ nằm trong thư mục `release/`.

## Tự động cập nhật (Auto-Update qua GitHub Releases)
Ứng dụng sử dụng `electron-updater` kết nối tới **GitHub Releases** của repo `dreamboyhdd/hado-album-caption` (bản cài đặt **NSIS**).
- Khi mở app, phần mềm tự động kiểm tra bản mới ngầm sau ~4.5 giây (và mỗi 4 giờ).
- Khi có bản mới, app tự tải xuống ở nền và hiện nút **“Cập nhật vX.Y.Z • Khởi động lại”** ở thanh trạng thái dưới cùng (hoặc trong **Cài đặt → Phiên bản & Cập nhật tự động**).
- Nếu còn ảnh chưa lưu, app sẽ nhắc lưu trước khi khởi động lại để cài bản mới.

### Cách phát hành phiên bản mới (tự build trên GitHub Actions)
1. Nâng `version` trong `package.json` theo quy tắc SemVer bên dưới (vd: `1.2.1` hoặc `1.3.0`).
2. Cập nhật ghi chú tính năng mới / sửa lỗi trong [CHANGELOG.md](CHANGELOG.md): chuyển các mục từ `## [Unreleased]` sang `## [X.Y.Z] - YYYY-MM-DD` (khớp với `version` trong `package.json`).
3. Commit, tạo tag trùng với `version` và đẩy lên GitHub:
```powershell
git add -A
git commit -m "Release v1.2.1"
git tag v1.2.1
git push origin main
git push origin v1.2.1
```
4. GitHub Actions (`.github/workflows/release.yml`) sẽ tự build bộ cài NSIS `.exe` + `latest.yml` + `.blockmap`, tự lấy ghi chú từ `CHANGELOG.md` (hoặc tự tạo từ lịch sử commit nếu chưa ghi) để điền vào **Release notes**, và đăng lên **GitHub Releases**. Mọi máy đang cài bản cũ sẽ tự nhận được bản cập nhật.

## Quy tắc nâng phiên bản khi build `.exe` (SemVer `MAJOR.MINOR.PATCH`)
- **`PATCH` (`1.1.x`):** sửa lỗi nhỏ, tinh chỉnh màu sắc/khoảng cách/phím tắt.
- **`MINOR` (`1.x.0`):** thêm tính năng mới, cải tiến quy trình hoặc thiết kế lại cụm giao diện lớn (tương thích ngược).
- **`MAJOR` (`x.0.0`):** thay đổi kiến trúc hoặc định dạng file lưu ảnh không tương thích bản cũ.
