let rawNhomTo = [];
let uniqueSubjects = [];
let selectedSubjectCodes = new Set();
let webSelectedGroups = []; // Các nhóm lớp người dùng bấm trực tiếp trên bảng web
let validSchedules = [];
let currentPlanIndex = 0;

// 1. Parse chuỗi tkb để lấy lịch học và tên Giảng viên
function parseTkbString(tkbStr) {
  if (!tkbStr) return { sessions: [], lecturers: "Chưa rõ" };
  const parts = tkbStr.split(/<hr\s*\/?>/i).map(s => s.trim()).filter(Boolean);
  const sessions = [];
  const lecturerSet = new Set();

  for (const part of parts) {
    const thuMatch = part.match(/Thứ\s*(\d)|Chủ\s*nhật|CN/i);
    const tietMatch = part.match(/tiết\s*(\d+)\s*->\s*(\d+)/i);
    const dateMatch = part.match(/(\d{2}\/\d{2}\/\d{2})\s*đến\s*(\d{2}\/\d{2}\/\d{2})/);
    const gvMatch = part.match(/GV\s+([^,<]+)/i);

    if (gvMatch && gvMatch[1].trim()) {
      lecturerSet.add(gvMatch[1].trim());
    }

    if (!thuMatch || !tietMatch) continue;

    const thu = thuMatch[1] ? parseInt(thuMatch[1], 10) : 8;
    const startPeriod = parseInt(tietMatch[1], 10);
    const endPeriod = parseInt(tietMatch[2], 10);

    let startDate = 0, endDate = 9999999999999;
    if (dateMatch) {
      const parseVNDate = (dStr) => {
        const [d, m, y] = dStr.split("/").map(Number);
        return new Date(2000 + y, m - 1, d).getTime();
      };
      startDate = parseVNDate(dateMatch[1]);
      endDate = parseVNDate(dateMatch[2]);
    }

    sessions.push({ thu, startPeriod, endPeriod, startDate, endDate });
  }

  return {
    sessions,
    lecturers: lecturerSet.size > 0 ? Array.from(lecturerSet).join(", ") : "Chưa rõ"
  };
}

// 2. Kiểm tra trùng lịch
function isConflict(sessionsA, sessionsB) {
  for (const a of sessionsA) {
    for (const b of sessionsB) {
      if (a.thu !== b.thu) continue;
      const periodOverlap = a.startPeriod <= b.endPeriod && b.startPeriod <= a.endPeriod;
      if (!periodOverlap) continue;
      const dateOverlap = a.startDate <= b.endDate && b.startDate <= a.endDate;
      if (dateOverlap) return true;
    }
  }
  return false;
}

// 3. Chấm điểm phương án
function scoreSchedule(plan, prefs) {
  let score = 1000;
  const daysUsed = new Set();
  const campusByDay = {};

  for (const group of plan) {
    const campus = (group.co_so || "").trim();
    for (const s of group.parsedSessions) {
      daysUsed.add(s.thu);
      if (prefs.avoidMorning1 && s.startPeriod <= 2) score -= 40;
      if (prefs.avoidSat && s.thu >= 7) score -= 60;
      if (!campusByDay[s.thu]) campusByDay[s.thu] = new Set();
      if (campus) campusByDay[s.thu].add(campus);
    }
  }

  if (prefs.sameCampus) {
    for (const day in campusByDay) {
      if (campusByDay[day].size > 1) score -= 120;
    }
  }

  score -= daysUsed.size * 25;
  return score;
}

