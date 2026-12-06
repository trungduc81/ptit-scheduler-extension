# Kiến trúc & Cơ chế Tự động Xếp lịch — PTIT Scheduler (v3.4.0, 100% Offline)

Tài liệu này mô tả đầy đủ kiến trúc hệ thống, luồng dữ liệu và **cơ chế tự động xếp lịch không dùng AI** của extension `PTIT Scheduler` (repo: `trungduc81/ptit-scheduler-extension`).

---

## 1. Tổng quan & Quy tắc hệ thống

* **Phiên bản:** `3.4.0` (Chrome/Edge Manifest V3) — **100% cục bộ/offline**, không có Service Worker (`background.js`), không gọi mạng ngoài hay AI.
* **Trang mục tiêu:** `https://dkmh.ptit.edu.vn/course-registration/` (Next.js + Mantine UI, bảng môn học dùng Virtual Scroll).
* **Quyền trong `manifest.json`:** Chỉ dùng `permissions: ["storage"]` và `host_permissions: ["https://dkmh.ptit.edu.vn/*"]`.
* **Quy tắc bảo mật bất biến:**
  * Chỉ đọc thụ động dữ liệu từ API sẵn có `w-locdsnhomto` và thao tác UI phía client.
  * **TUYỆT ĐỐI KHÔNG** gọi API đăng ký (`w-xulydangky`) hay tự động tích checkbox đăng ký của trường.
  * Không dùng `innerHTML` cho dữ liệu động từ API (chỉ dùng `textContent` / `createElement`).
  * Kiểm tra biên `postMessage` nghiêm ngặt qua `validateCoursePayload` (≤ 20.000 dòng, kiểu dữ liệu chặt, `fetchedAt` hữu hạn).

### Cấu trúc các file runtime chính
```text
ptit-scheduler-extension/
├── manifest.json       # Khai báo MV3: inject.js (MAIN) + core, parser, overlay-state, overlay (ISOLATED)
├── inject.js           # Hook XHR/fetch ở MAIN world, tải đủ các trang w-locdsnhomto, bắn postMessage
├── scheduler-core.js   # UMD core (không phụ thuộc DOM): parse TKB, chuẩn hóa, Bitmask, Solver, Scoring, Chẩn đoán vô nghiệm
├── command-parser.js   # UMD parser lệnh tiếng Việt cục bộ (có dấu/không dấu, không đoán khi mơ hồ)
├── overlay-state.js    # UMD logic thuần UI: tag 2 nấc, Undo 10 bước, reducer lệnh, banner dữ liệu cũ
└── overlay.js          # Shadow DOM nhúng nối tiếp trên ĐKMH: Ma trận 20 tuần, Lọc cứng/mềm, Chẩn đoán, Ô lệnh nhanh
```

---

## 2. Luồng thu thập & chuẩn hóa dữ liệu PTIT

### 2.1. Thu thập dữ liệu (`inject.js`)
* Chạy ở `world: "MAIN"`, `run_at: "document_start"` để hook `XMLHttpRequest.prototype` và `window.fetch` trước khi Next.js chạy.
* Khi bắt được `POST /api/dkmh/w-locdsnhomto` (trả về `data.ds_nhom_to` và `data.total_pages`):
  * Tự động tải nốt các trang còn lại bằng `origFetch` (tránh vòng lặp hook vô hạn) với **tối đa 3 request đồng thời**, timeout `15s`/trang, retry exponential backoff (tối đa 3 lần) cho lỗi `429`/`5xx`.
  * Chống race condition giữa nhiều lần tìm kiếm bằng biến đếm `batchVersion`.
  * Gộp & lọc trùng theo khóa `ma_mon|nhom_to|to|lop|tkb`, gắn metadata `fetchedAt`, `failedPages`, `partial`, rồi gửi qua `window.postMessage(..., location.origin)` sang `overlay.js`.

