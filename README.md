# PTIT Scheduler (v3.4.0)

Extension Chrome/Edge (Manifest V3) **100% offline** hỗ trợ sinh viên PTIT xem ma trận thời khóa biểu 20 tuần và tự động xếp lịch tối ưu trực tiếp trên trang đăng ký môn học `https://dkmh.ptit.edu.vn/course-registration/`.

> **An toàn & Riêng tư:** Chỉ đọc thụ động dữ liệu danh sách nhóm tổ (`w-locdsnhomto`), **tuyệt đối không** gọi API đăng ký (`w-xulydangky`), không tự tích checkbox đăng ký và không gửi dữ liệu ra ngoài.

---

## 1. Cách cài đặt

1. Tải mã nguồn về máy:
   ```bash
   git clone https://github.com/trungduc81/ptit-scheduler-extension.git
   ```
   *(Hoặc tải file ZIP từ GitHub rồi giải nén.)*
2. Mở trình duyệt Chrome hoặc Edge, truy cập:
   * Chrome: `chrome://extensions`
   * Edge: `edge://extensions`
3. Bật **Developer mode** (Chế độ nhà phát triển) ở góc trên bên phải.
4. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `ptit-scheduler-extension`.
5. Truy cập `https://dkmh.ptit.edu.vn/course-registration/` và đăng nhập như bình thường. Thanh **PTIT Scheduler** sẽ tự động nhúng phía trên phần **ĐIỀU KIỆN LỌC**.

*(Sau mỗi lần cập nhật code, bấm **Reload** ở trang tiện ích rồi tải lại tab ĐKMH.)*

---

## 2. Tổng quan cách sử dụng

### 2.1. Lấy danh sách môn học
* Khi trang ĐKMH tải xong (hoặc khi bạn đổi **ĐIỀU KIỆN LỌC**), extension tự động bắt toàn bộ các trang dữ liệu `w-locdsnhomto` và hiển thị danh sách môn cùng số nhóm còn chỗ ở cột bên trái.
* Nên để **ĐIỀU KIỆN LỌC** của trường ở mục bao quát đủ các môn bạn dự định học (ví dụ: *Môn chưa học trong CTĐT kế hoạch*), sau đó tìm môn ngay trong ô tìm kiếm của PTIT Scheduler.

### 2.2. Chọn môn & Ma trận 20 tuần
* **Xem tay tức thì:** Bấm trực tiếp vào bất kỳ dòng nhóm lớp nào trên bảng ĐKMH của trường → dòng đó được tô xanh, lịch hiển thị ngay lên ma trận 20 tuần (ô xanh `v` là hợp lệ, ô đỏ `x` là trùng lịch) và gắn **tag vàng** (đã ghim cứng nhóm đó).
* **Chọn môn để máy tự ghép:** Tick môn ở danh sách bên trái → gắn **tag xanh** (máy được tự do chọn nhóm tốt nhất).
* **Thao tác `×` 2 nấc trên tag môn học:**
  * Bấm `×` trên **tag vàng** → bỏ ghim nhóm, chuyển thành **tag xanh** (vẫn giữ môn để máy tự chọn nhóm khác).
  * Bấm `×` trên **tag xanh** → xóa hẳn môn khỏi danh sách xếp lịch.
* **Khung giờ ma trận:** Tiết 1–5 (`7h–11h`), Tiết 6 (`12h`, nghỉ trưa), Tiết 7–14 (`13h–20h`).

### 2.3. Lọc cứng, Lọc mềm & Thanh "Đang lọc"
* **Lọc cứng *(bắt buộc — không đạt sẽ loại)*:**
  * *Chỉ lớp còn chỗ* (`sl_cl > 0`), *Nghỉ hẳn thứ*, *Tối đa ngày/tuần*, *Tối đa tiết/ngày*, *Chỉ học cơ sở*, *Loại giảng viên*.
* **Lọc mềm *(chấm điểm 0–100 theo thứ tự ưu tiên `#1, #2, #3...`)*:**
  * *Ít tiết trống giữa buổi*, *Nghỉ cuối tuần (T7, CN)*, *Học ít ngày nhất trong tuần*, *Tránh tiết...*, *Ưu tiên nghỉ thứ...*, *Ưu tiên giảng viên...*.
* Mọi điều kiện sau khi bấm **`+ Thêm`** đều hiện gọn trên thanh **`Đang lọc:`** (tag đỏ cho Lọc cứng, tag xanh cho Lọc mềm kèm nút `‹` `›` đổi thứ tự ưu tiên và nút `×` xóa nhanh). Hỗ trợ nút **Hoàn tác** (lưu 10 bước gần nhất).

### 2.4. Bấm "Lọc", Bảng phân tích & Chẩn đoán vô nghiệm
* Bấm nút đỏ **`Lọc`** để bộ giải tìm **Top 10 phương án đa dạng tốt nhất** (dùng nút `< Trước` / `Sau >` để duyệt).
* **Bảng phân tích** (góc dưới phải) hiển thị tổng điểm, tổng số tín chỉ và mức trừ điểm chi tiết của từng tiêu chí Lọc mềm trên phương án đang xem.
* Nếu ràng buộc quá chặt khiến **không có lịch phù hợp**, extension tự động hiển thị tối đa 3 **gợi ý tháo gỡ tối thiểu** (1–2 điều kiện) kèm nút **Áp dụng** và giải thích cặp lớp ghim bị trùng giờ.
* Nếu có lớp thiếu/lỗi dữ liệu TKB hoặc trang tải thiếu, banner cảnh báo sẽ liệt kê rõ từng lớp bị bỏ qua; dữ liệu cũ hơn 10 phút sẽ hiện nhắc tìm kiếm lại để cập nhật sĩ số.

---

## 3. Kiểm thử (dành cho nhà phát triển)

Yêu cầu Node.js ≥ 22 (không cần cài thêm package):

```bash
npm test
node bench/solver-bench.js
```

Tài liệu kỹ thuật chi tiết xem thêm tại `docs/ARCHITECTURE.md`, `docs/PERF.md`, `docs/MANUAL_TEST.md` và `CHANGELOG.md`.
