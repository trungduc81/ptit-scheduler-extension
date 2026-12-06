# TASK: Refactor the PTIT timetable-scheduler Chrome extension (MV3)

> Tip before running: put a few REAL samples (JSON of the course list, especially courses with several periods and courses with practice sub-groups, plus raw `tkb` strings) into `test/fixtures/`. The more real samples, the less Codex has to guess about data formats (Phase 1 and Phase 2 depend on them).

## CONTEXT (existing system, do not break what works)

Chrome MV3 extension that builds class timetables from the PTIT course-registration site (dkmh.ptit.edu.vn).

- **manifest.json**: permissions `["storage"]`; host_permissions for `https://dkmh.ptit.edu.vn/*` and `https://generativelanguage.googleapis.com/*`. Content scripts: `inject.js` (world MAIN, run_at document_start) and `["scheduler-core.js", "overlay.js"]` (run_at document_idle).
- **inject.js** (MAIN world, document_start): hooks XMLHttpRequest and fetch, captures the course-list API (`w-locdsnhomto`), fetches pages 2..total_pages in parallel with the original fetch (AbortController 15s per page), dedupes by `ma_mon|nhom_to|to|lop|tkb`, then posts `PTIT_COURSES_DATA` through `window.postMessage`.
- **scheduler-core.js** (UMD, pure logic): `parseTkbString`, `getSessionConflict` / `isConflict`, `calculateScheduleScore` (0-100), `generateRankedCombinations` (Beam Search), `explainConflicts`, `selectCandidatesForAI`, `getScheduleWeeks`, `sessionOccursInWeek`, `buildIcs`.
- **overlay.js** (isolated world): Shadow DOM UI (`#ptit-scheduler-host`) with a floating button at the bottom-right and an 880px drawer at the top-right. Hard filters: `onlyAvailable`, `campusFilter`, `webSelectedGroups` (groups pinned by clicking the web table). Soft preferences: `avoidEarly`, `avoidWeekend`, `sameCampus`, `compactSchedule`. Weekly and overall timetable grid (Mon-Sun, with `.slot-stack` / `.slot-chip` for overlapping phases). AI ranking button. `.ics` export.
- **background.js** (MV3 service worker): Gemini calls (model discovery and 6h cache, `thinkingConfig` per model version, retries, `CANCEL_GEMINI`, keepAlive, `validateRanking`).

Current AI flow: local score -> pick 24 candidates -> Gemini re-ranks them.

## GOAL

Change the architecture so that:

1. A COMPLETE solver (not Beam Search) finds valid timetables and can prove "no solution".
2. The user chats in natural language (Vietnamese); the LLM ONLY converts messages into a structured constraints PATCH. The LLM never builds or ranks timetables.
3. Local code owns correctness: solving, scoring, explaining. LLM output is always validated.
4. The time model is exact (weeks), so non-continuous classes do not create false conflicts.
5. The UI keeps its existing look and becomes freely resizable by the user.

## RULES

- Work in the phases below, in order. After each phase: run tests, then write a short summary (files changed, decisions, open questions).
- First read ALL existing files and write `docs/PLAN.md` (current behavior, data fields actually observed, planned changes). Do not guess data formats: derive them from the code and from any fixtures or sample data in the repo. If real samples are missing, create fixtures under `test/fixtures/` from the fields in the dedupe key and document assumptions in `docs/ASSUMPTIONS.md`.
- Keep `scheduler-core.js` a pure UMD module (no DOM, no `chrome.*` APIs) so it runs under Node. Keep the existing public function names working (compat wrappers) unless replaced in the same phase.
- No new runtime dependencies. Tests use Node's built-in `node:test` and `node:assert` (`node --test`). Add an npm script `test`.
- Work IN PLACE in the existing repository (the folder I opened). Do not create a new project, do not move or rename existing files, and do not restructure the folder layout. New files are allowed only where the phases call for them. If the repo is not under git, run `git init` and commit the current state as a baseline before changing anything.
- Whenever you add a new script file, register it where it is loaded: add UMD modules to `content_scripts[].js` in manifest.json BEFORE `overlay.js` (keep the existing order of the other files), and load `gemini-client.js` in the service worker via `importScripts` (or `"type": "module"` in `background`), then verify the extension still loads without errors. Changing the `js` list is allowed; permissions and host_permissions still must not change.
- Do not change manifest permissions or host_permissions unless strictly needed; if so, explain why.
- Never log or expose the API key. The key is only read inside `background.js`. Send the key via header `x-goog-api-key`, not in a URL query string.
- Do NOT implement auto-registration or anything that submits data to the PTIT site.
- UI strings in Vietnamese; code, comments and docs in English. Use JSDoc types for all new data shapes.
- Deterministic behavior: tie-breaks must be stable (sort by score descending, then by group ids).
- **UI STYLE MUST BE PRESERVED.** Before changing any UI code, read `overlay.js` and extract the existing visual language (colors, fonts, spacing, border radius, shadows, button/chip/table styles, the 880px top-right drawer, the bottom-right floating button, the `.slot-stack` / `.slot-chip` styles) into `docs/UI_STYLE.md`. Every new UI element (chat panel, constraint chips, weight sliders, banners, resize handles) must reuse the existing CSS variables and classes and look like it was part of the original design. Do not introduce new fonts, color palettes or UI libraries. Do not restyle existing components. All UI stays inside the Shadow DOM (`#ptit-scheduler-host`) and must not leak styles into, or inherit styles from, the PTIT page.

