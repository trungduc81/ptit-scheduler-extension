const test = require("node:test"), assert = require("node:assert/strict"), C = require("../scheduler-core");
let seed = 21;
const rand = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };

function instance(count, groups) {
  const campuses = ["HĐ", "NT"];
  const teachers = ["Lan", "Hung", "Thuy"];
  return C.normalizeCourses(Array.from({ length: count }, (_, i) => Array.from({ length: groups }, (_, j) => {
    const startP = 1 + rand(13);
    const endP = Math.min(14, startP + rand(2));
    const weekOffset = rand(3);
    const d1 = 11 + weekOffset * 7;
    const d2 = d1 + 6;
    return {
      ma_mon: "C" + i,
      nhom_to: String(j).padStart(2, "0"),
      sl_cl: 5,
      co_so: campuses[rand(campuses.length)],
      tkb: `Thứ ${2 + rand(7)}, tiết ${startP}->${endP}, GV ${teachers[rand(teachers.length)]}, ${String(d1).padStart(2, "0")}/01/27 đến ${String(d2).padStart(2, "0")}/01/27`
    };
  })).flat());
}

function randomConstraints() {
  const c = C.defaultConstraints();
  for (const k of Object.keys(c.soft.weights)) c.soft.weights[k] = rand(10);
  c.soft.avoidPeriods = [1 + rand(3), 12 + rand(3)];
  c.soft.preferDaysOff = [2 + rand(7)];
  c.soft.preferLecturers = [["Lan", "Hung", "Thuy"][rand(3)]];
  return c;
}

test("200 seeded small instances with all 8 criteria & random weights match brute-force best and infeasibility", () => {
  for (let n = 0; n < 200; n++) {
    const courses = instance(1 + rand(4), 1 + rand(3));
    const c = randomConstraints();
    const scoringWeeks = C.computeScoringWeeks(courses);
    let best = -Infinity;
    function brute(i, plan, mask) {
      if (i === courses.length) {
        const s = C.calculateScheduleScore(plan, c, { scoringWeeks }).total;
        if (s > best) best = s;
        return;
      }
      for (const g of courses[i].groups) if (!(mask & g.mask)) brute(i + 1, [...plan, g], mask | g.mask);
    }
    brute(0, [], 0n);
    const result = C.solve(courses, c, { k: 3, timeBudgetMs: 5000 });
    assert.equal(result.stats.exact, true);
    assert.equal(result.status === "no_solution", best === -Infinity);
    if (best !== -Infinity) assert.ok(Math.abs(result.schedules[0].localScore - best) <= 1e-9);
  }
});

test("branch-and-bound prunes branches on larger dataset", () => {
  const courses = instance(6, 5);
  const c = C.defaultConstraints();
  c.soft.avoidPeriods = [1, 2];
  c.soft.weights.weekend = 8;
  c.soft.weights.avoidPeriods = 6;
  c.soft.weights.daysOnCampus = 5;
  const result = C.solve(courses, c, { k: 5, timeBudgetMs: 3000 });
  assert.ok(result.stats.pruned > 0, "Expected branch-and-bound/forward-checking to prune nodes");
});

test("12 x 20 benchmark respects 1500ms budget and returns honest status", () => {
  const result = C.solve(instance(12, 20), {}, { k: 5 });
  assert.ok(result.stats.ms < 2000);
  if (result.status === "timeout") assert.equal(result.stats.exact, false);
});

test("async cancellation", async () => {
  const controller = new AbortController();
  const promise = C.solveAsync(instance(8, 15), {}, { yieldEvery: 1, signal: controller.signal });
  controller.abort();
  const result = await promise;
  assert.equal(result.status, "timeout");
  assert.equal(result.stats.cancelled, true);
});

test("retained plans differ pairwise by at least two group choices", () => {
  const records = Array.from({ length: 3 }, (_, i) => Array.from({ length: 4 }, (_, j) => ({
    ma_mon: "C" + i, nhom_to: String(j), sl_cl: 5,
    tkb: `Thứ ${i + 2}, tiết ${j + 3}->${j + 3}, 11/01/27 đến 17/01/27`
  }))).flat();
  const result = C.solve(C.normalizeCourses(records), {}, { k: 5, minDiff: 2 });
  assert.ok(result.schedules.length > 1);
  for (let i = 0; i < result.schedules.length; i++) {
    for (let j = i + 1; j < result.schedules.length; j++) {
      const a = result.schedules[i].plan, b = result.schedules[j].plan;
      assert.ok(a.filter(g => !b.some(other => g.id === other.id)).length >= 2);
    }
  }
});