// 4. Thuật toán Backtracking
function generateSchedules(subjectGroupsList, prefs, maxResults = 300) {
  const results = [];
  const current = [];

  function backtrack(idx) {
    if (results.length >= maxResults) return;
    if (idx === subjectGroupsList.length) {
      results.push({
        plan: [...current],
        score: scoreSchedule(current, prefs)
      });
      return;
    }

    for (const candidate of subjectGroupsList[idx]) {
      let ok = true;
      for (const chosen of current) {
        if (isConflict(candidate.parsedSessions, chosen.parsedSessions)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        current.push(candidate);
        backtrack(idx + 1);
        current.pop();
      }
    }
  }

  backtrack(0);
  results.sort((a, b) => b.score - a.score);
  return results;
}

function getCurrentPrefs() {
  return {
    onlyAvailable: document.getElementById("onlyAvailable").checked,
    avoidMorning1: document.getElementById("avoidMorning1").checked,
    avoidSat: document.getElementById("avoidSat").checked,
    sameCampus: document.getElementById("sameCampus").checked,
    campusFilter: document.getElementById("campusFilter").value
  };
}

// 5. Đồng bộ lịch học từ cả dòng bấm trực tiếp trên web lẫn môn tick trong popup
function syncAndRender(isFullOptimize = false) {
  const info = document.getElementById("planInfo");
  const details = document.getElementById("selectedDetails");

  // Map các nhóm đã bấm trực tiếp trên web sang object đầy đủ từ rawNhomTo
  const pinnedMap = new Map();
  for (const item of webSelectedGroups) {
    const matched = rawNhomTo.find(
      g =>
        g.ma_mon === item.ma_mon &&
        g.nhom_to === item.nhom_to &&
        (g.to || "") === (item.to || "")
    );
    if (matched) {
      pinnedMap.set(matched.ma_mon, matched);
    }
  }

  // Hợp nhất các môn được chọn trên web và các môn được tick trong popup
  const allTargetCodes = new Set([...pinnedMap.keys(), ...selectedSubjectCodes]);

  if (allTargetCodes.size === 0) {
    validSchedules = [];
    renderEmptyGrid();
    info.textContent = "Bấm vào dòng trên web hoặc tick môn bên trái";
    details.innerHTML = "";
    return;
  }

  const prefs = getCurrentPrefs();
  const groupedBySubject = [];

  for (const code of allTargetCodes) {
    // Nếu môn này đã được bấm chọn trực tiếp trên web -> cố định đúng nhóm đó
    if (pinnedMap.has(code)) {
      groupedBySubject.push([pinnedMap.get(code)]);
      continue;
    }

    let candidates = rawNhomTo.filter(g => g.ma_mon === code && g.parsedSessions.length > 0);
    if (prefs.onlyAvailable) candidates = candidates.filter(g => (g.sl_cl ?? 1) > 0);
    if (prefs.campusFilter !== "ALL") {
      candidates = candidates.filter(g => (g.co_so || "").includes(prefs.campusFilter));
    }

    if (candidates.length === 0) {
      validSchedules = [];
      renderEmptyGrid();
      info.textContent = `Môn ${code} không có lớp khớp bộ lọc!`;
      details.innerHTML = "";
      return;
    }
    groupedBySubject.push(candidates);
  }

  groupedBySubject.sort((a, b) => a.length - b.length);
  validSchedules = generateSchedules(groupedBySubject, prefs, isFullOptimize ? 300 : 100);
  currentPlanIndex = 0;
  renderSchedule(0);
}

function renderEmptyGrid() {
  const tbody = document.getElementById("tkbBody");
  tbody.innerHTML = "";
  for (let p = 1; p <= 12; p++) {
    const tr = document.createElement("tr");
    const th = document.createElement("td");
    th.style.fontWeight = "600";
    th.textContent = `Tiết ${p}`;
    tr.appendChild(th);
    for (let d = 2; d <= 7; d++) {
      tr.appendChild(document.createElement("td"));
    }
    tbody.appendChild(tr);
  }
}

// 6. Render danh sách môn học bên trái
function renderCourseList(filterText = "") {
  const container = document.getElementById("courseList");
  container.innerHTML = "";
  const kw = filterText.toLowerCase().trim();

  const pinnedCodes = new Set(webSelectedGroups.map(g => g.ma_mon));

  const filtered = uniqueSubjects.filter(
    s => s.ma.toLowerCase().includes(kw) || s.ten.toLowerCase().includes(kw)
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
        // Nếu môn này đang được chọn từ web thì gỡ luôn khỏi webSelectedGroups
        if (pinnedCodes.has(sub.ma)) {
          const updated = webSelectedGroups.filter(g => g.ma_mon !== sub.ma);
          chrome.storage.local.set({ webSelectedGroups: updated });
        }
      }
      syncAndRender(false);
    };

    const span = document.createElement("span");
    span.textContent = `${sub.ma} - ${sub.ten} (${sub.tc} TC)`;
    label.append(cb, span);
    container.appendChild(label);
  }
}

