const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCommand } = require("../command-parser");

const ctx = {
  lecturers: ["Nguyễn Thị Lan", "Trần Thị Lan", "Lê Văn Hùng", "Phạm Minh Đức"],
  campuses: ["Hà Đông", "Nguyễn Trãi", "Cơ sở TP.HCM"],
  courses: [
    { courseId: "INT1405", name: "Các hệ thống phân tán" },
    { courseId: "INT1306", name: "Cấu trúc dữ liệu và giải thuật" },
    { courseId: "INT1332", name: "Lập trình hướng đối tượng" }
  ]
};

const CASES = [
  // Days (hard & soft, accented & unaccented)
  ["nghỉ thứ 7", [{ op: "addHard", key: "forbiddenDays", value: 7 }]],
  ["nghi thu 7", [{ op: "addHard", key: "forbiddenDays", value: 7 }]],
  ["nghỉ hẳn thứ 6", [{ op: "addHard", key: "forbiddenDays", value: 6 }]],
  ["cấm chủ nhật", [{ op: "addHard", key: "forbiddenDays", value: 8 }]],
  ["khong hoc cn", [{ op: "addHard", key: "forbiddenDays", value: 8 }]],
  ["nghỉ thứ 7, chủ nhật", [{ op: "addHard", key: "forbiddenDays", value: 7 }, { op: "addHard", key: "forbiddenDays", value: 8 }]],
  ["nghi t2, t4", [{ op: "addHard", key: "forbiddenDays", value: 2 }, { op: "addHard", key: "forbiddenDays", value: 4 }]],
  ["nghỉ cuối tuần", [{ op: "addHard", key: "forbiddenDays", value: 7 }, { op: "addHard", key: "forbiddenDays", value: 8 }]],
  ["ưu tiên nghỉ thứ 6", [{ op: "addSoft", key: "preferDaysOff", value: 6 }]],
  ["uu tien nghi t5", [{ op: "addSoft", key: "preferDaysOff", value: 5 }]],
  ["ưu tiên nghỉ cuối tuần", [{ op: "enableSoft", key: "weekend" }]],
  ["tránh cuối tuần", [{ op: "enableSoft", key: "weekend" }]],
  ["han che thu 2", [{ op: "addSoft", key: "preferDaysOff", value: 2 }]],

  // Contradictory hard + soft -> explicit hard wins deterministically
  ["ưu tiên nghỉ hẳn thứ 7", [{ op: "addHard", key: "forbiddenDays", value: 7 }]],
  ["tránh nhưng cấm thứ 3", [{ op: "addHard", key: "forbiddenDays", value: 3 }]],

  // Periods & time of day
  ["không học tiết 1-2", [{ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 1, to: 2 } }]],
  ["cam tiet 1 den 2 thu 3", [{ op: "addHard", key: "forbiddenPeriods", value: { day: 3, from: 1, to: 2 } }]],
  ["tránh tiết sớm", [{ op: "enableSoft", key: "early" }]],
  ["tranh tiet som", [{ op: "enableSoft", key: "early" }]],
  ["không học sáng sớm", [{ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 1, to: 2 } }]],
  ["không học tối", [{ op: "addHard", key: "forbiddenPeriods", value: { day: null, from: 13, to: 14 } }]],
  ["cam buoi toi thu 5", [{ op: "addHard", key: "forbiddenPeriods", value: { day: 5, from: 13, to: 14 } }]],
  ["tránh tiết muộn", [{ op: "enableSoft", key: "late" }]],
  ["tranh hoc toi", [{ op: "enableSoft", key: "late" }]],
  ["không học buổi sáng thứ 2", [{ op: "addHard", key: "forbiddenPeriods", value: { day: 2, from: 1, to: 5 } }]],
  ["cấm buổi chiều thứ 4", [{ op: "addHard", key: "forbiddenPeriods", value: { day: 4, from: 7, to: 12 } }]],

  // Campus
  ["chỉ học cơ sở Hà Đông", [{ op: "addHard", key: "campuses", value: "Hà Đông" }]],
  ["chi co so ha dong", [{ op: "addHard", key: "campuses", value: "Hà Đông" }]],
  ["chỉ học ở HĐ", [{ op: "addHard", key: "campuses", value: "Hà Đông" }]],
  ["chi hoc co so nt", [{ op: "addHard", key: "campuses", value: "Nguyễn Trãi" }]],
  ["không đổi cơ sở", [{ op: "enableSoft", key: "campusSwitch" }]],
  ["tranh doi co so", [{ op: "enableSoft", key: "campusSwitch" }]],

  // Availability & limits
  ["chỉ lớp còn chỗ", [{ op: "setHard", key: "onlyAvailable", value: true }]],
  ["chi lay lop con cho", [{ op: "setHard", key: "onlyAvailable", value: true }]],
  ["lấy cả lớp đầy", [{ op: "setHard", key: "onlyAvailable", value: false }]],
  ["tối đa 6 tiết/ngày", [{ op: "setHard", key: "maxPeriodsPerDay", value: 6 }]],
  ["khong qua 4 tiet moi ngay", [{ op: "setHard", key: "maxPeriodsPerDay", value: 4 }]],
  ["tối đa 4 tiết liên tiếp", [{ op: "setHard", key: "maxConsecutivePeriods", value: 4 }]],
  ["khong qua 3 tiet lien tuc", [{ op: "setHard", key: "maxConsecutivePeriods", value: 3 }]],
  ["tối đa 3 ngày/tuần", [{ op: "setHard", key: "maxDaysPerWeek", value: 3 }]],
  ["khong qua 4 ngay moi tuan", [{ op: "setHard", key: "maxDaysPerWeek", value: 4 }]],
  ["tôi muốn học tối đa 3 ngày trong tuần", [{ op: "setHard", key: "maxDaysPerWeek", value: 3 }]],
  ["bỏ tối đa ngày/tuần", [{ op: "setHard", key: "maxDaysPerWeek", value: null }]],

  // Soft structural preferences
  ["ít tiết trống", [{ op: "enableSoft", key: "gaps" }]],
  ["it tiet trong", [{ op: "enableSoft", key: "gaps" }]],
  ["học ít ngày", [{ op: "enableSoft", key: "daysOnCampus" }]],
  ["gon ngay", [{ op: "enableSoft", key: "daysOnCampus" }]],

  // Lecturers (unambiguous)
  ["ưu tiên thầy Hùng", [{ op: "addSoft", key: "preferLecturers", value: "Lê Văn Hùng" }]],
  ["uu tien gv Le Van Hung", [{ op: "addSoft", key: "preferLecturers", value: "Lê Văn Hùng" }]],
  ["loại GV Phạm Minh Đức", [{ op: "addHard", key: "excludeLecturers", value: "Phạm Minh Đức" }]],
  ["bắt buộc thầy Hùng", [{ op: "addHard", key: "requireLecturers", value: "Lê Văn Hùng" }]],

  // Removals, drop course, undo, reset
  ["bỏ nghỉ thứ 7", [{ op: "removeHard", key: "forbiddenDays", value: 7 }]],
  ["bỏ ít tiết trống", [{ op: "removeSoft", key: "gaps" }]],
  ["bỏ tối đa tiết/ngày", [{ op: "setHard", key: "maxPeriodsPerDay", value: null }]],
  ["bỏ môn INT1405", [{ op: "dropCourse", value: "INT1405" }]],
  ["hoàn tác", [{ op: "undo" }]],
  ["xóa bộ lọc", [{ op: "resetFilters" }]]
];