---

## PHASE 1 - Exact time model + test harness

- Extend `parseTkbString` so each session also has `weeks`: the set of week indices in which it really occurs. Compute it from `startDate` / `endDate` and the weekday `thu` by iterating real dates. If the tkb string contains explicit week lists or gaps, honor them. Week index = number of weeks since `termStart` (the earliest `startDate` in the dataset, aligned to Monday).
- Add a bitmask representation: per week 7 days x 14 periods = 98 bits; a session mask is a BigInt with bit = `week*98 + day*14 + (period-1)`. Group mask = OR of its sessions' masks. `conflict(a, b) = (a & b) !== 0n`.
- Re-implement `getSessionConflict` / `isConflict` on top of the masks (keep their signatures).
- Tests:
  - same day + same period + overlapping weeks => conflict;
  - same day + same period but disjoint weeks (e.g. weeks 1-5 vs 8-12, or a gappy schedule) => NO conflict;
  - adjacent periods => no conflict;
  - groups with several sessions.

## PHASE 2 - Course / group model

- Build a normalized model: `Course { courseId, name, groups[] }`, `Group { courseId, groupId (nhom_to), subGroupId (to), lecturers[], campus, seatsLeft, sessions[], mask }`.
- A lecture group with practice sub-groups (`nhom_to` + `to`) must be selected JOINTLY: one choice = a (group, sub-group) pair whose mask is the union. Verify this against the data, document how it is represented, and add tests.
- Provide `normalizeText` (lowercase, strip Vietnamese diacritics, collapse spaces) and `resolveLecturer(query, catalog)` returning ranked candidates with a confidence value (token match + Levenshtein distance).
- Tests: "co lan" resolves to "Nguyen Thi Lan"; ambiguous names return several candidates.

## PHASE 3 - Complete solver

Implement `solve(courses, constraints, options)` returning `{ status: "ok" | "no_solution" | "timeout", schedules: Plan[], stats: { nodes, pruned, ms, exact } }`.

- Pre-filter by HARD constraints (seats, campus, forbidden days/periods, excluded lecturers, pinned groups, per-day limits).
- Order courses by MRV (fewest remaining choices first); DFS/backtracking carrying `usedMask`; prune on conflict immediately; forward-check (if a later course has zero compatible choices, backtrack).
- Branch & bound with an optimistic score upper bound; keep a top-K heap (default K = 10).
- Diversity: returned plans must differ pairwise in at least `minDiff` chosen groups (default 2).
- Time budget (`timeBudgetMs`, default 1500) checked every N nodes; on timeout return the best-so-far with `status: "timeout"` and `exact: false`.
- Yield to the UI: provide an async variant that awaits a macrotask every ~5k nodes and supports AbortSignal cancellation.
- Keep the old Beam Search as `solveApprox`, used ONLY when the estimated search space (product of choice counts) exceeds a threshold; mark such results `exact: false`.
- Tests:
  - (a) property test against brute force on 200 seeded random small instances: the solver's best score must equal the brute-force best, and `no_solution` iff brute force finds none;
  - (b) benchmark: 12 courses x 20 groups finishes under 2s in Node for K = 5;
  - (c) cancellation works.

