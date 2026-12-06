const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../scheduler-core");
test("repeated administrative rows do not duplicate calendar occurrences", () => {
  const row={ma_mon:"A",nhom_to:"01",sl_cl:10,tkb:"Thứ 2, tiết 1->2, 11/01/27"};
  const group=C.normalizeCourses([{...row,lop:"D23A"},{...row,lop:"D23B"}])[0].groups[0];
  assert.equal(group.sessions.length,1);
});
test("synthetic lecture/practice fixture becomes joint alternatives", () => {
  const base = { ma_mon: "A", ten_mon: "A", nhom_to: "01", sl_cl: 10 };
  const courses = C.normalizeCourses([
    { ...base, to: "", tkb: "Thứ 2, tiết 1->2, 11/01/27" },
    { ...base, to: "01", tkb: "Thứ 3, tiết 3->4, 12/01/27" },
    { ...base, to: "02", tkb: "Thứ 4, tiết 3->4, 13/01/27" }
  ]);
  assert.equal(courses[0].groups.length, 2);
  assert.equal(courses[0].groups[0].sessions.length, 2);
  assert.equal(courses[0].groups[0].sourceIds.length, 2);
  assert.notEqual(courses[0].groups[0].mask & courses[0].groups[1].mask, 0n);
});
test("teacher honorifics and ambiguous short names", () => {
  const result = C.resolveLecturer("cô Lan", ["Nguyễn Thị Lan", "Trần Thị Lan", "Lê Văn Hùng"]);
  assert.equal(result.length, 2);
  assert.ok(result.every(r => r.confidence > 0.8));
  assert.equal(C.resolveLecturer("Nguyen Thi Lan", ["Nguyễn Thị Lan", "Trần Thị Lan"])[0].confidence, 1);
});
