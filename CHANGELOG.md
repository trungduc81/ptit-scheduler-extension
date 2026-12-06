# Changelog — PTIT Scheduler

## [3.4.0] — Nâng cấp bộ giải, chấm điểm, chẩn đoán vô nghiệm & lệnh tiếng Việt cục bộ (100% Offline)

### Phase 1 — Chấm điểm công bằng, chuẩn hóa [0,1], mẫu số cố định & cắt nhánh chặt
- Thêm `computeScoringWeeks(courses)` dùng mẫu số cố định `T = scoringWeeks` cho mọi phương án trong cùng một lần giải (khắc phục lỗi pha loãng theo độ dài kỳ của từng phương án).
- Chuẩn hóa từng tiêu chí về `[0, 1]` qua `CRITERION_CAPS` và trọng số chuẩn hóa `w_i / W`; `score = 100 - sum(penalty_i)` luôn nằm trong `[0, 100]`, bỏ chặn sàn `Math.max(0, ...)` và bỏ làm tròn khi so sánh (chỉ làm tròn 1 chữ số thập phân khi hiển thị trên UI).
- Viết lại `partialUpperBound` theo công thức chuẩn hóa mới cho 6 tiêu chí đơn điệu (`early`, `late`, `weekend`, `campusSwitch`, `daysOnCampus`, `daysOff`), giữ `gaps` và `preferredLecturer` ngoài cận trên; hạ epsilon so sánh xuống `SCORE_EPS = 1e-9`.
- **Thay đổi trong test & lý do:**
  - `tests/scoring.test.js`: cập nhật assertion về cấu trúc `parts[key]` (từ số điểm thô sang `{ value, norm, penalty }`), bỏ giả định điểm sàn 0, bổ sung test đơn điệu khi thêm môn cuối kỳ, test ưu tiên `#1` vs `#2`, và test không bão hòa khi bật cả 8 tiêu chí.
  - `tests/solver.test.js`: mở rộng property test lên **200 bộ sinh ngẫu nhiên có seed** (đủ 8 tiêu chí, trọng số ngẫu nhiên) đối chiếu vét cạn với sai số `1e-9`, thêm test kiểm tra `stats.pruned > 0`.

### Phase 2 — MRV động, benchmark & `yieldToUI`
- Thêm `bench/solver-bench.js` và ghi số đo BASELINE vs AFTER vào `docs/PERF.md`.
- Chuyển từ MRV tĩnh sang **MRV động** kết hợp truyền miền đã lọc từ forward checking xuống nút con (giảm 16× số nút trên `12x20 tight`).
- Thử nghiệm `Uint32Array` nén tuần so với `BigInt`: không đạt ngưỡng tăng tốc ≥ 1.5× nên giữ `BigInt` và ghi rõ lý do trong `docs/PERF.md`, đồng thời sửa mô tả `$O(1)$` thành `$O(W)$` trong `docs/ARCHITECTURE.md`.
- Nâng cấp `solveAsync` dùng `scheduler.yield()` → `MessageChannel` → `setTimeout(0)` và đo `timeBudgetMs` chỉ theo thời gian tính toán CPU (loại trừ thời gian chờ `yield`).
- **Test mới:** thêm 2 test trong `tests/solver.test.js` (MRV động giảm số nút trên bài ràng buộc chặt; `timeBudgetMs` không tính thời gian chờ `yield` với đồng hồ giả lập).

### Phase 3 — Báo cáo dữ liệu thiếu & xử lý môn chưa xếp lịch
- Phân biệt rõ `tkb` rỗng / `"Chưa xếp lịch"` (hợp lệ: `complete: true, unscheduled: true, mask: 0n`) với `tkb` lỗi cú pháp hoặc thiếu ngày học (`complete: false`, ghi lý do vào `courses.report.excluded`).
- Gắn `courses.report` (`excluded`, `unscheduled`, `partial`, `failedPages`) lên kết quả `normalizeCourses` (giữ tương thích ngược mảng).
- Bổ sung `stats.excludedGroups`, `dataComplete`, `provenOverIncompleteData` trong kết quả bộ giải.
- Thêm banner cảnh báo dữ liệu có thể mở rộng và nhãn `"Chưa có lịch cố định"` trên UI (100% `textContent`/`createElement`).
- **Test mới:** thêm 2 test trong `tests/exact-time.test.js` cho lớp chưa xếp lịch và báo cáo lớp bị loại / `provenOverIncompleteData`.

### Phase 4 — Chẩn đoán vô nghiệm tối thiểu
- Thêm chế độ `firstOnly` và `countCap` trong `solveSteps`/`solve` để kiểm tra khả thi nhanh.
- Thêm `diagnoseInfeasible`, `diagnoseInfeasibleAsync` và `applyDiagnosisRemovals`: tìm tập tháo gỡ 1–2 điều kiện tối thiểu (ngân sách 800ms, hỗ trợ `AbortSignal`), kèm giải thích xung đột cặp giữa các lớp ghim (`pinnedConflicts`).
- Thêm thẻ `"Không có lịch phù hợp"` trên UI hiển thị tối đa 3 gợi ý kèm nút `"Áp dụng"` (chỉ cập nhật chip qua Undo, không tự chạy bộ giải).
- **Test mới:** thêm `tests/diagnostics.test.js` (5 test: `firstOnly`/`countCap`, tháo gỡ 1 điều kiện, tháo gỡ 2 điều kiện, xung đột lớp ghim, hủy qua `AbortSignal`).

### Phase 5 — Parser lệnh tiếng Việt cục bộ
- Thêm module UMD thuần `command-parser.js` (đăng ký trong `manifest.json` trước `overlay.js`) hỗ trợ tiếng Việt có dấu và không dấu, phân biệt lọc cứng/mềm, không tự đoán khi tên giảng viên/cơ sở/môn bị mơ hồ (`ambiguous`).
- Thêm ô nhập lệnh nhanh trong mục Bộ lọc kèm picker chọn khi mơ hồ và gợi ý khi chưa hiểu (không tự chạy bộ giải).
- **Test mới:** thêm `tests/command-parser.test.js` với 53 câu lệnh dạng bảng + test câu ghép, mơ hồ và câu không hợp lệ.

### Phase 6 — Bảo mật payload, cảnh báo dữ liệu cũ, tách logic thuần UI & tài liệu
- Siết chặt `validateCoursePayload` (tối đa 20.000 dòng, kiểm tra kiểu trường nghiêm ngặt, `fetchedAt` hữu hạn), ghi 1 dòng `console.warn` không in dữ liệu khi payload bị từ chối.
- Tách logic thuần UI vào module UMD `overlay-state.js` (máy trạng thái tag 2 nấc `×`, Undo 10 bước, reducer áp dụng lệnh, banner dữ liệu cũ >10 phút nhấn mạnh khi bật `"Chỉ lớp còn chỗ"`).
- Cập nhật `manifest.json` và `package.json` lên `3.4.0`, cập nhật `tests/overlay-smoke.html`, `docs/ARCHITECTURE.md`, `docs/ASSUMPTIONS.md`, thêm `docs/MANUAL_TEST.md`.
- **Test mới:** thêm `tests/overlay-state.test.js` (5 test bao phủ tag 2 nấc, Undo 10 bước, reducer lệnh, banner dữ liệu cũ, và kiểm tra biên `validateCoursePayload`).