## PHASE 4 - Constraints schema + scoring

Define (JSDoc) and validate `Constraints`:

```
{
  hard: {
    onlyAvailable, campuses[], forbiddenDays[],
    forbiddenPeriods[{day, from, to}], excludeLecturers[],
    requireLecturers{courseId: [lecturer]}, mustInclude[courseId],
    excludeGroups[], pinnedGroups[],
    maxPeriodsPerDay?, maxConsecutivePeriods?
  },
  soft: {
    weights: { early, late, weekend, campusSwitch, gaps, daysOnCampus, preferredLecturer, daysOff },
    preferLecturers[], preferDaysOff[]
  }
}
```

- Migrate the current preferences: `avoidEarly` / `avoidWeekend` / `sameCampus` / `compactSchedule` map to weights; `webSelectedGroups` maps to `pinnedGroups`; `onlyAvailable` / `campusFilter` map to hard constraints.
- `calculateScheduleScore` returns `{ total (0-100), parts: { <criterion>: { value, penalty } } }`. Compute gaps and days-on-campus PER WEEK, then aggregate (mean plus a weighted worst-week term) instead of using the merged overall view.
- Expose weight editing in the UI (simple sliders in the drawer, in the existing style).
- Tests for each criterion and for weight changes altering the ranking.

## PHASE 5 - Infeasibility diagnostics

- `diagnoseInfeasible(courses, constraints)` runs only when `status` is `"no_solution"`: try dropping each hard constraint / pinned group individually, then pairs; return the smallest sets whose removal yields at least one valid plan (plus how many). Time-bounded. Keep `explainConflicts` for pairwise conflicts.
- UI: show Vietnamese messages such as "Không có lịch nào. Nếu bỏ ghim lớp X hoặc cho phép học thứ 7 thì có N phương án."
- Tests with constructed infeasible instances.

## PHASE 6 - Natural-language chat (LLM = constraints parser only)

**background.js**

- New action `CHAT_UPDATE_CONSTRAINTS`; reuse `CANCEL_GEMINI`. Extract the shared Gemini code into one module (`gemini-client.js`, imported by `background.js`). Simplify model handling: a pinned `DEFAULT_MODEL` constant that the user can override in settings; run model discovery/fallback only after an HTTP 404. Use non-streaming `generateContent` for this call (small output) with `responseMimeType: application/json` + `responseSchema`, `headersMs` 20000, one retry on timeout/5xx, stop immediately on 401/403/blocked/cancelled. Do not send `temperature`.
- Input to the model: compact catalog (courseId, name, normalized lecturer names), CURRENT constraints JSON, last 6 chat turns, user message. Never send raw timetable data or the API key.
- System prompt (English instructions, Vietnamese users): "You convert the student's message into a JSON patch for the scheduling constraints. Use only course ids/names present in the catalog. For lecturers output the name exactly as the user wrote it; the app resolves it. Never output timetables or rankings. If the request is ambiguous, set `clarifyingQuestion` (one question) and leave the patch empty. Supported operations: set, add, remove, reset. Messages like 'bo thu 7 di' or 'doi sang thay khac' refer to the current constraints."
- Response schema: `{ patch: { hard?: {...}, soft?: {...}, remove?: {...}, reset?: boolean }, clarifyingQuestion?: string, assistantMessage: string }`.
- Local `validatePatch`: drop unknown fields, clamp ranges, verify that course/group ids exist, resolve lecturer names via `resolveLecturer` (if ambiguous, ask the user which one instead of guessing). On invalid output retry once, passing the validation errors back to the model; then fail gracefully with a Vietnamese message.

**overlay.js**

- Add a chat panel in the drawer: message list, textarea, quick-suggestion chips ("Giảm tiết trống", "Nghỉ thứ 7", "Tránh học sáng sớm"), Send/Cancel button, loading state.
- Chat panel layout: the drawer body becomes a flex column (timetable grid area + chat panel). The message list scrolls independently; the input row stays fixed at the bottom of the panel. The panel must keep working at every drawer size allowed by Phase 9.
- Show the active constraints as removable chips. The chips are the single source of truth; removing a chip updates the state and re-solves. Keep an undo stack for the last 10 states.
- Flow per message: send -> validate patch -> merge into state -> run async solver -> render top plans in the grid -> show a locally generated explanation (from the score `parts`, deterministic, e.g. "Lịch A: nghỉ thứ 7, có cô Lan môn X, nhưng trống 3 tiết thứ 4").
- Ignore stale responses if the state changed while waiting.
- The old "AI xếp hạng 24 phương án" flow: move it behind a setting "AI xếp hạng (thử nghiệm)", default OFF; reuse `validateRanking`. Remove dead code that becomes unused.
- Tests for `validatePatch` and `mergePatch` (mock the LLM; no network in tests).