### 2.2. Parse chuỗi TKB & Chuẩn hóa mô hình môn học (`scheduler-core.js`)
Trong API PTIT, các trường `thu`, `tbd`, `so_tiet` đều bằng `0`. Toàn bộ lịch nằm trong chuỗi HTML `tkb` phân cách bằng `<hr>`, ví dụ:
`"Thứ 7,tiết 7->7,GV T.T.T.Thúy,16/01/27 đến 30/01/27<hr>Thứ 7,tiết 8->9,GV T.T.T.Thúy,16/01/27 đến 30/01/27"`

1. **`parseTkbString(tkbStr, termStart)`:**
   * Tách theo `<hr>`, `<br>`, xuống dòng; lọc bỏ HTML tags.
   * Trích xuất: `thu` (`2..8`, Chủ nhật = `8`), `startPeriod..endPeriod` (`1..14`), khoảng ngày `startDate..endDate` (`dd/mm/yy` hoặc `dd/mm/yyyy`), danh sách tuần tường minh (`tuần: 1-3, 5` nếu có) và danh sách giảng viên.
   * Hàm `exactSession(session, origin)` sinh ra **mảng ngày học cụ thể `dates[]`** và **chỉ số tuần 0-based `weeks[]`** tính từ Thứ 2 đầu tuần sớm nhất của toàn học kỳ (`termStart`).
   * Đánh dấu `complete = true` chỉ khi tất cả các dòng đều parse thành công và có ngày học hợp lệ.

2. **`normalizeCourses(records)`:**
   * Xác định `termStart` chung cho toàn bộ dataset (bắt buộc để các `BigInt` bitmask của mọi nhóm dùng chung 1 gốc thời gian).
   * **Gộp các dòng trùng từ nhiều lớp hành chính:** Các dòng có cùng `id = courseId|groupId|subGroupId` (nhưng khác cột `lop`) được hợp nhất `sessions`, OR bitmask (`existing.mask |= group.mask`) và gộp `lecturers`.
   * **Ghép cặp Lý thuyết + Tổ thực hành:** Nếu cùng một `groupId` có cả dòng Lý thuyết (`subGroupId === ""`) và các dòng Tổ thực hành (`subGroupId !== ""`), mỗi tổ thực hành được ghép với phần Lý thuyết thành một lựa chọn hoàn chỉnh:
     * `sessions = [...lecture.sessions, ...practice.sessions]` (khử trùng session giống hệt nhau).
     * `mask = lecture.mask | practice.mask`.
     * `seatsLeft = Math.min(lecture.seatsLeft, practice.seatsLeft)`.
     * `sourceIds = [lecture.id, practice.id]`.
     * `components = [lecture, practice]`.

---

## 3. Cơ chế Tự động Xếp lịch không AI (`scheduler-core.js`)

Toàn bộ bộ giải nằm trong `scheduler-core.js` và chạy **100% cục bộ không dùng AI**. Bộ giải **không bao giờ sinh hết tất cả tổ hợp rồi mới lọc**, mà cắt nhánh trực tiếp ngay trong quá trình xây lịch.

### 3.1. Biểu diễn lịch bằng `BigInt` Bitmask (`sessionMask`)
Mỗi tuần học có `7 ngày × 14 tiết = 98 bit`. Với mỗi ngày học thực tế `date` trong `session.dates` và mỗi tiết `p ∈ [startPeriod..endPeriod]`:
```js
bitIndex = weekIndex(date, termStart) * 98 + (thu - 2) * 14 + (p - 1);
mask |= 1n << BigInt(bitIndex);
```
* **Ưu điểm:** Kiểm tra trùng lịch giữa toàn bộ lịch đang xây (`mask`) và một nhóm mới (`group.mask`) chỉ cần 1 biểu thức bitwise `(mask & group.mask) !== 0n`, với độ phức tạp $O(W)$ theo số từ 64-bit của học kỳ ($W \approx \lceil \text{số tuần} \times 98 / 64 \rceil$, khoảng 25–32 từ cho 15–20 tuần — rất nhanh ở cấp native V8, xem `docs/PERF.md`).
* **Chính xác tuyệt đối theo ngày/tuần:** Hai môn cùng Thứ, cùng Tiết nhưng học ở hai giai đoạn tháng/tuần khác nhau sẽ bật bit ở các `weekIndex` khác nhau → phép `&` bằng `0n` → không bị tính nhầm là trùng.

