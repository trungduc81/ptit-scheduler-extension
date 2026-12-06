const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../scheduler-core");
const UI = require("../overlay-state");
const { parseCommand } = require("../command-parser");

test("2-step × subject tag removal unpins first, then removes course", () => {
  const s0 = {
    selectedSubjectCodes: new Set(["INT1405", "BAS1150"]),
    pinnedSubjectCodes: new Set(["INT1405"])
  };
  const s1 = UI.removeSubjectTagStep(s0, "INT1405");
  assert.equal(s1.action, "unpinned");
  assert.equal(s1.pinnedSubjectCodes.has("INT1405"), false);
  assert.equal(s1.selectedSubjectCodes.has("INT1405"), true);

  const s2 = UI.removeSubjectTagStep(s1, "INT1405");
  assert.equal(s2.action, "removed");
  assert.equal(s2.selectedSubjectCodes.has("INT1405"), false);
  assert.equal(s2.selectedSubjectCodes.has("BAS1150"), true);
});

test("10-step Undo stack caps at 10 snapshots and restores deep clones", () => {
  let stack = [];
  const base = Core.defaultConstraints();
  for (let i = 1; i <= 15; i++) {
    base.hard.maxPeriodsPerDay = i;
    stack = UI.pushUndo(stack, base, ["early"]);
  }
  assert.equal(stack.length, 10);
  const { undoStates, snapshot } = UI.popUndo(stack);
  assert.equal(undoStates.length, 9);
  assert.equal(snapshot.constraints.hard.maxPeriodsPerDay, 15);
  assert.equal(undoStates[0].constraints.hard.maxPeriodsPerDay, 6);
});

test("applyCommandOpsToState applies parsed ops, updates soft weights, and supports undo/reset", () => {
  const state = {
    constraintsState: Core.defaultConstraints(),
    softPriorityOrder: [],
    selectedSubjectCodes: new Set(["INT1405", "BAS1150"]),
    pinnedSubjectCodes: new Set(["INT1405"]),
    undoStates: []
  };
  const parsed = parseCommand("nghỉ thứ 7, ít tiết trống, học ít ngày, bỏ môn INT1405", {
    courses: [{ courseId: "INT1405", name: "Phân tán" }]
  });
  const next = UI.applyCommandOpsToState(state, parsed.ops, Core);
  assert.equal(next.mutated, true);
  assert.deepEqual(next.constraintsState.hard.forbiddenDays, [7]);
  assert.deepEqual(next.softPriorityOrder, ["gaps", "daysOnCampus"]);
  assert.equal(next.constraintsState.soft.weights.gaps, 8);
  assert.equal(next.constraintsState.soft.weights.daysOnCampus, 6);
  assert.equal(next.selectedSubjectCodes.has("INT1405"), false);
  assert.equal(next.undoStates.length, 1);

  const undone = UI.applyCommandOpsToState(next, [{ op: "undo" }], Core);
  assert.deepEqual(undone.constraintsState.hard.forbiddenDays, []);
  assert.deepEqual(undone.softPriorityOrder, []);

  const reset = UI.applyCommandOpsToState(next, [{ op: "resetFilters" }], Core);
  assert.deepEqual(reset.constraintsState.hard.forbiddenDays, []);
  assert.deepEqual(reset.softPriorityOrder, []);
});

test("buildDataStatusBanner emphasizes stale data when onlyAvailable is enabled and reports failedPages", () => {
  const now = 1_700_000_000_000;
  const fresh = UI.buildDataStatusBanner({ fetchedAt: now - 2 * 60000, now, partial: false, onlyAvailable: true });
  assert.equal(fresh.text, "");
  assert.equal(fresh.stale, false);

  const staleNoAvail = UI.buildDataStatusBanner({ fetchedAt: now - 15 * 60000, now, partial: false, onlyAvailable: false });
  assert.equal(staleNoAvail.stale, true);
  assert.match(staleNoAvail.text, /15 phút/);
  assert.doesNotMatch(staleNoAvail.text, /Chỉ lớp còn chỗ/);

  const staleAvail = UI.buildDataStatusBanner({ fetchedAt: now - 15 * 60000, now, partial: false, onlyAvailable: true });
  assert.equal(staleAvail.level, "warn");
  assert.match(staleAvail.text, /15 phút/);
  assert.match(staleAvail.text, /Chỉ lớp còn chỗ/);

  const partial = UI.buildDataStatusBanner({ fetchedAt: now, now, partial: true, failedPages: [3, 5], onlyAvailable: false });
  assert.equal(partial.level, "warn");
  assert.match(partial.text, /3, 5/);
});

test("strict validateCoursePayload enforces <= 20000 rows, finite fetchedAt and field types", () => {
  const validRow = { ma_mon: "INT1405", ten_mon: "Phân tán", nhom_to: "01", to: "", tkb: "", co_so: "Hà Đông", sl_cl: 10 };
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: [validRow], fetchedAt: Date.now(), partial: false, failedPages: [] }), true);
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: [validRow], fetchedAt: NaN }), false);
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: [validRow], fetchedAt: "12345" }), false);
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: [validRow], partial: "yes" }), false);
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: [{ ...validRow, sl_cl: "abc" }] }), false);
  const tooMany = Array.from({ length: 20001 }, () => validRow);
  assert.equal(Core.validateCoursePayload({ ds_nhom_to: tooMany }), false);
});
