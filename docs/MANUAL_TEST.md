# Hướng dẫn kiểm thử thủ công — PTIT Scheduler v3.4.0

## 1. Kiểm thử nhanh cục bộ (không cần mạng / không cần đăng nhập ĐKMH)

1. Chạy toàn bộ unit test tự động (Node ≥ 22):
   ```powershell
   npm test
   ```
   Kỳ vọng: tất cả test pass, 0 lỗi.
2. Chạy benchmark bộ giải:
   ```powershell
   node bench/solver-bench.js
   ```
   Kỳ vọng: in bảng kết quả 5 kịch bản (8×12, 8×15 tight, 12×15, 12×20 tight, 16×20 tight) trong vài giây.
3. Mở `tests/overlay-smoke.html` trong trình duyệt (Chrome/Edge) để kiểm tra giao diện Shadow DOM:
   - Xác nhận hiển thị 2 băng ma trận 20 tuần, click trực tiếp dòng môn học tự ghim màu vàng (`pinned`), bấm `×` lần 1 chuyển sang tag xanh (`free`), bấm `×` lần 2 xóa môn.
   - Kiểm tra ô nhập lệnh nhanh trong mục Bộ lọc hoạt động với câu tiếng Việt.

## 2. Kiểm thử trên trang ĐKMH PTIT thật (`https://dkmh.ptit.edu.vn/course-registration/`)

1. Mở `chrome://extensions` (hoặc `edge://extensions`), bật **Developer mode**, chọn **Load unpacked** trỏ vào thư mục repo.
2. Xác nhận trong chi tiết extension:
   - Phiên bản: `3.4.0`
   - Quyền chỉ gồm `storage` và host `https://dkmh.ptit.edu.vn/*`.
   - Không có Service Worker / background script chạy nền.
3. Đăng nhập trang ĐKMH PTIT, thực hiện tìm kiếm môn học để kích hoạt `w-locdsnhomto`:
   - Mở DevTools → Network: xác nhận extension **KHÔNG bao giờ** gọi `w-xulydangky`, chỉ đọc thụ động `w-locdsnhomto`.
   - Xác nhận thanh **PTIT Scheduler** nhúng phía trên phần điều kiện lọc, giữ nguyên font/màu Mantine + đỏ PTIT.
4. **Kiểm tra báo cáo dữ liệu thiếu & môn chưa xếp lịch (Phase 3):**
   - Nếu có lớp lỗi/thiếu ngày TKB hoặc lỗi tải trang: kiểm tra banner vàng mở rộng được (`Cảnh báo dữ liệu`) liệt kê rõ mã môn, nhóm và lý do.
   - Nếu có môn chưa có lịch cố định (TKB rỗng / `"Chưa xếp lịch"`): kiểm tra môn vẫn tham gia xếp lịch được và có nhãn `"Chưa có lịch cố định"` ở danh sách chi tiết.
5. **Kiểm tra chấm điểm & thứ tự ưu tiên (Phase 1):**
   - Bật nhiều tiêu chí lọc mềm, đổi vị trí `#1` và `#2` bằng nút `↑`/`↓`, bấm **Lọc**: xác nhận điểm hiển thị 1 chữ số thập phân (`xx.x/100`), không bị dính 0.0 hàng loạt khi bật nhiều tiêu chí.
6. **Kiểm tra chẩn đoán vô nghiệm (Phase 4):**
   - Đặt ràng buộc cứng xung đột (ví dụ ghim 2 lớp trùng giờ, hoặc cấm Thứ 2–Thứ 7), bấm **Lọc**.
   - Xác nhận hiện thẻ đỏ nhạt `"Không có lịch phù hợp — Gợi ý tháo gỡ tối thiểu"` (tối đa 3 gợi ý).
   - Bấm **"Áp dụng"** trên 1 gợi ý: xác nhận chip/tag thay đổi, nút **Hoàn tác** hoạt động, hiện thông báo nhắc bấm **Lọc** (bộ giải **không** tự chạy).
7. **Kiểm tra ô nhập lệnh tiếng Việt (Phase 5):**
   - Nhập `nghỉ thứ 7, tối đa 6 tiết/ngày, ít tiết trống` rồi nhấn Enter → chip tương ứng được thêm, nhắc bấm **Lọc**.
   - Nhập tên giảng viên trùng họ/tên (ví dụ `ưu tiên cô Lan`) → hiện nút chọn cụ thể, không tự đoán.
   - Nhập câu không hợp lệ → hiện gợi ý ngắn, không báo lỗi console.
8. **Kiểm tra cảnh báo dữ liệu cũ (Phase 6):**
   - Chờ >10 phút sau khi tải dữ liệu và bật **"Chỉ lớp còn chỗ"** → xác nhận thanh trạng thái nhấn mạnh sĩ số có thể không còn chính xác.