// 7. Render Thời khóa biểu & mục Các học phần đăng ký (Mã, Tên, Nhóm, Giảng viên)
function renderSchedule(index) {
  const tbody = document.getElementById("tkbBody");
  const info = document.getElementById("planInfo");
  const details = document.getElementById("selectedDetails");
  tbody.innerHTML = "";

  if (!validSchedules.length) {
    renderEmptyGrid();
    info.textContent = "Các học phần đang chọn bị trùng lịch!";
    details.innerHTML = "";
    return;
  }

  const item = validSchedules[index];
  info.textContent = `Phương án ${index + 1} / ${validSchedules.length} (Điểm: ${item.score})`;

  const grid = Array.from({ length: 13 }, () => ({}));
  const colors = ["#dbeafe", "#dcfce7", "#fef3c7", "#f3e8ff", "#ffe4e6", "#e0f2fe", "#fae8ff"];

  item.plan.forEach((grp, gIdx) => {
    const bg = colors[gIdx % colors.length];
    grp.parsedSessions.forEach(s => {
      for (let p = s.startPeriod; p <= s.endPeriod; p++) {
        if (p >= 1 && p <= 12) {
          grid[p][s.thu] = {
            text: `${grp.ma_mon}\nN${grp.nhom_to}${grp.to ? "-T" + grp.to : ""} (${grp.phong || ""})`,
            bg
          };
        }
      }
    });
  });

  for (let p = 1; p <= 12; p++) {
    const tr = document.createElement("tr");
    const th = document.createElement("td");
    th.style.fontWeight = "600";
    th.textContent = `Tiết ${p}`;
    tr.appendChild(th);

    for (let d = 2; d <= 7; d++) {
      const td = document.createElement("td");
      if (grid[p][d]) {
        td.className = "slot-filled";
        td.style.background = grid[p][d].bg;
        td.textContent = grid[p][d].text;
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  // Chỉ hiển thị: Mã, Tên, Nhóm (Tổ), Giảng viên
  details.innerHTML =
    "<strong>Các học phần đăng ký:</strong><br>" +
    item.plan
      .map(
        g =>
          `• <b>${g.ma_mon}</b> - ${g.ten_mon} | Nhóm: <b>${g.nhom_to}</b>${
            g.to ? ` (Tổ <b>${g.to}</b>)` : ""
          } | GV: <span class="gv-tag">${g.lecturers}</span>`
      )
      .join("<br>");
}

// Khởi chạy
document.addEventListener("DOMContentLoaded", () => {
  renderEmptyGrid();

  chrome.storage.local.get(["ptitCourseData", "webSelectedGroups"], (res) => {
    const badge = document.getElementById("statusBadge");
    webSelectedGroups = Array.isArray(res.webSelectedGroups) ? res.webSelectedGroups : [];

    if (!res.ptitCourseData?.ds_nhom_to?.length) {
      badge.textContent = "Chưa có dữ liệu! Hãy F5 trang ĐKMH";
      return;
    }

    rawNhomTo = res.ptitCourseData.ds_nhom_to.map(item => {
      const parsed = parseTkbString(item.tkb);
      return {
        ...item,
        parsedSessions: parsed.sessions,
        lecturers: parsed.lecturers
      };
    });

    badge.textContent = `Đã nạp ${rawNhomTo.length} nhóm lớp`;

    const mapSub = new Map();
    for (const g of rawNhomTo) {
      if (!mapSub.has(g.ma_mon)) {
        mapSub.set(g.ma_mon, { ma: g.ma_mon, ten: g.ten_mon, tc: g.so_tc });
      }
    }
    uniqueSubjects = Array.from(mapSub.values()).sort((a, b) => a.ma.localeCompare(b.ma));
    renderCourseList();
    syncAndRender(false);
  });

  // Lắng nghe realtime nếu người dùng bấm chọn dòng trên trang web
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.webSelectedGroups) {
      webSelectedGroups = changes.webSelectedGroups.newValue || [];
      renderCourseList(document.getElementById("searchInput").value);
      syncAndRender(false);
    }
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    renderCourseList(e.target.value);
  });

  ["onlyAvailable", "avoidMorning1", "avoidSat", "sameCampus", "campusFilter"].forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
      syncAndRender(false);
    });
  });

  document.getElementById("solveBtn").addEventListener("click", () => {
    syncAndRender(true);
  });

  document.getElementById("clearWebBtn").addEventListener("click", () => {
    selectedSubjectCodes.clear();
    chrome.storage.local.set({ webSelectedGroups: [] });
  });

  document.getElementById("prevPlan").addEventListener("click", () => {
    if (currentPlanIndex > 0) renderSchedule(--currentPlanIndex);
  });

  document.getElementById("nextPlan").addEventListener("click", () => {
    if (currentPlanIndex < validSchedules.length - 1) renderSchedule(++currentPlanIndex);
  });
});