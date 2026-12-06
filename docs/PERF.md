# Hiệu năng bộ giải PTIT Scheduler (v3.4.0)

Benchmark được chạy bằng `node bench/solver-bench.js` (dữ liệu sinh có seed, `timeBudgetMs = 1500`, `k = 10`).

## 1. BASELINE (trước Phase 2 — MRV tĩnh + BigInt)

| Scenario | Status | Nodes | Pruned | Time (ms) | Nodes/s | Top1 Score |
|---|---:|---:|---:|---:|---:|---:|
| 8x12 normal | timeout | 21,633 | 9,559 | 1506.6 | 14,359 | 94.36 |
| 8x15 tight (max 4p/day) | no_solution | 13 | 144 | 6.4 | 2,032 | - |
| 12x15 normal | timeout | 13,953 | 18,602 | 1508.5 | 9,250 | 89.90 |
| 12x20 tight (no T7/CN) | no_solution | 273 | 4,608 | 88.2 | 3,097 | - |
| 16x20 tight | no_solution | 17 | 272 | 12.2 | 1,398 | - |

## 2. Thử nghiệm `Uint32Array` nén tuần vs `BigInt` (cùng MRV động)

### Thử nghiệm A: MRV động + `Uint32Array` (nén chỉ số tuần xuất hiện)

| Scenario | Status | Nodes | Pruned | Time (ms) | Nodes/s | Top1 Score |
|---|---:|---:|---:|---:|---:|---:|
| 8x12 normal | timeout | 19,201 | 21 | 1504.3 | 12,764 | 94.36 |
| 8x15 tight (max 4p/day) | no_solution | 13 | 72 | 31.0 | 419 | - |
| 12x15 normal | timeout | 14,081 | 0 | 1509.9 | 9,326 | 90.28 |
| 12x20 tight (no T7/CN) | no_solution | 17 | 152 | 145.0 | 117 | - |
| 16x20 tight | no_solution | 17 | 136 | 72.9 | 233 | - |

### Thử nghiệm B (ÁP DỤNG): MRV động + `BigInt` (truyền miền đã lọc)

| Scenario | Status | Nodes | Pruned | Time (ms) | Nodes/s | Top1 Score |
|---|---:|---:|---:|---:|---:|---:|
| 8x12 normal | timeout | 19,713 | 21 | 1505.3 | 13,095 | 94.36 |
| 8x15 tight (max 4p/day) | no_solution | 13 | 72 | 39.4 | 330 | - |
| 12x15 normal | timeout | 14,721 | 0 | 1507.7 | 9,764 | 90.28 |
| 12x20 tight (no T7/CN) | no_solution | 17 | 152 | 142.7 | 119 | - |
| 16x20 tight | no_solution | 17 | 136 | 68.3 | 249 | - |

## 3. Phân tích & Quyết định

1. **MRV động + truyền miền đã lọc**:
   - Trên kịch bản ràng buộc chặt `12x20 tight (no T7/CN)`, số nút giảm từ **273 xuống 17** (giảm **16×**).
   - Trên kịch bản `12x15 normal`, điểm Top1 tìm được trong cùng ngân sách 1500ms tăng từ **89.90 lên 90.28**, đồng thời thông lượng nút tăng từ **9,250 lên 9,764 nodes/s** nhờ không phải lọc lại miền ở nút con.
   - Ghi chú chi phí `dayLimitsAllow`: khi bật `maxPeriodsPerDay`/`maxConsecutivePeriods`, việc kiểm tra `dayLimitsAllow` ngay trong bước forward checking làm giảm mạnh số nút nhưng tăng thời gian mỗi nút trên các bài vô nghiệm nhỏ (do tạo `Map`/`Set` tạm theo ngày).

2. **Quyết định giữ `BigInt` thay vì `Uint32Array`**:
   - Với lịch học kỳ PTIT ~15–20 tuần (~1500–2000 bit, tức ~25–32 từ 64-bit), phép `&` và `|` trên `BigInt` trong V8 thực hiện theo số lượng từ bit ($O(W)$ với $W \approx \lceil \text{số tuần} \times 98 / 64 \rceil$, **không phải** $O(1)$ thuần túy).
   - Thực đo cho thấy `Uint32Array` **chậm hơn nhẹ** so với `BigInt` (~12,764 vs ~13,095 nodes/s trên `8x12`, ~9,326 vs ~9,764 nodes/s trên `12x15`), do chi phí cấp phát mảng `new Uint32Array(wordCount)` tại mỗi bước và vòng lặp JS thay vì mã native của V8 BigInt. Không đạt ngưỡng tăng tốc ≥ 1.5×, do đó **giữ `BigInt`** cho cả bên trong bộ giải lẫn `sessionMask` công khai.

3. **Nhường luồng UI & ngân sách thời gian chỉ tính thời gian tính toán**:
   - `solveAsync` dùng `scheduler.yield()` nếu có, fallback `MessageChannel`, cuối cùng `setTimeout(0)` (tránh bị trình duyệt throttle 4ms ở tab nền).
   - `timeBudgetMs` chỉ cộng dồn thời gian CPU thực chạy giữa các lần `yield`, không tính thời gian chờ trong hàng đợi sự kiện hay tab nền.