### 3.2. Kiến trúc 5 giai đoạn của bộ giải (`solveSteps` / `solveAsync`)

#### Giai đoạn 1: Lọc cứng tiền xử lý (`hardAllows(group, hard)`)
Trước khi đi vào cây tìm kiếm, mọi nhóm lớp không thỏa **Lọc cứng** bị loại ngay:
* `g.complete === true` (loại lớp thiếu/lỗi dữ liệu ngày học để tránh kết luận sai).
* `onlyAvailable`: `group.seatsLeft > 0`.
* `campuses`: tất cả `components` phải thuộc danh sách cơ sở cho phép.
* `excludeGroups`: loại các nhóm nằm trong danh sách cấm.
* `pinnedGroups`: nếu môn có nhóm bị ghim cố định (`courseId|nhom_to|to`), chỉ giữ lại đúng lựa chọn chứa ID ghim đó.
* `excludeLecturers` / `requireLecturers`: loại hoặc bắt buộc giảng viên.
* `forbiddenDays`: loại nhóm có bất kỳ buổi nào rơi vào Thứ bị cấm (`2..8`).
* `forbiddenPeriods`: loại nhóm giao với khoảng `{ day, from, to }`.

*(Nếu bất kỳ môn bắt buộc nào còn `0` nhóm sau bước này, bộ giải kết luận ngay `no_solution` trong `< 1ms`.)*

#### Giai đoạn 2: Sắp thứ tự Heuristic (MRV động + Value Ordering)
1. **Trong mỗi môn (Value Ordering):** Chấm điểm đơn lẻ từng nhóm `scoreTotal([g], constraints, { scoringWeeks })` và sắp giảm dần (hòa thì theo `id`). Nhờ đó DFS thử các nhóm "đẹp" trước, nhanh chóng tìm được Top 10 điểm cao để kích hoạt cắt nhánh sớm.
2. **Giữa các môn (MRV động — Dynamic Minimum Remaining Values):** Tại mỗi nút của cây DFS, bộ giải chọn môn chưa gán có ít ứng viên hợp lệ nhất từ danh sách miền đã lọc (hòa thì giữ thứ tự tĩnh ban đầu). Nếu có môn về `0` lựa chọn thì quay lui ngay.

#### Giai đoạn 3: Duyệt quay lui có Cắt nhánh (DFS + Forward Checking + Branch & Bound)
Tại mỗi nút `(domains, plan, mask)` của cây DFS:
1. **Kiểm tra dừng sớm theo ngân sách tính toán:** Cứ mỗi 128 node kiểm tra `options.signal?.aborted` hoặc thời gian CPU thực chạy `elapsedCompute() >= timeBudgetMs` (mặc định `1500ms`, không tính thời gian chờ `yield`). Cứ mỗi `yieldEvery` node (`500` trên UI) thực hiện `yield` qua `scheduler.yield()` → `MessageChannel` → `setTimeout(0)` để tránh treo giao diện.
2. **Branch & Bound bằng cận trên hợp lệ (`partialUpperBound`):**
   * Chỉ kích hoạt khi heap Top-$k$ đã đầy ($k = 10$) và `plan.length > 0`.
   * Tính tổng điểm phạt chuẩn hóa tối thiểu không thể tránh khỏi của `plan` hiện tại dựa trên **6 tiêu chí đơn điệu không giảm** khi thêm môn (`early`, `late`, `weekend`, `campusSwitch`, `daysOnCampus`, `daysOff`) với cùng mẫu số cố định `T = scoringWeeks` của toàn tập dữ liệu.
   * Suy ra cận trên `upper = 100 - minPenalty` (không chặn sàn).
   * Nếu `upper + 1e-9 < top.worstScore()` → **cắt bỏ toàn bộ nhánh con**, vì mọi cách ghép hoàn chỉnh từ nhánh này đều chắc chắn thua phương án tệ nhất đang giữ trong Top 10.
   * *(Lưu ý: `gaps` và `preferredLecturer` cố ý không đưa vào `partialUpperBound` vì thêm môn mới có thể lấp đầy tiết trống hoặc bổ sung giảng viên ưu tiên làm giảm điểm phạt — đảm bảo cận trên luôn hợp lệ 100%, không bao giờ cắt nhầm nghiệm tối ưu.)*