test("dynamic MRV prunes tight conflicting courses in far fewer nodes than static order", () => {
  const rows = [];
  // Course A (3 groups): all occupy Thứ 2 tiết 1->2
  for (let j = 0; j < 3; j++) {
    rows.push({ ma_mon: "A", nhom_to: `0${j}`, sl_cl: 5, tkb: `Thứ 2, tiết 1->${2 + j}, 11/01/27 đến 17/01/27` });
  }
  // Courses B & C (6 disjoint groups each on Thứ 3 and Thứ 4) -> 3*6*6 = 108 combinations under static order
  for (let j = 0; j < 6; j++) {
    rows.push({ ma_mon: "B", nhom_to: `0${j}`, sl_cl: 5, tkb: `Thứ 3, tiết ${1 + j * 2}->${2 + j * 2}, 11/01/27 đến 17/01/27` });
    rows.push({ ma_mon: "C", nhom_to: `0${j}`, sl_cl: 5, tkb: `Thứ 4, tiết ${1 + j * 2}->${2 + j * 2}, 11/01/27 đến 17/01/27` });
  }
  // Course D (7 groups): 6 collide with A on Thứ 2 tiết 1->2, only 1 is on Thứ 5 tiết 1->2
  for (let j = 0; j < 6; j++) {
    rows.push({ ma_mon: "D", nhom_to: `0${j}`, sl_cl: 5, tkb: `Thứ 2, tiết 1->2, 11/01/27 đến 17/01/27` });
  }
  rows.push({ ma_mon: "D", nhom_to: "06", sl_cl: 5, tkb: "Thứ 5, tiết 1->2, 11/01/27 đến 17/01/27" });
  // Course E (8 groups): 7 collide with A on Thứ 2 tiết 1->2, only 1 is on Thứ 5 tiết 1->2 (collides with D's only free slot)
  for (let j = 0; j < 7; j++) {
    rows.push({ ma_mon: "E", nhom_to: `0${j}`, sl_cl: 5, tkb: `Thứ 2, tiết 1->2, 11/01/27 đến 17/01/27` });
  }
  rows.push({ ma_mon: "E", nhom_to: "07", sl_cl: 5, tkb: "Thứ 5, tiết 1->2, 11/01/27 đến 17/01/27" });

  const courses = C.normalizeCourses(rows);
  const res = C.solve(courses, {}, { k: 5, timeBudgetMs: 5000 });
  assert.equal(res.status, "no_solution");
  assert.equal(res.stats.exact, true);
  // Static ordering (A -> B -> C -> D -> E) would explore > 100 nodes; dynamic MRV picks D (size 1) right after A
  assert.ok(res.stats.nodes <= 10, `Expected dynamic MRV to visit <= 10 nodes, got ${res.stats.nodes}`);
});

test("solveAsync timeBudgetMs excludes yield wait time", async () => {
  const records = Array.from({ length: 3 }, (_, i) => Array.from({ length: 3 }, (_, j) => ({
    ma_mon: "M" + i, nhom_to: String(j), sl_cl: 5,
    tkb: `Thứ ${i + 2}, tiết ${1 + j * 2}->${2 + j * 2}, 11/01/27 đến 17/01/27`
  }))).flat();
  const courses = C.normalizeCourses(records);
  let fakeNow = 0;
  let yieldCount = 0;
  const now = () => { fakeNow += 0.5; return fakeNow; };
  const yieldFn = async () => { yieldCount++; fakeNow += 5000; };

  const res = await C.solveAsync(courses, {}, { k: 3, timeBudgetMs: 200, yieldEvery: 5, now, yieldFn });
  assert.equal(res.status, "ok");
  assert.equal(res.stats.exact, true);
  assert.ok(yieldCount > 0, "Expected at least one yield");
  assert.ok(res.stats.ms < 200, `Compute time should exclude yield waits, got ${res.stats.ms}ms`);
});

test("hard constraint maxDaysPerWeek enforces maximum distinct study days per week", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "M1", nhom_to: "01", sl_cl: 5, tkb: "Thứ 2, tiết 1->2, 11/01/27 đến 25/01/27" },
    { ma_mon: "M2", nhom_to: "01", sl_cl: 5, tkb: "Thứ 2, tiết 3->4, 11/01/27 đến 25/01/27" },
    { ma_mon: "M2", nhom_to: "02", sl_cl: 5, tkb: "Thứ 3, tiết 1->2, 12/01/27 đến 26/01/27" },
    { ma_mon: "M3", nhom_to: "01", sl_cl: 5, tkb: "Thứ 4, tiết 1->2, 13/01/27 đến 27/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.maxDaysPerWeek = 2;
  const res = C.solve(courses, c);
  assert.equal(res.status, "ok");
  assert.equal(res.schedules.length, 1);
  // Must pick M2|01 (Thứ 2) so total days/week = {Thứ 2, Thứ 4} = 2, rejecting M2|02 (Thứ 3 -> 3 days/week)
  assert.equal(res.schedules[0].plan.find(g => g.courseId === "M2").groupId, "01");

  c.hard.maxDaysPerWeek = 1;
  assert.equal(C.solve(courses, c).status, "no_solution");
});
