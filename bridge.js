// 1. Lưu dữ liệu API từ inject.js vào chrome.storage.local
window.addEventListener("message", (event) => {
  if (event.source !== window || event.data?.type !== "PTIT_COURSES_DATA") return;

  chrome.storage.local.set({ ptitCourseData: event.data.payload }, () => {
    console.log(
      `[PTIT Scheduler] Đã lưu ${event.data.payload.ds_nhom_to.length} nhóm lớp học phần.`
    );
  });
});

// 2. Bắt sự kiện click trực tiếp vào từng dòng trên bảng môn học PTIT
let webSelectedKeys = new Set();

chrome.storage.local.get(["webSelectedGroups"], (res) => {
  if (Array.isArray(res.webSelectedGroups)) {
    webSelectedKeys = new Set(res.webSelectedGroups.map((g) => g.key));
    highlightSelectedRows();
  }
});

// Đồng bộ lại highlight nếu xóa từ Popup hoặc khi bảng Virtual Scroll cuộn
chrome.storage.onChanged.addListener((changes) => {
  if (changes.webSelectedGroups) {
    const list = changes.webSelectedGroups.newValue || [];
    webSelectedKeys = new Set(list.map((g) => g.key));
    highlightSelectedRows();
  }
});

function getRowInfo(tr) {
  const tds = tr.querySelectorAll("td");
  if (tds.length < 5) return null;

  const ma_mon = tds[1]?.innerText.trim();
  const ten_mon = tds[2]?.innerText.trim();
  const nhom_to = tds[3]?.innerText.trim();
  const rawTo = tds[4]?.innerText.trim();
  const to = !rawTo || rawTo === "-" ? "" : rawTo;

  if (!ma_mon || !nhom_to) return null;
  const key = `${ma_mon}|${nhom_to}|${to}`;
  return { key, ma_mon, ten_mon, nhom_to, to };
}

function highlightSelectedRows() {
  const rows = document.querySelectorAll("table tbody tr");
  rows.forEach((tr) => {
    const info = getRowInfo(tr);
    if (!info) return;
    if (webSelectedKeys.has(info.key)) {
      tr.style.backgroundColor = "#fef2f2";
      tr.style.outline = "2px solid #dc2626";
    } else {
      tr.style.backgroundColor = "";
      tr.style.outline = "";
    }
  });
}

// Lắng nghe click trên toàn bảng (kể cả khi bảng render lại do cuộn/lọc)
document.addEventListener("click", (e) => {
  const tr = e.target.closest("table tbody tr");
  if (!tr) return;

  const info = getRowInfo(tr);
  if (!info) return;

  chrome.storage.local.get(["webSelectedGroups"], (res) => {
    let list = Array.isArray(res.webSelectedGroups) ? res.webSelectedGroups : [];
    const existsIdx = list.findIndex((item) => item.key === info.key);

    if (existsIdx >= 0) {
      // Bấm lại lần nữa thì bỏ chọn
      list.splice(existsIdx, 1);
    } else {
      // Nếu đã chọn nhóm khác của cùng môn đó thì thay thế bằng nhóm mới bấm
      list = list.filter((item) => item.ma_mon !== info.ma_mon);
      list.push(info);
    }

    chrome.storage.local.set({ webSelectedGroups: list });
  });
});

// Theo dõi khi bảng Mantine cuộn Virtual Scroll để giữ màu highlight
const observer = new MutationObserver(() => highlightSelectedRows());
observer.observe(document.body, { childList: true, subtree: true });