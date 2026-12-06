(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./scheduler-core"));
  } else {
    root.PTITOverlayState = factory(root.PTITSchedulerCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  const PRIORITY_WEIGHTS = [8, 6, 4.5, 3, 2, 1.5, 1, 0.5];
  const MAX_UNDO_STEPS = 10;

  function cloneSnapshot(constraintsState, softPriorityOrder) {
    return {
      constraints: JSON.parse(JSON.stringify(constraintsState)),
      softOrder: Array.isArray(softPriorityOrder) ? softPriorityOrder.slice() : []
    };
  }

  function pushUndo(undoStates, constraintsState, softPriorityOrder, maxSteps = MAX_UNDO_STEPS) {
    const next = Array.isArray(undoStates) ? undoStates.slice() : [];
    next.push(cloneSnapshot(constraintsState, softPriorityOrder));
    while (next.length > maxSteps) next.shift();
    return next;
  }

  function popUndo(undoStates) {
    if (!Array.isArray(undoStates) || !undoStates.length) return { undoStates: [], snapshot: null };
    const next = undoStates.slice();
    const snapshot = next.pop();
    return { undoStates: next, snapshot };
  }

  /**
   * 2-step subject tag removal state machine:
   * - Step 1 (pinned -> free): unpin course, keep it selected so solver can explore other groups.
   * - Step 2 (free -> removed): remove course completely from selected subjects.
   */
  function removeSubjectTagStep(state, courseId) {
    const selected = new Set(state.selectedSubjectCodes || []);
    const pinned = new Set(state.pinnedSubjectCodes || []);
    if (pinned.has(courseId)) {
      pinned.delete(courseId);
      selected.add(courseId);
      return { selectedSubjectCodes: selected, pinnedSubjectCodes: pinned, action: "unpinned" };
    }
    selected.delete(courseId);
    return { selectedSubjectCodes: selected, pinnedSubjectCodes: pinned, action: "removed" };
  }

  function syncSoftWeights(constraintsState, softPriorityOrder) {
    const weights = constraintsState.soft.weights;
    for (const key of Object.keys(weights)) weights[key] = 0;
    softPriorityOrder.forEach((key, idx) => {
      if (key in weights) weights[key] = PRIORITY_WEIGHTS[idx] ?? 0.5;
    });
    return constraintsState;
  }

  function buildDataStatusBanner({ fetchedAt = 0, now = Date.now(), partial = false, failedPages = [], onlyAvailable = false } = {}) {
    const parts = [];
    let level = "ok";
    const hasFailed = Array.isArray(failedPages) && failedPages.length > 0;
    if (partial || hasFailed) {
      level = "warn";
      parts.push(
        hasFailed
          ? `Dữ liệu chưa đủ trang (lỗi trang ${failedPages.join(", ")}); hãy tìm kiếm lại trên trang PTIT.`
          : "Dữ liệu chưa đủ trang; hãy tìm kiếm lại trên trang PTIT."
      );
    }
    const minutes = fetchedAt > 0 ? Math.floor((now - fetchedAt) / 60000) : 0;
    const stale = fetchedAt > 0 && minutes >= 10;
    if (stale) {
      level = "warn";
      if (onlyAvailable) {
        parts.push(`Dữ liệu đã cũ ${minutes} phút — lọc "Chỉ lớp còn chỗ" có thể không còn chính xác, hãy tìm kiếm lại để cập nhật sĩ số.`);
      } else {
        parts.push(`Dữ liệu đã cũ (${minutes} phút). Hãy tìm kiếm lại để cập nhật.`);
      }
    }
    return { text: parts.join(" "), level, stale, minutes };
  }

  return {
    PRIORITY_WEIGHTS,
    MAX_UNDO_STEPS,
    pushUndo,
    popUndo,
    removeSubjectTagStep,
    syncSoftWeights,
    buildDataStatusBanner
  };
});
