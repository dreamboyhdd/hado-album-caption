import React from 'react';
import { CheckCircle2, Keyboard, ShieldCheck, Sparkles, X } from 'lucide-react';

interface OnboardingModalProps {
  onClose: (dontShowAgain: boolean) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={() => onClose(true)}>
      <div
        className="modal-card"
        style={{ width: 540, maxWidth: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={17} style={{ color: '#f59e0b' }} />
            Mẹo dùng nhanh Hado Album Caption
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={() => onClose(true)}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              background: 'rgba(59, 130, 246, 0.08)',
              border: '1px solid rgba(59, 130, 246, 0.28)',
              borderRadius: 10,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Keyboard size={14} /> 1. Quy trình vàng cho 50–100 ảnh
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Dán danh sách vào <strong>List Text</strong> → nhấn <kbd>↓</kbd> chèn dòng tiếp theo → nhấn{' '}
              <kbd>Ctrl + S</kbd> lưu ảnh → nhấn <kbd>→</kbd> sang ảnh kế tiếp. Nhấn <kbd>F1</kbd> bất cứ lúc nào để xem toàn bộ phím tắt.
            </div>
          </div>

          <div
            style={{
              background: 'rgba(168, 85, 247, 0.08)',
              border: '1px solid rgba(168, 85, 247, 0.28)',
              borderRadius: 10,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} /> 2. Mã hàng loạt tách riêng caption chính
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Vào <strong>Gallery Sắp xếp ảnh</strong> để đổi tên file, đánh mã sản phẩm & đóng dấu logo PNG hàng loạt.
              Lớp mã hàng loạt được tách riêng nên không làm xáo trộn style caption chính của bạn.
            </div>
          </div>

          <div
            style={{
              background: 'rgba(34, 197, 94, 0.08)',
              border: '1px solid rgba(34, 197, 94, 0.28)',
              borderRadius: 10,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} /> 3. An toàn dữ liệu & Xuất bản sạch
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              App tự động lưu <strong>bản nháp (Auto-Draft)</strong> khi máy tắt đột ngột và kiểm tra lỗi trước khi xuất.
              Khi gửi khách hoặc đăng Facebook/Shopee, dùng nút <strong>Save As</strong> để xuất <em>bản sạch nhẹ ~50%</em> và đúng kích thước kênh.
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={() => onClose(true)}>
            Đã hiểu, bắt đầu làm việc
          </button>
        </div>
      </div>
    </div>
  );
};
