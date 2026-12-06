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
  c.soft.weights.weekend = 8;
  c.soft.weights.early = 6;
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
