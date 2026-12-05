(function () {
  if (document.getElementById("ptit-scheduler-host")) return;

  const Core = globalThis.PTITSchedulerCore;
  if (!Core) {
    console.error("[PTIT Scheduler] Không tải được scheduler-core.js");
    return;
  }

  const {
    parseTkbString,
    generateRankedCombinations,
    explainConflicts,
    selectCandidatesForAI,
    getScheduleWeeks,
    sessionOccursInWeek,
    buildIcs
  } = Core;

  let rawNhomTo = [];
  let uniqueSubjects = [];
  let selectedSubjectCodes = new Set();
  let webSelectedGroups = [];
  let validSchedules = []; // Mỗi phần tử: { id, plan, aiScore, aiReason }
  let currentPlanIndex = 0;
  let currentWeekStart = null;
  let currentWeeks = [];
  let activeAiRequest = null;

  chrome.runtime.onMessage?.addListener((message) => {
    if (message.action === "PTIT_AI_PROGRESS" && message.requestId === activeAiRequest) {
      $("aiSummary").textContent = message.message;
    }
  });

  // =========================================================
  // 1. TÍNH SẴN ĐẶC TRƯNG TỪNG PHƯƠNG ÁN CHO GEMINI
  // JS tính trong vài ms những gì model phải suy luận rất lâu
  // (ngày nghỉ, số tiết/ngày, tiết trống, đổi cơ sở...).
  // =========================================================
  const AI_CANDIDATE_LIMIT = 24;
  const AI_BUTTON_TEXT = "Để Gemini AI chọn lịch tối ưu";
  const AI_UI_DEADLINE_MS = 100000;
  const DAY_KEYS = { 2: "T2", 3: "T3", 4: "T4", 5: "T5", 6: "T6", 7: "T7", 8: "CN" };

  function shortCampus(name) {
    const value = String(name || "").trim();
    if (/hà\s*đông/i.test(value)) return "HĐ";
    if (/ngọc\s*trục/i.test(value)) return "NT";
    return value;
  }

  function summarizePlanForAI(item) {
    const byDay = new Map();
    const gv = {};
    for (const group of item.plan) {
      const campus = shortCampus(group.co_so);
      gv[group.ma_mon] = group.lecturers;
      for (const session of group.parsedSessions) {
        if (!byDay.has(session.thu)) byDay.set(session.thu, []);
        byDay.get(session.thu).push({ session, code: group.ma_mon, campus });
      }
    }

    const days = {};
    let maxP = 0, gaps = 0, early = 0, moves = 0;
    for (const [thu, entries] of [...byDay].sort((a, b) => a[0] - b[0])) {
      entries.sort((a, b) => a.session.startPeriod - b.session.startPeriod);
      const periods = new Set();
      const labels = new Set();
      const startsEarly = new Set();
      for (const { session, code, campus } of entries) {
        for (let p = session.startPeriod; p <= session.endPeriod; p++) periods.add(p);
        labels.add(`${session.startPeriod}-${session.endPeriod} ${code}${campus ? "@" + campus : ""}`);
        if (session.startPeriod <= 2) startsEarly.add(`${code}|${session.startPeriod}`);
      }
      const sorted = [...periods].sort((a, b) => a - b);
      maxP = Math.max(maxP, sorted.length);
      gaps += sorted.length ? sorted[sorted.length - 1] - sorted[0] + 1 - sorted.length : 0;
      early += startsEarly.size;
      if (new Set(entries.map((e) => e.campus).filter(Boolean)).size > 1) moves++;
      days[DAY_KEYS[thu]] = [...labels].join(", ");
    }

    return {
      id: item.id,
      base: item.localScore,
      off: Object.values(DAY_KEYS).filter((key) => !(key in days)),
      days,
      maxP,
      gaps,
      early,
      moves,
      gv,
      groups: item.plan.map((g) => `${g.ma_mon} N${g.nhom_to}${g.to ? `-T${g.to}` : ""}`)
    };
  }

  function subjectNamesFor(schedules) {
    const names = {};
    for (const item of schedules) {
      for (const group of item.plan) names[group.ma_mon] = group.ten_mon;
    }
    return names;
  }

  // =========================================================
  // 2. GIAO DIỆN NHÚNG TRỰC TIẾP (SHADOW DOM)
  // =========================================================
  const host = document.createElement("div");
  host.id = "ptit-scheduler-host";
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
      #toggleBtn {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 999999;
        background: #b91c1c;
        color: #fff;
        border: none;
        border-radius: 999px;
        padding: 10px 18px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(185, 28, 28, 0.4);
      }
      #toggleBtn:hover { background: #991b1b; }

      #drawer {
        position: fixed;
        top: 56px;
        right: 14px;
        width: 880px;
        max-width: calc(100vw - 28px);
        max-height: calc(100vh - 76px);
        background: #ffffff;
        border: 2px solid #b91c1c;
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
        z-index: 999998;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transition: transform 0.2s ease, opacity 0.2s ease;
      }
      #drawer.hidden {
        opacity: 0;
        pointer-events: none;
        transform: translateY(16px);
      }

      .drawer-header {
        background: #b91c1c;
        color: #fff;
        padding: 9px 14px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .drawer-header h3 { margin: 0; font-size: 14px; }
      .header-right { display: flex; align-items: center; gap: 10px; }
      .badge { background: rgba(255,255,255,0.2); padding: 2px 8px; border-radius: 10px; font-size: 11px; }
      #closeDrawer { background: transparent; border: none; color: #fff; font-size: 18px; cursor: pointer; line-height: 1; }

      .drawer-body {
        padding: 10px;
        overflow-y: auto;
        display: grid;
        grid-template-columns: 295px 1fr;
        gap: 10px;
        background: #f8fafc;
      }
      .panel { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px; }
      input[type="text"], input[type="password"], select, textarea {
        width: 100%;
        padding: 5px 8px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 12px;
        margin-bottom: 6px;
      }
      textarea { resize: vertical; min-height: 62px; line-height: 1.35; }
      .api-row { display: flex; gap: 4px; margin-bottom: 6px; }
      .api-row input { margin-bottom: 0; flex: 1; }
      .api-row button { padding: 0 8px; font-size: 11px; border: 1px solid #cbd5e1; background: #f1f5f9; border-radius: 6px; cursor: pointer; }
      .course-list { max-height: 145px; overflow-y: auto; border: 1px solid #f1f5f9; border-radius: 6px; padding: 3px; margin-bottom: 6px; }
      .course-item { display: flex; align-items: flex-start; gap: 5px; padding: 4px; border-bottom: 1px solid #f1f5f9; font-size: 11.5px; cursor: pointer; }
      .course-item:hover { background: #f8fafc; }
      .course-meta { display: block; color: #64748b; margin-top: 2px; font-size: 10.5px; }
      .chk-row { font-size: 11.5px; margin-bottom: 6px; display: flex; align-items: center; gap: 5px; cursor: pointer; }
      .prefs-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 6px; margin-bottom: 6px; }
      .prefs-grid .chk-row { margin-bottom: 2px; }

      .ai-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; padding: 7px; }
      .ai-box label { font-size: 11.5px; font-weight: 700; color: #991b1b; display: block; margin-bottom: 4px; }
      .ai-status { font-size: 11px; color: #334155; margin-top: 5px; line-height: 1.35; background: #fff; padding: 5px 6px; border-radius: 4px; border: 1px solid #e2e8f0; }

      button.primary { width: 100%; margin-top: 4px; padding: 7px; background: #b91c1c; color: #fff; border: none; border-radius: 6px; font-weight: 600; font-size: 12px; cursor: pointer; }
      button.primary:hover { background: #991b1b; }
      button.primary:disabled { background: #94a3b8; cursor: not-allowed; }
      button.primary.cancel { background: #475569; }
      button.primary.cancel:hover { background: #334155; }
      button.secondary { width: 100%; margin-top: 6px; padding: 5px; background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 11.5px; cursor: pointer; }
      button.secondary:hover { background: #e2e8f0; }
      button.secondary:disabled { color: #94a3b8; cursor: not-allowed; background: #f8fafc; }
      .button-row { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }

      .nav-bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-size: 12px; font-weight: 600; }
      .nav-bar button { padding: 3px 9px; border: 1px solid #cbd5e1; background: #fff; border-radius: 5px; cursor: pointer; font-size: 11.5px; }
      .week-bar { display: grid; grid-template-columns: auto 1fr auto; gap: 5px; align-items: center; margin-bottom: 6px; }
      .week-bar select { margin: 0; padding: 4px 6px; text-align: center; }
      .week-bar button { padding: 4px 9px; border: 1px solid #cbd5e1; background: #fff; border-radius: 5px; cursor: pointer; }
      .week-bar button:disabled { color: #94a3b8; cursor: not-allowed; }
      .ai-reason-banner { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; font-size: 11.5px; padding: 5px 8px; border-radius: 6px; margin-bottom: 6px; display: none; }
      table.tkb { width: 100%; border-collapse: collapse; font-size: 10.5px; table-layout: fixed; }
      table.tkb th, table.tkb td { border: 1px solid #cbd5e1; text-align: center; padding: 2px; height: 27px; }
      table.tkb th { background: #f1f5f9; font-weight: 600; }
      .slot-filled { font-weight: 600; line-height: 1.15; color: #1e3a8a; white-space: pre-line; }
      .slot-stack { display: flex; flex-direction: column; gap: 2px; padding: 1px; }
      .slot-chip { border-radius: 3px; padding: 2px; font-weight: 600; line-height: 1.1; color: #1e3a8a; font-size: 9.5px; white-space: pre-line; }
      .summary-list { margin-top: 8px; font-size: 11.5px; background: #f8fafc; padding: 7px 9px; border: 1px solid #e2e8f0; border-radius: 6px; line-height: 1.5; max-height: 125px; overflow-y: auto; }
      .gv-tag { color: #b91c1c; font-weight: 600; }
    </style>

    <button id="toggleBtn">📅 Xếp TKB AI (<span id="miniCount">0</span>)</button>

    <div id="drawer">
      <div class="drawer-header">
        <h3>PTIT Smart Scheduler — Gemini AI trực tiếp phân tích & chọn lịch</h3>
        <div class="header-right">
          <span id="statusBadge" class="badge">Đang chờ dữ liệu...</span>
          <button id="closeDrawer" title="Thu gọn">✕</button>
        </div>
      </div>

      <div class="drawer-body">
        <div class="panel">
          <input type="text" id="searchInput" placeholder="Tìm mã môn hoặc tên môn..." />
          <div id="courseList" class="course-list"></div>

          <label class="chk-row">
            <input type="checkbox" id="onlyAvailable" checked /> Chỉ xét lớp còn chỗ (SL > 0)
          </label>

          <div class="prefs-grid">
            <label class="chk-row"><input type="checkbox" id="avoidEarly" /> Tránh tiết 1–2</label>
            <label class="chk-row"><input type="checkbox" id="avoidWeekend" checked /> Ưu tiên nghỉ cuối tuần</label>
            <label class="chk-row"><input type="checkbox" id="sameCampus" checked /> Không đổi cơ sở/ngày</label>
            <label class="chk-row"><input type="checkbox" id="compactSchedule" checked /> Hạn chế tiết trống</label>
          </div>

          <select id="campusFilter" title="Lọc theo cơ sở học">
            <option value="ALL">Tất cả cơ sở</option>
          </select>

          <div class="ai-box">
            <label>✨ Yêu cầu xếp lịch gửi Gemini AI</label>
            <div class="api-row">
              <input type="password" id="geminiApiKey" placeholder="Dán Gemini API Key..." />
              <button id="saveKeyBtn" title="Áp dụng API Key">Dùng</button>
              <button id="clearKeyBtn" title="Xóa API Key đã lưu">Xóa</button>
            </div>
            <label class="chk-row"><input type="checkbox" id="rememberApiKey" /> Ghi nhớ API key trên máy này</label>
            <textarea id="aiPromptInput" placeholder="VD: Chọn lịch nghỉ thứ 6 và thứ 7, không học quá 6 tiết/ngày, tránh tiết 1-2 sáng, ưu tiên thầy/cô..."></textarea>
            <button id="aiSolveBtn" class="primary">Để Gemini AI chọn lịch tối ưu</button>
            <div id="aiSummary" class="ai-status">Tick môn ở trên, nhập mong muốn của bạn rồi bấm nút để Gemini phân tích toàn bộ tổ hợp.</div>
          </div>

          <div class="button-row">
            <button id="exportIcsBtn" class="secondary" disabled>Xuất lịch .ics</button>
            <button id="clearAllBtn" class="secondary">Xóa lựa chọn</button>
          </div>
        </div>

        <div class="panel">
          <div class="nav-bar">
            <button id="prevPlan">&lt; Trước</button>
            <span id="planInfo">Bấm vào dòng trên web hoặc tick môn bên trái</span>
            <button id="nextPlan">Sau &gt;</button>
          </div>

          <div class="week-bar">
            <button id="prevWeek" title="Tuần trước">‹</button>
            <select id="weekSelect" title="Chọn tuần"><option value="">Lịch tổng quát</option></select>
            <button id="nextWeek" title="Tuần sau">›</button>
          </div>

          <div id="aiReasonBanner" class="ai-reason-banner"></div>

          <table class="tkb">
            <thead>
              <tr>
                <th style="width: 40px;">Tiết</th>
                <th data-day="2">Thứ 2</th>
                <th data-day="3">Thứ 3</th>
                <th data-day="4">Thứ 4</th>
                <th data-day="5">Thứ 5</th>
                <th data-day="6">Thứ 6</th>
                <th data-day="7">Thứ 7</th>
                <th data-day="8">Chủ nhật</th>
              </tr>
            </thead>
            <tbody id="tkbBody"></tbody>
          </table>

          <div id="selectedDetails" class="summary-list"></div>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => shadow.getElementById(id);

  // =========================================================
  // 3. XỬ LÝ DỮ LIỆU & RENDER GIAO DIỆN
  // =========================================================
  function loadCoursesIntoState(payload) {
    if (!payload?.ds_nhom_to?.length) return;
    rawNhomTo = payload.ds_nhom_to.map((item) => {
      const parsed = parseTkbString(item.tkb);
      return {
        ...item,
        parsedSessions: parsed.sessions,
        lecturers: parsed.lecturers
      };
    });

    const updatedAt = Number(payload.updatedAt);
    const ageMinutes = Number.isFinite(updatedAt) ? Math.floor((Date.now() - updatedAt) / 60000) : null;
    $("statusBadge").textContent = ageMinutes !== null && ageMinutes > 30
      ? `${rawNhomTo.length} nhóm · dữ liệu ${ageMinutes} phút trước`
      : `${rawNhomTo.length} nhóm lớp`;

    const mapSub = new Map();
    for (const g of rawNhomTo) {
      if (!mapSub.has(g.ma_mon)) {
        mapSub.set(g.ma_mon, {
          ma: g.ma_mon,
          ten: g.ten_mon,
          tc: g.so_tc,
          groupCount: 0,
          availableGroups: 0
        });
      }
      const subject = mapSub.get(g.ma_mon);
      subject.groupCount++;
      if (Number(g.sl_cl) > 0) subject.availableGroups++;
    }
    uniqueSubjects = Array.from(mapSub.values()).sort((a, b) => a.ma.localeCompare(b.ma));

    const campusSelect = $("campusFilter");
    const prevCampus = campusSelect.value || "ALL";
    const campuses = Array.from(
      new Set(rawNhomTo.map((g) => String(g.co_so || "").trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, "vi"));
    campusSelect.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = "Tất cả cơ sở";
    campusSelect.appendChild(allOpt);
    for (const campus of campuses) {
      const opt = document.createElement("option");
      opt.value = campus;
      opt.textContent = `Chỉ cơ sở: ${campus}`;
      campusSelect.appendChild(opt);
    }
    campusSelect.value = campuses.includes(prevCampus) ? prevCampus : "ALL";

    renderCourseList($("searchInput").value);
    buildRawCombinations();
  }

  function renderEmptyGrid() {
    const tbody = $("tkbBody");
    tbody.innerHTML = "";
    const maxPeriod = Math.max(12, ...rawNhomTo.flatMap((group) =>
      (group.parsedSessions || []).map((session) => session.endPeriod)
    ));
    for (let p = 1; p <= maxPeriod; p++) {
      const tr = document.createElement("tr");
      const th = document.createElement("td");
      th.style.fontWeight = "600";
      th.textContent = `T${p}`;
      tr.appendChild(th);
      for (let d = 2; d <= 8; d++) {
        tr.appendChild(document.createElement("td"));
      }
      tbody.appendChild(tr);
    }
  }

  function getSchedulePrefs() {
    return {
      avoidEarly: $("avoidEarly").checked,
      avoidWeekend: $("avoidWeekend").checked,
      sameCampus: $("sameCampus").checked,
      compactSchedule: $("compactSchedule").checked
    };
  }

  function showConflictDetails(messages) {
    const details = $("selectedDetails");
    details.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = messages.length ? "Một số xung đột phát hiện được:" : "Không tìm được tổ hợp tương thích với các bộ lọc hiện tại.";
    details.appendChild(title);
    if (!messages.length) return;
    const list = document.createElement("ul");
    list.style.margin = "5px 0 0";
    list.style.paddingLeft = "18px";
    for (const message of messages) {
      const item = document.createElement("li");
      item.textContent = message;
      list.appendChild(item);
    }
    details.appendChild(list);
  }

  function formatShortDate(timestamp) {
    const date = new Date(timestamp);
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function addLocalDays(timestamp, days) {
    const date = new Date(timestamp);
    date.setDate(date.getDate() + days);
    return date.getTime();
  }

  function updateDayHeaders() {
    const labels = { 2: "Thứ 2", 3: "Thứ 3", 4: "Thứ 4", 5: "Thứ 5", 6: "Thứ 6", 7: "Thứ 7", 8: "Chủ nhật" };
    for (let day = 2; day <= 8; day++) {
      const header = shadow.querySelector(`th[data-day="${day}"]`);
      if (!header) continue;
      const dateText = Number.isFinite(currentWeekStart)
        ? ` · ${formatShortDate(addLocalDays(currentWeekStart, day - 2))}`
        : "";
      header.textContent = `${labels[day]}${dateText}`;
    }
  }

  function updateWeekButtons() {
    const selectedIndex = $("weekSelect").selectedIndex;
    $("prevWeek").disabled = selectedIndex <= 0;
    $("nextWeek").disabled = selectedIndex < 0 || selectedIndex >= $("weekSelect").options.length - 1;
  }

  function resetWeekControls() {
    currentWeekStart = null;
    currentWeeks = [];
    const select = $("weekSelect");
    select.replaceChildren();
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Lịch tổng quát";
    select.appendChild(option);
    select.disabled = true;
    updateWeekButtons();
    updateDayHeaders();
  }

  function syncWeekControls(plan) {
    currentWeeks = getScheduleWeeks(rawNhomTo.length ? rawNhomTo : plan);
    if (Number.isFinite(currentWeekStart) && !currentWeeks.some((week) => week.startDate === currentWeekStart)) {
      currentWeekStart = null;
    }

    const select = $("weekSelect");
    select.replaceChildren();
    const general = document.createElement("option");
    general.value = "";
    general.textContent = "Lịch tổng quát";
    select.appendChild(general);

    currentWeeks.forEach((week, index) => {
      const option = document.createElement("option");
      option.value = String(week.startDate);
      option.textContent = `Tuần ${index + 1} · ${formatShortDate(week.startDate)}–${formatShortDate(week.endDate)}`;
      select.appendChild(option);
    });

    select.disabled = currentWeeks.length === 0;
    select.value = Number.isFinite(currentWeekStart) ? String(currentWeekStart) : "";
    updateWeekButtons();
    updateDayHeaders();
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
        if (cb.checked) {
          selectedSubjectCodes.add(sub.ma);
        } else {
          selectedSubjectCodes.delete(sub.ma);
          if (pinnedCodes.has(sub.ma)) {
            webSelectedGroups = webSelectedGroups.filter((g) => g.ma_mon !== sub.ma);
            chrome.storage.local.set({ webSelectedGroups });
            highlightSelectedRows();
          }
        }
        buildRawCombinations();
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

  // Sinh tất cả tổ hợp không trùng tiết để xem trước hoặc gửi cho Gemini AI
  function buildRawCombinations() {
    const info = $("planInfo");
    const details = $("selectedDetails");
    const banner = $("aiReasonBanner");
    banner.style.display = "none";

    const pinnedMap = new Map();
    for (const item of webSelectedGroups) {
      const matched = rawNhomTo.find(
        (g) =>
          g.ma_mon === item.ma_mon &&
          g.nhom_to === item.nhom_to &&
          (g.to || "") === (item.to || "")
      );
      if (matched) pinnedMap.set(matched.ma_mon, matched);
    }

    const allTargetCodes = new Set([...pinnedMap.keys(), ...selectedSubjectCodes]);
    $("miniCount").textContent = allTargetCodes.size;

    if (allTargetCodes.size === 0) {
      validSchedules = [];
      renderEmptyGrid();
      info.textContent = "Bấm vào dòng trên web hoặc tick môn bên trái";
      details.innerHTML = "";
      $("exportIcsBtn").disabled = true;
      resetWeekControls();
      return;
    }

    const onlyAvailable = $("onlyAvailable").checked;
    const campusFilter = $("campusFilter").value || "ALL";
    const groupedBySubject = [];

    for (const code of allTargetCodes) {
      if (pinnedMap.has(code)) {
        groupedBySubject.push([pinnedMap.get(code)]);
        continue;
      }

      let candidates = rawNhomTo.filter((g) => g.ma_mon === code && g.parsedSessions.length > 0);
      if (onlyAvailable) candidates = candidates.filter((g) => Number(g.sl_cl) > 0);
      if (campusFilter !== "ALL") {
        candidates = candidates.filter((g) => String(g.co_so || "").trim() === campusFilter);
      }

      if (candidates.length === 0) {
        validSchedules = [];
        renderEmptyGrid();
        info.textContent = `Môn ${code} không có nhóm phù hợp bộ lọc.`;
        showConflictDetails([]);
        $("exportIcsBtn").disabled = true;
        resetWeekControls();
        return;
      }
      groupedBySubject.push(candidates);
    }

    groupedBySubject.sort((a, b) => a.length - b.length);
    validSchedules = generateRankedCombinations(groupedBySubject, getSchedulePrefs(), {
      beamWidth: 320,
      maxResults: 120
    });
    currentPlanIndex = 0;
    if (!validSchedules.length) {
      renderEmptyGrid();
      info.textContent = "Các học phần đang chọn không có tổ hợp tương thích.";
      showConflictDetails(explainConflicts(groupedBySubject, 4));
      $("exportIcsBtn").disabled = true;
      resetWeekControls();
      return;
    }
    renderSchedule(0);
  }

  function renderSchedule(index) {
    const tbody = $("tkbBody");
    const info = $("planInfo");
    const details = $("selectedDetails");
    const banner = $("aiReasonBanner");
    tbody.innerHTML = "";

    if (!validSchedules.length) {
      renderEmptyGrid();
      banner.style.display = "none";
      info.textContent = "Không có phương án hợp lệ.";
      $("exportIcsBtn").disabled = true;
      resetWeekControls();
      return;
    }

    const item = validSchedules[index];
    syncWeekControls(item.plan);
    const aiScoreText = item.aiScore !== null ? ` · AI ${item.aiScore}/100` : "";
    info.textContent = `Phương án ${index + 1}/${validSchedules.length} · Điểm cục bộ ${item.localScore}/100${aiScoreText}`;
    $("exportIcsBtn").disabled = false;

    if (item.aiReason) {
      banner.style.display = "block";
      banner.replaceChildren();
      const label = document.createElement("b");
      label.textContent = "✨ Đánh giá của Gemini: ";
      banner.append(label, document.createTextNode(item.aiReason));
    } else {
      banner.style.display = "none";
    }

    const maxPeriod = Math.max(12, ...item.plan.flatMap((group) =>
      group.parsedSessions.map((session) => session.endPeriod)
    ));
    const grid = Array.from({ length: maxPeriod + 1 }, () => ({}));
    const colors = ["#dbeafe", "#dcfce7", "#fef3c7", "#f3e8ff", "#ffe4e6", "#e0f2fe", "#fae8ff"];

    item.plan.forEach((grp, gIdx) => {
      const bg = colors[gIdx % colors.length];
      grp.parsedSessions
        .filter((session) => sessionOccursInWeek(session, currentWeekStart))
        .forEach((s) => {
          const phase = Number.isFinite(s.startDate) && Number.isFinite(s.endDate)
            ? `${formatShortDate(s.startDate)}–${formatShortDate(s.endDate)}`
            : "";
          const baseText = `${grp.ma_mon}\nN${grp.nhom_to}${grp.to ? "-T" + grp.to : ""} (${grp.phong || ""})`;
          const entryKey = `${grp.ma_mon}|${grp.nhom_to}|${grp.to || ""}|${phase}`;
          for (let p = s.startPeriod; p <= s.endPeriod; p++) {
            if (p >= 1 && p <= maxPeriod) {
              if (!grid[p][s.thu]) grid[p][s.thu] = [];
              if (!grid[p][s.thu].some((entry) => entry.key === entryKey)) {
                grid[p][s.thu].push({
                  key: entryKey,
                  text: baseText,
                  phase,
                  bg,
                  title: `${grp.ma_mon} - ${grp.ten_mon} (${phase || "cả kỳ"})`
                });
              }
            }
          }
        });
    });

    for (let p = 1; p <= maxPeriod; p++) {
      const tr = document.createElement("tr");
      const th = document.createElement("td");
      th.style.fontWeight = "600";
      th.textContent = `T${p}`;
      tr.appendChild(th);

      for (let d = 2; d <= 8; d++) {
        const td = document.createElement("td");
        const entries = grid[p][d];
        if (entries?.length === 1) {
          td.className = "slot-filled";
          td.style.background = entries[0].bg;
          td.textContent = entries[0].text;
          td.title = entries[0].title;
        } else if (entries?.length > 1) {
          td.style.padding = "1px";
          const stack = document.createElement("div");
          stack.className = "slot-stack";
          for (const entry of entries) {
            const chip = document.createElement("div");
            chip.className = "slot-chip";
            chip.style.background = entry.bg;
            chip.textContent = entry.phase ? `${entry.text}\n${entry.phase}` : entry.text;
            chip.title = entry.title;
            stack.appendChild(chip);
          }
          td.appendChild(stack);
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }

    details.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = "Các học phần đăng ký:";
    details.appendChild(title);
    for (const group of item.plan) {
      const row = document.createElement("div");
      const capacity = `${group.sl_cl ?? "?"}/${group.sl_cp ?? "?"} chỗ`;
      const location = [group.co_so, group.phong].filter(Boolean).join(" · ") || "Chưa rõ địa điểm";
      row.textContent = `• ${group.ma_mon} - ${group.ten_mon} | Nhóm ${group.nhom_to}${group.to ? ` (Tổ ${group.to})` : ""} | ${capacity} | ${location} | GV: `;
      const lecturer = document.createElement("span");
      lecturer.className = "gv-tag";
      lecturer.textContent = group.lecturers;
      row.appendChild(lecturer);
      details.appendChild(row);
    }
  }

  // =========================================================
  // 4. BẮT CLICK TRỰC TIẾP TRÊN BẢNG WEB PTIT & HIGHLIGHT
  // =========================================================
  const tableColCache = new WeakMap();

  function resolveTableColumns(table) {
    if (!table) return { ma: 1, ten: 2, nhom: 3, to: 4 };
    if (tableColCache.has(table)) return tableColCache.get(table);

    const headers = Array.from(table.querySelectorAll("thead th")).map((th) =>
      th.textContent.trim().toLowerCase()
    );
    const cols = { ma: -1, ten: -1, nhom: -1, to: -1 };
    headers.forEach((text, index) => {
      if (cols.ma < 0 && /mã\s*(mh|môn)/.test(text)) cols.ma = index;
      else if (cols.ten < 0 && /tên\s*(mh|môn)/.test(text)) cols.ten = index;
      else if (cols.nhom < 0 && /^(nmh|nhóm(\s*mh)?)$/.test(text)) cols.nhom = index;
      else if (cols.to < 0 && /^(tth|tổ(\s*th)?)$/.test(text)) cols.to = index;
    });

    const resolved = cols.ma >= 0 && cols.nhom >= 0
      ? {
          ma: cols.ma,
          ten: cols.ten >= 0 ? cols.ten : cols.ma + 1,
          nhom: cols.nhom,
          to: cols.to >= 0 ? cols.to : cols.nhom + 1
        }
      : { ma: 1, ten: 2, nhom: 3, to: 4 };

    if (headers.length) tableColCache.set(table, resolved);
    return resolved;
  }

  function getRowInfo(tr) {
    const tds = tr.querySelectorAll("td");
    const cols = resolveTableColumns(tr.closest("table"));
    const minNeeded = Math.max(cols.ma, cols.nhom) + 1;
    if (tds.length < minNeeded) return null;

    const ma_mon = tds[cols.ma]?.innerText.trim();
    const ten_mon = tds[cols.ten]?.innerText.trim() || "";
    const nhom_to = tds[cols.nhom]?.innerText.trim();
    const rawTo = tds[cols.to]?.innerText.trim();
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
      if (!info) return;
      if (keySet.has(info.key)) {
        tr.style.backgroundColor = "#fef2f2";
        tr.style.outline = "2px solid #dc2626";
      } else {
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
    if (existsIdx >= 0) {
      webSelectedGroups.splice(existsIdx, 1);
    } else {
      webSelectedGroups = webSelectedGroups.filter((item) => item.ma_mon !== info.ma_mon);
      webSelectedGroups.push(info);
    }

    chrome.storage.local.set({ webSelectedGroups });
    highlightSelectedRows();
    renderCourseList($("searchInput").value);
    buildRawCombinations();
    $("drawer").classList.remove("hidden");
  });

  let highlightQueued = false;
  const observer = new MutationObserver(() => {
    if (highlightQueued) return;
    highlightQueued = true;
    requestAnimationFrame(() => {
      highlightQueued = false;
      highlightSelectedRows();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // =========================================================
  // 5. LẮNG NGHE DỮ LIỆU & GỌI GEMINI XẾP HẠNG TOÀN BỘ LỊCH
  // =========================================================
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.type !== "PTIT_COURSES_DATA") return;
    chrome.storage.local.set({ ptitCourseData: event.data.payload });
    loadCoursesIntoState(event.data.payload);
  });

  renderEmptyGrid();
  resetWeekControls();

  chrome.storage.local.get(
    ["ptitCourseData", "webSelectedGroups", "geminiApiKey", "savedAiPrompt"],
    (res) => {
      if (res.geminiApiKey) {
        $("geminiApiKey").value = res.geminiApiKey;
        $("rememberApiKey").checked = true;
      }
      if (res.savedAiPrompt) $("aiPromptInput").value = res.savedAiPrompt;
      if (Array.isArray(res.webSelectedGroups)) {
        webSelectedGroups = res.webSelectedGroups;
        highlightSelectedRows();
      }
      if (res.ptitCourseData) {
        loadCoursesIntoState(res.ptitCourseData);
      }
    }
  );

  $("saveKeyBtn").addEventListener("click", () => {
    const key = $("geminiApiKey").value.trim();
    if (!key) {
      $("aiSummary").textContent = "Chưa có API key để áp dụng.";
      return;
    }
    if ($("rememberApiKey").checked) {
      chrome.storage.local.set({ geminiApiKey: key }, () => {
        $("aiSummary").textContent = "Đã ghi nhớ API key trên thiết bị này.";
      });
    } else {
      chrome.storage.local.remove("geminiApiKey", () => {
        $("aiSummary").textContent = "API key chỉ được giữ trong drawer cho tới khi tải lại trang.";
      });
    }
  });

  $("clearKeyBtn").addEventListener("click", () => {
    $("geminiApiKey").value = "";
    $("rememberApiKey").checked = false;
    chrome.storage.local.remove("geminiApiKey", () => {
      $("aiSummary").textContent = "Đã xóa API key khỏi bộ nhớ extension.";
    });
  });

  let aiUiDeadline = null;

  function cancelBackgroundRequest(requestId) {
    chrome.runtime.sendMessage({ action: "CANCEL_GEMINI", requestId }, () => void chrome.runtime.lastError);
  }

  function finishAiRequest(message) {
    clearTimeout(aiUiDeadline);
    aiUiDeadline = null;
    activeAiRequest = null;
    const btn = $("aiSolveBtn");
    btn.disabled = false;
    btn.classList.remove("cancel");
    btn.textContent = AI_BUTTON_TEXT;
    if (message) $("aiSummary").textContent = message;
  }

  $("aiSolveBtn").addEventListener("click", () => {
    // Bấm lại khi đang chạy = Hủy
    if (activeAiRequest) {
      cancelBackgroundRequest(activeAiRequest);
      finishAiRequest("Đã hủy yêu cầu Gemini. Lịch vẫn được xếp theo điểm cục bộ.");
      return;
    }

    buildRawCombinations();

    if (validSchedules.length === 0) {
      $("aiSummary").textContent = "Chưa có tổ hợp lịch hợp lệ nào để Gemini phân tích!";
      return;
    }

    const apiKey = $("geminiApiKey").value.trim();
    const prompt = $("aiPromptInput").value.trim();

    if (!apiKey) {
      $("aiSummary").textContent = "Vui lòng nhập và lưu Gemini API Key trước!";
      return;
    }

    const btn = $("aiSolveBtn");
    const aiCandidates = selectCandidatesForAI(validSchedules, AI_CANDIDATE_LIMIT);
    btn.classList.add("cancel");
    btn.textContent = `Hủy · Gemini đang phân tích ${aiCandidates.length} lịch...`;
    $("aiSummary").textContent = `Đã xếp hạng cục bộ ${validSchedules.length} lịch; đang gửi ${aiCandidates.length} lịch tốt và đa dạng cho Gemini...`;

    chrome.storage.local.set({ savedAiPrompt: prompt });
    if ($("rememberApiKey").checked) chrome.storage.local.set({ geminiApiKey: apiKey });
    else chrome.storage.local.remove("geminiApiKey");

    const serialized = aiCandidates.map(summarizePlanForAI);
    const requestPlans = validSchedules;
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    activeAiRequest = requestId;
    aiUiDeadline = setTimeout(() => {
      if (activeAiRequest !== requestId) return;
      cancelBackgroundRequest(requestId);
      finishAiRequest("Gemini phản hồi quá lâu nên đã dừng. Lịch vẫn được xếp theo điểm cục bộ; hãy thử lại hoặc rút ngắn yêu cầu.");
    }, AI_UI_DEADLINE_MS);

    chrome.runtime.sendMessage(
      {
        action: "RANK_SCHEDULES_WITH_GEMINI",
        requestId,
        apiKey,
        prompt,
        subjects: subjectNamesFor(aiCandidates),
        candidates: serialized
      },
      (res) => {
        const runtimeError = chrome.runtime.lastError?.message;
        if (activeAiRequest !== requestId) return;
        finishAiRequest();
        if (res?.code === "CANCELLED") return;

        if (validSchedules !== requestPlans) {
          $("aiSummary").textContent = "Lựa chọn đã thay đổi. Bấm Gemini để đánh giá lại lịch hiện tại.";
          return;
        }
        if (runtimeError) {
          $("aiSummary").textContent = `Lỗi kết nối extension: ${runtimeError}. Đang giữ lịch theo điểm cục bộ.`;
          return;
        }

        if (res?.success && Array.isArray(res.ranking?.rankedPlans)) {
          const byId = new Map(validSchedules.map((s) => [s.id, s]));
          const aiSorted = [];

          for (const item of res.ranking.rankedPlans) {
            const found = byId.get(item.id);
            if (found) {
              found.aiScore = item.rankScore ?? 90;
              found.aiReason = item.reason || "";
              aiSorted.push(found);
              byId.delete(item.id);
            }
          }

          // Giữ lại các phương án còn dư ở phía sau nếu muốn lướt thêm
          for (const leftover of byId.values()) {
            aiSorted.push(leftover);
          }

          validSchedules = aiSorted;
          currentPlanIndex = 0;
          renderSchedule(0);
          const seconds = ((res.ranking.elapsedMs ?? Date.now() - startedAt) / 1000).toFixed(1);
          const retryNote = ` · ${res.ranking.model || "Gemini"} · ${res.ranking.analyzedCount} lịch · ${seconds}s` +
            (res.ranking.attempts > 1 ? " · đã thử lại." : ".");
          $("aiSummary").textContent =
            (res.ranking.overallComment || `Gemini đã chọn ra ${res.ranking.rankedPlans.length} lịch tối ưu nhất!`) + retryNote;
        } else {
          $("aiSummary").textContent = `${res?.message || "Không nhận được phản hồi từ Gemini."} Đang giữ lịch theo điểm cục bộ; yêu cầu tiếng Việt chưa được AI đánh giá.`;
        }
      }
    );
  });

  $("toggleBtn").addEventListener("click", () => $("drawer").classList.toggle("hidden"));
  $("closeDrawer").addEventListener("click", () => $("drawer").classList.add("hidden"));
  $("searchInput").addEventListener("input", (e) => renderCourseList(e.target.value));
  ["onlyAvailable", "avoidEarly", "avoidWeekend", "sameCampus", "compactSchedule", "campusFilter"].forEach((id) => {
    $(id).addEventListener("change", () => buildRawCombinations());
  });

  function showWeekAtIndex(index) {
    const option = $("weekSelect").options[index];
    if (!option) return;
    currentWeekStart = option.value ? Number(option.value) : null;
    renderSchedule(currentPlanIndex);
  }

  $("weekSelect").addEventListener("change", (event) => {
    currentWeekStart = event.target.value ? Number(event.target.value) : null;
    renderSchedule(currentPlanIndex);
  });
  $("prevWeek").addEventListener("click", () => showWeekAtIndex($("weekSelect").selectedIndex - 1));
  $("nextWeek").addEventListener("click", () => showWeekAtIndex($("weekSelect").selectedIndex + 1));

  $("exportIcsBtn").addEventListener("click", () => {
    const current = validSchedules[currentPlanIndex];
    if (!current) return;
    const result = buildIcs(current.plan);
    if (!result.eventCount) {
      $("aiSummary").textContent = "Không thể xuất lịch: dữ liệu môn chưa có khoảng ngày học.";
      return;
    }
    const blob = new Blob([result.content], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `PTIT-TKB-phuong-an-${currentPlanIndex + 1}.ics`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("aiSummary").textContent = `Đã xuất ${result.eventCount} buổi học theo khung giờ PTIT (UTC+7)${result.skippedSessions ? `; bỏ qua ${result.skippedSessions} buổi thiếu ngày` : ""}.`;
  });

  $("clearAllBtn").addEventListener("click", () => {
    selectedSubjectCodes.clear();
    webSelectedGroups = [];
    chrome.storage.local.set({ webSelectedGroups: [] });
    highlightSelectedRows();
    renderCourseList($("searchInput").value);
    buildRawCombinations();
  });

  $("prevPlan").addEventListener("click", () => {
    if (currentPlanIndex > 0) renderSchedule(--currentPlanIndex);
  });

  $("nextPlan").addEventListener("click", () => {
    if (currentPlanIndex < validSchedules.length - 1) renderSchedule(++currentPlanIndex);
  });
})();