## PHASE 7 - Data collection hardening

- `inject.js`: limit page-fetch concurrency to 3, retry 429/5xx with exponential backoff (max 3 attempts), keep the 15s timeout, and surface failures to the UI (partial-data banner) instead of silently dropping pages.
- Message listener in `overlay.js`: accept only if `event.source === window`, `event.origin === location.origin`, the type matches, and the payload passes a schema check.
- `resolveTableColumns`: match headers by normalized keywords. Remove the silent `[1,2,3,4]` fallback; on failure show a banner and disable click-to-pin.
- Cache `ptitCourseData` with `fetchedAt`; show "Dữ liệu đã cũ (X phút)" after 10 minutes with a hint to search again on the page.

## PHASE 8 - ICS

- Make `PERIOD_TIMES` configurable per campus; if the campus is unknown, warn in the UI and fall back to all-day events.
- For gappy week sets emit one VEVENT per occurrence date, or RRULE + EXDATE; keep VTIMEZONE `Asia/Ho_Chi_Minh`. Tests parse the output and compare dates.

## PHASE 9 - Resizable drawer

Make the drawer freely resizable by the user.

- Resize handles inside the Shadow DOM: the left edge (width), the bottom edge (height) and the bottom-left corner (both). The drawer is anchored top-right, so dragging the left edge to the left makes it wider and dragging the bottom edge down makes it taller. Use Pointer Events with `setPointerCapture` (mouse, touch and pen), `requestAnimationFrame` throttling, and `user-select: none` on the drawer body while dragging. Handles must call `stopPropagation` / `preventDefault` so a drag never triggers the PTIT page's table click handlers.
- Cursors: `ew-resize`, `ns-resize`, `nesw-resize`. Handles need a visible hover/active affordance in the existing style (thin line or grip dots) and a hit area of at least 8px.
- Limits: min 480x360px; max = viewport size minus a 16px margin. The default stays 880px wide (current behavior). Clamp the size again on window `resize` so the drawer never ends up larger than the viewport.
- Persist: save `{ width, height }` to `chrome.storage.local` under key `ptitUiSize` (debounced ~300ms after the drag ends) and restore on load, clamped to the current viewport.
- Reset: double-clicking any handle restores the default size.
- Maximize/restore: add a small toggle button in the drawer header, in the existing button style. Maximize fills the viewport minus the margin; restore returns to the previous size.
- Keyboard accessibility: handles are focusable (`role="separator"`, `aria-orientation`, `tabindex="0"`); ArrowLeft/ArrowRight/ArrowUp/ArrowDown resize by 20px (Shift = 80px); Escape or Home resets.
- Responsive content: the timetable grid, week selector, chat panel and filters must reflow with the drawer size using flex/grid and `min-width: 0` / `overflow: auto` containers. No hard-coded 880px in any child element. At narrow widths (< 640px) collapse the filter bar into a wrapped or scrollable row and keep the timetable horizontally scrollable instead of squeezing cells to unreadable widths.
- Put the pure size logic (`clampSize`, `applyKeyboardDelta`, `defaultSize`) in a small UMD module testable in Node. Tests: clamping to min/max, viewport shrink, keyboard deltas, a persisted size larger than the current viewport.
- Acceptance: dragging feels smooth (no layout jank), the size survives a page reload, and the original look is unchanged at the default size.

---

## DELIVERABLES

- All code changes, with tests passing via `npm test`.
- `docs/PLAN.md`, `docs/ASSUMPTIONS.md`, `docs/UI_STYLE.md`, and an updated README (text architecture diagram, `Constraints` schema, how to run the tests, how to set the API key).
- A final summary: what changed per phase, behavior differences, known limitations, and anything that needs real PTIT data to confirm.

## OUT OF SCOPE

- Auto-registering classes or submitting anything to the PTIT site.
- Replacing the Shadow DOM UI with a framework or restyling the existing interface.
