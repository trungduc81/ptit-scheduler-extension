# Implementation plan

## Baseline
The existing Git repository already contains the current extension baseline.
Only Prompt.md is untracked at intake; do not overwrite user changes.
Read all seven source/config files and three test files before implementation.
The extension currently uses beam search, merged-week scoring and Gemini ranking.
It has weekly views, stacked phase chips, streamed AI cancellation and fixed drawer dimensions.

## Evidence
The user supplied rendered PTIT text, not raw API JSON, on 2026-12-06.
It contains separate date ranges, single dates, Unicode arrows, missing lecturers,
periods 13-14, mixed campuses/rooms, and alphanumeric group identifiers.
Course fields observed in source: ma_mon, ten_mon, nhom_to, to, lop, tkb,
co_so, phong, so_tc, sl_cl, sl_cp. No sample proves practice linkage.

## Ordered phases
1. Exact occurrence dates, shared term origin, week sets, BigInt occupancy; Node harness.
2. Normalized choices, explicit practice pairing assumptions, lecturer matching.
3. Complete deterministic DFS, bounds, forward checks, diverse top-K, async cancellation.
4. Validated constraints, per-week score parts, editable weights.
5. Time-bounded minimal relaxation diagnostics only after proven infeasibility.
6. Gemini constraints patches, local validation, undo/chips/chat, background-only key storage.
7. Bounded pagination, partial data/schema/origin checks, strict table columns, freshness.
8. Campus-specific calendar times, exact occurrences and unknown-campus fallback.
9. Pointer/keyboard resizing, persistence, viewport clamping and style-preserving reflow.

Each phase records tests and remaining uncertainty in this file.
Tests are offline. Live API/site behavior cannot be established by mocked tests.

## Phase 1
Changed scheduler-core.js, package.json, tests/exact-time.test.js and real-week fixtures.
26 tests pass via npm test. Exact dates preserve Unicode arrows, isolated dates and gaps.
Week masks use 98 bits/week; compatibility conflict functions use a shared origin.
Unverified: literal week-list syntax (synthetic tests), practice linkage.

## Phase 2
Added normalizeCourses, normalizeText and ranked lecturer resolution to the pure core.
28 tests pass. Synthetic practice rows are joined with their lecture mask.
Real samples preserve alphanumeric groups; abbreviated lecturers stay abbreviated.
Open question: confirm empty-to lecture + nonempty-to practice encoding with raw API JSON.

## Phase 3
Added complete MRV DFS, mask pruning, forward checking, worst-first retained-plan
heap, conservative score bound, async yielding/cancellation and explicit approximate API.
31 tests pass, including 200 seeded brute-force comparisons and the 12x20 benchmark.
Timeout never claims infeasibility. The 100-point bound is conservative; difficult
large instances can time out, and retained diverse plans are selected greedily.

## Phase 4
Added constraints.js (registered before overlay), validation/merge, preference
migration, weight sliders and weekly mean/worst score parts. 36 tests pass.
Patch arrays are additive; remove explicitly deletes entries; reset resets all.
Unknown fields are dropped; unknown IDs produce validation errors.

## Phase 5
Added bounded single/pair relaxation diagnostics. Counts are lower bounds on
found plans, never advertised as exhaustive totals. Only proven no_solution
triggers diagnostics. Constructed single/pair blocker tests added.

## Phase 6
Extracted gemini-client.js and imported it in the worker. Added nonstreaming
constraints chat, schema validation/retry, ambiguity handling, chips, undo and
async local solving. Ranking is retained behind default-off experimental setting.
Keys are entered/read only by background.js in the trusted extension settings page;
content scripts no longer load or forward saved keys. Runtime permissions unchanged.
38 prior tests pass; dedicated chat transport tests added.

## Phase 7
44 tests pass. Page concurrency is capped at three, 429/5xx retry up to three
attempts, each page has a 15-second deadline. Partial failures retain successful
pages and display a banner. Overlay checks source/origin/schema. Header detection
has no positional fallback; stale data warns after ten minutes.

## Phase 8
Changed scheduler-core.js, background.js, key-settings.html and overlay.js.
45 tests passed after this phase. Calendar settings are per campus; missing
or invalid hours produce all-day occurrences and a visible warning. The real
period-3 fixture exports exactly eight dates, with no inserted gap-week events.
PTIT's actual period-to-clock mapping remains unverified.

## Phase 9
Added drawer-size.js (registered in the manifest), pure sizing tests and pointer
handlers in overlay.js. Default width remains 880px; min 480x360 is reduced only
when the viewport itself is smaller. Top/right offsets move toward 8px when
needed to keep the expanded drawer inside the viewport. Pointer capture, RAF,
keyboard controls, maximize/restore and debounced storage are implemented.
Workspace and chat scroll independently; narrow tables scroll horizontally.
The launcher hides only when it would cover the open drawer, and returns when
the drawer closes. This fixes an overlap found during narrow screenshot review.

## Integrated verification (2026-12-06)
- 55 Node tests pass via npm test; no runtime packages added.
- Browser harness: 26 UI assertions pass, including weekly gaps/single dates,
  chat patches, chip removal/undo, stale-response rejection, cancellation,
  local fallback, sizing and default-off experimental ranking.
- npm run test:browser passes in Chrome headless: actual pointer drag/capture,
  persisted size after page reload, viewport shrink to 520x440 and an uncovered
  Send button. Screenshots were inspected at default and narrow widths.
- Worker VM test loads the production importScripts chain and checks stored-key
  use, compact catalog sanitization and a complete mocked chat response.
- Follow-up review rejects partially unparsed timetable rows as incomplete,
  suppresses infeasibility claims on partial pagination, aligns ID tie-breaking,
  validates malformed patch objects, deduplicates repeated administrative-class
  sessions before calendar export and removes unused legacy scoring code.
- Authenticated PTIT, live Gemini quotas/latency and real practice linkage were
  not tested. A real account/API key was neither requested nor used.

## Remaining limitations
The complete search is budgeted, not guaranteed to finish every large instance.
The upper bound is deliberately conservative; diversity retention is greedy.
Practice linking is synthetic and documented in ASSUMPTIONS.md. Mixed campus
labels cannot establish a session-specific room/campus. Unknown calendar hours
use all-day events. Explicit numbered-week syntax is synthetic, and the UI's
week numbering is relative to observed dates rather than an official PTIT term.
The optional legacy AI-ranking path intentionally remains available only when
the user enables its experimental setting.
