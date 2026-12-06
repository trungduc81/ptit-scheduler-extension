const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../scheduler-core");

test("feasibility mode respects firstOnly and countCap", () => {
  const rows = Array.from({ length: 3 }, (_, i) => Array.from({ length: 4 }, (_, j) => ({
    ma_mon: "M" + i, nhom_to: `0${j}`, sl_cl: 5,
    tkb: `Thứ ${i + 2}, tiết ${1 + j * 2}->${2 + j * 2}, 11/01/27 đến 17/01/27`
  }))).flat();
  const courses = C.normalizeCourses(rows);

  const first = C.solve(courses, {}, { firstOnly: true });
  assert.equal(first.status, "ok");
  assert.equal(first.feasibleCount, 1);
  assert.equal(first.example.length, 3);

  const capped = C.solve(courses, {}, { countCap: 10 });
  assert.equal(capped.status, "ok");
  assert.equal(capped.feasibleCount, 10);
  assert.equal(capped.example.length, 3);
});

test("diagnoseInfeasible finds 1-unit removal and ranks minimal fixes first", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "M1", ten_mon: "Toán", nhom_to: "01", sl_cl: 5, co_so: "Hà Đông", tkb: "Thứ 7, tiết 1->2, 16/01/27 đến 23/01/27" },
    { ma_mon: "M2", ten_mon: "Lý", nhom_to: "01", sl_cl: 5, co_so: "Hà Đông", tkb: "Thứ 2, tiết 1->2, 11/01/27 đến 18/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.forbiddenDays = [7];

  assert.equal(C.solve(courses, c).status, "no_solution");
  const diag = C.diagnoseInfeasible(courses, c);
  assert.ok(diag.suggestions.length >= 1);
  const top = diag.suggestions[0];
  assert.equal(top.remove.length, 1);
  assert.ok(diag.suggestions.some(s => s.remove.length === 1 && s.remove[0].type === "forbiddenDay" && s.remove[0].value === 7));

  // Applying the suggested removal makes the schedule solvable
  const applied = C.applyDiagnosisRemovals(courses, c, top.remove);
  const reSolved = C.solve(applied.courses, applied.constraints);
  assert.equal(reSolved.status, "ok");
  assert.ok(reSolved.schedules.length >= 1);
});

test("diagnoseInfeasible finds 2-unit minimal removal when no 1-unit fix exists", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "M1", ten_mon: "Môn 1", nhom_to: "01", sl_cl: 0, co_so: "Hà Đông", tkb: "Thứ 7, tiết 1->2, 16/01/27 đến 23/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.onlyAvailable = true;
  c.hard.forbiddenDays = [7];

  assert.equal(C.solve(courses, c).status, "no_solution");
  const diag = C.diagnoseInfeasible(courses, c);
  assert.equal(diag.suggestions.length, 1);
  assert.equal(diag.suggestions[0].remove.length, 2);
  const types = diag.suggestions[0].remove.map(u => u.type).sort();
  assert.deepEqual(types, ["forbiddenDay", "onlyAvailable"]);

  const applied = C.applyDiagnosisRemovals(courses, c, diag.suggestions[0].remove);
  assert.equal(C.solve(applied.courses, applied.constraints).status, "ok");
});

test("diagnoseInfeasible explains pairwise pinned group conflicts and suggests unpinning", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "A1", ten_mon: "Môn A", nhom_to: "01", sl_cl: 5, tkb: "Thứ 3, tiết 1->3, 12/01/27 đến 19/01/27" },
    { ma_mon: "A1", ten_mon: "Môn A", nhom_to: "02", sl_cl: 5, tkb: "Thứ 4, tiết 1->3, 13/01/27 đến 20/01/27" },
    { ma_mon: "B1", ten_mon: "Môn B", nhom_to: "01", sl_cl: 5, tkb: "Thứ 3, tiết 2->4, 12/01/27 đến 19/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.pinnedGroups = ["A1|01|", "B1|01|"];

  assert.equal(C.solve(courses, c).status, "no_solution");
  const diag = C.diagnoseInfeasible(courses, c);
  assert.ok(diag.pinnedConflicts.length >= 1, "Expected pairwise pinned conflict message");
  assert.match(diag.pinnedConflicts[0], /Thứ 3/);
  assert.ok(diag.suggestions.some(s => s.remove.length === 1 && s.remove[0].type === "unpinGroup" && s.remove[0].value === "A1|01|"));
});

test("diagnoseInfeasibleAsync respects AbortSignal", async () => {
  const courses = C.normalizeCourses([
    { ma_mon: "M1", nhom_to: "01", sl_cl: 0, tkb: "Thứ 7, tiết 1->2, 16/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.onlyAvailable = true;
  c.hard.forbiddenDays = [7];
  const controller = new AbortController();
  controller.abort();
  const diag = await C.diagnoseInfeasibleAsync(courses, c, { signal: controller.signal });
  assert.equal(diag.timedOut, true);
});

test("diagnoseInfeasible suggests removing maxDaysPerWeek when it causes infeasibility", () => {
  const courses = C.normalizeCourses([
    { ma_mon: "M1", nhom_to: "01", sl_cl: 5, tkb: "Thứ 2, tiết 1->2, 11/01/27" },
    { ma_mon: "M2", nhom_to: "01", sl_cl: 5, tkb: "Thứ 3, tiết 1->2, 12/01/27" },
    { ma_mon: "M3", nhom_to: "01", sl_cl: 5, tkb: "Thứ 4, tiết 1->2, 13/01/27" }
  ]);
  const c = C.defaultConstraints();
  c.hard.maxDaysPerWeek = 2;
  assert.equal(C.solve(courses, c).status, "no_solution");
  const diag = C.diagnoseInfeasible(courses, c);
  assert.ok(diag.suggestions.some(s => s.remove.length === 1 && s.remove[0].type === "maxDaysPerWeek"));
});
