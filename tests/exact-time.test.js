const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../scheduler-core");
const fixture = require("../test/fixtures/real-week-samples.json");
const origin = C.parseVnDate("11/01/2027");
test("unparsed phases cannot produce a false complete timetable", () => {
  const courses=C.normalizeCourses([{ma_mon:"X",nhom_to:"01",sl_cl:3,
    tkb:"Thứ 2, tiết 1->2, 11/01/27<hr>Lịch thực hành chưa xác định"}]);
  assert.equal(courses[0].groups[0].complete,false);
  const result=C.solve(courses,C.defaultConstraints());
  assert.equal(result.status,"timeout");
  assert.equal(result.incompleteData,true);
  assert.equal(result.schedules.length,0);
});
test("real PTIT multi-phase schedule preserves gaps and single dates", () => {
  const sessions = C.parseTkbString(fixture.records[0].tkb, origin).sessions;
  assert.equal(sessions.length, 6);
  assert.deepEqual(sessions[3].weeks, [6]);
  assert.deepEqual(sessions[4].weeks, [9, 10]);
  const period3 = sessions.filter(s => s.startPeriod === 3).flatMap(s => s.weeks);
  assert.deepEqual(period3, [0, 1, 2, 6, 15, 16, 17, 18]);
  assert.equal(sessions.some(s => C.sessionOccursInWeek(s, C.parseVnDate("01/02/2027"))), false);
});
test("single date does not become a semester-wide conflict", () => {
  const a = C.parseTkbString("Thứ 4, tiết 3 → 3, 24/02/27", origin).sessions;
  const b = C.parseTkbString("Thứ 4, tiết 3->3, 03/03/27", origin).sessions;
  assert.equal(C.isConflict(a, b), false);
  assert.equal(C.isConflict(a, a), true);
  assert.equal(C.sessionMask(a, origin) & C.sessionMask(b, origin), 0n);
});
test("explicit synthetic week lists and adjacent periods", () => {
  const a = C.parseTkbString("Thứ 2, tiết 1->2, 11/01/27 đến 29/03/27, tuần 1,3,5-7", origin).sessions;
  const b = C.parseTkbString("Thứ 2, tiết 1->2, 11/01/27 đến 29/03/27, tuần 2,4,8-12", origin).sessions;
  assert.equal(C.isConflict(a, b), false);
  assert.deepEqual(a[0].weeks, [0, 2, 4, 5, 6]);
  assert.equal(C.isConflict(a, C.parseTkbString("Thứ 2, tiết 3->4, 11/01/27", origin).sessions), false);
});
test("strict dates, four digit year, missing lecturer and multi-session masks", () => {
  assert.equal(C.parseVnDate("31/02/2027"), null);
  assert.equal(new Date(C.parseVnDate("11/01/2027")).getFullYear(), 2027);
  const parsed = C.parseTkbString(fixture.records[1].tkb, origin);
  assert.equal(parsed.lecturers, "Chưa rõ");
  assert.equal(parsed.sessions.length, 6);
  assert.equal(C.sessionMask(parsed.sessions, origin),
    parsed.sessions.reduce((mask, s) => mask | C.sessionMask([s], origin), 0n));
});

test("empty or explicitly unscheduled tkb is a valid unscheduled class with mask 0n", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "DA01", ten_mon: "Đồ án tốt nghiệp", nhom_to: "01", sl_cl: 10, tkb: "" },
    { ma_mon: "TT01", ten_mon: "Thực tập cơ sở", nhom_to: "01", sl_cl: 5, tkb: "Chưa xếp lịch" },
    { ma_mon: "INT1", ten_mon: "Lập trình", nhom_to: "01", sl_cl: 5, tkb: "Thứ 2, tiết 1->2, 11/01/27 đến 25/01/27" }
  ]);
  assert.equal(courses.report.excluded.length, 0);
  assert.equal(courses.report.unscheduled.length, 2);
  const da = courses.find(c => c.courseId === "DA01").groups[0];
  const tt = courses.find(c => c.courseId === "TT01").groups[0];
  assert.equal(da.complete, true);
  assert.equal(da.unscheduled, true);
  assert.equal(da.mask, 0n);
  assert.equal(tt.complete, true);
  assert.equal(tt.unscheduled, true);
  assert.equal(tt.mask, 0n);

  const res = C.solve(courses, C.defaultConstraints());
  assert.equal(res.status, "ok");
  assert.equal(res.dataComplete, true);
  assert.equal(res.excludedGroups, 0);
  assert.equal(res.schedules.length, 1);
  assert.equal(res.schedules[0].plan.length, 3);
});

test("incomplete tkb records excluded reason and marks provenOverIncompleteData", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "BAD1", ten_mon: "Môn lỗi", nhom_to: "01", sl_cl: 5, tkb: "Thứ 2, tiết 1->2, 11/01/27<hr>Dòng lỗi ABC" },
    { ma_mon: "OK1", ten_mon: "Môn đúng", nhom_to: "01", sl_cl: 5, tkb: "Thứ 3, tiết 3->4, 12/01/27" }
  ], { partial: true, failedPages: [3] });
  assert.equal(courses.report.excluded.length, 1);
  assert.equal(courses.report.excluded[0].courseId, "BAD1");
  assert.match(courses.report.excluded[0].reason, /Dòng lỗi ABC/);
  assert.equal(courses.report.partial, true);
  assert.deepEqual(courses.report.failedPages, [3]);

  const res = C.solve(courses, C.defaultConstraints());
  assert.equal(res.dataComplete, false);
  assert.equal(res.excludedGroups, 1);
  assert.equal(res.stats.excludedGroups, 1);
  assert.equal(res.provenOverIncompleteData, true);
});
