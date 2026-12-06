# PTIT Smart Scheduler

Chrome/Edge Manifest V3 extension for the PTIT course-registration site.
The default workflow solves timetables locally. Optional Gemini chat translates
Vietnamese requests into validated constraints; it does not choose timetables.
The extension never submits a registration request.

## Install and use

1. Open `chrome://extensions` or `edge://extensions`, enable Developer mode,
   and load this directory as an unpacked extension. After an update, reload the
   extension and refresh the PTIT tab.
2. Open the PTIT course-registration page and search for courses normally.
   The extension observes the course-list response and retrieves remaining
   read-only pages. Choose courses in the drawer, or pin a group from a table
   with recognized course/group headers.
3. Browse plans and select a week. The overall view keeps separate phases;
   a weekly view only shows actual occurrences, including isolated dates.
4. Optional: open **Cài đặt AI / API key**, save the key in the extension's
   settings page, then send a request such as **Nghỉ thứ 7**. Resolve any
   clarifying question before a patch is applied. Remove constraint chips or
   use **Hoàn tác yêu cầu** (last ten states).
5. Drag the drawer's left/bottom edges or bottom-left corner. Focus a handle
   and use arrows (20px), Shift+arrows (80px), Home/Escape or double-click to
   reset. The header button maximizes/restores; size is saved locally.

No key is required for local solving, scoring, weekly views or export. The key
is read only by `background.js`, stored in `chrome.storage.local`, and sent to
Google in the `x-goog-api-key` header. It is not sent to the PTIT page or placed
in URLs. Storage is local browser storage, not an encrypted credential vault.

The default chat model is `gemini-3.5-flash-lite`; override it in settings if
needed. Model discovery runs only after a 404 in the chat path. Requests have
a 20-second header deadline and 25-second total deadline, with at most one
retry for timeout, network/server failure or invalid output. Authorization,
quota, blocked-content and cancellation failures stop immediately. Existing
constraints and local plans remain available after a chat failure.
Model/structured-output references: [Gemini model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite)
and [structured output](https://ai.google.dev/gemini-api/docs/structured-output).

**AI xếp hạng (thử nghiệm)** is OFF by default. Enabling it explicitly restores
the older Gemini ranking workflow, which sends compact plan summaries to Google.
This experimental path is separate from the constraints-only chat.

## Architecture

```text
PTIT course-list fetch/XHR
  -> inject.js (MAIN): pagination, retries, partial-data metadata
  -> postMessage (same-window/origin + payload validation)
  -> overlay.js (isolated Shadow DOM)
       -> scheduler-core.js: normalization, exact dates/masks, solve, score, ICS
       -> constraints.js: validate and merge patches
       -> drawer-size.js: pure sizing and keyboard rules
       -> background.js -> gemini-client.js -> Gemini constraints patch
                           <- local validation, then local solve
key-settings.html -> background.js: trusted key/model/calendar settings
```

All core modules use UMD and have no runtime dependencies. Manifest permissions
remain `storage` and the original PTIT/Google host permissions.

## Constraints and solver

```js
{
  hard: {
    onlyAvailable: true, campuses: [], forbiddenDays: [],
    forbiddenPeriods: [], // { day: 2..8, from: 1..14, to: 1..14 }
    excludeLecturers: [], requireLecturers: {}, // courseId -> names[]
    mustInclude: [], excludeGroups: [], pinnedGroups: [],
    // optional: maxPeriodsPerDay, maxConsecutivePeriods (1..14)
  },
  soft: {
    weights: { early: 2, late: 2, weekend: 5, campusSwitch: 8,
      gaps: 2, daysOnCampus: 2, preferredLecturer: 5, daysOff: 5 },
    preferLecturers: [], preferDaysOff: []
  }
}
```

Days are Monday=2 through Sunday=8. Group IDs are `courseId|nhom_to|to`.
Patches set scalars, add array entries, remove entries via `remove.hard/soft`,
or reset to defaults with `reset:true`. Unknown fields are dropped; invalid IDs
are rejected. Ambiguous lecturer names require clarification. The UI migrates
the original preference checkboxes, including leaving early avoidance off.

Each session contains exact dates and zero-based week indices relative to the
earliest dataset date, aligned to Monday. A BigInt mask uses 98 bits/week
(7 days x 14 periods). Empty weeks and separate date phases stay separate.

The exact solver uses MRV DFS, masks, forward checking, a conservative 100-point
upper bound and a retained-plan heap. It returns up to ten diverse plans (at
least two chosen groups differ), with stable score/ID ordering. Scoring uses
75% mean and 25% worst-week values. Retained diversity is greedy; it does not
solve the separate global optimization problem of selecting a diverse set.

`solve` / `solveAsync` return `ok`, `no_solution` or `timeout`, plans and stats.
Only completed search with complete input can prove `no_solution`. The default
budget is 1500ms; difficult searches can return the best plans found so far.
Unknown/unparsed timetable phases are excluded and marked incomplete. Partial
pagination cannot prove infeasibility. Diagnostics try dropping individual
constraints, then pairs, within a budget and report lower bounds on plan counts.
`solveApprox` is an explicitly approximate API above its search-space threshold;
the normal UI uses `solveAsync`.

## Calendar export

Configure verified campus period times in settings as JSON, for example:

```json
{ "Campus name": { "1": { "start": [7, 0], "end": [7, 50] } } }
```

This is a format example, not a confirmed PTIT timetable. Unknown campuses or
missing/invalid period times use all-day events with a warning. Export preserves
`Asia/Ho_Chi_Minh` and emits separate occurrences, so gaps and single dates are
not turned into continuous weekly recurrences.

## Verification

Requires Node 22 or newer, with no package installation:

```sh
npm test
npm run test:browser
```

Tests cover real transcribed weekly samples, synthetic lecture/practice choices,
200 seeded brute-force comparisons, cancellation, diversity, constraints,
scoring, diagnostics, Gemini mocks, pagination failures, ICS and drawer sizing.
The optional browser command requires Chrome at the standard Windows location
or a `CHROME_PATH` environment variable. It uses an isolated temporary profile
and no external network calls. It checks real pointer dragging, persistence
after reload, viewport shrink and the Send button's hit area.
`tests/overlay-smoke.html` is a browser integration harness with mocked Chrome
storage/messages and PTIT rows. Open it locally, or use Chrome headless with
`--allow-file-access-from-files --virtual-time-budget=6000 --dump-dom`.
It reports `data-smoke="pass"` when its checks finish.

See [phase notes](docs/PLAN.md), [data assumptions](docs/ASSUMPTIONS.md), and
[preserved UI style](docs/UI_STYLE.md). Live authenticated PTIT/Gemini behavior
and actual lecture/practice linkage still require real API evidence; pasted
rendered schedules do not establish those contracts.
