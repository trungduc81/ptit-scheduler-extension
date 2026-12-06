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