test(`table-driven Vietnamese command parser (${CASES.length} cases, accented & unaccented)`, () => {
  assert.ok(CASES.length >= 40);
  for (const [input, expectedOps] of CASES) {
    const res = parseCommand(input, ctx);
    assert.deepEqual(res.ops, expectedOps, `Failed for input: "${input}"`);
    assert.equal(res.ambiguous.length, 0, `Unexpected ambiguous for: "${input}"`);
    assert.equal(res.unknown.length, 0, `Unexpected unknown for: "${input}"`);
  }
});

test("compound multi-clause Vietnamese command parses all clauses cleanly", () => {
  const res = parseCommand("nghỉ thứ 7, tối đa 6 tiết/ngày, ít tiết trống; ưu tiên thầy Hùng", ctx);
  assert.deepEqual(res.ops, [
    { op: "addHard", key: "forbiddenDays", value: 7 },
    { op: "setHard", key: "maxPeriodsPerDay", value: 6 },
    { op: "enableSoft", key: "gaps" },
    { op: "addSoft", key: "preferLecturers", value: "Lê Văn Hùng" }
  ]);
  assert.equal(res.ambiguous.length, 0);
  assert.equal(res.unknown.length, 0);
});

test("ambiguous lecturer name is never guessed and returns candidates", () => {
  const res = parseCommand("ưu tiên cô Lan", ctx);
  assert.equal(res.ops.length, 0);
  assert.equal(res.ambiguous.length, 1);
  assert.equal(res.ambiguous[0].kind, "lecturer");
  assert.equal(res.ambiguous[0].candidates.length, 2);
});

test("ambiguous course name on dropCourse returns candidates", () => {
  const res = parseCommand("bỏ môn INT13", ctx);
  assert.equal(res.ops.length, 0);
  assert.equal(res.ambiguous.length, 1);
  assert.equal(res.ambiguous[0].kind, "course");
  assert.equal(res.ambiguous[0].candidates.length, 2);
});

test("unknown clauses and non-existent entities are reported in unknown without throwing", () => {
  const res = parseCommand("chúc mừng năm mới; ưu tiên thầy XYZ999; chỉ học cơ sở Sao Hỏa", ctx);
  assert.equal(res.ops.length, 0);
  assert.equal(res.unknown.length, 3);
});