3. **Thử từng nhóm ứng viên `group` của môn được chọn bởi MRV động:**
   * **Forward Checking & truyền miền đã lọc:** Tính `nextMask = mask | group.mask`, lọc một lần tất cả các môn còn lại theo `(nextMask & cand.mask) === 0n` và `dayLimitsAllow` (nếu có giới hạn tiết/ngày hoặc liên tiếp). Nếu có môn về 0 lựa chọn → cắt nhánh ngay; ngược lại truyền thẳng `nextDomains` xuống nút con mà không tính lại.

#### Giai đoạn 4: Lưu giữ Top 10 phương án đa dạng (`topPlans(k = 10, minDiff = 2)`)
* Dùng **worst-first min-heap** kích thước tối đa `k = 10` (`heap[0]` luôn là phương án điểm thấp nhất trong Top 10).
* **Quy tắc đa dạng (`minDiff = 2`):** Hai phương án giữ lại phải khác nhau ít nhất 2 nhóm lớp (`different(a, b) >= 2`).
  * Khi thêm `item` mới: tìm các phương án trong heap quá giống `item` (`different < minDiff` hoặc trùng `key`).
  * Nếu đã có phương án tương tự tốt hơn/bằng `item` → bỏ qua `item`.
  * Nếu `item` tốt hơn → xóa các phương án tương tự yếu hơn, chèn `item` vào heap, và nếu `heap.length > k` thì loại `heap[0]`.
* Thứ tự cuối cùng ổn định theo `localScore` giảm dần, hòa thì theo `planKey` tăng dần.

#### Giai đoạn 5: Trạng thái trả về trung thực
* `status: "ok"` — tìm thấy ít nhất 1 phương án và duyệt xong hoàn toàn (`stats.exact === true`).
* `status: "no_solution"` — duyệt xong hoàn toàn, dữ liệu đầy đủ, chứng minh được vô nghiệm.
* `status: "timeout"` — hết `1500ms` hoặc bị hủy qua `AbortController`, vẫn trả về Top $k$ phương án tốt nhất tìm được tính tới lúc dừng (`stats.exact === false`).

---

## 4. Hệ thống Chấm điểm Lọc mềm (`calculateScheduleScore`)

### 4.1. Thang trọng số theo thứ tự ưu tiên (`overlay.js`)
Người dùng tự chọn các tiêu chí Lọc mềm và sắp xếp thứ tự `#1, #2, #3...` bằng nút `‹` / `›`. Mảng `softPriorityOrder` được ánh xạ tự động sang `constraintsState.soft.weights`:
```js
PRIORITY_WEIGHTS = [8, 6, 4.5, 3, 2, 1.5, 1, 0.5]
```
* Vị trí `#1` nhận trọng số `8`, `#2` nhận `6`, ..., `#8` nhận `0.5`.
* Tiêu chí không được thêm vào Lọc mềm có trọng số `0`.
* Mặc định ban đầu: `["campusSwitch", "weekend", "gaps"]`.

