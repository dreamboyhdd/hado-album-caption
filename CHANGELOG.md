# Nhật ký thay đổi (Changelog)

Mỗi lần bổ sung tính năng mới, cải tiến hoặc sửa lỗi, ghi lại vào mục **`[Unreleased]`** bên dưới.
Khi phát hành phiên bản mới lên GitHub, đổi tên thành `## [X.Y.Z] - YYYY-MM-DD` (khớp với `version` trong `package.json`). GitHub Actions (`.github/workflows/release.yml`) sẽ tự động lấy nội dung mục đó đưa vào phần **Release notes** trên GitHub Releases (và hiển thị trong tooltip cập nhật của ứng dụng).

## [Unreleased]

## [1.3.0] - 2026-12-27

### Tính năng mới
- **Cột số thứ tự (STT) trong ô nhập List Text:** hiển thị STT (`01`, `02`, …) bên trái từng dòng khớp với danh sách kéo thả bên dưới (không đánh số dòng trống), tự động đồng bộ khi cuộn hoặc dòng tự xuống hàng, và tô màu xanh lá cho các dòng đã được sử dụng trên ảnh.

### Cải tiến
- **Tự động ghi Release notes khi phát hành trên GitHub:** quy trình GitHub Actions tự động trích nội dung thay đổi từ `CHANGELOG.md` (hoặc lịch sử commit nếu chưa ghi) để hiển thị trên GitHub Releases và tooltip cập nhật của ứng dụng.

## [1.2.0] - 2026-12-26

### Tính năng mới
- Phát hành **Hado Album Caption v1.2.0** cho Windows (hỗ trợ thêm chữ nhanh cho album 50–100 ảnh, kéo thả List Text, WYSIWYG đầy đủ, phím tắt liền mạch, lưu ảnh atomic an toàn).
- Tích hợp **tự động cập nhật (Auto-Update)** qua GitHub Releases bằng `electron-updater` và quy trình build tự động bằng GitHub Actions.
