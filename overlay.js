(function () {
  if (document.getElementById("ptit-scheduler-host")) return;

  const Core = globalThis.PTITSchedulerCore;
  if (!Core) {
    console.error("[PTIT Scheduler] Không tải được scheduler-core.js");
    return;
  }

  const {
    parseTkbString,
    getScheduleWeeks,
    sessionOccursInWeek,
    PERIOD_TIMES
  } = Core;

  const MATRIX_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const WEEKS_PER_BAND = 10;
  const PRIORITY_WEIGHTS = [8, 6, 4.5, 3, 2, 1.5, 1, 0.5];

  let rawNhomTo = [];
  let uniqueSubjects = [];
  let selectedSubjectCodes = new Set();
  let webSelectedGroups = [];
  let pinnedSubjectCodes = new Set();
  let validSchedules = [];
  let currentPlanIndex = 0;
  let currentWeeks = [];
  let constraintsState = Core.defaultConstraints();
  let softPriorityOrder = ["weekend", "gaps"];
  let courseCatalog = [], undoStates = [], stateVersion = 0, solveController;
  let dataFetchedAt = 0, partialData = false;
  let isCollapsed = false;

  function periodToHour(period) {
    return PERIOD_TIMES?.[period]?.start?.[0] ?? null;
  }

  function syncSoftWeightsFromOrder() {
    const weights = {};
    for (const key of Object.keys(Core.defaultConstraints().soft.weights)) weights[key] = 0;
    softPriorityOrder.forEach((key, idx) => {
      weights[key] = PRIORITY_WEIGHTS[Math.min(idx, PRIORITY_WEIGHTS.length - 1)];
    });
    constraintsState.soft.weights = weights;
  }
  syncSoftWeightsFromOrder();

  // =========================================================
  // 1. GIAO DIỆN NHÚNG NỐI TIẾP (ĐỒNG NHẤT STYLE MANTINE PTIT)
  // =========================================================
  const host = document.createElement("section");
  host.id = "ptit-scheduler-host";
  const pageFont = (() => {
    try {
      const f = getComputedStyle(document.body).fontFamily;
      return f && f !== "initial" ? f : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    } catch {
      return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    }
  })();
  host.style.cssText = "display:block;width:100%;max-width:1440px;margin:10px auto 14px;padding:0 10px;box-sizing:border-box;";
  host.style.setProperty("--ptit-font", pageFont);
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      :host { all: initial; display: block; color: #212529; font-family: var(--ptit-font); font-size: 13px; -webkit-font-smoothing: antialiased; }
      * { box-sizing: border-box; font-family: var(--ptit-font); }

      #inlineShell {
        width: 100%;
        background: #ffffff;
        border: 1px solid #dee2e6;
        border-radius: 8px;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
        overflow: hidden;
      }
      #inlineShell.collapsed .shell-body { display: none; }

      .shell-header {
        background: #b91c1c;
        color: #fff;
        padding: 8px 14px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .shell-header h3 { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: 0.01em; }
      .header-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .header-btn {
        background: rgba(255,255,255,0.14);
        color: #fff;
        border: 1px solid rgba(255,255,255,0.35);
        border-radius: 4px;
        padding: 4px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .header-btn:hover { background: rgba(255,255,255,0.24); }

      .shell-body { padding: 12px 14px; background: #fff; display: flex; flex-direction: column; gap: 10px; }

      .top-bar {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        font-size: 12.5px;
      }
      .nav-bar { display: flex; align-items: center; gap: 6px; font-weight: 600; color: #212529; flex-wrap: wrap; }
      .nav-bar button { padding: 4px 10px; border: 1px solid #ced4da; background: #fff; color: #212529; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 500; }
      .nav-bar button:hover { background: #f8f9fa; }
      .legend { display: flex; align-items: center; gap: 12px; font-size: 12px; color: #495057; flex-wrap: wrap; }
      .legend-item { display: inline-flex; align-items: center; gap: 4px; }
      .dot { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
      .dot-ok { background: #22c55e; border: 1px solid #15803d; }
      .dot-conflict { background: #ef4444; border: 1px solid #b91c1c; }

      /* MA TRẬN 10 TUẦN/HÀNG KIỂU PTIT */
      #matrixContainer {
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow-x: auto;
      }
      table.matrix {
        width: 100%;
        min-width: 920px;
        border-collapse: collapse;
        table-layout: fixed;
        font-size: 10.5px;
      }
      table.matrix th, table.matrix td {
        border: 1px solid #dee2e6;
        text-align: center;
        padding: 0;
        height: 18px;
        line-height: 18px;
      }
      table.matrix tr.week-label-row th {
        background: #fff5f5;
        color: #b91c1c;
        font-size: 10.5px;
        font-weight: 600;
        height: 20px;
        line-height: 20px;
        border-bottom: 1px solid #ffc9c9;
      }
      table.matrix tr.day-header-row th {
        background: #b91c1c;
        color: #fff;
        font-size: 10.5px;
        font-weight: 600;
        height: 20px;
        line-height: 20px;
        border-color: #991b1b;
      }
      table.matrix th.hour-head {
        width: 30px;
        background: #f8f9fa !important;
        color: #495057 !important;
        border-color: #dee2e6 !important;
      }
      table.matrix td.hour-cell {
        width: 30px;
        background: #f8f9fa;
        color: #495057;
        font-weight: 600;
        font-size: 10.5px;
        border-right: 2px solid #adb5bd;
      }
      table.matrix .week-sep {
        border-right: 2px solid #868e96 !important;
      }
      table.matrix tr.day-header-row th.week-sep {
        border-right: 2px solid #ffffff !important;
      }
      table.matrix tr.lunch-row td {
        background: #f8f9fa;
      }
      table.matrix td.slot-ok {
        background: #22c55e;
        color: #052e16;
        font-weight: 700;
        font-size: 10px;
        cursor: help;
      }
      table.matrix td.slot-ok:hover { background: #16a34a; color: #fff; }
      table.matrix td.slot-conflict {
        background: #ef4444;
        color: #ffffff;
        font-weight: 800;
        font-size: 10px;
        cursor: help;
      }
      table.matrix td.slot-conflict:hover { background: #dc2626; }

      .summary-list {
        font-size: 12.5px;
        color: #212529;
        line-height: 1.6;
        padding: 4px 2px 0;
      }
      .summary-item { display: flex; align-items: center; gap: 6px; }
      .summary-item .gv-tag { color: #b91c1c; font-weight: 600; }

      .status-bar { font-size: 11.5px; color: #495057; background: #f8f9fa; padding: 5px 8px; border-radius: 4px; border: 1px solid #dee2e6; }
      .status-bar:empty { display: none; }

      details.tools-drawer {
        border: 1px solid #dee2e6;
        border-radius: 6px;
        background: #f8f9fa;
        overflow: hidden;
      }
      details.tools-drawer > summary {
        padding: 8px 12px;
        font-size: 13px;
        font-weight: 700;
        color: #b91c1c;
        cursor: pointer;
        background: #fff5f5;
        border-bottom: 1px solid #ffe3e3;
        user-select: none;
      }
      .tools-grid {
        padding: 10px;
        display: grid;
        grid-template-columns: 320px minmax(0, 1fr);
        gap: 10px;
      }
      @media (max-width: 900px) {
        .tools-grid { grid-template-columns: minmax(0, 1fr); }
      }
      .panel { background: #fff; border: 1px solid #dee2e6; border-radius: 6px; padding: 10px; min-width: 0; }
      input[type="text"], select {
        width: 100%;
        padding: 6px 10px;
        border: 1px solid #ced4da;
        border-radius: 4px;
        font-size: 12.5px;
        color: #212529;
        background: #fff;
        margin-bottom: 6px;
      }

      .subject-tags-bar {
        padding: 10px 10px 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .subject-tags-wrap {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
        flex: 1;
        min-width: 0;
      }
      .subject-tags-label { font-size: 12.5px; font-weight: 700; color: #212529; }
      #subjectTags { display: flex; flex-wrap: wrap; gap: 5px; }
      .subject-tag {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border-radius: 4px;
        padding: 3px 8px;
        font-size: 12px;
        font-weight: 600;
      }
      .subject-tag.free { color: #14532d; background: #ebfbee; border: 1px solid #8ce99a; }
      .subject-tag.pinned { color: #92400e; background: #fff9db; border: 1px solid #fcc419; }
      .subject-tag button {
        background: transparent;
        border: none;
        padding: 0 2px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 700;
        line-height: 1;
        color: inherit;
      }
      .subject-tag .tag-remove:hover { opacity: 0.7; }
      .subject-tags-empty { font-size: 12px; color: #868e96; font-style: italic; }
      .filter-run-wrap { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
      #filterHint { font-size: 12px; color: #b91c1c; font-weight: 600; }
      #applyFilterBtn { width: auto; padding: 6px 18px; font-size: 12.5px; margin: 0; }

      .course-list { max-height: 260px; overflow-y: auto; border: 1px solid #f1f3f5; border-radius: 4px; padding: 3px; }
      .course-item { display: flex; align-items: flex-start; gap: 6px; padding: 5px; border-bottom: 1px solid #f1f3f5; font-size: 12px; cursor: pointer; }
      .course-item:hover { background: #f8f9fa; }
      .course-meta { display: block; color: #868e96; font-size: 11px; margin-top: 1px; }
      .chk-row { font-size: 12px; margin-bottom: 4px; display: flex; align-items: center; gap: 5px; cursor: pointer; }

      .right-stack { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
      .filter-box { background: #fff; border: 1px solid #dee2e6; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
      .filter-box-title { font-size: 12.5px; font-weight: 700; color: #212529; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
      .filter-box-title small { font-weight: 500; color: #868e96; font-size: 11.5px; }

      .builder-row { display: grid; grid-template-columns: 185px 1fr auto; gap: 6px; align-items: center; }
      .builder-row.no-value { grid-template-columns: 1fr auto; }
      .builder-row select, .builder-row input { margin: 0; }
      .builder-row button { width: auto; padding: 6px 12px; margin: 0; white-space: nowrap; }
      @media (max-width: 640px) { .builder-row { grid-template-columns: 1fr; } }

      button.primary { width: 100%; padding: 6px 10px; background: #b91c1c; color: #fff; border: none; border-radius: 4px; font-weight: 600; font-size: 12px; cursor: pointer; }
      button.primary:hover { background: #991b1b; }
      button.primary:disabled { background: #adb5bd; cursor: not-allowed; }
      button.secondary { width: auto; padding: 3px 9px; background: #f8f9fa; color: #495057; border: 1px solid #ced4da; border-radius: 4px; font-size: 11.5px; font-weight: 500; cursor: pointer; }
      button.secondary:hover { background: #e9ecef; }
      button.secondary:disabled { color: #adb5bd; cursor: not-allowed; }

      #hardChips, #softChips { display: flex; flex-wrap: wrap; gap: 5px; }
      #hardChips button {
        color: #b91c1c;
        background: #fff5f5;
        border: 1px solid #ffc9c9;
        border-radius: 4px;
        padding: 3px 8px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
      }
      .soft-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #1864ab;
        background: #e7f5ff;
        border: 1px solid #a5d8ff;
        border-radius: 4px;
        padding: 3px 7px;
        font-size: 12px;
        font-weight: 500;
      }
      .soft-chip button {
        background: transparent;
        border: none;
        padding: 0 2px;
        cursor: pointer;
        color: inherit;
        font-size: 12.5px;
        font-weight: 700;
        line-height: 1;
      }
      .soft-chip button:disabled { opacity: 0.3; cursor: not-allowed; }
      .soft-chip button:hover:not(:disabled) { opacity: 0.7; }

      .data-report-banner {
        margin-top: 8px;
        border: 1px solid #fcc419;
        background: #fff9db;
        color: #92400e;
        border-radius: 6px;
        padding: 6px 10px;
        font-size: 12px;
      }
      .data-report-banner summary {
        cursor: pointer;
        font-weight: 600;
        list-style: none;
      }
      .data-report-list {
        margin: 6px 0 0;
        padding-left: 16px;
        max-height: 150px;
        overflow-y: auto;
        font-size: 11.5px;
      }
      .data-report-list li { margin-bottom: 2px; }
      .unscheduled-tag {
        display: inline-block;
        margin-left: 6px;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 11px;
        font-weight: 600;
        color: #495057;
        background: #f1f3f5;
        border: 1px solid #dee2e6;
      }
      .diagnosis-card {
        margin-top: 8px;
        border: 1px solid #ffc9c9;
        background: #fff5f5;
        color: #212529;
        border-radius: 6px;
        padding: 8px 10px;
        font-size: 12px;
      }
      .diagnosis-title {
        font-weight: 700;
        color: #b91c1c;
        margin-bottom: 6px;
      }
      .diagnosis-conflicts {
        margin: 0 0 6px;
        padding-left: 16px;
        color: #495057;
        font-size: 11.5px;
      }
      .diagnosis-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 4px 0;
        border-top: 1px solid #ffe3e3;
      }
      .diagnosis-row:first-of-type { border-top: none; }
      .diagnosis-text { flex: 1; min-width: 0; }
      .active-filters-bar {
        padding: 6px 10px 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
      }
      .active-filters-bar[hidden] { display: none; }
      #activeFilterTags {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        flex: 1;
        min-width: 0;
      }
      .filter-summary-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border-radius: 4px;
        padding: 2px 7px;
        font-size: 11.5px;
        font-weight: 500;
      }
      .filter-summary-tag.hard {
        color: #b91c1c;
        background: #fff5f5;
        border: 1px solid #ffc9c9;
      }
      .filter-summary-tag.soft {
        color: #1864ab;
        background: #e7f5ff;
        border: 1px solid #a5d8ff;
      }
      .filter-summary-tag button {
        background: transparent;
        border: none;
        padding: 0 2px;
        cursor: pointer;
        color: inherit;
        font-size: 12px;
        font-weight: 700;
        line-height: 1;
      }
      .filter-summary-tag button:disabled { opacity: 0.3; cursor: not-allowed; }
      .filter-summary-tag button:hover:not(:disabled) { opacity: 0.7; }
      .analysis-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
      }
      .analysis-empty {
        font-size: 11.5px;
        color: #868e96;
        font-style: italic;
      }
      .analysis-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 3px 0;
        border-bottom: 1px solid #f1f3f5;
      }
      .analysis-row:last-child { border-bottom: none; }
      .analysis-name { color: #212529; font-weight: 500; }
      .analysis-meta { color: #868e96; font-size: 11px; margin-left: 4px; font-weight: 400; }
      .analysis-penalty { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .analysis-penalty.zero { color: #14532d; }
      .analysis-penalty.neg { color: #b91c1c; }
    </style>

    <div id="inlineShell">
      <div class="shell-header">
        <h3>PTIT Scheduler</h3>
        <div class="header-right">
          <button id="clearAllBtn" class="header-btn">Xóa chọn</button>
          <button id="toggleCollapse" class="header-btn" title="Thu gọn / Mở rộng">Thu gọn ▲</button>
        </div>
      </div>

      <div class="shell-body">
        <div class="top-bar">
          <div class="nav-bar">
            <button id="prevPlan">&lt; Trước</button>
            <span id="planInfo">Bấm trực tiếp vào nhóm lớp trong bảng ĐKMH để xem lịch</span>
            <button id="nextPlan">Sau &gt;</button>
          </div>
          <div class="legend">
            <span class="legend-item"><span class="dot dot-ok"></span> Đã chọn (v)</span>
            <span class="legend-item"><span class="dot dot-conflict"></span> Trùng lịch (x)</span>
          </div>
        </div>

        <div id="matrixContainer"></div>
        <div id="selectedDetails" class="summary-list"></div>
        <div id="diagnosisCard" class="diagnosis-card" hidden></div>

        <div id="dataStatus" class="status-bar" role="status"></div>
        <details id="dataReportBanner" class="data-report-banner" hidden>
          <summary id="dataReportSummary"></summary>
          <ul id="dataReportList" class="data-report-list"></ul>
        </details>
        <div id="tableStatus" class="status-bar" role="status"></div>

        <details class="tools-drawer" open>
          <summary id="filterDrawerSummary">Bộ lọc</summary>
          <div class="subject-tags-bar">
            <div class="subject-tags-wrap">
              <span class="subject-tags-label">Môn đã chọn:</span>
              <div id="subjectTags"></div>
            </div>
            <div class="filter-run-wrap">
              <span id="filterHint"></span>
              <button id="applyFilterBtn" class="primary">Lọc</button>
            </div>
          </div>
          <div id="activeFiltersBar" class="active-filters-bar" hidden>
            <span class="subject-tags-label">Đang lọc:</span>
            <div id="activeFilterTags"></div>
          </div>
          <div class="tools-grid">
            <div class="panel">
              <input type="text" id="searchInput" placeholder="Tìm mã môn hoặc tên môn..." />
              <div id="courseList" class="course-list"></div>
            </div>

            <div class="right-stack">
              <div class="filter-box">
                <div class="filter-box-title">
                  <span>Lọc cứng <small>(bắt buộc — không đạt sẽ loại)</small></span>
                  <label class="chk-row" style="margin:0"><input type="checkbox" id="onlyAvailable" checked /> Chỉ lớp còn chỗ</label>
                </div>
                <div class="builder-row">
                  <select id="hardFilterType" aria-label="Loại lọc cứng">
                    <option value="forbiddenDays">Nghỉ hẳn thứ</option>
                    <option value="maxDaysPerWeek">Tối đa ngày/tuần</option>
                    <option value="maxPeriodsPerDay">Tối đa tiết/ngày</option>
                    <option value="campuses">Chỉ học cơ sở</option>
                    <option value="excludeLecturers">Loại giảng viên</option>
                  </select>
                  <select id="hardFilterSelect" aria-label="Giá trị lọc cứng"></select>
                  <input type="text" id="hardFilterText" list="lecturerDatalist" placeholder="Nhập tên giảng viên..." hidden />
                  <button id="addHardFilterBtn" class="primary">+ Thêm</button>
                </div>
                <datalist id="lecturerDatalist"></datalist>
              </div>

              <div class="filter-box">
                <div class="filter-box-title">
                  <span>Lọc mềm <small>(đổi ưu tiên #1 → sau bằng ‹ › ở thanh Đang lọc)</small></span>
                  <button id="undoConstraints" class="secondary">Hoàn tác</button>
                </div>
                <div id="softBuilderRow" class="builder-row no-value">
                  <select id="softFilterType" aria-label="Loại lọc mềm">
                    <option value="gaps">Ít tiết trống giữa buổi</option>
                    <option value="weekend">Nghỉ cuối tuần (T7, CN)</option>
                    <option value="daysOnCampus">Học ít ngày nhất trong tuần</option>
                    <option value="avoidPeriods">Tránh tiết...</option>
                    <option value="preferDaysOff">Ưu tiên nghỉ thứ...</option>
                    <option value="preferLecturers">Ưu tiên giảng viên...</option>
                  </select>
                  <select id="softFilterSelect" aria-label="Chọn thứ muốn nghỉ" hidden></select>
                  <input type="text" id="softFilterText" list="lecturerDatalist" placeholder="Nhập tên giảng viên..." hidden />
                  <button id="addSoftFilterBtn" class="primary">+ Thêm</button>
                </div>
              </div>

              <div class="filter-box">
                <div class="filter-box-title">
                  <span>Bảng phân tích</span>
                  <small id="analysisMeta"></small>
                </div>
                <div id="analysisList" class="analysis-list">
                  <span class="analysis-empty">Bấm nút Lọc hoặc chọn nhóm trên bảng để xem phân tích điểm.</span>
                </div>
              </div>
            </div>
          </div>
        </details>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);

  // =========================================================
  // 2. GẮN NỐI TIẾP TRÊN KHỐI ĐIỀU KIỆN LỌC (AN TOÀN VỚI REACT)
  // =========================================================
  function findCourseTable() {
    const tables = Array.from(document.querySelectorAll("table"));
    for (const table of tables) {
      if (resolveTableColumns(table, true)) return table;
    }
    return tables.sort((a, b) => b.querySelectorAll("tr").length - a.querySelectorAll("tr").length)[0] || null;
  }

  function findSafeMountAnchor(table) {
    if (!table) return null;
    let node = table;
    while (node.parentElement && node.parentElement !== document.body && node.parentElement.tagName !== "MAIN") {
      const parent = node.parentElement;
      if (parent.matches?.('[class*="Paper"], [class*="Card"], [class*="Container"], section')) {
        node = parent;
        break;
      }
      node = parent;
    }
    return node;
  }

  function isHorizontalContainer(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const style = getComputedStyle(el);
    if (style.display.includes("flex") && !style.flexDirection.startsWith("column")) return true;
    if (style.display.includes("grid") && style.gridTemplateColumns.trim().split(/\s+/).length > 1) return true;
    return false;
  }

  function findFilterSectionAnchor() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (host.contains(node)) continue;
      if (Core.normalizeText(node.nodeValue).includes("dieu kien loc")) {
        let el = node.parentElement;
        while (el && el.parentElement && el.parentElement !== document.body && el.parentElement.tagName !== "MAIN") {
          const parent = el.parentElement;
          if (
            isHorizontalContainer(parent) ||
            el.getBoundingClientRect().width < 450 ||
            parent.matches?.('[class*="Paper"], [class*="Card"], section, fieldset')
          ) {
            el = parent;
            if (!isHorizontalContainer(el.parentElement) && el.matches?.('[class*="Paper"], [class*="Card"], section, fieldset')) {
              break;
            }
          } else {
            break;
          }
        }
        while (el && el.parentElement && isHorizontalContainer(el.parentElement)) {
          el = el.parentElement;
        }
        if (el && el.parentElement) return el;
      }
    }
    return null;
  }

  function mountHost() {
    const filterAnchor = findFilterSectionAnchor();
    if (filterAnchor && filterAnchor.parentElement) {
      if (host.nextElementSibling === filterAnchor && host.parentElement === filterAnchor.parentElement) return;
      filterAnchor.parentElement.insertBefore(host, filterAnchor);
      return;
    }
    const table = findCourseTable();
    const anchor = findSafeMountAnchor(table);
    if (anchor && anchor.parentElement) {
      if (host.nextElementSibling === anchor && host.parentElement === anchor.parentElement) return;
      anchor.parentElement.insertBefore(host, anchor);
      return;
    }
    const main = document.querySelector("main") || document.body;
    if (host.parentElement !== main) main.prepend(host);
  }

  $("toggleCollapse").addEventListener("click", () => {
    isCollapsed = !isCollapsed;
    $("inlineShell").classList.toggle("collapsed", isCollapsed);
    $("toggleCollapse").textContent = isCollapsed ? "Mở rộng ▼" : "Thu gọn ▲";
  });

  // =========================================================
  // 3. QUẢN LÝ LỌC CỨNG & LỌC MỀM CỤC BỘ
  // =========================================================
  const weightLabels = {
    avoidPeriods: "Tránh tiết", weekend: "Nghỉ cuối tuần",
    gaps: "Ít tiết trống", daysOnCampus: "Học ít ngày", preferredLecturer: "Giảng viên ưu tiên", daysOff: "Ngày muốn nghỉ"
  };

  let singleCampuses = [];
  let allLecturerNames = [];

  function populateDaySelect(selectEl) {
    selectEl.replaceChildren();
    for (const [val, label] of [[2, "Thứ 2"], [3, "Thứ 3"], [4, "Thứ 4"], [5, "Thứ 5"], [6, "Thứ 6"], [7, "Thứ 7"], [8, "Chủ nhật"]]) {
      const opt = document.createElement("option");
      opt.value = String(val);
      opt.textContent = label;
      selectEl.appendChild(opt);
    }
  }

  function refreshHardBuilderInput() {
    const type = $("hardFilterType").value;
    const select = $("hardFilterSelect");
    const textInput = $("hardFilterText");
    if (type === "excludeLecturers") {
      select.hidden = true;
      textInput.hidden = false;
      textInput.value = "";
      return;
    }
    select.hidden = false;
    textInput.hidden = true;
    select.replaceChildren();
    let options = [];
    if (type === "forbiddenDays") {
      populateDaySelect(select);
      return;
    } else if (type === "maxDaysPerWeek") {
      options = [1, 2, 3, 4, 5, 6].map((n) => [n, `${n} ngày/tuần`]);
    } else if (type === "maxPeriodsPerDay") {
      options = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, `${n} tiết/ngày`]);
    } else if (type === "campuses") {
      options = singleCampuses.length
        ? singleCampuses.map((c) => [c, c])
        : [["", "(Chưa có dữ liệu cơ sở)"]];
    }
    for (const [val, label] of options) {
      const opt = document.createElement("option");
      opt.value = String(val);
      opt.textContent = label;
      select.appendChild(opt);
    }
  }

  function populatePeriodSelect(selectEl) {
    selectEl.replaceChildren();
    for (let p = 1; p <= 14; p++) {
      const h = periodToHour(p);
      const opt = document.createElement("option");
      opt.value = String(p);
      opt.textContent = h != null ? `Tiết ${p} (${h}h)` : `Tiết ${p}`;
      selectEl.appendChild(opt);
    }
  }

  function refreshSoftBuilderInput() {
    const type = $("softFilterType").value;
    const row = $("softBuilderRow");
    const select = $("softFilterSelect");
    const textInput = $("softFilterText");
    if (type === "preferDaysOff") {
      row.classList.remove("no-value");
      select.hidden = false;
      textInput.hidden = true;
      populateDaySelect(select);
    } else if (type === "avoidPeriods") {
      row.classList.remove("no-value");
      select.hidden = false;
      textInput.hidden = true;
      populatePeriodSelect(select);
    } else if (type === "preferLecturers") {
      row.classList.remove("no-value");
      select.hidden = true;
      textInput.hidden = false;
      textInput.value = "";
    } else {
      row.classList.add("no-value");
      select.hidden = true;
      textInput.hidden = true;
    }
  }

  $("hardFilterType").addEventListener("change", refreshHardBuilderInput);
  $("softFilterType").addEventListener("change", refreshSoftBuilderInput);

  $("addHardFilterBtn").addEventListener("click", () => {
    const type = $("hardFilterType").value;
    if (type === "forbiddenDays") {
      const day = Number($("hardFilterSelect").value);
      if (!Number.isInteger(day) || constraintsState.hard.forbiddenDays.includes(day)) return;
      saveUndo();
      constraintsState.hard.forbiddenDays.push(day);
    } else if (type === "maxDaysPerWeek") {
      const n = Number($("hardFilterSelect").value);
      if (!Number.isInteger(n)) return;
      saveUndo();
      constraintsState.hard.maxDaysPerWeek = n;
    } else if (type === "maxPeriodsPerDay") {
      const n = Number($("hardFilterSelect").value);
      if (!Number.isInteger(n)) return;
      saveUndo();
      constraintsState.hard.maxPeriodsPerDay = n;
    } else if (type === "campuses") {
      const campus = $("hardFilterSelect").value.trim();
      if (!campus || constraintsState.hard.campuses.includes(campus)) return;
      saveUndo();
      constraintsState.hard.campuses.push(campus);
    } else if (type === "excludeLecturers") {
      const raw = $("hardFilterText").value.trim();
      if (!raw) return;
      const matches = Core.resolveLecturer(raw, allLecturerNames);
      const resolved = matches[0]?.confidence >= 0.65 ? matches[0].name : raw;
      if (constraintsState.hard.excludeLecturers.includes(resolved)) return;
      saveUndo();
      constraintsState.hard.excludeLecturers.push(resolved);
      $("hardFilterText").value = "";
    }
    syncControls();
    markFilterDirty();
  });

  $("addSoftFilterBtn").addEventListener("click", () => {
    const type = $("softFilterType").value;
    if (type === "preferDaysOff") {
      const day = Number($("softFilterSelect").value);
      if (!Number.isInteger(day)) return;
      saveUndo();
      if (!constraintsState.soft.preferDaysOff.includes(day)) constraintsState.soft.preferDaysOff.push(day);
      if (!softPriorityOrder.includes("daysOff")) softPriorityOrder.push("daysOff");
    } else if (type === "avoidPeriods") {
      const period = Number($("softFilterSelect").value);
      if (!Number.isInteger(period) || period < 1 || period > 14) return;
      saveUndo();
      if (!Array.isArray(constraintsState.soft.avoidPeriods)) constraintsState.soft.avoidPeriods = [];
      if (!constraintsState.soft.avoidPeriods.includes(period)) {
        constraintsState.soft.avoidPeriods.push(period);
        constraintsState.soft.avoidPeriods.sort((a, b) => a - b);
      }
      if (!softPriorityOrder.includes("avoidPeriods")) softPriorityOrder.push("avoidPeriods");
    } else if (type === "preferLecturers") {
      const raw = $("softFilterText").value.trim();
      if (!raw) return;
      const matches = Core.resolveLecturer(raw, allLecturerNames);
      const resolved = matches[0]?.confidence >= 0.65 ? matches[0].name : raw;
      saveUndo();
      if (!constraintsState.soft.preferLecturers.includes(resolved)) constraintsState.soft.preferLecturers.push(resolved);
      if (!softPriorityOrder.includes("preferredLecturer")) softPriorityOrder.push("preferredLecturer");
      $("softFilterText").value = "";
    } else {
      if (softPriorityOrder.includes(type)) return;
      saveUndo();
      softPriorityOrder.push(type);
    }
    syncSoftWeightsFromOrder();
    syncControls();
    markFilterDirty();
  });

  refreshHardBuilderInput();
  refreshSoftBuilderInput();

  const constraintLabels = {
    onlyAvailable: "Chỉ lớp còn chỗ", campuses: "Cơ sở", forbiddenDays: "Nghỉ thứ",
    excludeLecturers: "Loại GV", maxDaysPerWeek: "Tối đa ngày/tuần",
    maxPeriodsPerDay: "Tối đa tiết/ngày", maxConsecutivePeriods: "Tối đa tiết liên tiếp",
    preferLecturers: "Ưu tiên GV", preferDaysOff: "Ưu tiên nghỉ"
  };

  function constraintLabel(key, value) {
    if (["forbiddenDays", "preferDaysOff"].includes(key)) {
      return (key === "forbiddenDays" ? "Nghỉ " : "Ưu tiên nghỉ ") + (value === 8 ? "Chủ nhật" : "thứ " + value);
    }
    return (constraintLabels[key] || weightLabels[key] || key) + ": " + String(value);
  }

  function saveUndo() {
    undoStates.push({
      constraints: structuredClone(constraintsState),
      softOrder: [...softPriorityOrder]
    });
    if (undoStates.length > 10) undoStates.shift();
  }

  function getAllTaggedSubjectCodes() {
    return Array.from(new Set([...selectedSubjectCodes, ...webSelectedGroups.map((g) => g.ma_mon)]));
  }

  function renderSubjectTags() {
    const container = $("subjectTags");
    container.replaceChildren();
    const codes = getAllTaggedSubjectCodes();
    if (!codes.length) {
      const empty = document.createElement("span");
      empty.className = "subject-tags-empty";
      empty.textContent = "Bấm vào bảng ĐKMH PTIT hoặc tick môn bên dưới để gắn tag";
      container.appendChild(empty);
      return;
    }
    const nameMap = new Map(uniqueSubjects.map((s) => [s.ma, s.ten]));
    for (const code of codes) {
      const webGroup = webSelectedGroups.find((g) => g.ma_mon === code);
      const isPinned = Boolean(webGroup && pinnedSubjectCodes.has(code));
      const tag = document.createElement("span");
      tag.className = "subject-tag " + (isPinned ? "pinned" : "free");

      const label = document.createElement("span");
      const name = nameMap.get(code) || webGroup?.ten_mon || "";
      const baseText = name ? `${code} - ${name}` : code;
      const groupSuffix = isPinned
        ? ` - Nhóm ${webGroup.nhom_to}${webGroup.to ? ` (Tổ ${webGroup.to})` : ""}`
        : "";
      label.textContent = baseText + groupSuffix;
      tag.appendChild(label);

      const removeBtn = document.createElement("button");
      removeBtn.className = "tag-remove";
      removeBtn.textContent = "×";
      removeBtn.title = isPinned
        ? "Bấm để bỏ ghim nhóm (giữ lại môn cho máy tự chọn nhóm)"
        : "Bấm để bỏ hẳn môn này";
      removeBtn.addEventListener("click", () => {
        saveUndo();
        if (isPinned) {
          // Nấc 1: bỏ highlight trên bảng PTIT + bỏ nhóm cố định, giữ lại mã + tên môn (vẫn tick bên trái)
          pinnedSubjectCodes.delete(code);
          selectedSubjectCodes.add(code);
          webSelectedGroups = webSelectedGroups.filter((g) => g.ma_mon !== code);
          chrome.storage.local.set({ webSelectedGroups });
          constraintsState.hard.mustInclude = getAllTaggedSubjectCodes();
          constraintsState.hard.pinnedGroups = webSelectedGroups
            .filter((g) => pinnedSubjectCodes.has(g.ma_mon))
            .map((g) => g.key);
          highlightSelectedRows();
          renderCourseList($("searchInput").value);
          renderManualPreview();
          $("filterHint").textContent = "Đã bỏ ghim nhóm — bấm Lọc để máy tự chọn nhóm";
        } else {
          // Nấc 2: xóa hẳn tag & tự động bỏ dấu tick trong bảng bên trái
          selectedSubjectCodes.delete(code);
          pinnedSubjectCodes.delete(code);
          webSelectedGroups = webSelectedGroups.filter((g) => g.ma_mon !== code);
          chrome.storage.local.set({ webSelectedGroups });
          constraintsState.hard.mustInclude = getAllTaggedSubjectCodes();
          constraintsState.hard.pinnedGroups = webSelectedGroups
            .filter((g) => pinnedSubjectCodes.has(g.ma_mon))
            .map((g) => g.key);
          highlightSelectedRows();
          renderCourseList($("searchInput").value);
          if (webSelectedGroups.length) {
            renderManualPreview();
          } else {
            validSchedules = [];
            renderMatrix([]);
            $("planInfo").textContent = "Bấm trực tiếp vào nhóm lớp trong bảng ĐKMH hoặc bấm Lọc";
            renderDetailsList([]);
            markFilterDirty();
          }
        }
      });
      tag.appendChild(removeBtn);
      container.appendChild(tag);
    }
  }

  function markFilterDirty(message = "Bấm nút Lọc để áp dụng") {
    constraintsState.hard.mustInclude = getAllTaggedSubjectCodes();
    renderSubjectTags();
    renderConstraints();
    $("filterHint").textContent = getAllTaggedSubjectCodes().length ? message : "";
  }

  function renderManualPreview() {
    validSchedules = [];
    currentPlanIndex = 0;
    constraintsState.hard.mustInclude = getAllTaggedSubjectCodes();
    renderSubjectTags();
    renderConstraints();
    const pinnedGroups = resolvePinnedGroupsFromCatalog();
    if (!pinnedGroups.length) {
      renderMatrix([]);
      $("planInfo").textContent = "Bấm trực tiếp vào nhóm lớp trong bảng ĐKMH hoặc bấm Lọc";
      renderDetailsList([]);
      renderAnalysis([], null);
      $("filterHint").textContent = getAllTaggedSubjectCodes().length ? "Bấm nút Lọc để xếp lịch tự động" : "";
      return;
    }
    const conflictCells = renderMatrix(pinnedGroups);
    $("planInfo").textContent = conflictCells > 0
      ? `Đang hiển thị ${pinnedGroups.length} nhóm đã bấm · TRÙNG ${conflictCells} ô`
      : `Đang hiển thị ${pinnedGroups.length} nhóm đã bấm trên bảng PTIT`;
    renderDetailsList(pinnedGroups);
    renderAnalysis(pinnedGroups, null);
    $("filterHint").textContent = "Đã gắn tag môn — bấm Lọc để xếp lịch tối ưu";
  }

  function syncControls() {
    selectedSubjectCodes = new Set(constraintsState.hard.mustInclude);
    $("onlyAvailable").checked = constraintsState.hard.onlyAvailable;
    renderSubjectTags();
    renderCourseList($("searchInput").value);
    renderConstraints();
    highlightSelectedRows();
  }

  function moveSoftPriority(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= softPriorityOrder.length) return;
    saveUndo();
    [softPriorityOrder[index], softPriorityOrder[target]] = [softPriorityOrder[target], softPriorityOrder[index]];
    syncSoftWeightsFromOrder();
    renderConstraints();
    markFilterDirty();
  }

  function softTagText(key, idx) {
    if (key === "avoidPeriods") {
      const periods = constraintsState.soft.avoidPeriods || [];
      return periods.length ? `#${idx + 1} Tránh tiết: ${periods.join(", ")}` : `#${idx + 1} ${weightLabels[key]}`;
    }
    if (key === "daysOff") {
      const days = (constraintsState.soft.preferDaysOff || []).map((d) => (d === 8 ? "Chủ nhật" : `Thứ ${d}`));
      return days.length ? `#${idx + 1} Ưu tiên nghỉ: ${days.join(", ")}` : `#${idx + 1} ${weightLabels[key]}`;
    }
    if (key === "preferredLecturer") {
      const lecs = constraintsState.soft.preferLecturers || [];
      return lecs.length ? `#${idx + 1} Ưu tiên GV: ${lecs.join(", ")}` : `#${idx + 1} ${weightLabels[key]}`;
    }
    return `#${idx + 1} ${weightLabels[key] || key}`;
  }

  function renderConstraints() {
    const bar = $("activeFiltersBar");
    const container = $("activeFilterTags");
    const summary = $("filterDrawerSummary");
    if (container) container.replaceChildren();

    let hardCount = 0;
    let softCount = 0;

    function addHardTag(text, onRemove) {
      if (!container) return;
      const tag = document.createElement("span");
      tag.className = "filter-summary-tag hard";
      const span = document.createElement("span");
      span.textContent = text;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "×";
      btn.title = "Bỏ điều kiện này";
      btn.addEventListener("click", onRemove);
      tag.append(span, btn);
      container.appendChild(tag);
    }

    // 1. Tag Lọc cứng (đỏ)
    if (constraintsState.hard.onlyAvailable) {
      hardCount++;
      addHardTag("Chỉ lớp còn chỗ", () => {
        saveUndo();
        constraintsState.hard.onlyAvailable = false;
        updateDataStatus();
        syncControls();
        markFilterDirty();
      });
    }

    for (const [key, value] of Object.entries(constraintsState.hard)) {
      if (key === "mustInclude" || key === "onlyAvailable" || key === "pinnedGroups" || key === "requireLecturers") continue;
      const entries = Array.isArray(value) ? value : value ? [value] : [];
      for (const entry of entries) {
        hardCount++;
        addHardTag(constraintLabel(key, entry), () => {
          saveUndo();
          if (Array.isArray(value)) constraintsState.hard[key] = value.filter((v) => JSON.stringify(v) !== JSON.stringify(entry));
          else delete constraintsState.hard[key];
          syncControls();
          markFilterDirty();
        });
      }
    }

    // 2. Tag Lọc mềm (xanh, gộp giá trị đã chọn vào đúng 1 tag, kèm nút ‹ › đổi thứ tự ưu tiên)
    softPriorityOrder.forEach((key, idx) => {
      if (!container) return;
      softCount++;
      const tag = document.createElement("span");
      tag.className = "filter-summary-tag soft";

      const label = document.createElement("span");
      label.textContent = softTagText(key, idx);
      tag.appendChild(label);

      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.textContent = "‹";
      leftBtn.title = "Tăng độ ưu tiên";
      leftBtn.disabled = idx === 0;
      leftBtn.addEventListener("click", () => moveSoftPriority(idx, -1));
      tag.appendChild(leftBtn);

      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.textContent = "›";
      rightBtn.title = "Giảm độ ưu tiên";
      rightBtn.disabled = idx === softPriorityOrder.length - 1;
      rightBtn.addEventListener("click", () => moveSoftPriority(idx, 1));
      tag.appendChild(rightBtn);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.textContent = "×";
      delBtn.title = "Bỏ tiêu chí này";
      delBtn.addEventListener("click", () => {
        saveUndo();
        softPriorityOrder = softPriorityOrder.filter((k) => k !== key);
        if (key === "avoidPeriods") constraintsState.soft.avoidPeriods = [];
        if (key === "daysOff") constraintsState.soft.preferDaysOff = [];
        if (key === "preferredLecturer") constraintsState.soft.preferLecturers = [];
        syncSoftWeightsFromOrder();
        syncControls();
        markFilterDirty();
      });
      tag.appendChild(delBtn);

      container.appendChild(tag);
    });

    if (bar && container) bar.hidden = container.childElementCount === 0;
    if (summary) {
      const parts = [];
      if (hardCount) parts.push(`${hardCount} lọc cứng`);
      if (softCount) parts.push(`${softCount} lọc mềm`);
      summary.textContent = parts.length ? `Bộ lọc (${parts.join(" · ")})` : "Bộ lọc";
    }
    $("undoConstraints").disabled = !undoStates.length;
  }

  $("undoConstraints").onclick = () => {
    if (!undoStates.length) return;
    const prev = undoStates.pop();
    constraintsState = prev.constraints;
    softPriorityOrder = prev.softOrder;
    syncSoftWeightsFromOrder();
    syncControls();
    markFilterDirty();
  };

  function renderDataReportBanner(report) {
    const banner = $("dataReportBanner");
    const summary = $("dataReportSummary");
    const list = $("dataReportList");
    if (!banner || !summary || !list) return;
    list.replaceChildren();
    const excluded = report?.excluded || [];
    const failedPages = report?.failedPages || [];
    const partial = Boolean(report?.partial || failedPages.length > 0);
    if (!excluded.length && !partial) {
      banner.hidden = true;
      return;
    }
    const parts = [];
    if (excluded.length) parts.push(`Bỏ qua ${excluded.length} lớp lỗi/thiếu ngày TKB`);
    if (failedPages.length) parts.push(`Lỗi tải ${failedPages.length} trang (${failedPages.join(", ")})`);
    else if (partial) parts.push("Dữ liệu chưa tải đủ trang");
    summary.textContent = `Cảnh báo dữ liệu: ${parts.join(" · ")} (bấm để xem chi tiết)`;
    for (const item of excluded) {
      const li = document.createElement("li");
      const groupCode = `${item.courseId} - Nhóm ${item.groupId}${item.subGroupId ? ` (Tổ ${item.subGroupId})` : ""}`;
      li.textContent = `${groupCode}: ${item.reason}`;
      list.appendChild(li);
    }
    if (failedPages.length) {
      const li = document.createElement("li");
      li.textContent = `Các trang tải thất bại: ${failedPages.join(", ")}. Hãy tìm kiếm lại trên trang ĐKMH để tải đủ.`;
      list.appendChild(li);
    }
    banner.hidden = false;
  }

  let failedPagesList = [];

  function loadCoursesIntoState(payload) {
    if (!Core.validateCoursePayload(payload)) return;
    dataFetchedAt = payload.fetchedAt || payload.updatedAt || 0;
    partialData = Boolean(payload.partial);
    failedPagesList = Array.isArray(payload.failedPages) ? payload.failedPages.slice() : [];
    updateDataStatus();
    courseCatalog = Core.normalizeCourses(payload.ds_nhom_to, {
      partial: payload.partial,
      failedPages: payload.failedPages
    });
    renderDataReportBanner(courseCatalog.report);
    const termStart = courseCatalog.flatMap((c) => c.groups).find((g) => Number.isFinite(g.termStart))?.termStart;
    rawNhomTo = payload.ds_nhom_to.map((item) => {
      const parsed = parseTkbString(item.tkb, termStart);
      return { ...item, parsedSessions: parsed.sessions, lecturers: parsed.lecturers };
    });

    const mapSub = new Map();
    for (const g of rawNhomTo) {
      if (!mapSub.has(g.ma_mon)) {
        mapSub.set(g.ma_mon, { ma: g.ma_mon, ten: g.ten_mon, tc: g.so_tc, groupCount: 0, availableGroups: 0 });
      }
      const subject = mapSub.get(g.ma_mon);
      subject.groupCount++;
      if (Number(g.sl_cl) > 0) subject.availableGroups++;
    }
    uniqueSubjects = Array.from(mapSub.values()).sort((a, b) => a.ma.localeCompare(b.ma));

    singleCampuses = Array.from(new Set(
      rawNhomTo.flatMap((g) => String(g.co_so || "").split(/,\s*/).map((s) => s.trim()).filter(Boolean))
    )).sort((a, b) => a.localeCompare(b, "vi"));

    allLecturerNames = Array.from(new Set(
      courseCatalog.flatMap((c) => c.groups.flatMap((g) => g.lecturers))
    )).sort((a, b) => a.localeCompare(b, "vi"));
    const datalist = $("lecturerDatalist");
    datalist.replaceChildren();
    for (const name of allLecturerNames) {
      const opt = document.createElement("option");
      opt.value = name;
      datalist.appendChild(opt);
    }
    refreshHardBuilderInput();

    mountHost();
    renderCourseList($("searchInput").value);
    renderManualPreview();
  }

  function updateDataStatus() {
    const helper = globalThis.PTITOverlayState;
    if (helper?.buildDataStatusBanner) {
      const info = helper.buildDataStatusBanner({
        fetchedAt: dataFetchedAt,
        now: Date.now(),
        partial: partialData,
        failedPages: failedPagesList,
        onlyAvailable: Boolean(constraintsState?.hard?.onlyAvailable)
      });
      $("dataStatus").textContent = info.text;
      return;
    }
    const minutes = dataFetchedAt ? Math.floor((Date.now() - dataFetchedAt) / 60000) : 0;
    $("dataStatus").textContent = (partialData ? "Dữ liệu chưa đủ trang; hãy tìm kiếm lại trên trang PTIT. " : "") +
      (minutes >= 10 ? "Dữ liệu đã cũ (" + minutes + " phút). Hãy tìm kiếm lại để cập nhật." : "");
  }
  setInterval(updateDataStatus, 30000);

  // =========================================================
  // 4. RENDER MA TRẬN 10 TUẦN/HÀNG (TIẾT 1–5: 7h–11h, TIẾT 6: 12h nghỉ trưa, TIẾT 7–14: 13h–20h)
  // =========================================================
  function formatShortDate(timestamp) {
    const date = new Date(timestamp);
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function buildMatrixBand(groups, weeksSlice, startWeekNumber) {
    const cellMap = new Map();
    for (let wIdx = 0; wIdx < weeksSlice.length; wIdx++) {
      const week = weeksSlice[wIdx];
      if (!week) continue;
      for (const grp of groups) {
        const sessions = (grp.parsedSessions || grp.sessions || [])
          .filter((s) => sessionOccursInWeek(s, week.startDate));
        const groupKey = `${grp.ma_mon}|${grp.nhom_to}|${grp.to || ""}`;
        const lecText = Array.isArray(grp.lecturers) ? (grp.lecturers.join(", ") || "Chưa rõ") : (grp.lecturers || "Chưa rõ");
        for (const s of sessions) {
          for (let p = s.startPeriod; p <= s.endPeriod; p++) {
            const hour = periodToHour(p);
            if (hour === null) continue;
            const key = `${wIdx}|${s.thu}|${hour}`;
            if (!cellMap.has(key)) cellMap.set(key, []);
            const list = cellMap.get(key);
            if (!list.some((e) => e.groupKey === groupKey)) {
              list.push({
                groupKey,
                title: `${grp.ten_mon || grp.ma_mon} (${grp.ma_mon} · N${grp.nhom_to}${grp.to ? "-T" + grp.to : ""}) · Tiết ${p} (${hour}h) · ${grp.phong || grp.co_so || ""} · GV: ${lecText}`
              });
            }
          }
        }
      }
    }

    let conflictCells = 0;
    const table = document.createElement("table");
    table.className = "matrix";

    const thead = document.createElement("thead");

    const weekRow = document.createElement("tr");
    weekRow.className = "week-label-row";
    const corner1 = document.createElement("th");
    corner1.className = "hour-head";
    corner1.textContent = "Tuần";
    weekRow.appendChild(corner1);
    for (let wIdx = 0; wIdx < WEEKS_PER_BAND; wIdx++) {
      const week = weeksSlice[wIdx];
      const th = document.createElement("th");
      th.colSpan = 7;
      th.className = "week-sep";
      th.textContent = week
        ? `T${startWeekNumber + wIdx} (${formatShortDate(week.startDate)})`
        : `T${startWeekNumber + wIdx}`;
      if (week) th.title = `Tuần ${startWeekNumber + wIdx}: ${formatShortDate(week.startDate)} – ${formatShortDate(week.endDate)}`;
      weekRow.appendChild(th);
    }
    thead.appendChild(weekRow);

    const dayRow = document.createElement("tr");
    dayRow.className = "day-header-row";
    const corner2 = document.createElement("th");
    corner2.className = "hour-head";
    corner2.textContent = "Giờ";
    dayRow.appendChild(corner2);
    for (let wIdx = 0; wIdx < WEEKS_PER_BAND; wIdx++) {
      for (let d = 2; d <= 8; d++) {
        const th = document.createElement("th");
        th.textContent = String(d);
        if (d === 8) th.className = "week-sep";
        dayRow.appendChild(th);
      }
    }
    thead.appendChild(dayRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const hour of MATRIX_HOURS) {
      const tr = document.createElement("tr");
      if (hour === 12) tr.className = "lunch-row";

      const hTd = document.createElement("td");
      hTd.className = "hour-cell";
      hTd.textContent = String(hour);
      tr.appendChild(hTd);

      for (let wIdx = 0; wIdx < WEEKS_PER_BAND; wIdx++) {
        for (let d = 2; d <= 8; d++) {
          const td = document.createElement("td");
          if (d === 8) td.classList.add("week-sep");
          const entries = cellMap.get(`${wIdx}|${d}|${hour}`);
          if (entries?.length === 1) {
            td.classList.add("slot-ok");
            td.textContent = "v";
            td.title = entries[0].title;
          } else if (entries?.length > 1) {
            conflictCells++;
            td.classList.add("slot-conflict");
            td.textContent = "x";
            td.title = "TRÙNG LỊCH:\n" + entries.map((e) => "• " + e.title).join("\n");
          }
          tr.appendChild(td);
        }
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    return { table, conflictCells };
  }

  function renderMatrix(groups) {
    const container = $("matrixContainer");
    container.replaceChildren();
    currentWeeks = getScheduleWeeks(rawNhomTo.length ? rawNhomTo : groups);

    // Cố định đúng 2 hàng (20 tuần: T1..T10 và T11..T20)
    const totalWeeks = WEEKS_PER_BAND * 2;
    let totalConflictCells = 0;
    for (let start = 0; start < totalWeeks; start += WEEKS_PER_BAND) {
      const slice = [];
      for (let i = 0; i < WEEKS_PER_BAND; i++) {
        slice.push(currentWeeks[start + i] || null);
      }
      const { table, conflictCells } = buildMatrixBand(groups, slice, start + 1);
      totalConflictCells += conflictCells;
      container.appendChild(table);
    }
    return totalConflictCells;
  }

  function renderDetailsList(groups) {
    const details = $("selectedDetails");
    details.replaceChildren();
    for (const group of groups) {
      const row = document.createElement("div");
      row.className = "summary-item";
      const lecText = Array.isArray(group.lecturers) ? (group.lecturers.join(", ") || "Chưa rõ") : (group.lecturers || "Chưa rõ");
      row.textContent = `${group.ten_mon || group.ma_mon} - ${group.nhom_to}${group.to ? " - " + group.to : " -"} - `;
      const lecturer = document.createElement("span");
      lecturer.className = "gv-tag";
      lecturer.textContent = lecText;
      row.appendChild(lecturer);
      if (group.unscheduled) {
        const badge = document.createElement("span");
        badge.className = "unscheduled-tag";
        badge.textContent = "Chưa có lịch cố định";
        badge.title = "Môn/lớp chưa có lịch học cố định trên ĐKMH (không xung đột giờ với môn khác)";
        row.appendChild(badge);
      }
      details.appendChild(row);
    }
  }

  function formatAnalysisDetail(key, part) {
    if (key === "preferredLecturer") {
      const total = (constraintsState.soft.preferLecturers || []).length;
      const missing = Math.round(part.value || 0);
      const matched = Math.max(0, total - missing);
      return `đạt ${matched}/${total} GV`;
    }
    const v = Number(part.value || 0);
    const valStr = Number.isInteger(v) ? String(v) : v.toFixed(1);
    if (key === "daysOnCampus") return `${valStr} ngày/tuần`;
    if (key === "gaps") return `${valStr} tiết trống/tuần`;
    if (key === "weekend") return `${valStr} ngày T7–CN/tuần`;
    if (key === "avoidPeriods") return `${valStr} tiết tránh/tuần`;
    if (key === "daysOff") return `${valStr} ngày dính/tuần`;
    return valStr;
  }

  function renderAnalysis(plan, scheduleItem) {
    const list = $("analysisList");
    const meta = $("analysisMeta");
    if (!list || !meta) return;
    list.replaceChildren();

    if (!plan || !plan.length) {
      meta.textContent = "";
      const empty = document.createElement("span");
      empty.className = "analysis-empty";
      empty.textContent = "Bấm nút Lọc hoặc chọn nhóm trên bảng để xem phân tích điểm.";
      list.appendChild(empty);
      return;
    }

    const totalCredits = plan.reduce((sum, g) => sum + (Number(g.so_tc) || 0), 0);
    let scoreTotal = scheduleItem?.localScore;
    let parts = scheduleItem?.parts;
    if (!parts || typeof scoreTotal !== "number") {
      const scored = Core.calculateScheduleScore(plan, constraintsState, {
        scoringWeeks: Core.computeScoringWeeks(courseCatalog.length ? courseCatalog : plan)
      });
      scoreTotal = scored.total;
      parts = scored.parts;
    }

    const tcPart = totalCredits > 0 ? ` · ${totalCredits} TC` : "";
    meta.textContent = `Điểm ${scoreTotal.toFixed(1)}/100${tcPart}`;

    if (!softPriorityOrder.length) {
      const empty = document.createElement("span");
      empty.className = "analysis-empty";
      empty.textContent = "Chưa bật tiêu chí Lọc mềm (mặc định 100.0/100).";
      list.appendChild(empty);
      return;
    }

    softPriorityOrder.forEach((key, idx) => {
      const part = parts?.[key];
      if (!part) return;
      const row = document.createElement("div");
      row.className = "analysis-row";

      const left = document.createElement("span");
      left.className = "analysis-name";
      left.textContent = `#${idx + 1} ${weightLabels[key] || key}`;
      const detail = document.createElement("span");
      detail.className = "analysis-meta";
      detail.textContent = `(${formatAnalysisDetail(key, part)})`;
      left.appendChild(detail);

      const pen = Number(part.penalty || 0);
      const right = document.createElement("span");
      right.className = "analysis-penalty " + (pen < 0.05 ? "zero" : "neg");
      right.textContent = pen < 0.05 ? "0.0đ" : `−${pen.toFixed(1)}đ`;

      row.append(left, right);
      list.appendChild(row);
    });
  }

  function resolvePinnedGroupsFromCatalog() {
    const resolved = [];
    for (const item of webSelectedGroups) {
      const course = courseCatalog.find((c) => c.courseId === item.ma_mon);
      const fromCatalog = course?.groups.find((g) => g.id === item.key || g.sourceIds?.includes(item.key));
      if (fromCatalog) {
        resolved.push({ ...fromCatalog, lecturers: fromCatalog.lecturers.join(", ") || "Chưa rõ" });
        continue;
      }
      const raw = rawNhomTo.find((g) => g.ma_mon === item.ma_mon && g.nhom_to === item.nhom_to && (g.to || "") === (item.to || ""));
      if (raw) resolved.push(raw);
    }
    return resolved;
  }

  function renderCourseList(filterText = "") {
    const container = $("courseList");
    container.innerHTML = "";
    const kw = filterText.toLowerCase().trim();
    const pinnedCodes = new Set(webSelectedGroups.map((g) => g.ma_mon));

    const filtered = uniqueSubjects.filter(
      (s) => s.ma.toLowerCase().includes(kw) || s.ten.toLowerCase().includes(kw)
    );

    for (const sub of filtered) {
      const label = document.createElement("label");
      label.className = "course-item";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = selectedSubjectCodes.has(sub.ma) || pinnedCodes.has(sub.ma);
      cb.onchange = () => {
        saveUndo();
        if (cb.checked) {
          selectedSubjectCodes.add(sub.ma);
        } else {
          selectedSubjectCodes.delete(sub.ma);
          pinnedSubjectCodes.delete(sub.ma);
          if (pinnedCodes.has(sub.ma)) {
            webSelectedGroups = webSelectedGroups.filter((g) => g.ma_mon !== sub.ma);
            chrome.storage.local.set({ webSelectedGroups });
            highlightSelectedRows();
          }
        }
        markFilterDirty();
      };

      const span = document.createElement("span");
      span.textContent = `${sub.ma} - ${sub.ten} (${sub.tc} TC)`;
      const meta = document.createElement("small");
      meta.className = "course-meta";
      meta.textContent = `${sub.availableGroups}/${sub.groupCount} nhóm còn chỗ`;
      span.appendChild(meta);
      label.append(cb, span);
      container.appendChild(label);
    }
  }

  function hideDiagnosisCard() {
    const card = $("diagnosisCard");
    if (!card) return;
    card.hidden = true;
    card.replaceChildren();
  }

  function applySuggestionRemovalsToUI(units) {
    saveUndo();
    for (const u of units || []) {
      if (u.type === "unpinGroup") {
        const cid = String(u.value).split("|")[0];
        pinnedSubjectCodes.delete(cid);
        webSelectedGroups = webSelectedGroups.filter((g) => g.key !== u.value && g.ma_mon !== cid);
        chrome.storage.local.set({ webSelectedGroups });
        highlightSelectedRows();
      } else if (u.type === "onlyAvailable") {
        constraintsState.hard.onlyAvailable = false;
      } else if (u.type === "clearCampuses") {
        constraintsState.hard.campuses = [];
      } else if (u.type === "forbiddenDay") {
        constraintsState.hard.forbiddenDays = constraintsState.hard.forbiddenDays.filter((d) => d !== u.value);
      } else if (u.type === "forbiddenPeriod") {
        const key = JSON.stringify(u.value);
        constraintsState.hard.forbiddenPeriods = constraintsState.hard.forbiddenPeriods.filter((fp) => JSON.stringify(fp) !== key);
      } else if (u.type === "excludeLecturer") {
        constraintsState.hard.excludeLecturers = constraintsState.hard.excludeLecturers.filter((l) => l !== u.value);
      } else if (u.type === "requireLecturer") {
        constraintsState.hard.requireLecturers = constraintsState.hard.requireLecturers.filter((l) => l !== u.value);
      } else if (u.type === "maxPeriodsPerDay") {
        constraintsState.hard.maxPeriodsPerDay = null;
      } else if (u.type === "maxConsecutivePeriods") {
        constraintsState.hard.maxConsecutivePeriods = null;
      } else if (u.type === "maxDaysPerWeek") {
        constraintsState.hard.maxDaysPerWeek = null;
      } else if (u.type === "dropCourse") {
        selectedSubjectCodes.delete(u.value);
        pinnedSubjectCodes.delete(u.value);
        webSelectedGroups = webSelectedGroups.filter((g) => g.ma_mon !== u.value);
        chrome.storage.local.set({ webSelectedGroups });
        highlightSelectedRows();
      }
    }
    syncControls();
    renderSubjectTags();
    renderCourseList($("searchInput").value);
    hideDiagnosisCard();
    markFilterDirty();
    $("filterHint").textContent = "Đã áp dụng gợi ý — bấm nút Lọc để chạy lại";
  }

  function renderDiagnosisCard(diag) {
    const card = $("diagnosisCard");
    if (!card) return;
    card.replaceChildren();
    const conflicts = diag?.pinnedConflicts || [];
    const suggestions = (diag?.suggestions || []).slice(0, 3);
    if (!conflicts.length && !suggestions.length) {
      card.hidden = true;
      return;
    }
    const title = document.createElement("div");
    title.className = "diagnosis-title";
    title.textContent = "Không có lịch phù hợp — Gợi ý tháo gỡ tối thiểu:";
    card.appendChild(title);

    if (conflicts.length) {
      const ul = document.createElement("ul");
      ul.className = "diagnosis-conflicts";
      for (const msg of conflicts) {
        const li = document.createElement("li");
        li.textContent = msg;
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }

    for (const s of suggestions) {
      const row = document.createElement("div");
      row.className = "diagnosis-row";
      const text = document.createElement("span");
      text.className = "diagnosis-text";
      const label = s.remove.map((u) => u.label).join(" + ");
      const countText = s.count >= 50 ? "≥50 phương án" : `${s.count} phương án`;
      text.textContent = `${label} → có ${countText}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary";
      btn.textContent = "Áp dụng";
      btn.addEventListener("click", () => applySuggestionRemovalsToUI(s.remove));
      row.append(text, btn);
      card.appendChild(row);
    }
    card.hidden = false;
  }

  async function runFilterSolve() {
    const version = ++stateVersion;
    solveController?.abort();
    solveController = new AbortController();
    hideDiagnosisCard();
    const taggedCodes = getAllTaggedSubjectCodes();
    const activePinnedIds = webSelectedGroups
      .filter((g) => pinnedSubjectCodes.has(g.ma_mon))
      .map((g) => g.key);
    constraintsState.hard.mustInclude = taggedCodes;
    constraintsState.hard.pinnedGroups = activePinnedIds;
    syncSoftWeightsFromOrder();
    renderSubjectTags();
    renderConstraints();
    if (!taggedCodes.length) {
      validSchedules = [];
      renderMatrix([]);
      $("planInfo").textContent = "Chưa có môn nào được gắn tag để lọc!";
      $("selectedDetails").replaceChildren();
      renderAnalysis([], null);
      $("filterHint").textContent = "";
      return;
    }

    $("filterHint").textContent = "Đang lọc…";
    const courses = courseCatalog.filter((c) => taggedCodes.includes(c.courseId));
    const solveConstraints = { ...constraintsState, hard: { ...constraintsState.hard, mustInclude: taggedCodes, pinnedGroups: activePinnedIds } };
    const result = await Core.solveAsync(courses, solveConstraints, {
      k: 10, signal: solveController.signal, yieldEvery: 500, timeBudgetMs: 1500, partial: partialData
    });
    if (version !== stateVersion) return;

    validSchedules = result.schedules.map((item) => ({
      ...item,
      plan: item.plan.map((g) => ({ ...g, lecturers: g.lecturers.join(", ") || "Chưa rõ" }))
    }));
    currentPlanIndex = 0;

    if (validSchedules.length) {
      $("filterHint").textContent = result.dataComplete
        ? `Đã tìm thấy ${validSchedules.length} phương án`
        : `Tìm thấy ${validSchedules.length} phương án (dữ liệu thiếu ${result.excludedGroups || 0} lớp)`;
      renderSchedule(0);
      return;
    }

    $("filterHint").textContent = "Không tìm thấy lịch thỏa điều kiện";
    renderMatrix([]);
    if (result.provenOverIncompleteData || partialData || result.incompleteData) {
      const skipped = result.excludedGroups || 0;
      $("planInfo").textContent = skipped > 0
        ? `Chưa tìm được lịch trên dữ liệu hiện có (đã bỏ qua ${skipped} lớp lỗi/thiếu ngày TKB).`
        : "Chưa tìm được lịch; dữ liệu chưa đầy đủ trang.";
    } else {
      $("planInfo").textContent = result.status === "no_solution"
        ? "Không có lịch thỏa các ràng buộc lọc."
        : "Chưa tìm được lịch trong thời gian cho phép.";
    }
    renderDetailsList([]);
    renderAnalysis([], null);

    if (result.status === "no_solution" && typeof Core.diagnoseInfeasibleAsync === "function") {
      const diag = await Core.diagnoseInfeasibleAsync(courses, solveConstraints, {
        signal: solveController.signal,
        timeBudgetMs: 800,
        limit: 3
      });
      if (version === stateVersion) renderDiagnosisCard(diag);
    }
  }

  $("applyFilterBtn").addEventListener("click", () => runFilterSolve());

  function renderSchedule(index) {
    const info = $("planInfo");
    if (!validSchedules.length) {
      const pinnedGroups = resolvePinnedGroupsFromCatalog();
      if (pinnedGroups.length) {
        renderMatrix(pinnedGroups);
        return;
      }
      renderMatrix([]);
      info.textContent = "Không có phương án hợp lệ.";
      return;
    }

    const item = validSchedules[index];
    info.textContent = `Phương án ${index + 1}/${validSchedules.length} · Điểm ${item.localScore.toFixed(1)}/100`;
    renderMatrix(item.plan);
    renderDetailsList(item.plan);
    renderAnalysis(item.plan, item);
  }

  // =========================================================
  // 5. BẮT CLICK TRỰC TIẾP TRÊN BẢNG WEB PTIT & HIGHLIGHT
  // =========================================================
  const tableColCache = new WeakMap();

  function resolveTableColumns(table, silent = false) {
    if (!table) return null;
    const ths = table.querySelectorAll("thead th");
    if (!ths.length) return null;
    const cached = tableColCache.get(table);
    if (cached && cached.count === ths.length && cached.first === ths[0].textContent) return cached.cols;
    const headers = [...ths].map((th) => Core.normalizeText(th.textContent));
    const cols = {
      ma: headers.findIndex((t) => /^(ma mh|ma mon|ma mon hoc)$/.test(t)),
      ten: headers.findIndex((t) => /^(ten mh|ten mon|ten mon hoc)$/.test(t)),
      nhom: headers.findIndex((t) => /^(nmh|nhom|nhom mh|nhom mon hoc)$/.test(t)),
      to: headers.findIndex((t) => /^(tth|to|to th|to thuc hanh)$/.test(t))
    };
    const valid = cols.ma >= 0 && cols.nhom >= 0 ? cols : null;
    tableColCache.set(table, { count: ths.length, first: ths[0].textContent, cols: valid });
    if (!silent) {
      $("tableStatus").textContent = valid ? "" : "Không nhận diện được cột bảng PTIT; chọn môn trong mục Bộ lọc.";
    }
    return valid;
  }

  function getRowInfo(tr) {
    const tds = tr.querySelectorAll("td");
    const cols = resolveTableColumns(tr.closest("table"));
    if (!cols) return null;
    const minNeeded = Math.max(cols.ma, cols.nhom) + 1;
    if (tds.length < minNeeded) return null;

    const ma_mon = tds[cols.ma]?.innerText.trim();
    const ten_mon = cols.ten >= 0 ? (tds[cols.ten]?.innerText.trim() || "") : "";
    const nhom_to = tds[cols.nhom]?.innerText.trim();
    const rawTo = cols.to >= 0 ? tds[cols.to]?.innerText.trim() : "";
    const to = !rawTo || rawTo === "-" ? "" : rawTo;

    if (!ma_mon || !nhom_to || !/^[A-ZÀ-Ỹ][A-Z0-9_-]{2,}$/i.test(ma_mon)) return null;
    if (rawNhomTo.length && !rawNhomTo.some((group) =>
      group.ma_mon === ma_mon && group.nhom_to === nhom_to && (group.to || "") === to
    )) return null;
    const key = `${ma_mon}|${nhom_to}|${to}`;
    return { key, ma_mon, ten_mon, nhom_to, to };
  }

  function highlightSelectedRows() {
    const keySet = new Set(webSelectedGroups.map((g) => g.key));
    const rows = document.querySelectorAll("table tbody tr");
    rows.forEach((tr) => {
      const info = getRowInfo(tr);
      if (info && keySet.has(info.key)) {
        tr.dataset.ptitSelected = "1";
        tr.style.backgroundColor = "#dcfce7";
        tr.style.outline = "2px solid #16a34a";
      } else if (tr.dataset.ptitSelected || info) {
        delete tr.dataset.ptitSelected;
        tr.style.backgroundColor = "";
        tr.style.outline = "";
      }
    });
  }

  document.addEventListener("click", (e) => {
    if (e.composedPath().includes(host)) return;

    const tr = e.target.closest("table tbody tr");
    if (!tr) return;

    const info = getRowInfo(tr);
    if (!info) return;

    const existsIdx = webSelectedGroups.findIndex((item) => item.key === info.key);
    saveUndo();
    if (existsIdx >= 0) {
      webSelectedGroups.splice(existsIdx, 1);
      selectedSubjectCodes.delete(info.ma_mon);
      pinnedSubjectCodes.delete(info.ma_mon);
    } else {
      webSelectedGroups = webSelectedGroups.filter((item) => item.ma_mon !== info.ma_mon);
      webSelectedGroups.push(info);
      selectedSubjectCodes.add(info.ma_mon);
      pinnedSubjectCodes.add(info.ma_mon);
    }

    chrome.storage.local.set({ webSelectedGroups });
    highlightSelectedRows();
    renderCourseList($("searchInput").value);
    renderManualPreview();
  });

  let highlightQueued = false;
  const observer = new MutationObserver(() => {
    if (highlightQueued) return;
    highlightQueued = true;
    requestAnimationFrame(() => {
      highlightQueued = false;
      mountHost();
      highlightSelectedRows();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // =========================================================
  // 6. LẮNG NGHE DỮ LIỆU & SỰ KIỆN
  // =========================================================
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== "PTIT_COURSES_DATA") return;
    if (!Core.validateCoursePayload(event.data.payload)) {
      console.warn("[PTIT Scheduler] Bỏ qua payload PTIT_COURSES_DATA không hợp lệ.");
      return;
    }
    chrome.storage.local.set({ ptitCourseData: event.data.payload });
    loadCoursesIntoState(event.data.payload);
  });

  mountHost();
  renderMatrix([]);
  renderConstraints();

  chrome.storage.local.get(["ptitCourseData", "webSelectedGroups"], (res) => {
    if (Array.isArray(res.webSelectedGroups)) {
      webSelectedGroups = res.webSelectedGroups;
      pinnedSubjectCodes = new Set(webSelectedGroups.map((g) => g.ma_mon));
    }
    if (res.ptitCourseData) loadCoursesIntoState(res.ptitCourseData);
  });

  $("searchInput").addEventListener("input", (e) => renderCourseList(e.target.value));
  $("onlyAvailable").addEventListener("change", () => {
    saveUndo();
    constraintsState.hard.onlyAvailable = $("onlyAvailable").checked;
    updateDataStatus();
    markFilterDirty();
  });

  $("clearAllBtn").addEventListener("click", () => {
    saveUndo();
    selectedSubjectCodes.clear();
    webSelectedGroups = [];
    pinnedSubjectCodes.clear();
    chrome.storage.local.set({ webSelectedGroups: [] });
    highlightSelectedRows();
    renderCourseList($("searchInput").value);
    renderManualPreview();
  });

  $("prevPlan").addEventListener("click", () => {
    if (currentPlanIndex > 0) renderSchedule(--currentPlanIndex);
  });

  $("nextPlan").addEventListener("click", () => {
    if (currentPlanIndex < validSchedules.length - 1) renderSchedule(++currentPlanIndex);
  });
})();