### 4.2. 8 tiêu chí đánh giá theo từng tuần (`scheduler-core.js`)
Duyệt từng tuần trong khoảng từ tuần đầu đến tuần cuối của phương án (bao gồm cả các tuần trống xen giữa):
1. `early`: số tiết học nằm trong `1..2`.
2. `late`: số tiết học nằm trong `13..14`.
3. `weekend`: số ngày học rơi vào Thứ 7 (`7`) hoặc Chủ nhật (`8`).
4. `campusSwitch`: tổng `Math.max(0, day.campuses.size - 1)` — số lần đổi cơ sở trong cùng một ngày.
5. `gaps`: tổng `ps.at(-1) - ps[0] + 1 - ps.length` — số tiết trống xen giữa tiết đầu và tiết cuối trong ngày (lưu ý: học liền Tiết 5 → Tiết 6 có nghỉ trưa 12h nhưng số tiết liền kề nên `gaps = 0`).
6. `daysOnCampus`: số ngày phải đến trường trong tuần (`days.size`).
7. `daysOff`: số ngày trùng với danh sách `soft.preferDaysOff` nhưng vẫn có buổi học.
8. `preferredLecturer`: số giảng viên trong `soft.preferLecturers` không xuất hiện trong phương án.

### 4.3. Công thức chuẩn hóa `[0, 1]` với mẫu số cố định `T = scoringWeeks` (v3.4.0)
Mọi phương án trong cùng một lần giải dùng chung một mẫu số `T = scoringWeeks` (tính một lần từ tập dữ liệu, tối thiểu `1`), giúp 6 tiêu chí đơn điệu không bao giờ bị "pha loãng" khi thêm môn ở cuối kỳ:
```text
value_i   = 0.75 * (sum(weeklyValues_i) / T) + 0.25 * max(weeklyValues_i)
norm_i    = clamp(value_i / CRITERION_CAPS[i], 0, 1)
penalty_i = 100 * (w_i / W) * norm_i      (W = tổng trọng số các tiêu chí đang bật)
total     = 100 - sum(penalty_i)          (luôn nằm trong [0, 100], không chặn sàn, không làm tròn khi so sánh)
```
* `CRITERION_CAPS`: `early: 12, late: 12, weekend: 2, campusSwitch: 6, gaps: 24, daysOnCampus: 7, daysOff: 7, preferredLecturer: max(1, preferLecturers.length)`.
* Chỉ làm tròn 1 chữ số thập phân khi hiển thị trên UI (`localScore.toFixed(1)`). Hàm trả về thêm `parts[i] = { value, norm, penalty }`.

---

## 5. Giao diện nhúng & Chu trình tương tác (`overlay.js`)

### 5.1. Vị trí nhúng & Đồng nhất giao diện
* Bọc toàn bộ trong Shadow DOM (`#ptit-scheduler-host`), kế thừa trực tiếp `font-family` của trang PTIT (`--ptit-font`) và dùng hệ màu/viền chuẩn Mantine UI (`#dee2e6`, `#f8f9fa`, `#212529`, đỏ PTIT `#b91c1c`).
* Hàm `findFilterSectionAnchor()` tìm khối chữ `ĐIỀU KIỆN LỌC`, dùng `isHorizontalContainer()` để leo thoát khỏi mọi container `flex-row` / multi-column `grid`, rồi chèn `#ptit-scheduler-host` ngay phía **trên** khối `ĐIỀU KIỆN LỌC` (tự gắn lại qua `MutationObserver` khi Next.js re-render).

### 5.2. Ma trận TKB 20 tuần & Quy đổi giờ PTIT Hà Nội
* Cố định **2 hàng × 10 tuần/hàng** (Tuần 1–10 và Tuần 11–20), cột trái là giờ thực tế `7..20`, hàng ngang đỏ là Thứ `2..8`.
* Quy đổi tiết → giờ trong `PERIOD_TIMES`:
  * **Tiết 1–5:** `7h, 8h, 9h, 10h, 11h`.
  * **Tiết 6 (hàng `12`):** `12h–13h` nghỉ trưa (`lunch-row`, vẫn hiển thị trong ma trận).
  * **Tiết 7–14:** `13h, 14h, 15h, 16h, 17h, 18h, 19h, 20h`.
