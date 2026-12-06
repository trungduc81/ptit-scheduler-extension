# PTIT Scheduler (v3.4.0)

Extension Chrome/Edge (Manifest V3) **100% offline** hỗ trợ sinh viên PTIT xem ma trận thời khóa biểu 20 tuần và tự động xếp lịch tối ưu trực tiếp trên trang đăng ký môn học `https://dkmh.ptit.edu.vn/course-registration/`.

> **An toàn & Riêng tư:** Chỉ đọc thụ động dữ liệu danh sách nhóm tổ , **tuyệt đối không** gọi API đăng ký , không tự tích checkbox đăng ký và không gửi dữ liệu ra ngoài.

---

## 1. Cách cài đặt

### Bước 1: Tải về và giải nén
1. Ở trang GitHub này, bấm nút màu xanh **`<> Code`** (góc trên bên phải danh sách file) → chọn **Download ZIP**.
2. Mở thư mục `Downloads`, chuột phải vào file `ptit-scheduler-extension-main.zip` → chọn **Extract All...** (*Giải nén*).
3. Nên chuyển thư mục vừa giải nén sang một chỗ cố định (ví dụ `Documents` hoặc ổ `D:\`) và **không xóa thư mục này** sau khi cài, vì trình duyệt đọc trực tiếp từ đó.

*(Nếu bạn biết dùng Git, có thể thay Bước 1 bằng lệnh: `git clone https://github.com/trungduc81/ptit-scheduler-extension.git`.)*

### Bước 2: Mở trang Tiện ích của trình duyệt
Mở trình duyệt bạn dùng để đăng ký môn học, gõ địa chỉ tương ứng vào thanh URL rồi nhấn **Enter**:
* **Google Chrome:** `chrome://extensions`
* **Cốc Cốc:** `coccoc://extensions`
* **Microsoft Edge:** `edge://extensions`

### Bước 3: Tải tiện ích vào trình duyệt
1. Bật công tắc **Developer mode** (*Chế độ dành cho nhà phát triển*) ở góc trên bên phải.
2. Bấm nút **Load unpacked** (*Tải tiện ích đã giải nén*).
3. Chọn **đúng thư mục có chứa trực tiếp file `manifest.json`** bên trong rồi bấm **Select Folder**.

> **Lỗi hay gặp:** Khi giải nén file ZIP, Windows/WinRAR thường tạo 2 lớp thư mục lồng nhau (`ptit-scheduler-extension-main\ptit-scheduler-extension-main\`). Nếu bạn chọn nhầm thư mục bọc bên ngoài, trình duyệt sẽ báo *"Tệp kê khai bị thiếu hoặc không thể đọc được"* — chỉ cần mở vào **thư mục con bên trong** (nơi thấy file `manifest.json`) rồi chọn lại là được.

### Bước 4: Mở trang ĐKMH PTIT
Truy cập `https://dkmh.ptit.edu.vn/course-registration/` và đăng nhập như bình thường. Thanh **PTIT Scheduler** sẽ tự động hiển thị phía trên mục **ĐIỀU KIỆN LỌC**.

*(Khi có bản cập nhật mới: tải lại file ZIP, ghi đè vào thư mục cũ, bấm nút **Reload / Tải lại** trên thẻ tiện ích ở Bước 2 rồi tải lại trang ĐKMH.)*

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
