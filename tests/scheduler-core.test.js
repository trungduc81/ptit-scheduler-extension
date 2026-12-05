const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../scheduler-core.js");

function group(overrides = {}) {
  return {
    ma_mon: "INT1405",
    ten_mon: "Các hệ thống phân tán",
    nhom_to: "01",
    to: "",
    co_so: "Hà Đông",
    phong: "A101",
    lecturers: "T.T.T.Thúy",
    parsedSessions: [],
    ...overrides
  };
}

test("parses PTIT timetable text with multiple sessions and lecturer", () => {
  const parsed = Core.parseTkbString(
    "Thứ 7,tiết 7->7,GV T.T.T.Thúy,16/01/27 đến 30/01/27<hr>" +
    "Chủ nhật,tiết 8->9,GV T.T.T.Thúy,16/01/27 đến 30/01/27"
  );

  assert.equal(parsed.sessions.length, 2);
  assert.deepEqual(
    parsed.sessions.map(({ thu, startPeriod, endPeriod }) => ({ thu, startPeriod, endPeriod })),
    [
      { thu: 7, startPeriod: 7, endPeriod: 7 },
      { thu: 8, startPeriod: 8, endPeriod: 9 }
    ]
  );
  assert.equal(parsed.lecturers, "T.T.T.Thúy");
});

test("same day and periods do not conflict when date ranges are disjoint", () => {
  const first = Core.parseTkbString("Thứ 2,tiết 1->3,GV A,01/01/27 đến 31/01/27").sessions;
  const second = Core.parseTkbString("Thứ 2,tiết 2->4,GV B,01/02/27 đến 28/02/27").sessions;
  assert.equal(Core.isConflict(first, second), false);
});

test("detects overlap in day, periods and date range", () => {
  const first = Core.parseTkbString("Thứ 3,tiết 4->6,GV A,01/01/27 đến 20/02/27").sessions;
  const second = Core.parseTkbString("Thứ 3,tiết 6->7,GV B,01/02/27 đến 28/02/27").sessions;
  const conflict = Core.getSessionConflict(first, second);
  assert.equal(conflict.thu, 3);
  assert.equal(conflict.startPeriod, 6);
  assert.equal(conflict.endPeriod, 6);
});

test("local ranking prefers a weekday when weekend avoidance is enabled", () => {
  const monday = group({
    nhom_to: "01",
    parsedSessions: Core.parseTkbString("Thứ 2,tiết 3->4,GV A,01/01/27 đến 31/03/27").sessions
  });
  const saturday = group({
    nhom_to: "02",
    parsedSessions: Core.parseTkbString("Thứ 7,tiết 3->4,GV A,01/01/27 đến 31/03/27").sessions
  });
  const results = Core.generateRankedCombinations([[saturday, monday]], { avoidWeekend: true });
  assert.equal(results[0].plan[0].nhom_to, "01");
  assert.ok(results[0].localScore > results[1].localScore);
});

test("ICS export creates weekly timed events in Asia/Ho_Chi_Minh timezone", () => {
  const course = group({
    parsedSessions: Core.parseTkbString("Thứ 2,tiết 1->2,GV A,04/01/27 đến 18/01/27").sessions
  });
  const result = Core.buildIcs([course]);
  assert.equal(result.eventCount, 3);
  assert.equal(result.skippedSessions, 0);
  assert.match(result.content, /BEGIN:VTIMEZONE/);
  assert.match(result.content, /SUMMARY:\[Tiết 1-2\] INT1405/);
  assert.match(result.content, /DTSTART;TZID=Asia\/Ho_Chi_Minh:20270104T070000/);
  assert.match(result.content, /DTEND;TZID=Asia\/Ho_Chi_Minh:20270104T085000/);
});

test("ICS export falls back to all-day event when period is outside known schedule", () => {
  const course = group({
    parsedSessions: [{ thu: 2, startPeriod: 15, endPeriod: 16, startDate: Core.parseVnDate("04/01/27"), endDate: Core.parseVnDate("04/01/27") }]
  });
  const result = Core.buildIcs([course]);
  assert.equal(result.eventCount, 1);
  assert.match(result.content, /DTSTART;VALUE=DATE:20270104/);
});

test("builds weekly ranges and only shows sessions active in the selected week", () => {
  const parsed = Core.parseTkbString("Thứ 2,tiết 1->2,GV A,11/01/27 đến 25/01/27");
  const plan = [group({ parsedSessions: parsed.sessions })];
  const weeks = Core.getScheduleWeeks(plan);

  assert.equal(weeks.length, 3);
  assert.equal(Core.formatVnDate(weeks[0].startDate), "11/01/2027");
  assert.equal(Core.sessionOccursInWeek(parsed.sessions[0], weeks[1].startDate), true);
  assert.equal(Core.sessionOccursInWeek(parsed.sessions[0], weeks[2].startDate), true);
  assert.equal(
    Core.sessionOccursInWeek(parsed.sessions[0], weeks[0].startDate - 7 * 24 * 60 * 60 * 1000),
    false
  );
});