* Ô hợp lệ (1 lớp) tô xanh lá (`v`), ô trùng (≥2 lớp) tô đỏ (`x`), di chuột hiện tooltip đầy đủ môn/nhóm/tổ/phòng/giờ/giảng viên.

### 5.3. Hai chế độ hoạt động tách biệt & Thẻ tag 2 nấc `×`
1. **Xem tay tức thì (bấm trực tiếp trên bảng ĐKMH PTIT):**
   * `resolveTableColumns(table)` tự nhận diện chỉ số cột từ `thead th` (cache bằng `WeakMap`, bắt buộc `Mã MH` và `Nhóm`).
   * Click dòng nào → highlight xanh dòng đó trên bảng PTIT (`data-ptit-selected="1"`), vẽ ngay lên ma trận (xanh `v` / đỏ `x`), và tự gắn **tag màu vàng đã ghim nhóm** (`Mã - Tên - Nhóm X ×`) vào khung **Bộ lọc**.
2. **Thao tác `×` 2 nấc trên tag môn học:**
   * **Nấc 1** (tag vàng có nhóm): bỏ highlight trên bảng PTIT + gỡ nhóm cố định, đổi thành **tag xanh** (`Mã - Tên ×`, vẫn giữ dấu tick trong danh sách bên trái) để máy được tự chọn nhóm khi bấm `Lọc`.
   * **Nấc 2** (tag xanh chỉ còn môn): xóa hẳn tag và tự bỏ tick trong danh sách bên trái.
3. **Lọc tự động theo yêu cầu (chỉ chạy khi bấm nút `Lọc`):**
   * Thêm/sửa môn, Lọc cứng, Lọc mềm chỉ cập nhật chip & hiện nhắc `"Bấm nút Lọc để áp dụng"`, **không tự chạy bộ giải ngầm**.
   * Khi bấm nút **`Lọc`**: gọi `runFilterSolve()` — giữ cố định tất cả **tag vàng** (`pinnedGroups`), tự do ghép mọi nhóm của các **tag xanh**, áp dụng toàn bộ **Lọc cứng + thứ tự Lọc mềm**, trả Top 10 phương án lên ma trận (`< Trước` / `Sau >`).
   * Hỗ trợ **Hoàn tác** (lưu tối đa 10 trạng thái `constraintsState` + `softPriorityOrder`).

---

## 6. Tính năng v3.4.0 & Điểm giới hạn kỹ thuật
1. **Báo cáo dữ liệu thiếu & lớp chưa xếp lịch (`normalizeCourses`):** Lớp có `tkb` rỗng hoặc `"Chưa xếp lịch"` được đánh dấu `complete: true, unscheduled: true, mask: 0n` (không chặn bộ giải); lớp lỗi/thiếu ngày TKB được ghi rõ vào `courses.report.excluded` và hiển thị qua banner cảnh báo mở rộng được.
2. **Chẩn đoán vô nghiệm (`diagnoseInfeasible`):** Khi `status === "no_solution"`, tự động thử tháo gỡ 1–2 điều kiện tối thiểu trong ngân sách 800ms kèm giải thích trùng lịch giữa các lớp ghim, hiển thị tối đa 3 gợi ý (bấm "Áp dụng" chỉ cập nhật chip qua Undo, không tự chạy bộ giải).
3. **Lệnh tiếng Việt cục bộ (`command-parser.js`):** Phân tích câu lệnh tiếng Việt có dấu/không dấu thành các thao tác lọc cứng/mềm; trả về `ambiguous` để người dùng chọn khi mơ hồ thay vì tự đoán.
4. **Đa dạng hóa tham lam:** `topPlans(k, minDiff)` lọc đa dạng theo thứ tự duyệt DFS chứ không giải bài toán tối ưu tập đa dạng toàn cục.
5. **Kiểm thử & Hiệu năng:** Chạy `npm test` (Node ≥ 22, không cần cài package), chạy `node bench/solver-bench.js` (xem `docs/PERF.md`), và xem checklist kiểm thử thủ công tại `docs/MANUAL_TEST.md`.
