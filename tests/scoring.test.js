const test = require("node:test"), assert = require("node:assert/strict"), C = require("../scheduler-core");

function group(tkb, campus = "A", lecturer = "Lan", ma_mon = "X", nhom_to = "01") {
  return C.normalizeCourses([{ ma_mon, nhom_to, tkb: lecturer ? `${tkb}, GV ${lecturer}` : tkb, co_so: campus, sl_cl: 2 }])[0].groups[0];
}

test("score parts are computed per week, not a merged phase", () => {
  const g = group("Thứ 2, tiết 1->2, 11/01/27<hr>Thứ 2, tiết 7->8, 18/01/27", "A", "");
  assert.equal(C.calculateScheduleScore([g], C.defaultConstraints()).parts.gaps.value, 0);
});

test("all score criteria and weight changes are represented with normalized parts", () => {
  const a = group("Thứ 7, tiết 1->2, 16/01/27<hr>Thứ 7, tiết 13->14, 16/01/27", "A, B", "Lan");
  const c = C.defaultConstraints();
  c.soft.avoidPeriods = [1, 2, 13, 14];
  c.soft.preferDaysOff = [7];
  c.soft.preferLecturers = ["Hung"];
  const score = C.calculateScheduleScore([a], c, { scoringWeeks: 4 });
  for (const key of Object.keys(score.parts)) {
    assert.ok(score.parts[key].value > 0, key);
    assert.ok(score.parts[key].norm > 0 && score.parts[key].norm <= 1, key);
    assert.ok(score.parts[key].penalty > 0, key);
  }
  const weekday = group("Thứ 2, tiết 1->2, 11/01/27", "A", "");
  const weekend = group("Thứ 7, tiết 7->8, 16/01/27", "A", "");
  c.soft.avoidPeriods = [1, 2];
  c.soft.preferDaysOff = [];
  c.soft.preferLecturers = [];
  c.soft.weights.avoidPeriods = 0;
  assert.ok(C.calculateScheduleScore([weekday], c, { scoringWeeks: 2 }).total > C.calculateScheduleScore([weekend], c, { scoringWeeks: 2 }).total);
  c.soft.weights.avoidPeriods = 20;
  c.soft.weights.weekend = 0;
  assert.ok(C.calculateScheduleScore([weekday], c, { scoringWeeks: 2 }).total < C.calculateScheduleScore([weekend], c, { scoringWeeks: 2 }).total);
});

test("fixed scoringWeeks makes all monotonic criteria non-decreasing when adding a late-semester course", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "A", nhom_to: "01", sl_cl: 5, co_so: "HĐ", tkb: "Thứ 7, tiết 1->2, GV Lan, 11/01/27 đến 17/01/27" },
    { ma_mon: "B", nhom_to: "01", sl_cl: 5, co_so: "NT", tkb: "Thứ 3, tiết 13->14, GV Hung, 15/03/27 đến 21/03/27" }
  ]);
  const T = C.computeScoringWeeks(courses);
  assert.ok(T >= 10);
  const c = C.defaultConstraints();
  c.soft.avoidPeriods = [1, 2, 13, 14];
  c.soft.preferDaysOff = [3, 7];
  const s1 = C.calculateScheduleScore([courses[0].groups[0]], c, { scoringWeeks: T });
  const s2 = C.calculateScheduleScore([courses[0].groups[0], courses[1].groups[0]], c, { scoringWeeks: T });
  for (const key of C.MONOTONIC_KEYS) {
    assert.ok(s2.parts[key].penalty + 1e-12 >= s1.parts[key].penalty, `${key} penalty decreased`);
  }
});

test("priority order #1 vs #2 strictly decides equal normalized tradeoffs", () => {
  // 1 week: weekend cap=2 (1 weekend day => norm 0.5), avoidPeriods [1,2] cap=12 (6 avoided periods => norm 0.5)
  const planA = [group("Thứ 2, tiết 1->2, 11/01/27<hr>Thứ 3, tiết 1->2, 12/01/27<hr>Thứ 4, tiết 1->2, 13/01/27", "A", "", "A")];
  const planB = [group("Thứ 7, tiết 7->8, 16/01/27", "A", "", "B")];
  const c = C.defaultConstraints();
  for (const k of Object.keys(c.soft.weights)) c.soft.weights[k] = 0;
  c.soft.avoidPeriods = [1, 2];

  // #1 weekend (8), #2 avoidPeriods (6): planA has 0 weekend & 0.5 avoidPeriods; planB has 0.5 weekend & 0 avoidPeriods -> planA wins
  c.soft.weights.weekend = 8;
  c.soft.weights.avoidPeriods = 6;
  const sA1 = C.calculateScheduleScore(planA, c, { scoringWeeks: 1 });
  const sB1 = C.calculateScheduleScore(planB, c, { scoringWeeks: 1 });
  assert.ok(Math.abs(sA1.parts.avoidPeriods.norm - 0.5) < 1e-9);
  assert.ok(Math.abs(sB1.parts.weekend.norm - 0.5) < 1e-9);
  assert.ok(sA1.total > sB1.total);

  // Swap #1 avoidPeriods (8), #2 weekend (6) -> planB wins
  c.soft.weights.avoidPeriods = 8;
  c.soft.weights.weekend = 6;
  const sA2 = C.calculateScheduleScore(planA, c, { scoringWeeks: 1 });
  const sB2 = C.calculateScheduleScore(planB, c, { scoringWeeks: 1 });
  assert.ok(sB2.total > sA2.total);
});

test("non-saturation: large weights on all criteria keep realistic schedules strictly above 0", () => {
  const plan = [
    group("Thứ 2, tiết 1->2, 11/01/27", "HĐ", "Lan", "A"),
    group("Thứ 3, tiết 3->4, 12/01/27", "HĐ", "Hung", "B"),
    group("Thứ 4, tiết 5->6, 13/01/27", "HĐ", "Lan", "C"),
    group("Thứ 5, tiết 7->8, 14/01/27", "HĐ", "Lan", "D"),
    group("Thứ 6, tiết 9->10, 15/01/27", "HĐ", "Lan", "E")
  ];
  const c = C.defaultConstraints();
  for (const k of Object.keys(c.soft.weights)) c.soft.weights[k] = 20;
  c.soft.avoidPeriods = [1, 2];
  c.soft.preferDaysOff = [6];
  c.soft.preferLecturers = ["Khac"];
  const scored = C.calculateScheduleScore(plan, c, { scoringWeeks: 1 });
  assert.ok(scored.total > 0 && scored.total < 100, `Expected score in (0, 100), got ${scored.total}`);
});
